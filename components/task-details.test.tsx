import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { it, expect } from 'vitest'
import { TaskDetails } from './task-details'

it('opens read-only with separate schedule, deadline, repeat, links and subtasks', () => {
  const task = { id: 'one', name: 'Report', notes: '[Source](https://example.org/)',
    startDate: '2027-01-03T09:30:00Z', deadline: '2027-01-04T00:00:00Z',
    details: { project: 'Study', repeat_rule: 'every Monday' } }
  const html = renderToStaticMarkup(<TaskDetails task={task} tasks={[task,
    { id: 'two', name: 'Outline', details: { parent_task_id: task.id } }]} close={() => {}} edit={() => {}} />)
  for (const text of ['Study','every Monday','3 Jan 2027 9:30am','4 Jan 2027','Outline','Edit task','href="https://example.org/"'])
    expect(html).toContain(text)
  expect(html).not.toMatch(/<(input|textarea|select|form)\b/)
})
