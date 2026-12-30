"use client"

import { useState, useEffect } from "react"
import {
  Plus, Trash2, Tag, RefreshCw, Palette, ChevronDown, ChevronRight, ChevronUp,
  CheckCircle, LayoutGrid, CalendarDays, Calendar, ChevronLeft,
  GripVertical, AlertTriangle, Settings2,
} from "@/lib/icons"
import { GroupIcon, useProjectIcons } from "@/components/project-icon"
import { projectLabel } from "@/lib/ai/projectIcons"
import { calendarEvent, compareTimes } from "@/lib/utils/taskOrder"
import { formatTime, formatDate } from "@/lib/utils/taskUtils"
import { TaskDetails } from "@/components/task-details"
import { missedLabel } from "@/lib/utils/missed"
import { TaskText } from "@/components/task-text"
import { AppLayout } from "@/components/app-layout"
import { ClassicIcon, categoryIconName, PICKABLE_ICONS, type IconName } from "@/lib/classic-icons"
import { useCategoryStore, COLOR_OPTIONS, getCategoryClasses, type ColorKey } from "@/lib/store/categoryStore"
import { getTasks, getCatalog, type Task } from "@/lib/data/tasks"
import { projectGroups, projectKey } from "@/lib/utils/projectGroups"
import { useRouter } from "next/navigation"
import Link from "next/link"

function OpenTask({ task, open }: { task: Task; open: (id: string) => void }) {
  return <button type="button" onClick={() => open(task.id)}
    aria-label={'Open ' + task.name}
    className="absolute inset-0 cursor-pointer rounded-[inherit] hover:bg-sky-400/10 focus-visible:outline-2 focus-visible:outline-blue-600" />
}

type BalanceMode = 'beast' | 'average' | 'chill'

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December']
const DAY_NAMES = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']

// These category names count toward "work" for balance purposes
const WORK_NAMES = new Set(['work', 'study', 'admin', 'administrative', 'creative'])
function isWorkCat(name: string) { return WORK_NAMES.has(name.toLowerCase()) }

function isDueWithin48h(deadline: string | null): boolean {
  if (!deadline) return false
  const ms = new Date(deadline).getTime() - Date.now()
  return ms <= 172800000
}

function targetWorkPct(mode: BalanceMode) {
  return mode === 'beast' ? 70 : mode === 'chill' ? 30 : 50
}


export default function CategoriesPage() {
  const { categories: original, addCategory, deleteCategory, resetToDefaults, reorderCategories } = useCategoryStore()
  const [view, setView] = useState<'manage' | 'board' | 'calendar'>('manage')
  const [isAdding, setIsAdding] = useState(false)
  const [newName, setNewName] = useState("")
  const [newIcon, setNewIcon] = useState<IconName>('default')
  const [newColor, setNewColor] = useState<ColorKey>('blue')
  const router = useRouter()
  const [detailId, setDetailId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])
  const [tasks, setTasks] = useState<Task[]>([])
  const detail = tasks.find(t => t.id === detailId)
  const [savedProjects, setSavedProjects] = useState<string[]>([])
  const [grouping, setGrouping] = useState<'project' | 'category' | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const projects = projectGroups(tasks, savedProjects)
  const byProject = grouping ? grouping === 'project' : projects.some(p => p.id !== 'unassigned')
  const categories = byProject ? projects : original
  const icons = useProjectIcons(byProject ? projects : [])
  const groupFor = (task: Task) => byProject ? projectKey(task) : (task.category || 'Personal').toLowerCase()
  const [expandedCat, setExpandedCat] = useState<string | null>(null)
  const [calMonth, setCalMonth] = useState(() => new Date())
  const [balanceMode, setBalanceMode] = useState<BalanceMode>('average')
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)

  useEffect(() => {
    const refresh = () => Promise.all([getTasks(), getCatalog().catch(() => null)])
      .then(([data, catalog]) => {
        setLoadError(false)
        setTasks(data)
        setSavedProjects(catalog?.entries.filter(e => e.kind === 'project').map(e => e.name) ?? [])
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
    void refresh()
    window.addEventListener('loadlight:tasks-changed', refresh)
    try {
      const u = localStorage.getItem('loadlight-user')
      if (u) {
        const p = JSON.parse(u) as { balanceMode?: string }
        const bm = p.balanceMode === 'balanced' ? 'average' : p.balanceMode
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (bm) setBalanceMode(bm as BalanceMode)
      }
    } catch { /* ignore */ }
    return () => window.removeEventListener('loadlight:tasks-changed', refresh)
  }, [])

  function handleAdd() {
    if (!newName.trim()) return
    addCategory({ name: newName.trim(), emoji: newIcon, color: newColor })
    setNewName(""); setNewIcon('default'); setNewColor('blue'); setIsAdding(false)
  }

  // ── Per-category stats ──
  const target = targetWorkPct(balanceMode)
  const totalActiveMin = tasks.filter(t => !t.done).reduce((a, t) => a + (t.estimatedMinutes ?? 30), 0)

  function catStats(cat: typeof categories[number]) {
    const all = tasks.filter(t => groupFor(t) === (byProject ? cat.id : cat.name.toLowerCase()))
    const active = all.filter(t => !t.done).sort((a, b) => compareTimes(a.startDate ?? a.deadline, b.startDate ?? b.deadline))
    const done = all.filter(t => t.done)
    const activeMin = active.reduce((a, t) => a + (t.estimatedMinutes ?? 30), 0)
    const workSharePct = totalActiveMin > 0 ? Math.round(activeMin / totalActiveMin * 100) : 0
    return { all, active, done, activeMin, workSharePct }
  }

  // Which work-type categories together exceed the target?
  const workMin = tasks.filter(t => !t.done && isWorkCat(t.category || 'Personal'))
    .reduce((a, t) => a + (t.estimatedMinutes ?? 30), 0)
  const workPct = totalActiveMin > 0 ? Math.round(workMin / totalActiveMin * 100) : 0
  const overshootPct = Math.max(0, workPct - target)

  // Calendar
  const calYear = calMonth.getFullYear()
  const calMonthNum = calMonth.getMonth()
  const daysInMonth = new Date(calYear, calMonthNum + 1, 0).getDate()
  const startOffset = (() => { const d = new Date(calYear, calMonthNum, 1).getDay(); return d === 0 ? 6 : d - 1 })()
  const eventFor = (task: Task, day: string) => calendarEvent(day, task.startDate, task.deadline)
  const tasksByDate = new Map<string, Task[]>()
  tasks.filter(t => !t.done).forEach(t => {
    for (const key of new Set([t.startDate?.slice(0, 10), t.deadline?.slice(0, 10)])) {
      if (key) tasksByDate.set(key, [...(tasksByDate.get(key) ?? []), t])
    }
  })
  tasksByDate.forEach((items, day) => items.sort((a, b) =>
    compareTimes(eventFor(a, day).value, eventFor(b, day).value)))
  const noDeadlineTasks = tasks.filter(t => !t.done && !t.deadline && !t.startDate)

  return (
    <AppLayout>
      {detail && <TaskDetails task={detail} tasks={tasks} close={() => setDetailId(null)}
        edit={() => router.push('/tasks?edit=' + encodeURIComponent(detail.id))} />}
      <div className="max-w-5xl mx-auto space-y-5">

        {/* Header */}
        <div className="page-header flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black text-slate-800">Categories</h1>
            <p className="text-sm text-slate-500 font-bold">
              {loading ? 'Loading groups…' : byProject ? projects.length + ' groups · ' + tasks.filter(t => !t.done).length + ' active tasks' : view === 'manage'   ? `${categories.length} categories · drag to reorder` :
               view === 'board'   ? 'Task status by category — what state is everything in?' :
                                    'Deadline view — when is it all due?'}
            </p>
          </div>
          {view === 'manage' && !loading && !byProject && (
            <button onClick={() => setIsAdding(!isAdding)} className="glow-button font-bold px-4 py-2 text-sm flex items-center gap-2">
              <Plus className="w-4 h-4" /> Add
            </button>
          )}
        </div>

        {loadError && <p role="alert">Could not load tasks. Refresh to try again.</p>}
        <div className="flex flex-wrap gap-2 items-center text-sm font-bold">
          <span>Group by</span>
          {(['project', 'category'] as const).map(mode => {
            const active = byProject === (mode === 'project')
            return <button key={mode} aria-pressed={active} className={`rounded-lg px-4 py-2 ${active ? 'vista-chip-active' : 'vista-chip-inactive'}`}
              onClick={() => {setGrouping(mode); setExpandedCat(null); setIsAdding(false)}}>
              {mode === 'project' ? 'Projects' : 'Categories'}</button>
          })}
          {byProject && <Link href="/tasks#organization" className="underline text-sky-900">Manage projects</Link>}
        </div>
        {!loading && byProject && !projects.length && <p>No projects yet. Create one in Tasks.</p>}

        {/* View switcher */}
        <div className="grid grid-cols-3 gap-1 glass-panel rounded-2xl p-1.5 shadow-md w-full sm:w-fit">
          {([
            { id: 'manage'   as const, icon: Settings2,   label: 'Manage',   sub: 'What do I have?' },
            { id: 'board'    as const, icon: LayoutGrid,  label: 'Board',    sub: 'What state is it in?' },
            { id: 'calendar' as const, icon: CalendarDays, label: 'Calendar', sub: 'When is it due?' },
          ]).map(({ id, icon: Icon, label }) => (
            <button key={id} onClick={() => setView(id)}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1.5 px-1 sm:px-4 py-2 rounded-xl text-xs font-black transition-all ${
                view === id ? 'nav-item-active' : 'vista-chip-inactive'
              }`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>

        {/* ── MANAGE VIEW ── */}
        {!loading && view === 'manage' && (
          <div className="space-y-4 max-w-2xl">

            {/* Balance overshoot banner */}
            {!byProject && overshootPct > 0 && totalActiveMin > 0 && (
              <div className="aero-warning rounded-2xl px-4 py-3 flex items-start gap-3 shadow-md">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 drop-shadow-sm" />
                <div className="text-xs">
                  <span className="font-black">Work overload detected.</span> Work-type categories use <strong>{workPct}%</strong> of your estimated time — {overshootPct}% above your <strong>{target}%</strong> {balanceMode} target. Categories highlighted in orange are the main contributors.
                </div>
              </div>
            )}

            {/* Add form */}
              {isAdding && (
                <div className="skeu-card p-5 anim-fade-in-down">
                  <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
                    <Tag className="w-4 h-4 text-sky-500" /> New Category
                  </h3>
                  <div className="space-y-4">
                    <input type="text" value={newName} onChange={e => setNewName(e.target.value)}
                      className="input-skeu w-full p-3 rounded-xl border border-white/60 focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm font-semibold"
                      placeholder="Category name (e.g. Fitness, Chores)" autoFocus
                      onKeyDown={e => { if (e.key === 'Enter') handleAdd() }} />
                    <div>
                      <p className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1.5"><Tag className="w-3 h-3" /> Icon</p>
                      <div className="flex flex-wrap gap-1.5">
                        {PICKABLE_ICONS.map(ic => (
                          <button key={ic} type="button" onClick={() => setNewIcon(ic)}
                            className={`w-9 h-9 flex items-center justify-center rounded-lg border-2 transition-all ${newIcon === ic ? 'border-sky-500 bg-sky-50 shadow-md' : 'border-white/60 bg-white/40 hover:bg-white/70'}`}
                            title={ic}>
                            <ClassicIcon name={ic} size={20} alt={ic} />
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1.5"><Palette className="w-3 h-3" /> Color</p>
                      <div className="flex flex-wrap gap-2">
                        {COLOR_OPTIONS.map(opt => (
                          <button key={opt.key} onClick={() => setNewColor(opt.key)}
                            className={`w-8 h-8 rounded-full ${opt.dot} border-2 transition-all ${newColor === opt.key ? 'border-slate-800 scale-110 shadow-md' : 'border-transparent opacity-70 hover:opacity-100'}`} />
                        ))}
                      </div>
                    </div>
                    <div className="flex justify-end gap-3 pt-1">
                      <button onClick={() => setIsAdding(false)} className="text-slate-500 font-bold px-4 py-2 hover:bg-white/40 rounded-xl transition-colors text-sm">Cancel</button>
                      <button onClick={handleAdd} disabled={!newName.trim()} className="glow-button font-bold px-6 py-2 text-sm disabled:opacity-50">Save</button>
                    </div>
                  </div>
                </div>
              )}

            {/* Category cards */}
            <div className="space-y-2">
              {categories.map((cat, i) => {
                const colorData = getCategoryClasses(cat.color)
                const stats = catStats(cat)
                const isWork = !byProject && isWorkCat(cat.name)
                const overshootCat = isWork && overshootPct > 0
                const isDragging = draggingId === cat.id
                const isOver = dragOverId === cat.id
                const isExpanded = expandedCat === cat.id
                const showBar = stats.all.length >= 5
                const donePct = stats.all.length > 0 ? Math.round(stats.done.length / stats.all.length * 100) : 0
                const isEmpty = stats.all.length === 0

                return (
                  <div
                    key={cat.id}
                    className={`anim-fade-in-left rounded-2xl transition-all duration-150 ${overshootCat ? 'aero-warning' : 'glass-panel'} ${isOver && !isDragging ? 'ring-2 ring-sky-400/60' : ''}`}
                    style={{ animationDelay: `${i * 0.03}s`, opacity: isDragging ? 0.4 : undefined }}
                    draggable={!byProject}
                    onDragStart={() => setDraggingId(cat.id)}
                    onDragEnd={() => { setDraggingId(null); setDragOverId(null) }}
                    onDragOver={e => { if (byProject) return; e.preventDefault(); setDragOverId(cat.id) }}
                    onDrop={() => { if (draggingId && draggingId !== cat.id) reorderCategories(draggingId, cat.id); setDraggingId(null); setDragOverId(null) }}
                  >
                    {/* Card header — always visible */}
                    <div className="flex items-center gap-2 px-3 py-2.5">
                      {/* Drag handle */}
                      {!byProject && <GripVertical className="w-4 h-4 text-slate-300 shrink-0 cursor-grab active:cursor-grabbing" />}

                      {/* Icon + color swatch */}
                      <div className={`w-8 h-8 flex items-center justify-center shrink-0 ${byProject ? '' : 'rounded-lg border border-white/50 ' + colorData.bg}`}>
                        <GroupIcon group={cat} icons={icons} switchable={byProject} size={byProject ? 32 : 24} />
                      </div>

                      {/* Name + stats */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`break-words min-w-0 font-black text-sm ${overshootCat ? 'text-orange-700' : colorData.text}`}>{byProject ? projectLabel(cat.name) : cat.name}</span>
                          {overshootCat && (
                            <span className="text-[9px] font-black bg-orange-100 text-orange-600 px-1.5 py-0.5 rounded-full border border-orange-200 inline-flex items-center gap-0.5">
                              <ChevronUp className="w-2.5 h-2.5" />{stats.workSharePct}% work load
                            </span>
                          )}
                          {isWork && !overshootCat && (
                            <span className="text-[9px] font-bold text-slate-400">{stats.workSharePct}% of work time</span>
                          )}
                        </div>
                        {isEmpty ? (
                          <p className="text-[10px] text-slate-400 font-bold">Empty</p>
                        ) : (
                          <div className="flex items-center gap-2 mt-0.5">
                            <p className="text-[10px] text-slate-500 font-bold">{stats.active.length} active</p>
                            {stats.done.length > 0 && <p className="text-[10px] text-slate-400">· {stats.done.length} done</p>}
                            {showBar && (
                              <div className="flex-1 max-w-[80px] progress-track h-2 overflow-hidden">
                                <div className={`h-full ${overshootCat ? '!bg-gradient-to-r from-orange-400 to-orange-500' : 'progress-aero'} transition-all duration-500`}
                                  style={{ width: `${donePct}%` }} />
                              </div>
                            )}
                            {showBar && <span className="text-[10px] text-slate-400 font-bold">{donePct}%</span>}
                          </div>
                        )}
                      </div>

                      {/* Expand toggle (only if has active tasks) */}
                      {stats.active.length > 0 && (
                        <button aria-label={"Show tasks in " + cat.name} aria-expanded={isExpanded} onClick={() => setExpandedCat(isExpanded ? null : cat.id)}
                          className="text-slate-400 hover:text-slate-600 transition-colors p-1">
                          {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </button>
                      )}

                      {/* Delete */}
                      {!byProject && <button aria-label={"Delete " + cat.name} onClick={() => deleteCategory(cat.id)}
                        className="w-7 h-7 flex items-center justify-center rounded-full text-slate-300 hover:text-red-500 hover:bg-red-50 transition-colors shrink-0">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>}
                    </div>

                    {/* Expanded task list */}
                      {isExpanded && stats.active.length > 0 && (
                        <div className="overflow-hidden anim-fade-in">
                          <div className="px-3 pb-3 pt-1 border-t border-white/50 space-y-1.5 mt-1">
                            {stats.active.map(t => (
                              <div key={t.id} data-missed={missedLabel(t, now)} className="aero-task relative [&_a[target]]:relative [&_a[target]]:z-10 [&_summary]:relative [&_summary]:z-10 flex items-center gap-2 text-xs text-slate-700 bg-white/50 px-3 py-2 rounded-xl">
                                <OpenTask open={setDetailId} task={t} />
                                <CheckCircle className={`w-3.5 h-3.5 shrink-0 ${colorData.text}`} />
                                <div className="min-w-0 flex-1 break-words">
                                  <span className="font-semibold">{missedLabel(t, now) && <span className="missed-flag">{missedLabel(t, now)}</span>} <TaskText text={t.name} /></span>
                                  {t.details?.section && <p className="text-slate-500">{t.details.section}</p>}
                                  {t.notes && <details><summary className="cursor-pointer text-sky-800 py-1">Notes</summary>
                                    <p className="whitespace-pre-wrap"><TaskText text={t.notes} /></p></details>}
                                </div>
                                {t.deadline && (
                                  <span className={`text-[10px] font-bold shrink-0 ${isDueWithin48h(t.deadline) ? 'text-red-500' : 'text-slate-400'}`}>
                                    {new Date(t.deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                )
              })}
            </div>

            {!byProject && <div className="pt-2 flex justify-center">
              <button onClick={() => { if (confirm('Reset all categories to defaults?')) resetToDefaults() }}
                className="flex items-center gap-2 text-xs text-slate-400 hover:text-slate-600 font-bold transition-colors bg-white/40 px-4 py-2 rounded-full border border-white/60 shadow-sm">
                <RefreshCw className="w-3 h-3" /> Reset to defaults
              </button>
            </div>}
          </div>
        )}

        {/* ── BOARD VIEW ── active / done per category column ── */}
        {!loading && view === 'board' && (
          <div className="space-y-3">
            {/* Balance ratio bar at top */}
            {!byProject && totalActiveMin > 0 && (
              <div className="skeu-card px-4 py-3 flex items-center gap-3">
                <span className="text-xs font-black text-slate-500 shrink-0">Work ratio</span>
                <div className="flex-1 relative progress-track h-4 overflow-hidden">
                  <div className={`h-full transition-all duration-500 ${workPct > target + 10 ? '!bg-gradient-to-r from-orange-400 via-red-400 to-orange-500' : 'progress-aero !bg-gradient-to-r from-emerald-400 via-teal-400 to-emerald-500'}`}
                    style={{ width: `${workPct}%` }} />
                  <div className="absolute top-0 h-full w-px bg-white/50" style={{ left: `${target}%` }} />
                </div>
                <span className={`text-xs font-black shrink-0 ${workPct > target + 10 ? 'text-orange-600' : 'text-emerald-600'}`}>
                  {workPct}% / {target}% target
                </span>
              </div>
            )}

            <div className="flex gap-3 overflow-x-auto pb-3 -mx-1 px-1">
              {categories.map(cat => {
                const cls = getCategoryClasses(cat.color)
                const stats = catStats(cat)
                const overshootCat = !byProject && isWorkCat(cat.name) && overshootPct > 0
                return (
                  <div key={cat.id} className={`w-52 flex-shrink-0 rounded-2xl overflow-hidden border ${overshootCat ? 'border-orange-200 bg-orange-50/40' : 'border-sky-100/40 bg-white/50'} shadow-sm`}>
                    {/* Column header */}
                    <div className={`px-3 py-2.5 flex items-center gap-2 border-b ${overshootCat ? 'border-orange-200 bg-orange-50' : `border-sky-100/50 ${cls.bg}`}`}>
                      <GroupIcon group={cat} icons={icons} size={20} />
                      <span className={`font-black text-xs flex-1 ${overshootCat ? 'text-orange-700' : cls.text}`}>{byProject ? projectLabel(cat.name) : cat.name}</span>
                      <span className="text-[10px] text-slate-400 font-bold">{stats.active.length} active</span>
                    </div>

                    <div className="p-2 space-y-1 max-h-[60vh] overflow-y-auto">
                      {/* Active section */}
                      {stats.active.length > 0 && (
                        <>
                          <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest px-1 pt-1">Active</p>
                          {stats.active.map(task => (
                            <div key={task.id} data-missed={missedLabel(task, now)} className={`aero-task relative [&_a[target]]:relative [&_a[target]]:z-10 [&_summary]:relative [&_summary]:z-10 skeu-card p-2 border-l-2 ${overshootCat ? 'border-l-orange-300' : 'border-l-sky-200'}`}>
                              <OpenTask open={setDetailId} task={task} />
                              <p className="text-[10px] font-bold text-slate-700 leading-snug">{missedLabel(task, now) && <span className="missed-flag">{missedLabel(task, now)}</span>} <TaskText text={task.name} /></p>
                              <div className="flex flex-wrap gap-1 mt-1">
                                {task.startDate && <span className="text-[10px] font-bold">Planned {formatDate(task.startDate)} {formatTime(task.startDate)}</span>}
                                {task.deadline && (
                                  <span className={`text-[9px] px-1 py-0.5 rounded-full font-bold flex items-center gap-0.5 ${isDueWithin48h(task.deadline) ? 'bg-red-50 text-red-600' : 'bg-sky-50 text-slate-500'}`}>
                                    <Calendar className="w-2 h-2" />
                                    Due {formatDate(task.deadline)} {formatTime(task.deadline)}
                                  </span>
                                )}
                                {task.estimatedMinutes && <span className="text-[9px] text-slate-400 font-bold">{task.estimatedMinutes}m</span>}
                              </div>
                            </div>
                          ))}
                        </>
                      )}

                      {/* Completed section (last 3) */}
                      {stats.done.length > 0 && (
                        <>
                          <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest px-1 pt-2">Done · {stats.done.length}</p>
                          {stats.done.slice(-3).map(task => (
                            <div key={task.id} className="aero-task relative [&_a[target]]:relative [&_a[target]]:z-10 [&_summary]:relative [&_summary]:z-10 p-2 bg-slate-50/60 rounded-lg border border-slate-100">
                              <OpenTask open={setDetailId} task={task} />
                              <p className="text-[10px] text-slate-800 line-through leading-snug"><TaskText text={task.name} /></p>
                            </div>
                          ))}
                        </>
                      )}

                      {stats.all.length === 0 && (
                        <div className="text-center py-6 text-slate-300">
                          <CheckCircle className="w-6 h-6 mx-auto mb-1 opacity-30" />
                          <p className="text-[10px] font-bold">Empty</p>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ── CALENDAR VIEW ── */}
        {view === 'calendar' && (
          <div className="glass-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <button onClick={() => setCalMonth(m => { const d = new Date(m); d.setMonth(d.getMonth() - 1); return d })}
                className="w-8 h-8 rounded-full bg-white/60 border border-sky-100/60 flex items-center justify-center text-slate-500 hover:text-sky-700 transition-all">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h3 className="font-black text-slate-700">{MONTH_NAMES[calMonthNum]} {calYear}</h3>
              <button onClick={() => setCalMonth(m => { const d = new Date(m); d.setMonth(d.getMonth() + 1); return d })}
                className="w-8 h-8 rounded-full bg-white/60 border border-sky-100/60 flex items-center justify-center text-slate-500 hover:text-sky-700 transition-all">
                <ChevronLeft className="w-4 h-4 rotate-180" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1">
              {DAY_NAMES.map(d => (
                <div key={d} className="text-center text-[10px] font-black text-slate-400 uppercase tracking-wider py-1">{d}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: startOffset }).map((_, i) => <div key={`off-${i}`} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1
                const dateKey = `${calYear}-${String(calMonthNum + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
                const dayTasks = tasksByDate.get(dateKey) ?? []
                const today = new Date()
                const isToday = today.getFullYear() === calYear && today.getMonth() === calMonthNum && today.getDate() === day
                const isPast = new Date(calYear, calMonthNum, day) < new Date(today.getFullYear(), today.getMonth(), today.getDate())
                return (
                  <div key={day} className={`min-h-[64px] rounded-xl p-1.5 border transition-all ${
                    isToday    ? 'bg-sky-100/80 border-sky-300/60' :
                    dayTasks.length > 0 ? 'bg-white/60 border-sky-100/60' :
                    isPast     ? 'bg-slate-50/30 border-slate-100/30' :
                                 'bg-white/30 border-sky-100/30'
                  }`}>
                    <p className={`text-[11px] font-black mb-1 ${isToday ? 'text-sky-700' : isPast ? 'text-slate-300' : 'text-slate-400'}`}>{day}</p>
                    <div className="space-y-0.5 max-h-32 overflow-y-auto">
                      {dayTasks.map(task => {
                        const cat = categories.find(c => (byProject ? c.id : c.name.toLowerCase()) === groupFor(task))
                        const cls = getCategoryClasses(cat?.color ?? 'sky')
                        return (
                          <div key={task.id} data-missed={missedLabel(task, now, dateKey)} className={`aero-task-event relative [&_a[target]]:relative [&_a[target]]:z-10 [&_summary]:relative [&_summary]:z-10 text-[10px] px-1 py-1.5 rounded font-bold truncate ${cls.bg} ${cls.text}`} title={task.name}>
                            <OpenTask open={setDetailId} task={task} />
                            {missedLabel(task, now, dateKey) && '⚠ '}{eventFor(task, dateKey).label}<TaskText text={task.name} />
                          </div>
                        )
                      })}

                    </div>
                  </div>
                )
              })}
            </div>

            {noDeadlineTasks.length > 0 && (
              <div className="border-t border-sky-100/50 pt-3">
                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-2">No deadline · {noDeadlineTasks.length}</p>
                <div className="grid sm:grid-cols-2 gap-1.5">
                  {noDeadlineTasks.map(task => {
                    const cat = categories.find(c => (byProject ? c.id : c.name.toLowerCase()) === groupFor(task))
                    const cls = getCategoryClasses(cat?.color ?? 'sky')
                    return (
                      <div key={task.id} data-missed={missedLabel(task, now)} className={`aero-task relative [&_a[target]]:relative [&_a[target]]:z-10 [&_summary]:relative [&_summary]:z-10 flex items-center gap-2 p-2 skeu-card border-l-4 ${cls.bg.replace('bg-', 'border-l-')}`}>
                        <OpenTask open={setDetailId} task={task} />
                        {cat ? <GroupIcon group={cat} icons={icons} size={16} /> : <ClassicIcon name={categoryIconName({ name: task.category })} size={16} alt={task.category} />}
                        <p className="text-xs font-bold text-slate-700 flex-1 truncate"><TaskText text={task.name} /></p>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {tasks.filter(t => !t.done).length === 0 && (
              <div className="text-center py-8 text-slate-400 font-bold text-sm">No active tasks.</div>
            )}
          </div>
        )}

      </div>
    </AppLayout>
  )
}
