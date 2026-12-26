import { expect, it } from 'vitest'
import { nextOccurrence } from './nextOccurrence'

const base = { anchor: '2030-01-01T22:00:00+00:00', wall_now: '2030-01-03T21:30:00+00:00', rule: null, cadence: 'daily', hours: null, days: null }
it('skips overdue intervals on the local calendar and preserves times', () => {
  expect(nextOccurrence({ ...base, days: 2 })).toBe('2030-01-05T22:00:00.000Z')
  expect(nextOccurrence({ ...base, hours: 2 })).toBe('2030-01-03T22:00:00.000Z')
  expect(nextOccurrence({ ...base, cadence: 'monthly', anchor: '2030-01-31T23:59:59.999Z' })).toBe('2030-02-28T23:59:59.999Z')
  expect(nextOccurrence({ ...base, cadence: 'yearly', anchor: '2032-02-29T00:00:00Z' })).toBe('2033-02-28T00:00:00Z')
})
it('honors explicit Todoist clocks and finite rules', () => {
  expect(nextOccurrence({ ...base, rule: 'every Friday at 19:00' })).toBe('2030-01-04T19:00:00Z')
  expect(nextOccurrence({ ...base, rule: 'every day ending 2030-01-03' })).toBeNull()
})
