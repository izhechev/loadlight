import { expect, it } from 'vitest'
import { missedLabel } from './missed'

const now = new Date('2026-12-29T22:15:00').getTime()
const task = { start_date: '2026-12-29T22:00:00+00:00', recurring: 'daily' }

it('flags missed recurring starts according to the displayed local clock', () => {
  expect(missedLabel(task, now)).toBe('Missed')
  expect(missedLabel(task, now - 900000)).toBeUndefined()
  expect(missedLabel({startDate: '2026-12-29T23:00Z'}, now)).toBeUndefined()
  expect(missedLabel({startDate: task.start_date}, now)).toBe('Missed')
})
it('uses the end of the local day for dates and midnight placeholders', () => {
  for (const date of ['2026-12-29', '2026-12-29T00:00:00Z', '2026-12-29T23:59:59.999+00:00']) {
    expect(missedLabel({startDate:date}, now)).toBeUndefined()
    expect(missedLabel({deadline:date}, now)).toBeUndefined()
    expect(missedLabel({deadline:date}, now + 86400000)).toBe('Overdue')
  }
})
it('keeps a future deadline separate from a missed start on the calendar', () => {
  const both = { ...task, deadline: '2026-12-30T12:00' }
  expect(missedLabel(both, now)).toBe('Missed')
  expect(missedLabel(both, now, '2026-12-30')).toBeUndefined()
  expect(missedLabel(both, now + 86400000, '2026-12-29')).toBe('Missed')
  expect(missedLabel(both, now + 86400000)).toBe('Overdue')
})
it('clears warnings for completed, archived and snoozed tasks', () => {
  for (const change of [{done:true},{status:'completed'},{status:'archived'},{snoozedUntil:now+1}])
    expect(missedLabel({...task,...change},now)).toBeUndefined()
})
