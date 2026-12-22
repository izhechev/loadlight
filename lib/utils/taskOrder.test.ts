import { expect, it } from 'vitest'
import { calendarEvent, compareTimes } from './taskOrder'

it('sorts by wall time, then date-only for that day, with unscheduled tasks last', () => {
  const expected = ['2026-12-22', '2026-12-23 09:00:00+00', '2026-12-23T12:15Z',
    '2026-12-23T23:59:00+00:00', '2026-12-23T00:00:00Z', '2026-12-24T08:00', null]
  expect([...expected].reverse().sort(compareTimes)).toEqual(expected)
  expect(compareTimes('2026-12-23T09:00Z','2026-12-23 09:00:00+00')).toBe(0)
})
it('uses the time of the event on the displayed calendar day', () => {
  const start = '2026-12-23T18:00Z'
  const deadline = '2026-12-24T08:00Z'
  expect(calendarEvent('2026-12-23', start, deadline)).toEqual({ value: start, label: '6:00pm ' })
  expect(calendarEvent('2026-12-24', start, deadline)).toEqual({ value: deadline, label: 'Due 8:00am ' })
})
