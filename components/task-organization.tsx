'use client'
import { useState } from 'react'
import {
  choices,
  hierarchy,
  unique,
  type Details,
  type Entry,
  type Item,
  type Kind,
  type Selection,
} from '@/lib/data/organization'
import { addTask, manageOrganization, type Catalog } from '@/lib/data/tasks'

const input =
  'input-skeu block w-full min-w-0 mt-1 rounded-lg px-2 py-2 text-base text-slate-800'
const button =
  'vista-btn-secondary rounded-lg px-3 py-2 text-sm font-bold disabled:opacity-50'
function Pick({
  title,
  empty,
  values,
  value,
  change,
}: {
  title: string
  empty: string
  values: string[]
  value?: string
  change: (v: string) => void
}) {
  return (
    <label className="min-w-0 block">
      {title}
      <select
        className={input}
        value={value ?? ''}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">{empty}</option>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  )
}

export function TaskFields({
  tasks,
  entries,
  value = {},
  id,
  onChange,
}: {
  tasks: Item[]
  entries: Entry[]
  value?: Details
  id?: string
  onChange: (d: Details) => void
}) {
  const options = choices(tasks, entries, value.project)
  const tree = hierarchy(tasks)
  const [label, setLabel] = useState('')
  const selected = value.labels ?? []
  const current =
    value.parent_task_id ??
    tasks.find((t) => t.todoistId && t.todoistId === value.parent_id)?.id
  const candidates = tasks.filter(
    (t) => tree.allowed(id, t.id) && t.status !== 'archived',
  )
  function assign(kind: 'project' | 'section', name: string) {
    const d = { ...value }
    if (kind === 'project') {
      delete d.project_id
      delete d.section
      delete d.section_id
    } else delete d.section_id
    if (name) d[kind] = name
    else delete d[kind]
    onChange(d)
  }
  function addLabel() {
    if (label.trim())
      onChange({ ...value, labels: unique([...selected, label.trim()]) })
    setLabel('')
  }
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-sky-200 bg-sky-50/80 p-3 text-xs font-bold text-slate-700">
      <legend className="px-1 text-sky-900">Organization</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['project', 'section'] as const).map((kind) => (
          <div key={kind} className="min-w-0">
            <Pick
              title={kind === 'project' ? 'Project' : 'Section'}
              empty={'No ' + kind}
              value={value[kind]}
              values={unique([...options[kind], value[kind]])}
              change={(v) => assign(kind, v)}
            />
            <input
              className={input}
              maxLength={100}
              placeholder={'Type a new ' + kind}
              aria-label={'New ' + kind}
              value={value[kind] ?? ''}
              onChange={(e) => assign(kind, e.target.value)}
            />
          </div>
        ))}
      </div>
      <div>Labels</div>
      <div className="flex flex-wrap gap-1">
        {unique([...options.label, ...selected]).map((l) => (
          <button
            key={l}
            type="button"
            className={
              'rounded-full border px-3 py-2 break-all ' +
              (selected.includes(l)
                ? 'bg-sky-800 text-white'
                : 'bg-white text-sky-900')
            }
            aria-pressed={selected.includes(l)}
            onClick={() =>
              onChange({
                ...value,
                labels: selected.includes(l)
                  ? selected.filter((x) => x !== l)
                  : [...selected, l],
              })
            }
          >
            {selected.includes(l) ? '✓ ' : ''}
            {l}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-2">
        <input
          maxLength={100}
          className={input}
          aria-label="New label"
          placeholder="New label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addLabel()
            }
          }}
        />
        <button
          type="button"
          className={button}
          disabled={!label.trim()}
          onClick={addLabel}
        >
          Add
        </button>
      </div>
      <label className="block">
        Parent task
        <select
          className={input}
          value={current ?? (value.parent_id ? 'pending' : '')}
          onChange={(e) => {
            const d = { ...value }
            delete d.parent_id
            delete d.parent_task_id
            if (e.target.value) d.parent_task_id = e.target.value
            onChange(d)
          }}
        >
          <option value="">No parent</option>
          {(current || value.parent_id) &&
            !candidates.some((t) => t.id === current) && (
              <option value={current ?? 'pending'} disabled>
                Parent unavailable
              </option>
            )}
          {candidates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.details?.project ? ' · ' + t.details.project : ''}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  )
}

export function Organizer({
  tasks,
  catalog,
  filter,
  setFilter,
}: {
  tasks: Item[]
  catalog: Catalog
  filter: Selection
  setFilter: (s: Selection) => void
}) {
  const [kind, setKind] = useState<Kind>('project')
  const [original, setOriginal] = useState('')
  const [name, setName] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const options = choices(tasks, catalog.entries, filter.project)
  const groups = hierarchy(tasks).children
  function reset() {
    setName('')
    setOriginal('')
    setNotice('')
  }
  async function save(remove = false) {
    const next = remove ? '' : name.trim()
    if (!remove && options[kind].includes(next)) {
      setNotice('That name is already in use.')
      return
    }
    if (
      remove &&
      !window.confirm(
        'Remove “' +
          original +
          '” from all tasks? Tasks will be kept.' +
          (kind === 'project' ? ' Its sections will also be cleared.' : ''),
      )
    )
      return
    setBusy(true)
    try {
      await manageOrganization(
        catalog,
        {
          kind,
          name: original,
          ...(kind === 'section' ? { project: filter.project } : {}),
        },
        next,
      )
      setFilter(kind === 'project' ? {} : { project: filter.project })
      reset()
      setNotice(remove ? 'Removed. Tasks were kept.' : 'Saved.')
    } catch {
      setNotice('Could not save. Refresh the page and try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2 text-xs font-bold text-slate-700">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <Pick
          title="Project"
          empty="All projects"
          values={options.project}
          value={filter.project}
          change={(project) => {
            setFilter({
              ...filter,
              project: project || undefined,
              section: undefined,
            })
            reset()
          }}
        />
        <Pick
          title="Section"
          empty={filter.project ? 'All sections' : 'Any section'}
          values={filter.project ? options.section : unique([
            ...tasks.map(t => t.details?.section),
            ...catalog.entries.filter(e => e.kind === 'section').map(e => e.name),
          ])}
          value={filter.section}
          change={(section) => setFilter({ ...filter, section })}
        />
        <Pick
          title="Label"
          empty="All labels"
          values={options.label}
          value={filter.label}
          change={(label) => setFilter({ ...filter, label })}
        />
        <label className="min-w-0">
          Subtasks
          <select
            className={input}
            value={filter.parent ?? ''}
            onChange={(e) => setFilter({ ...filter, parent: e.target.value })}
          >
            <option value="">All tasks</option>
            {tasks
              .filter((t) => groups.has(t.id))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      {Object.values(filter).some(Boolean) && (
        <button
          className="underline py-2"
          onClick={() => {
            setFilter({})
            reset()
          }}
        >
          Clear organization filters
        </button>
      )}
      <details className="rounded-lg border border-sky-200 bg-white/70 px-3">
        <summary className="cursor-pointer py-3 text-sky-900">
          Manage projects, sections and labels
        </summary>
        <fieldset disabled={busy} className="space-y-3 pb-3">
          <div className="flex flex-wrap gap-2">
            {(['project', 'section', 'label'] as const).map((k) => (
              <button
                type="button"
                key={k}
                className={button + ' capitalize'}
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k)
                  reset()
                }}
              >
                {kind === k ? '✓ ' : ''}
                {k}s
              </button>
            ))}
          </div>
          {kind === 'section' && (
            <p>
              {filter.project
                ? 'Sections in ' + filter.project
                : 'Managing sections without a project. Select a project above to manage its sections.'}
            </p>
          )}
          <Pick
            title={'Manage ' + kind}
            empty={'Create ' + kind}
            values={options[kind]}
            value={original}
            change={(v) => {
              setOriginal(v)
              setName(v)
              setNotice('')
            }}
          />
          <label className="block capitalize">
            {kind} name
            <input
              className={input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
            />
          </label>
          <div className="flex gap-2">
            <button
              className={button}
              disabled={!name.trim() || name.trim() === original}
              onClick={() => save()}
            >
              {original ? 'Rename' : 'Create'}
            </button>
            {original && (
              <button className={button} onClick={() => save(true)}>
                Remove
              </button>
            )}
          </div>
          <p role="status">{notice}</p>
        </fieldset>
      </details>
    </div>
  )
}

export function TaskLinks({
  task,
  parent,
  childrenList,
  open,
  toggle,
}: {
  task: Item & { category: string }
  parent?: Item
  childrenList: Item[]
  open: (id: string) => void
  toggle: (id: string) => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { project, section, labels } = task.details ?? {}
  async function add() {
    setBusy(true)
    try {
      await addTask({
        name: name.trim(),
        category: task.category,
        lifeDomain: 'personal',
        demandType: 'routine',
        difficulty: 2,
        priority: 3,
        notes: '',
        status: 'active',
        recurring: 'none',
        details: { project, section, parent_task_id: task.id },
      })
      setName('')
      setError('')
    } catch {
      setError('Could not add subtask. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="text-xs text-sky-900 break-words">
      <div className="flex flex-wrap gap-1 mt-1">
        {(project || section) && (
          <span className="bg-white/80 rounded px-2 py-1 font-bold">
            {[project, section].filter(Boolean).join(' › ')}
          </span>
        )}
        {labels?.map((l) => (
          <span
            key={l}
            className="rounded-full bg-teal-100 text-teal-900 px-2 py-1"
          >
            #{l}
          </span>
        ))}
      </div>
      {parent && (
        <button
          className="underline py-1 text-left"
          onClick={() => open(parent.id)}
        >
          ↳ {parent.name}
        </button>
      )}
      <details>
        <summary className="cursor-pointer py-2 font-bold">
          {childrenList.length
            ? 'Subtasks · ' +
              childrenList.filter((t) => t.done).length +
              '/' +
              childrenList.length
            : '+ Add subtask'}
        </summary>
        {childrenList.map((c) => (
          <div key={c.id} className="flex gap-2 items-center py-1">
            <input
              className="w-5 h-5 shrink-0"
              type="checkbox"
              checked={!!c.done}
              aria-label={'Toggle subtask ' + c.name}
              onChange={() => toggle(c.id)}
            />
            <button
              className={'text-left py-2 ' + (c.done ? 'line-through' : '')}
              onClick={() => open(c.id)}
            >
              {c.name}
            </button>
          </div>
        ))}
        <div className="flex gap-1 items-end">
          <input
            className={input}
            aria-label={'New subtask for ' + task.name}
            placeholder="New subtask"
            maxLength={500}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className={button}
            disabled={busy || !name.trim()}
            onClick={add}
          >
            Add
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </details>
    </div>
  )
}
