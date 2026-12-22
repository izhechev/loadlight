import { expect, it } from 'vitest'
import { nextTodoist, parseRepeat } from './todoistRepeat'

it.each([
  ['every 11th at 13:00', '2027-01-08T13:00', '2027-01-11T13:00'],
  ['every 27th at 12:45', '2027-01-04T16:00', '2027-01-27T12:45'],
  ['every Tuesday at 11:00', '2027-01-05T11:40', '2027-01-12T11:00'],
  ['every thu at 17:30', '2026-12-23T19:05', '2026-12-24T17:30'],
  ['every sun at 20:15', '2027-01-29T20:45', '2027-01-31T20:15'],
  ['every day at 20:30', '2027-01-02T19:45', '2027-01-03T20:30'],
  ['every thu', '2026-12-23T18:05', '2026-12-24T18:05'],
  ['every Friday at 12:30', '2026-12-23T12:30', '2026-12-25T12:30'],
  ['every mon,fri', '2026-12-25', '2026-12-28'],
  ['every mon,fri', '2026-12-28', '2027-01-01'],
  [
    'every Wednesday at 22:45 ending 2027-01-13',
    '2027-01-06T22:45',
    '2027-01-13T22:45',
  ],
  ['every Tuesday at 22:00 ending 2027-01-26', '2027-01-26T22:00', null],
  ['every day at 10:30 ending 2027-01-04', '2026-12-23', '2026-12-24T10:30'],
  ['every day ending 2027-01-26', '2027-01-26', null],
  ['every sun', '2026-12-24T09:45', '2026-12-27T09:45'],
  ['every Friday ending 2027-01-29', '2027-01-29T21:00', null],
  ['every Friday at 6pm', '2027-01-02T18:00', '2027-01-08T18:00'],
  ['every Monday starting January 11 2027', '2027-01-11', '2027-01-18'],
  ['every 6th august at 09:00', '2027-08-06T09:00', '2028-08-06T09:00'],
  ['every 2 weeks @ 11:15', '2027-02-01T11:15', '2027-02-15T11:15'],
  ['every month at 11:00', '2027-01-08T11:00', '2027-02-08T11:00'],
])('%s after %s', (rule, date, next) =>
  expect(nextTodoist(rule, date)).toBe(next),
)
it('skips missed days without resetting interval phase', () => {
  expect(nextTodoist('every 2 days', '2026-12-20', '2026-12-25')).toBe(
    '2026-12-26',
  )
  expect(
    nextTodoist('every Friday ending 2027-01-29', '2027-01-22', '2027-01-30'),
  ).toBeNull()
})
it('refuses ambiguous rules', () => {
  for (const r of [
    'every mon,bad',
    'every! day',
    'every day ending 2027-02-31',
    'every day at 27:00',
    'every 0 days',
  ])
    expect(parseRepeat(r)).toBeNull()
})
