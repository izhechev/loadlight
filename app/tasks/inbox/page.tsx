"use client"

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { TaskText } from "@/components/task-text"
import { AppLayout } from '@/components/app-layout'
import { TaskClarificationDialog } from '@/components/task-clarification-dialog'
import { extractTaskDrafts, needsTaskDetails, taskPreview, type TaskPreview } from '@/lib/ai/taskExtraction'
import { addTask, getTasks, updateTask, type Task } from '@/lib/data/tasks'
import { useCategoryStore } from '@/lib/store/categoryStore'
import { localDateStr } from '@/lib/utils/scheduling'
import { toInputDt } from '@/lib/utils/taskUtils'

const inputStyle = 'input-skeu block w-full min-w-0 rounded-lg px-3 py-2 text-sm'

function InboxEditor({ task, onClose, onSave }: { task: Task; onClose: () => void; onSave: () => void }) {
  const categories = useCategoryStore(state => state.categories)
  const [name, setName] = useState(task.name)
  const [start, setStart] = useState('')
  const [deadline, setDeadline] = useState('')
  const [minutes, setMinutes] = useState('')
  const [details, setDetails] = useState<TaskPreview | null>(null)
  const [source, setSource] = useState<'gemini' | 'groq' | 'rules' | null>(null)
  const [answer, setAnswer] = useState('')
  const [clarifying, setClarifying] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function clarify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !answer.trim()) return
    setBusy(true)
    setError('')
    const today = localDateStr()
    const categoryNames = categories.map(category => category.name)
    try {
      let result: { tasks?: TaskPreview[]; unclearTasks?: string[]; blocked?: boolean; source?: 'gemini' | 'groq' }
      try {
        const response = await fetch('/api/ai/extract', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: answer.trim(), clarifying: name, today, categories: categoryNames }),
        })
        if (!response.ok) throw new Error()
        result = await response.json()
      } catch {
        result = { tasks: extractTaskDrafts(answer.trim(), today, categoryNames).map(taskPreview) }
      }
      const draft = result.tasks?.[0]
      if (result.blocked || result.tasks?.length !== 1 || !draft || needsTaskDetails(draft.name) ||
          result.unclearTasks?.includes(draft.name)) {
        setError('Describe one action and what it applies to.')
        return
      }
      setDetails(draft)
      setSource(result.source ?? 'rules')
      setName(draft.name)
      if (draft.deadline) setDeadline(toInputDt(draft.deadline))
      if (draft.start_date) setStart(toInputDt(draft.start_date))
      if (draft.estimated_minutes) setMinutes(String(draft.estimated_minutes))
      setClarifying(false)
    } finally {
      setBusy(false)
    }
  }

  function openClarification() {
    setAnswer('')
    setError('')
    setClarifying(true)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !name.trim()) return
    if (needsTaskDetails(name)) {
      openClarification()
      return
    }
    const due = deadline.endsWith('T00:00') ? deadline.slice(0, 10) : deadline
    if (start && due && start.slice(0, due.length) > due) {
      setError('Choose a start before the deadline.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await updateTask(task.id, {
        inbox: false, name: name.trim(), startDate: start || null,
        deadline: due || null,
        estimatedMinutes: minutes ? Number(minutes) : null,
        ...(details && { category: details.category, lifeDomain: details.life_domain, demandType: details.demand_type,
          difficulty: details.difficulty, priority: details.priority, notes: details.notes }),
      })
      onSave()
    } catch {
      setError('Could not move this item to Tasks. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <form onSubmit={save} className="space-y-3">
        <label className="block text-sm font-bold">Task name
          <input className={inputStyle} value={name} onChange={event => { setName(event.target.value); setDetails(null); setSource(null) }}
            required maxLength={512} disabled={busy} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-bold">Start (optional)
            <input className={inputStyle} type="datetime-local" value={start}
              onChange={event => setStart(event.target.value)} disabled={busy} />
          </label>
          <label className="block text-sm font-bold">Deadline (optional)
            <input className={inputStyle} type="datetime-local" value={deadline}
              onChange={event => setDeadline(event.target.value)} disabled={busy} />
          </label>
          <label className="block text-sm font-bold">Estimated minutes (optional)
            <input className={inputStyle} type="number" min={1} max={10080} value={minutes}
              onChange={event => setMinutes(event.target.value)} disabled={busy} />
          </label>
        </div>
        {source && <p role="status" className="text-sm text-slate-700">
          {source === 'rules' ? 'Clarified using local rules.' : `Clarified with ${source === 'gemini' ? 'Gemini' : 'Groq'}.`}
        </p>}
        {error && !clarifying && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className="glow-button px-3 py-2 text-sm font-bold">Move to Tasks</button>
          <button type="button" disabled={busy} className="vista-btn-secondary px-3 py-2 text-sm" onClick={openClarification}>Ask AI to clarify</button>
          <button type="button" disabled={busy} className="vista-btn-secondary px-3 py-2 text-sm" onClick={onClose}>Keep in inbox</button>
        </div>
      </form>
      {clarifying && (
        <TaskClarificationDialog question={`What do you need to do for “${name}”?`} busy={busy}
          onSkip={() => { setClarifying(false); setError('') }}>
          <form onSubmit={clarify}>
            <label className="block text-sm font-bold">What you mean
              <input className={inputStyle} value={answer} onChange={event => setAnswer(event.target.value)}
                maxLength={1000} required disabled={busy} />
            </label>
            {error && <p role="alert" className="my-2 text-sm text-red-800">{error}</p>}
            <button type="submit" disabled={busy} className="glow-button mt-3 px-3 py-2 text-sm font-bold">
              {busy ? 'Checking…' : 'Update draft'}
            </button>
          </form>
        </TaskClarificationDialog>
      )}
    </>
  )
}

export default function InboxPage() {
  const [items, setItems] = useState<Task[] | null>(null)
  const [capture, setCapture] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const reload = useCallback(async () => {
    try {
      const items = await getTasks(false, true)
      setItems(items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')))
      setLoadError(false)
    } catch {
      setLoadError(true)
    }
  }, [])
  useEffect(() => {
    void reload()
    window.addEventListener('loadlight:tasks-changed', reload)
    return () => window.removeEventListener('loadlight:tasks-changed', reload)
  }, [reload])

  async function saveCapture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!capture.trim() || saving) return
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const categories = useCategoryStore.getState().categories
      const category = categories.find(category => category.id === 'personal')?.name ?? categories[0]?.name ?? 'Personal'
      await addTask({
        inbox: true, name: capture.trim(), category, lifeDomain: 'personal', demandType: 'routine',
        difficulty: 2, priority: 3, notes: '', status: 'active', recurring: 'none',
      })
      setCapture('')
      setMessage('Saved to inbox.')
    } catch {
      setError('Could not save this item. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="page-header">
          <Link href="/tasks" className="text-sm font-bold text-sky-800">← Tasks</Link>
          <h1 className="text-2xl font-black">Inbox</h1>
          <p className="text-sm text-slate-700">Save a thought now and decide what to do with it later.</p>
        </header>
        <form onSubmit={saveCapture} className="glass-panel rounded-2xl p-4">
          <label htmlFor="quick-capture" className="block text-sm font-bold">Quick capture</label>
          <div className="mt-2 flex flex-wrap gap-2">
            <input id="quick-capture" className={`${inputStyle} flex-1`} required maxLength={512}
              value={capture} onChange={event => setCapture(event.target.value)} disabled={saving} />
            <button type="submit" disabled={saving} className="glow-button px-3 py-2 text-sm font-bold">
              {saving ? 'Saving…' : 'Save to inbox'}
            </button>
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
          {message && <p role="status" className="mt-2 text-sm">{message}</p>}
        </form>
        {loadError && <p role="alert" className="text-sm text-red-800">Could not load your inbox. <button type="button"
          className="font-bold underline" onClick={() => void reload()}>Try again</button></p>}
        {!items && !loadError && <p role="status">Loading your inbox…</p>}
        {items?.length === 0 && !loadError && <p className="text-sm text-slate-700">Your inbox is empty.</p>}
        <ul className="space-y-3">
          {items?.map(task => (
            <li key={task.id} className="aero-task glass-panel break-words rounded-2xl p-4">
              {editing === task.id
                ? <InboxEditor task={task} onClose={() => setEditing(null)}
                  onSave={() => { setEditing(null); setMessage('Moved to Tasks.') }} />
                : <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong><TaskText text={task.name} /></strong>
                  <button type="button" className="vista-btn-secondary px-3 py-2 text-sm"
                    onClick={() => { setEditing(task.id); setMessage('') }}>Clarify and plan</button>
                </div>}
            </li>
          ))}
        </ul>
      </div>
    </AppLayout>
  )
}
