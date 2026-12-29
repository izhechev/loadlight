import type { Task } from './data/tasks'
import { getDailyWorkload } from './utils/workload'

type Bridge = { postMessage: (input: Record<string, unknown>) => Promise<string> }
export function macBridge() {
  if (typeof window === 'undefined') return
  return (window as Window & { webkit?: { messageHandlers?: { loadLight?: Bridge } } }).webkit?.messageHandlers?.loadLight
}

export function macAlerts(tasks: Task[], lead: number, mode: string, now: number, heavy: boolean) {
  const alerts = []
  for (const t of tasks) {
    const minutes = t.reminderMinutes ?? lead
    if (t.status !== 'active' || t.done || t.inbox || !minutes) continue
    const seen = new Set<number>()
    for (const [label, raw] of [['Deadline', t.deadline], ['Starts', t.startDate]] as const) {
      if (!raw || !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(raw) || /[T ](00:00|23:59:59\.999)/.test(raw)) continue
      const time = new Date(raw.slice(0, 16).replace(' ', 'T')).getTime()
      if (!Number.isFinite(time) || time <= now || seen.has(time) || (t.snoozedUntil ?? 0) >= time) continue
      seen.add(time)
      alerts.push({ id: t.id + '-' + time, title: t.name, body: label + ' · ' + raw.slice(0, 10) + ' at ' + raw.slice(11, 16),
        fire: Math.max(t.snoozedUntil ?? 0, time - minutes * 60000), time })
    }
  }
  if (heavy) {
    const morning = new Date(now)
    morning.setHours(8, 0, 0, 0)
    if (morning.getTime() <= now) morning.setDate(morning.getDate() + 1)
    const day = getDailyWorkload(tasks.filter(t => !t.inbox), mode, morning.getTime())
    if (day.heavy) alerts.push({ id: 'heavy-' + day.today, title: 'Heavy day ahead',
      body: day.tasks.length + ' tasks · ' + day.minutes + ' min planned · ' + day.capacity + ' min capacity',
      fire: morning.getTime(), time: morning.getTime() + 60000 })
  }
  return alerts.sort((a,b) => a.fire - b.fire || a.time - b.time)
}
