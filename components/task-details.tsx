'use client'

import React, { useEffect, useRef } from 'react'
import { hierarchy, type Item } from '@/lib/data/organization'
import type { Task } from '@/lib/data/tasks'
import { recurringLabel } from '@/lib/utils/recurrence'
import { formatDate, formatTime } from '@/lib/utils/taskUtils'
import { reminderLabel } from '@/lib/utils/reminders'
import { TaskText } from './task-text'

type DetailTask = Item & Partial<Pick<Task, 'category' | 'startDate' | 'deadline' | 'recurring' |
  'recurringHours' | 'recurringDays' | 'notes' | 'priority' | 'demandType' | 'estimatedMinutes' |
  'actualMinutes' | 'steps' | 'reminderMinutes'>>

function dateLabel(value?: string | null) {
  return value && [formatDate(value), value.slice(0, 4), formatTime(value)].filter(Boolean).join(' ')
}

export function TaskDetails({ task, tasks, close, edit }: {
  task: DetailTask
  tasks: Item[]
  close: () => void
  edit: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  const { parents, children } = hierarchy(tasks)
  const parent = tasks.find(t => t.id === parents.get(task.id))
  const subtasks = children.get(task.id) ?? []
  const fields = [
    ['Project', task.details?.project],
    ['Section', task.details?.section],
    ['Category', task.category],
    ['Labels', task.details?.labels?.join(', ')],
    ['Scheduled', dateLabel(task.startDate)],
    ['Deadline', dateLabel(task.deadline) || 'No deadline'],
    ['Reminder', reminderLabel(task.reminderMinutes)],
    ['Repeats', task.details?.repeat_rule || recurringLabel(task)],
    ['Priority', task.priority && 'P' + task.priority],
    ['Estimate', task.estimatedMinutes && task.estimatedMinutes + ' min'],
    ['Time spent', task.actualMinutes != null && task.actualMinutes + ' min'],
    ['Demand', task.demandType],
  ]
  return <dialog ref={ref} aria-label="Task details" onCancel={e => { e.preventDefault(); close() }}
    className="vista-dialog m-auto w-[min(94vw,480px)] backdrop:bg-slate-950/40">
    <div className="flex flex-col max-h-[85dvh] text-sm text-slate-800">
      <header className="flex items-center justify-between px-4 py-2 border-b border-sky-200">
        <strong>Task details</strong>
        <button type="button" className="vista-btn-secondary" onClick={close}>Close</button>
      </header>
      <div className="overflow-y-auto p-4 space-y-4 [overflow-wrap:anywhere]">
        <div>
          <p className="text-xs font-bold">{task.done || task.status === 'completed' ? 'Completed' : 'Active'}</p>
          <h2 className="font-bold text-lg"><TaskText text={task.name} /></h2>
        </div>
        {task.notes && <p className="whitespace-pre-wrap select-text"><TaskText text={task.notes} /></p>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 bg-white/60 rounded-lg p-3">
          {fields.map(([name, value]) => value ? <React.Fragment key={String(name)}>
            <dt className="font-bold">{name}</dt><dd>{value}</dd>
          </React.Fragment> : null)}
        </dl>
        {parent && <p><strong>Parent task </strong><TaskText text={parent.name} /></p>}
        {[['Steps', task.steps ?? []], ['Subtasks', subtasks]] .map(([title, entries]) => {
          if (!Array.isArray(entries) || !entries.length) return null
          return <section key={String(title)}><h3 className="font-bold">{String(title)}</h3>
            <ul>{entries.map((entry, index) => <li key={index}>
              {entry.done ? '✓ ' : '○ '}<TaskText text={entry.name} />
            </li>)}</ul>
          </section>
        })}
      </div>
      <footer className="flex justify-end px-4 py-3 border-t border-sky-200">
        <button type="button" className="vista-btn-secondary" onClick={edit}>Edit task</button>
      </footer>
    </div>
  </dialog>
}
