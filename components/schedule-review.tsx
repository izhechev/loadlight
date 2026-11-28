"use client"

import { useEffect, useId, useRef, useState } from 'react'
import type { Task, TaskScheduleChange } from '@/lib/data/tasks'
import { normalizeDt } from '@/lib/utils/taskUtils'

function label(value?: string | null) {
  return value ? normalizeDt(value).slice(0, 16).replace('T00:00', '').replace('T', ' at ') : 'Unscheduled'
}

export function ScheduleReview({ title, changes, tasks, onApply, onClose }: {
  title: string
  changes: TaskScheduleChange[]
  tasks: readonly Task[]
  onApply: () => Promise<void>
  onClose: () => void
}) {
  const heading = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const applying = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const popup = dialog.current
    popup?.showModal()
    return () => popup?.close()
  }, [])

  async function apply() {
    if (applying.current) return
    applying.current = true
    setBusy(true)
    setError('')
    try {
      await onApply()
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the changes. Try again.')
    } finally {
      applying.current = false
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); if (!applying.current) onClose() }}
      className="vista-dialog fixed inset-0 m-auto max-h-[85dvh] w-[min(34rem,calc(100%-2rem))] overflow-auto p-5 backdrop:bg-black/50">
      <h2 id={heading} className="text-lg font-bold">{title}</h2>
      <ul className="my-4 space-y-3">
        {changes.map(({ id, field, to }) => {
          const task = tasks.find(task => task.id === id)
          const fieldLabel = { startDate: 'Start', deadline: 'Deadline', startAndDeadline: 'Start and deadline' }[field]
          const previous = field === 'deadline' ? task?.deadline : task?.startDate
          return <li key={id}>
            <strong>{task?.name}</strong>
            <div className="text-sm">
              {fieldLabel} · {label(previous)} → {label(to)}
            </div>
          </li>
        })}
      </ul>
      {error && <p role="alert" className="mb-3 text-sm text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="vista-btn-secondary px-3 py-2 text-sm" onClick={onClose}>Cancel</button>
        <button type="button" disabled={busy} className="glow-button px-3 py-2 text-sm font-bold" onClick={apply}>
          {busy ? 'Saving…' : 'Apply changes'}
        </button>
      </div>
    </dialog>
  )
}
