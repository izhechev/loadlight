import { dateKey, formatTime, normalizeDt } from './taskUtils'

type DateValue = string | null | undefined

// LoadLight stores the local clock with a UTC suffix and midnight for date-only values.
export function timeKey(value: DateValue) {
  if (!value) return '~'
  const stamp = normalizeDt(value)
  const clock = stamp.slice(11).match(/^\d{2}:\d{2}(?::\d{2})?/)?.[0]
  const timed = clock && !clock.startsWith('00:00')
  const time = timed ? (clock.length === 5 ? clock + ':00' : clock) : '24:00:00'
  return dateKey(stamp) + 'T' + time
}

export function compareTimes(a: DateValue, b: DateValue) {
  const left = timeKey(a)
  const right = timeKey(b)
  return left < right ? -1 : left > right ? 1 : 0
}

export function calendarEvent(day: string, start: DateValue, deadline: DateValue) {
  const planned = start && dateKey(start) === day
  const value = planned ? start : deadline
  const time = formatTime(value ?? null)
  return { value, label: (planned ? '' : 'Due ') + (time ? time + ' ' : '') }
}
