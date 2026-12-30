import { localDeadlineMs } from './recurrence'

type Occurrence = {
  status?: string
  done?: boolean
  snoozedUntil?: number | null
  startDate?: string | null
  start_date?: string | null
  deadline?: string | null
}

// LoadLight stores local wall times with UTC suffixes and midnight for date-only starts.
export function missedTime(value: string | null | undefined, now: number) {
  if (!value || !now) return false
  const local = /[T ](00:00|23:59:59\.999)/.test(value) ? value.slice(0, 10)
    : value.replace(/(Z|[+-]\d{2}:?\d{2})$/i, '')
  return localDeadlineMs(local) < now
}

// Use the stored occurrence even when the planner projects a later repeat.
export function missedLabel(task: Occurrence, now: number, calendarDay?: string) {
  if (task.done || (task.status && task.status !== 'active') || (task.snoozedUntil ?? 0) > now) return undefined
  const past = (value?: string | null) =>
    (!calendarDay || value?.slice(0, 10) === calendarDay) && missedTime(value, now)
  if (past(task.deadline)) return 'Overdue'
  if (past(task.start_date ?? task.startDate)) return 'Missed'
  return undefined
}
