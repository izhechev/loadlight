import { expect, it } from 'vitest'
import type { Task } from '@/lib/data/tasks'
import { buildWeekPlan } from './weekPlanner'

const now = new Date(2026, 10, 28, 9).getTime()
const firstDay = '2026-11-28'
function task(id: string, name: string, changes: Partial<Task> = {}): Task {
  return { id, name, category: 'Work', lifeDomain: 'work', demandType: 'routine',
    difficulty: 2, priority: 3, notes: '', status: 'active', recurring: 'none', ...changes }
}

it('plans seven days around work hours, imported busy time, a break and fixed appointments', () => {
  const plan = buildWeekPlan([
    task('call', 'Supplier call', { startDate: firstDay + 'T10:00', estimatedMinutes: 60 }),
    task('print', 'Send print proof', { deadline: firstDay + 'T14:00', estimatedMinutes: 60 }),
    task('permit', 'Submit permit', { deadline: firstDay + 'T11:30', estimatedMinutes: 90 }),
    task('later', 'Audit invoice records', { deadline: '2026-12-03', estimatedMinutes: 60 }),
    task('start', 'Write slides', { startDate: '2026-12-01', estimatedMinutes: 60 }),
    task('inbox', 'Unclear inbox item', { inbox: true }),
  ], now, {
    workStart: '09:00', workEnd: '17:00', breakStart: '12:00', breakEnd: '13:00',
    busy: [{ date: firstDay, start: 9 * 60, end: 10 * 60 }, { date: firstDay, start: 11 * 60, end: 12 * 60 }],
  })
  expect(plan.days).toHaveLength(7)
  expect(plan.days[0].blocks.map(({ id, start, fixed }) => ({ id, start, fixed }))).toEqual([
    { id: 'call', start: firstDay + 'T10:00', fixed: true },
    { id: 'print', start: firstDay + 'T13:00', fixed: false },
  ])
  expect(plan.unscheduled.map(task => task.id)).toEqual(['permit'])
  expect(plan.changes.map(task => task.id)).toEqual(['print', 'later', 'start'])
  expect(plan.changes.find(task => task.id === 'start')?.to.slice(0, 10)).toBe('2026-12-01')
  expect(plan.days[1].effort).toBe(5)
})

it('keeps recurring bookings, holds cross-midnight time and shows both sides of an overlap', () => {
  const plan = buildWeekPlan([
    task('night', 'Evening shift', { startDate: '2026-11-27T23:00', estimatedMinutes: 720 }),
    task('daily', 'Daily appointment', { deadline: firstDay + 'T10:30', recurring: 'daily', estimatedMinutes: 60 }),
    task('work', 'Send receipt', { deadline: firstDay, estimatedMinutes: 30 }),
  ], now, { workStart: '09:00', workEnd: '17:00' })
  expect(plan.days[0].blocks).toMatchObject([
    { id: 'night', start: firstDay + 'T00:00', end: firstDay + 'T11:00', conflict: true },
    { id: 'daily', start: firstDay + 'T10:30', end: firstDay + 'T11:30', conflict: true },
    { id: 'work', start: firstDay + 'T11:30' },
  ])
  expect(plan.days.slice(1).every(day => day.blocks.some(block => block.id === 'daily'))).toBe(true)
  expect(plan.changes).toEqual([{ id: 'work', field: 'startDate', to: firstDay + 'T11:30' }])
})
