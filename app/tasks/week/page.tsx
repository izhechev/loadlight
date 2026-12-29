"use client"

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { TaskText } from "@/components/task-text"
import { AppLayout } from '@/components/app-layout'
import { ScheduleReview } from '@/components/schedule-review'
import { applyTaskSchedule, getTasks, sameTaskSchedule, type Task, type TaskScheduleChange } from '@/lib/data/tasks'
import { readStoredAvailability } from '@/lib/utils/availability'
import { buildWeekPlan, weekDates } from '@/lib/utils/weekPlanner'

function planWeek(tasks: readonly Task[]) {
  const now = Date.now()
  return buildWeekPlan(tasks, now, readStoredAvailability(localStorage, weekDates(now)))
}

const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })

export default function WeekPage() {
  const [view, setView] = useState<{ tasks: Task[]; plan: ReturnType<typeof planWeek> } | null>(null)
  const [review, setReview] = useState<{ tasks: Task[]; changes: TaskScheduleChange[] } | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const refresh = useCallback(async () => {
    try {
      const tasks = await getTasks()
      setView({ tasks, plan: planWeek(tasks) })
      setError('')
    } catch {
      setError('Could not load your week. Try refreshing.')
      setView(null)
    }
  }, [])
  useEffect(() => {
    void Promise.resolve().then(refresh)
    window.addEventListener('loadlight:tasks-changed', refresh)
    window.addEventListener('loadlight:availability-changed', refresh)
    return () => {
      window.removeEventListener('loadlight:tasks-changed', refresh)
      window.removeEventListener('loadlight:availability-changed', refresh)
    }
  }, [refresh])

  const plan = view?.plan
  return (
    <AppLayout>
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="page-header flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link href="/tasks" className="text-sm font-bold text-sky-800">← Tasks</Link>
            <h1 className="text-2xl font-black">Week planner</h1>
            <p className="text-sm text-slate-700">Plan the next seven days around your appointments and deadlines.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="vista-btn-secondary px-3 py-2 text-sm" onClick={() => void refresh()}>Refresh plan</button>
            {view && view.plan.changes.length > 0 &&
              <button type="button" className="glow-button px-3 py-2 text-sm font-bold"
                onClick={() => { setMessage(''); setReview({ tasks: view.tasks, changes: view.plan.changes }) }}>
                Review week plan
              </button>}
          </div>
        </header>
        {message && <p role="status" className="text-sm font-bold">{message}</p>}
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        {!plan && !error && <p role="status">Loading your week…</p>}
        {plan && (
          <>
            {plan.unscheduled.length > 0 && (
              <section className="glass-panel rounded-2xl p-4">
                <h2 className="font-bold">Outside the plan</h2>
                <ul className="mt-2 space-y-1 text-sm">
                  {plan.unscheduled.map(task => <li key={task.id} className="aero-task rounded-lg p-2"><strong><TaskText text={task.name} /></strong> · {task.reason}</li>)}
                </ul>
              </section>
            )}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {plan.days.map(day => (
                <section key={day.date} className="glass-panel min-w-0 rounded-2xl p-4">
                  <h2 className="font-bold">{dayLabel.format(new Date(day.date))}</h2>
                  <p className="text-xs text-slate-700">{day.minutes} min · {day.effort} effort points</p>
                  {!day.blocks.length && <p className="mt-3 text-sm text-slate-600">No tasks planned</p>}
                  <ul className="mt-2 space-y-2">
                    {day.blocks.map(block => (
                      <li key={`${block.id}-${block.start}`} className="aero-task break-words rounded-xl px-3 py-2 text-sm">
                        <div>{block.start.slice(11)}–{block.end.slice(11)} · {block.fixed ? 'Scheduled' : 'Suggested'}</div>
                        <div className="font-bold"><TaskText text={block.name} /></div>
                        {block.conflict && <div className="text-red-800">Schedule conflict</div>}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}
        {review && (
          <ScheduleReview title="Review week plan" {...review} onClose={() => setReview(null)}
            onApply={async () => {
              const fresh = await getTasks()
              if (!sameTaskSchedule(review.changes, planWeek(fresh).changes)) {
                throw new Error('The plan changed. Close this review and refresh the plan.')
              }
              await applyTaskSchedule(review.changes, review.tasks)
              setMessage('Week plan saved.')
            }} />
        )}
      </div>
    </AppLayout>
  )
}
