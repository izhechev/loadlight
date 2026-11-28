import type { Task, TaskScheduleChange } from '@/lib/data/tasks'
import type { PlanningAvailability } from './availability'
import { buildSchedule, dueKey, localDateStr, resolveFixedStart } from './scheduling'
import { taskEffort } from './taskEffort'
import { fmtMinutes, normalizeDt, parseHHMM } from './taskUtils'
import { activeWorkload, taskMinutes, workloadDeadline } from './workload'

type WeekBlock = {
  id: string
  name: string
  start: string
  end: string
  minutes: number
  effort: number
  fixed: boolean
  conflict?: boolean
}

export function weekDates(now: number) {
  return Array.from({ length: 7 }, (_, offset) => localDateStr(offset, now))
}

export function buildWeekPlan(tasks: readonly Task[], now: number, availability?: PlanningAvailability) {
  const dates = weekDates(now)
  const days = dates.map(date => ({
    date, blocks: [] as WeekBlock[], effort: 0, minutes: 0,
    busy: (availability?.busy ?? []).filter(slot => slot.date === date),
  }))
  const changes: TaskScheduleChange[] = []
  const unscheduled: { id: string; name: string; reason: string }[] = []
  const flexible: { task: Task; deadline: string | null; block: Omit<WeekBlock, 'start' | 'end' | 'fixed'> }[] = []
  const addBlock = (day: typeof days[number], block: WeekBlock, from: number, until: number) => {
    day.blocks.push(block)
    day.busy.push({ date: day.date, start: from, end: until })
    day.effort += block.effort
    day.minutes += until - from
  }
  const bookedBy = (day: typeof days[number], start: number, end: number) => {
    return day.busy.some(slot => start < slot.end && end > slot.start)
  }
  for (const task of activeWorkload(tasks, now)) {
    if (task.inbox) continue
    const block = { id: task.id, name: task.name, minutes: Math.max(1, taskMinutes(task)),
      effort: taskEffort(task.name, task.demandType, task.difficulty).points }
    const deadline = workloadDeadline(task, now)
    const saved = resolveFixedStart(task.startDate, null, dates[0])
    const recurring = task.recurring && task.recurring !== 'none'
    const occurrences = new Set<string>()
    if (saved) occurrences.add(normalizeDt(saved).slice(0, 16))
    if (recurring) {
      for (const date of dates) {
        const day = new Date(date + 'T00:00').getTime()
        const occurrence = workloadDeadline(task, day)
        if (occurrence) {
          const stamp = normalizeDt(occurrence).slice(0, 16)
          if (stamp.length === 16 && !stamp.endsWith('T00:00') && saved?.slice(0, 10) !== stamp.slice(0, 10)) {
            occurrences.add(stamp)
          }
        }
      }
    }
    if (!occurrences.size) {
      flexible.push({ task, deadline, block })
      continue
    }
    for (const stamp of occurrences) {
      const startDate = stamp.slice(0, 10)
      const start = parseHHMM(stamp.slice(11))
      const startMs = Date.parse(stamp + 'Z')
      const endMs = startMs + block.minutes * 60_000
      const endStamp = new Date(endMs).toISOString().slice(0, 16)
      for (const day of days) {
        const midnight = Date.parse(day.date + 'T00:00Z')
        if (startMs >= midnight + 86_400_000 || endMs <= midnight) continue
        const from = startDate === day.date ? start : 0
        const until = Math.min(1440, (endMs - midnight) / 60_000)
        const conflict = bookedBy(day, from, until) ||
          Boolean(!recurring && deadline && dueKey(deadline) !== stamp && endStamp > dueKey(deadline))
        for (const other of day.blocks) {
          if (from < parseHHMM(other.end.slice(11)) && until > parseHHMM(other.start.slice(11))) other.conflict = true
        }
        addBlock(day, { ...block, start: `${day.date}T${fmtMinutes(from)}`,
          end: `${day.date}T${fmtMinutes(until)}`, minutes: until - from, fixed: true, conflict }, from, until)
      }
    }
  }

  const clock = new Date(now)
  const currentMinutes = clock.getHours() * 60 + clock.getMinutes()
  const todayStart = Math.min(1439, Math.ceil((currentMinutes + 1) / 5) * 5)
  flexible.sort((a, b) => dueKey(a.deadline).localeCompare(dueKey(b.deadline)) ||
    a.task.priority - b.task.priority || b.block.effort - a.block.effort)
  for (const { task, deadline, block } of flexible) {
    const firstDay = task.startDate?.slice(0, 10)
    if ((firstDay && firstDay > dates[6]) || (deadline && deadline.slice(0, 10) > dates[6] && !firstDay)) continue
    const candidates = days.filter(day => (!firstDay || day.date >= firstDay) &&
      (!deadline || day.date <= deadline.slice(0, 10)))
      .sort((a, b) => a.effort - b.effort || a.minutes - b.minutes || a.date.localeCompare(b.date))
    let scheduled = false
    for (const day of candidates) {
      const plan = buildSchedule([{
        id: task.id, name: task.name, deadline, estimated_minutes: block.minutes,
      }], {
        today: day.date, currentTime: day.date === dates[0] ? fmtMinutes(todayStart) : '00:01',
        nowMs: now, availability: { ...availability, busy: day.busy }, includeLaterDeadlines: true,
      })
      const slot = plan.date === day.date && plan.scheduled[0]
      if (!slot) continue
      addBlock(day, { ...block, start: slot.start_date, end: slot.end_date, fixed: false },
        parseHHMM(slot.start_date.slice(11)), parseHHMM(slot.end_date.slice(11)))
      changes.push({ id: task.id, field: 'startDate', to: slot.start_date })
      scheduled = true
      break
    }
    if (!scheduled) unscheduled.push({ id: task.id, name: task.name,
      reason: deadline ? 'No room before its deadline.' : 'No room in the next seven days.' })
  }
  return {
    days: days.map(({ date, effort, minutes, blocks }) =>
      ({ date, effort, minutes, blocks: blocks.sort((a, b) => a.start.localeCompare(b.start)) })),
    changes, unscheduled,
  }
}
