/**
 * Data access layer — branches on IS_DEMO.
 * When Supabase is not configured, all operations use localStorage.
 * When Supabase is configured, all operations hit the database.
 */

import { changeDetails, changeCatalog, type Details, type Entry } from './organization'
import { createClient } from '@/lib/supabase/client'
import type { OverwhelmedState } from '@/lib/store/overwhelmedStore'
import { ensureRecurringDeadline } from '@/lib/utils/recurrence'

export const IS_DEMO = !process.env.NEXT_PUBLIC_SUPABASE_URL

/** Guest mode: user chose "try without an account" — everything stays on this device. */
export function isGuestMode(): boolean {
  if (typeof document === 'undefined') return false
  return document.cookie.split('; ').some(c => c === 'll-guest=1')
}

export function enableGuestMode(): void {
  if (typeof document !== 'undefined') {
    document.cookie = 'll-guest=1; path=/; max-age=31536000; samesite=lax'
  }
}

export function disableGuestMode(): void {
  if (typeof document !== 'undefined') {
    document.cookie = 'll-guest=; path=/; max-age=0; samesite=lax'
  }
}

/** Data stays in localStorage when Supabase is absent (demo) or the user is a guest. */
export function isLocalMode(): boolean {
  return IS_DEMO || isGuestMode()
}

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface TaskStep {
  name: string
  done: boolean
}

export interface Task {
  todoistId?: string
  details?: Details
  connectorTask?: boolean
  steps?: TaskStep[]
  id: string
  userId?: string
  name: string
  category: string
  lifeDomain: string
  demandType: string
  difficulty: number
  priority: number
  deadline?: string | null
  startDate?: string | null
  estimatedMinutes?: number | null
  reminderMinutes?: number | null
  actualMinutes?: number | null
  inbox?: boolean
  notes: string
  status: 'active' | 'completed' | 'archived'
  recurring: string
  recurringHours?: number | null
  recurringDays?: number | null
  snoozedUntil?: number | null
  createdAt?: string
  completedAt?: string | null
  done?: boolean // client-side alias for status === 'completed'
}

export interface Profile {
  id: string
  balanceMode: 'beast' | 'average' | 'chill'
  modeLockUntil?: string | null
  onboardingComplete: boolean
  createdAt?: string
}

export interface StateSnapshotInsert {
  userId: string
  compositeScore: number
  taskAccumulation: number
  demandConcentration: number
  completionVelocity: number
  temporalPressure: number
  selfReport: number
  state: string
}

export interface OverwhelmEventInsert {
  userId: string
  trigger: 'composite' | 'button'
  previousState: string
  newState: string
}

export interface AiLogInsert {
  userId: string
  callType: 'extraction' | 'advisory' | 'past-deadline'
  model: string
  tokensIn: number
  tokensOut: number
  latencyMs: number
}

// ─────────────────────────────────────────────
// localStorage helpers
// ─────────────────────────────────────────────

function lsGetTasks(): Task[] {
  if (typeof window === 'undefined') return []
  const rows = JSON.parse(localStorage.getItem('loadlight-tasks') ?? '[]')
  return rows.map(({ demand_type, life_domain, estimated_minutes, start_date, recurring_days,
    recurring_hours, ...task }: Task & Record<string, unknown>) => ({
    ...task,
    demandType: task.demandType ?? demand_type ?? 'routine',
    lifeDomain: task.lifeDomain ?? life_domain ?? 'personal',
    estimatedMinutes: 'estimatedMinutes' in task ? task.estimatedMinutes : estimated_minutes ?? null,
    startDate: 'startDate' in task ? task.startDate : start_date ?? null,
    recurringDays: 'recurringDays' in task ? task.recurringDays : recurring_days ?? null,
    recurringHours: 'recurringHours' in task ? task.recurringHours : recurring_hours ?? null,
    status: task.status ?? (task.done ? 'completed' : 'active'),
    done: Boolean(task.done || task.status === 'completed' || task.status === 'archived' && task.completedAt),
  }))
}

function lsSetTasks(tasks: Task[]): void {
  if (typeof window === 'undefined') return
  localStorage.setItem('loadlight-tasks', JSON.stringify(tasks))
}

function lsGetProfile(): Profile | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem('loadlight-user')
    if (!raw) return null
    const u = JSON.parse(raw)
    return {
      id: 'demo',
      balanceMode: u.balanceMode ?? 'average',
      modeLockUntil: u.chillLockUntil ? new Date(u.chillLockUntil).toISOString() : null,
      onboardingComplete: u.onboardingComplete ?? false,
    }
  } catch { return null }
}

function lsSetProfile(updates: Partial<Profile>): void {
  if (typeof window === 'undefined') return
  try {
    const raw = JSON.parse(localStorage.getItem('loadlight-user') ?? '{}')
    if (updates.balanceMode !== undefined) raw.balanceMode = updates.balanceMode
    if (updates.modeLockUntil !== undefined) {
      raw.chillLockUntil = updates.modeLockUntil ? new Date(updates.modeLockUntil).getTime() : null
    }
    if (updates.onboardingComplete !== undefined) raw.onboardingComplete = updates.onboardingComplete
    localStorage.setItem('loadlight-user', JSON.stringify(raw))
  } catch {}
}

// ─────────────────────────────────────────────
// Task CRUD
// ─────────────────────────────────────────────

/** True when the error is Postgres/PostgREST rejecting recurrence fields an un-migrated schema lacks. */
function isRecurrenceSchemaMismatch(error: { message?: string } | null): boolean {
  return /recurring_days|recurring_check/i.test(error?.message ?? '')
}

/** Strip recurrence features the old schema can't store — the task still saves. */
function downgradeRowForOldSchema(row: Record<string, unknown>): void {
  delete row.recurring_days
  if (row.recurring === 'monthly' || row.recurring === 'yearly') row.recurring = 'none'
  // Make the degradation visible: pages show a "database needs migration" banner
  try { localStorage.setItem('loadlight-migration-needed', '1') } catch { /* ignore */ }
}

/** A cadence-bearing row saved intact — the migration has run, clear the banner. */
function clearMigrationFlagIfIntact(row: Record<string, unknown>): void {
  if ('recurring_days' in row) {
    try { localStorage.removeItem('loadlight-migration-needed') } catch { /* ignore */ }
  }
}

/** Notify listeners (global balance check) that the task list changed. */
function notifyTasksChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('loadlight:tasks-changed'))
  }
}

/** Give a recurring task a concrete deadline (today, date-only) if it has none. */
function withBackfilledDeadline<T extends Pick<Task, 'connectorTask' | 'deadline' | 'startDate' | 'recurring' | 'recurringDays' | 'status'>>(task: T): T {
  if (task.status === 'active' && !task.connectorTask) {
    const filled = ensureRecurringDeadline(task.deadline, task, Date.now(), task.startDate)
    if (filled !== (task.deadline ?? null)) return { ...task, deadline: filled }
  }
  return task
}

export async function getTasks(includeArchived = false, inbox = false): Promise<Task[]> {
  if (isLocalMode()) {
    const tasks = lsGetTasks()
    const repaired = tasks.map(withBackfilledDeadline)
    // Persist any backfilled deadlines so they stay stable across loads
    if (repaired.some((t, i) => t !== tasks[i])) lsSetTasks(repaired)
    return repaired.filter(task => Boolean(task.inbox) === inbox && (includeArchived || task.status !== 'archived'))
  }

  const supabase = createClient()
  const list = (filterInbox: boolean) => {
    let query = supabase.from('tasks').select('*')
    if (filterInbox) query = query.eq('inbox', inbox)
    if (!includeArchived) query = query.neq('status', 'archived')
    return query.order('created_at', { ascending: false })
  }
  let { data, error } = await list(true)
  if (error?.code === '42703' && /\binbox\b/i.test(error.message)) {
    if (inbox) throw new Error('The inbox needs the latest database migration.')
    ;({ data, error } = await list(false))
  }

  if (error) throw error

  const tasks = (data ?? []).map(dbRowToTask)
  const repaired = tasks.map(withBackfilledDeadline)
  // Persist backfilled deadlines fire-and-forget; reads shouldn't block on writes
  repaired.forEach((t, i) => {
    if (t !== tasks[i]) {
      supabase.from('tasks').update({ deadline: toUtcTs(t.deadline, true) }).eq('id', t.id).then(() => {})
    }
  })
  return repaired.filter(task => Boolean(task.inbox) === inbox)
}

/** Ensure the profiles row exists for the given user — required before any task insert (FK). */
async function ensureProfile(supabase: ReturnType<typeof createClient>, userId: string): Promise<void> {
  await supabase
    .from('profiles')
    .upsert(
      { id: userId, balance_mode: 'average', onboarding_complete: false },
      { onConflict: 'id', ignoreDuplicates: true },
    )
  // Ignore errors — profile may already exist, FK will succeed either way
}

export async function addTask(rawTask: Omit<Task, 'id' | 'createdAt'>): Promise<Task> {
  const task = withBackfilledDeadline(rawTask)
  if (isLocalMode()) {
    const newTask: Task = {
      ...task,
      id: Math.random().toString(36).slice(2),
      createdAt: new Date().toISOString(),
    }
    lsSetTasks([...lsGetTasks(), newTask])
    notifyTasksChanged()
    return newTask
  }

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  await ensureProfile(supabase, user.id)

  const row = taskToDbRow({ ...task, userId: user.id })
  let { data, error } = await supabase.from('tasks').insert(row).select().single()
  if (error && isRecurrenceSchemaMismatch(error)) {
    // Database not migrated yet — save without the new cadence rather than losing the task
    downgradeRowForOldSchema(row)
    ;({ data, error } = await supabase.from('tasks').insert(row).select().single())
  }

  if (error) throw error
  clearMigrationFlagIfIntact(row)
  notifyTasksChanged()
  return dbRowToTask(data)
}

export async function addTasks(rawTasks: Omit<Task, 'id' | 'createdAt'>[]): Promise<Task[]> {
  const tasks = rawTasks.map(withBackfilledDeadline)
  if (isLocalMode()) {
    const newTasks = tasks.map(t => ({
      ...t,
      id: Math.random().toString(36).slice(2),
      createdAt: new Date().toISOString(),
    }))
    lsSetTasks([...lsGetTasks(), ...newTasks])
    notifyTasksChanged()
    return newTasks
  }

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  await ensureProfile(supabase, user.id)

  const rows = tasks.map(t => taskToDbRow({ ...t, userId: user.id }))
  // Bulk inserts share one column list, so unassigned tasks need an explicit empty object.
  if (rows.some(row => row.import_details !== undefined)) {
    for (const row of rows) row.import_details ??= {}
  }
  let { data, error } = await supabase.from('tasks').insert(rows).select()
  if (error && isRecurrenceSchemaMismatch(error)) {
    // Database not migrated yet — save without the new cadence rather than losing the tasks
    rows.forEach(downgradeRowForOldSchema)
    ;({ data, error } = await supabase.from('tasks').insert(rows).select())
  }
  if (error) throw error
  rows.forEach(clearMigrationFlagIfIntact)
  notifyTasksChanged()
  return (data ?? []).map(dbRowToTask)
}

export async function updateTask(id: string, updates: Partial<Task>): Promise<void> {
  if (isLocalMode()) {
    const tasks = lsGetTasks()
    if (!tasks.some(t => t.id === id)) throw new Error('Task no longer exists.')
    const patch = { ...updates }
    if (patch.status === 'active' || patch.status === 'completed') patch.done = patch.status === 'completed'
    else if (patch.status === undefined && patch.done !== undefined) patch.status = patch.done ? 'completed' : 'active'
    lsSetTasks(tasks.map(t => t.id === id ? { ...t, ...patch } : t))
    notifyTasksChanged()
    return
  }

  const supabase = createClient()
  const row = taskToDbRow(updates)
  if (updates.recurringDays === null) row.recurring_days = null
  let { error } = await supabase.from('tasks').update(row).eq('id', id).select('id').single()
  if (error && isRecurrenceSchemaMismatch(error)) {
    downgradeRowForOldSchema(row)
    ;({ error } = await supabase.from('tasks').update(row).eq('id', id).select('id').single())
  }

  if (error) throw error
  clearMigrationFlagIfIntact(row)
  notifyTasksChanged()
}

export type TaskScheduleChange = {
  id: string
  field: 'startDate' | 'deadline' | 'startAndDeadline'
  to: string
}

export function sameTaskSchedule(a: readonly TaskScheduleChange[], b: readonly TaskScheduleChange[]) {
  const byId = new Map(b.map(change => [change.id, change]))
  return a.length === b.length && a.every(({ id, field, to }) => {
    const change = byId.get(id)
    return change?.field === field && change.to === to
  })
}

export async function applyTaskSchedule(changes: TaskScheduleChange[], snapshot: readonly Task[]) {
  if (!changes.length || new Set(changes.map(change => change.id)).size !== changes.length) {
    throw new Error('The plan contains duplicate or empty changes.')
  }
  const expected = new Map(snapshot.map(task => [task.id, task]))
  const stale = () => new Error('The task list changed. Refresh the plan and review it again.')
  if (isLocalMode()) {
    const tasks = lsGetTasks()
    const current = new Map(tasks.map(task => [task.id, task]))
    const normalize = (value?: string | null) => value?.replace(' ', 'T').slice(0, 16) ?? null
    for (const { id } of changes) {
      const before = expected.get(id)
      const task = current.get(id)
      if (!task || !before || task.done || task.status !== 'active' || task.inbox ||
          (task.snoozedUntil ?? 0) > Date.now() || normalize(task.startDate) !== normalize(before.startDate) ||
          normalize(task.deadline) !== normalize(before.deadline) || task.estimatedMinutes !== before.estimatedMinutes) throw stale()
    }
    const proposed = new Map(changes.map(change => [change.id, change]))
    lsSetTasks(tasks.map(task => {
      const change = proposed.get(task.id)
      if (!change) return task
      if (change.field === 'startAndDeadline') return { ...task, startDate: change.to, deadline: change.to }
      return { ...task, [change.field]: change.to }
    }))
  } else {
    const rows = changes.map(change => {
      const before = expected.get(change.id)
      if (!before) throw stale()
      return {
        task_id: change.id,
        field: { startDate: 'start_date', deadline: 'deadline', startAndDeadline: 'start_and_deadline' }[change.field],
        new_time: toUtcTs(change.to),
        old_start: toUtcTs(before.startDate ?? null),
        old_deadline: toUtcTs(before.deadline ?? null, true),
        old_minutes: before.estimatedMinutes ?? null,
      }
    })
    const { error } = await createClient().rpc('apply_task_schedule', { changes: rows })
    if (error?.code === 'PGRST202') throw new Error('Saving a plan needs the latest database migration.')
    if (error?.code === 'P0001') throw stale()
    if (error) throw new Error('Could not save the plan. Try again.')
  }
  notifyTasksChanged()
}

export async function completeRecurringTask(id: string, nextDeadline: string, preserveDetails = false, byStart = false): Promise<void> {
  if (isLocalMode()) {
    const tasks = lsGetTasks()
    const task = tasks.find(t => t.id === id && t.status === 'active')
    if (!task) return
    const completedAt = new Date().toISOString()
    const updated = tasks.map(t => t.id === id ? { ...t, done: true, status: 'completed' as const, completedAt } : t)
    const exists = tasks.some(t => t.id !== id && t.status !== 'archived' && t.name === task.name &&
      t.category === task.category && t.recurring === task.recurring && t.deadline === nextDeadline)
    if (!exists) updated.push({
      ...task, id: crypto.randomUUID(), deadline: nextDeadline, startDate: null, snoozedUntil: null, actualMinutes: null,
      createdAt: completedAt, completedAt: null, steps: task.steps?.map(step => ({ ...step, done: false })),
    })
    lsSetTasks(updated)
  } else {
    const { error } = preserveDetails ? await createClient().rpc('ll_repeat', {
      task_id: id, next_date: toUtcTs(nextDeadline, !byStart),
    }) : await createClient().rpc('complete_recurring_task', {
      task_id: id, next_deadline: toUtcTs(nextDeadline, true),
    })
    if (error) throw new Error('Could not complete this repeat. Check the connection and recurring-task database update.')
  }
  notifyTasksChanged()
}

export async function saveTaskSteps(id: string, previous: TaskStep[], steps: TaskStep[]): Promise<void> {
  const conflict = 'This task changed. Reopen its steps and try again.'
  if (isLocalMode()) {
    const tasks = lsGetTasks()
    const task = tasks.find(t => t.id === id && t.status === 'active')
    if (!task || JSON.stringify(task.steps ?? []) !== JSON.stringify(previous)) throw new Error(conflict)
    lsSetTasks(tasks.map(t => t.id === id ? { ...t, steps } : t))
  } else {
    const { data, error } = await createClient().from('tasks').update({ steps })
      .eq('id', id).eq('status', 'active').eq('steps', JSON.stringify(previous)).select('id').maybeSingle()
    if (error) throw new Error(/steps.*column|column.*steps/i.test(error.message)
      ? 'Saving steps needs the task steps database update.' : 'Could not save the steps. Try again.')
    if (!data) throw new Error(conflict)
  }
  notifyTasksChanged()
}

// ─────────────────────────────────────────────
// Profile
// ─────────────────────────────────────────────

export async function getProfile(): Promise<Profile | null> {
  if (isLocalMode()) return lsGetProfile()

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  if (!data) return null
  return {
    id: data.id,
    balanceMode: data.balance_mode as Profile['balanceMode'],
    modeLockUntil: data.mode_locked_until ?? null,
    onboardingComplete: data.onboarding_complete,
    createdAt: data.created_at,
  }
}

export async function upsertProfile(updates: Partial<Profile>): Promise<void> {
  if (isLocalMode()) {
    lsSetProfile(updates)
    return
  }

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const row: Record<string, unknown> = { id: user.id }
  if (updates.balanceMode !== undefined) row.balance_mode = updates.balanceMode
  if (updates.modeLockUntil !== undefined) row.mode_locked_until = updates.modeLockUntil
  if (updates.onboardingComplete !== undefined) row.onboarding_complete = updates.onboardingComplete

  const { error } = await supabase
    .from('profiles')
    .upsert(row, { onConflict: 'id' })

  if (error) throw error
}

// ─────────────────────────────────────────────
// Analytics (fire-and-forget — never throw)
// ─────────────────────────────────────────────

export async function saveStateSnapshot(snapshot: Omit<StateSnapshotInsert, 'userId'>): Promise<void> {
  if (isLocalMode()) return // not persisted in demo mode

  try {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    await supabase.from('state_snapshots').insert({
      user_id: user.id,
      composite_score:      snapshot.compositeScore,
      task_accumulation:    snapshot.taskAccumulation,
      demand_concentration: snapshot.demandConcentration,
      completion_velocity:  snapshot.completionVelocity,
      temporal_pressure:    snapshot.temporalPressure,
      self_report:          snapshot.selfReport,
      state:                snapshot.state,
    })
  } catch {}
}

export async function logOverwhelmEvent(
  trigger: 'composite' | 'button',
  previousState: OverwhelmedState,
  newState: OverwhelmedState,
): Promise<void> {
  if (isLocalMode()) return

  try {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    await supabase.from('overwhelm_events').insert({
      user_id:        user.id,
      trigger,
      previous_state: previousState,
      new_state:      newState,
    })
  } catch {}
}

export async function logAiCall(log: AiLogInsert): Promise<void> {
  if (isLocalMode()) return

  try {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    await supabase.from('ai_logs').insert({
      user_id:    user.id,
      call_type:  log.callType,
      model:      log.model,
      tokens_in:  log.tokensIn,
      tokens_out: log.tokensOut,
      latency_ms: log.latencyMs,
    })
  } catch {}
}

// ─────────────────────────────────────────────
// Row mappers
// ─────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function dbRowToTask(row: any): Task {
  return {
    todoistId: row.todoist_id ?? undefined,
    details: row.import_details ?? {},
    connectorTask:    row.import_details?.connector === true,
    id:               row.id,
    steps:            row.steps ?? [],
    userId:           row.user_id,
    name:             row.name,
    category:         row.category ?? 'Personal',
    lifeDomain:       row.life_domain ?? 'personal',
    demandType:       row.demand_type ?? 'routine',
    difficulty:       row.difficulty ?? 2,
    priority:         row.priority ?? 3,
    deadline:         fromDbDeadline(row.deadline),
    startDate:        row.start_date ?? null,
    estimatedMinutes: row.estimated_minutes ?? null,
    reminderMinutes: row.reminder_minutes ?? null,
    actualMinutes:    row.actual_minutes ?? null,
    inbox:            row.inbox ?? false,
    notes:            row.notes ?? '',
    status:           row.status ?? 'active',
    recurring:        row.recurring ?? 'none',
    recurringHours:   row.recurring_hours ?? null,
    recurringDays:    row.recurring_days ?? null,
    snoozedUntil:     row.snoozed_until ? new Date(row.snoozed_until).getTime() : null,
    createdAt:        row.created_at,
    completedAt:      row.completed_at ?? null,
    done:             row.status === 'completed',
  }
}

// Ensure datetime strings are stored as explicit UTC so Supabase/Postgres
// doesn't reinterpret them through the database session timezone (which may
// not be UTC). We store "naive" local times as UTC — the convention used
// by formatTime (getUTCHours) in the UI.
function toUtcTs(dt: string | null | undefined, endOfDay = false): string | null | undefined {
  if (dt == null) return dt
  if (/^\d{4}-\d{2}-\d{2}$/.test(dt)) {
    return `${dt}T${endOfDay ? '23:59:59.999' : '00:00:00'}Z`
  }
  if (/(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(dt)) return dt
  return dt + 'Z'
}

// PostgreSQL stores date-only deadlines at the last millisecond of the day.
function fromDbDeadline(deadline: string | null | undefined): string | null {
  if (deadline && /[T ]23:59:59\.9990*(?:Z|\+00(?::?00)?)$/.test(deadline)) return deadline.slice(0, 10)
  return deadline ?? null
}

function taskToDbRow(task: Partial<Task>): Record<string, unknown> {
  const row: Record<string, unknown> = {}
  if (task.details !== undefined) row.import_details = task.details
  if (task.userId           !== undefined) row.user_id           = task.userId
  if (task.name             !== undefined) row.name              = task.name
  if (task.category         !== undefined) row.category          = task.category
  if (task.lifeDomain       !== undefined) row.life_domain       = task.lifeDomain
  if (task.demandType       !== undefined) row.demand_type       = task.demandType
  if (task.difficulty       !== undefined) row.difficulty        = task.difficulty
  if (task.priority         !== undefined) row.priority          = task.priority
  if (task.deadline         !== undefined) row.deadline          = toUtcTs(task.deadline, true)
  if (task.startDate        !== undefined) row.start_date        = toUtcTs(task.startDate)
  if (task.estimatedMinutes !== undefined) row.estimated_minutes = task.estimatedMinutes
  if (task.reminderMinutes !== undefined) row.reminder_minutes = task.reminderMinutes
  if (task.actualMinutes    !== undefined) row.actual_minutes    = task.actualMinutes
  if (task.inbox            !== undefined) row.inbox             = task.inbox
  if (task.notes            !== undefined) row.notes             = task.notes
  if (task.status           !== undefined) row.status            = task.status
  if (task.recurring        !== undefined) row.recurring         = task.recurring
  if (task.recurringHours   !== undefined) row.recurring_hours   = task.recurringHours
  // Only send recurring_days when set — keeps inserts working on databases
  // that haven't run the recurring_days migration yet
  if (task.recurringDays != null)          row.recurring_days    = task.recurringDays
  if (task.completedAt      !== undefined) row.completed_at      = task.completedAt
  if (task.snoozedUntil     !== undefined) {
    row.snoozed_until = task.snoozedUntil ? new Date(task.snoozedUntil).toISOString() : null
  }
  // done is a client-side alias, don't write it to DB
  if (task.done !== undefined && task.status === undefined) {
    row.status = task.done ? 'completed' : 'active'
    if (task.done) row.completed_at = new Date().toISOString()
  }
  return row
}

export type Catalog = { entries: Entry[], revision: number }
const catalogKey = 'loadlight-organization'
export async function getCatalog(): Promise<Catalog> {
  const empty = { entries: [], revision: 0 }
  if (isLocalMode()) return JSON.parse(localStorage.getItem(catalogKey) ?? 'null') ?? empty
  const { data, error } = await createClient().from('task_organization').select('entries,revision').maybeSingle()
  if (error) throw error
  return data ?? empty
}

export async function manageOrganization(catalog: Catalog, entry: Entry, next: string) {
  const entries = changeCatalog(catalog.entries, entry, next)
  if (isLocalMode()) {
    if ((await getCatalog()).revision !== catalog.revision) throw new Error('Refresh tasks')
    const tasks = lsGetTasks()
    const updated = tasks.map(t => ({ ...t, details: changeDetails(t.details ?? {}, entry, next) }))
    localStorage.setItem(catalogKey, JSON.stringify({ entries, revision: catalog.revision + 1 }))
    try { lsSetTasks(updated) } catch (error) {
      localStorage.setItem(catalogKey, JSON.stringify(catalog))
      throw error
    }
  } else {
    const db = createClient()
    const { data, error } = await db.from('tasks').select('id,import_details').order('id').range(0, 999)
    if (error) throw error
    while (data.length && data.length % 1000 === 0) {
      const page = await db.from('tasks').select('id,import_details').order('id').range(data.length, data.length + 999)
      if (page.error) throw page.error
      data.push(...page.data)
      if (page.data.length < 1000) break
    }
    const patches = data.flatMap(({ id, import_details }) => {
      const after = changeDetails(import_details, entry, next)
      return JSON.stringify(after) === JSON.stringify(import_details) ? [] : [{ id, before_edit: import_details, after_edit: after }]
    })
    const saved = await db.rpc('save_organization', { previous_revision: catalog.revision, catalog: entries, patches })
    if (saved.error) throw saved.error
  }
  notifyTasksChanged()
}

// Reminder polling must never backfill deadlines or fetch task notes.
export async function getReminderTasks(): Promise<Task[]> {
  if (isLocalMode()) return lsGetTasks()
  const { data, error } = await createClient().from('tasks')
    .select('id,name,status,start_date,deadline,reminder_minutes,snoozed_until,recurring,recurring_days,estimated_minutes')
    .eq('status', 'active').eq('inbox', false)
  if (error) throw error
  return data.map(dbRowToTask)
}
