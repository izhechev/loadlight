'use client'

import { useState, useEffect, useRef } from 'react'
import { design, localDesign, motifs, projectLabel, pixelPaths, type Design } from '@/lib/ai/projectIcons'
import { ClassicIcon, categoryIconName } from '@/lib/classic-icons'
import { isLocalMode } from '@/lib/data/tasks'

type Group = { name: string; id: string; emoji?: string }
const choices = new Map<string, Design>()
const preferClassic = new Set<string>()
const cache = new Map<string, Design>()
const pending = new Map<string, Promise<void>>()
const retryAfter = new Map<string, number>()

async function keyFor(id: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))
  return 'll-icon-classic-v2-' + Array.from(new Uint8Array(digest)).join('-')
}

async function resolveIcons(ids: string[]) {
  const missing: string[] = []
  const keys = new Map<string, string>()
  const jobs = new Set<Promise<void>>()
  for (const id of ids) {
    if (cache.has(id)) continue
    try {
      const key = await keyFor(id)
      keys.set(id, key)
      const choice = design.safeParse(JSON.parse(localStorage.getItem(key + '-choice') ?? 'null'))
      if (choice.success) choices.set(id, choice.data)
      const stored = design.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'))
      if (stored.success) {
        cache.set(id, stored.data)
        if (localStorage.getItem(key + '-classic') === '1') preferClassic.add(id)
      }
    } catch {}
  }
  for (const id of ids) {
    if (choices.has(id) || isLocalMode()) continue
    const job = pending.get(id)
    if (job) jobs.add(job)
    else if (!cache.has(id) && Date.now() >= (retryAfter.get(id) ?? 0)) missing.push(id)
  }
  while (missing.length) {
    const batch = missing.splice(0, 4)
    const job = fetch('/api/ai/project-icons', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ names: batch.map(id => id.slice('project:'.length)) }),
    }).then(res => res.json()).then(data => {
      if (!Array.isArray(data.icons) || data.icons.length !== batch.length) return
      batch.forEach((id, i) => {
        const parsed = design.safeParse(data.icons[i])
        if (!parsed.success || choices.has(id)) return
        cache.set(id, parsed.data)
        const key = keys.get(id)
        try { if (key) localStorage.setItem(key, JSON.stringify(parsed.data)) } catch {}
      })
    }).catch(() => {}).finally(() => {
      for (const id of batch) {
        pending.delete(id)
        if (!cache.has(id)) retryAfter.set(id, Date.now() + 300000)
      }
    })
    for (const id of batch) pending.set(id, job)
    jobs.add(job)
  }
  await Promise.all(jobs)
}

export function useProjectIcons(groups: Group[]) {
  const signature = JSON.stringify(groups.filter(g => g.id.startsWith('project:') && g.name.length <= 200).map(g => g.id))
  const [icons, setIcons] = useState(new Map<string, Design>())
  useEffect(() => {
    if (signature === '[]') return
    let disposed = false
    const refresh = () => {
      if (disposed) return
      const next = new Map(cache)
      preferClassic.forEach(id => {
        const value = next.get(id)
        if (value) next.set(id, { ...value, pixels: undefined })
      })
      choices.forEach((value, id) => next.set(id, value))
      setIcons(next)
    }
    resolveIcons(JSON.parse(signature)).then(refresh)
    window.addEventListener('loadlight:icon-change', refresh)
    return () => {
      disposed = true
      window.removeEventListener('loadlight:icon-change', refresh)
    }
  }, [signature])
  return icons
}

export function GroupIcon({ group, icons, size, switchable }: { switchable?: boolean; group: Group; icons: Map<string, Design>; size: number }) {
  if (!group.id.startsWith('project:') && group.id !== 'unassigned')
    return <ClassicIcon name={categoryIconName(group)} size={size} alt={group.name} />
  const style = icons.get(group.id) ?? localDesign(group.name)
  const image = <PixelIcon style={style} size={size} />
  if (!switchable || group.id === 'unassigned') return image
  return <IconPicker group={group} current={style} size={size} />
}

function PixelIcon({ style, size }: { style: Design; size: number }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" className="shrink-0"
    role="img" aria-label={style.motif + (style.pixels ? ' · AI-drawn icon' : ' · classic icon')}>
    {[...pixelPaths(style)].map(([fill,d]) => <path key={fill} fill={'#' + fill} d={d} />)}
  </svg>
}

function IconPicker({ group, current, size }: { group: Group; current: Design; size: number }) {
  const [open, setOpen] = useState(false)
  const label = 'Change icon for ' + projectLabel(group.name)
  return <>
    <button type="button" aria-label={label} title={label} aria-haspopup="dialog"
      className="flex items-center justify-center min-w-11 min-h-11 hover:bg-white/60 rounded cursor-pointer"
      onClick={() => setOpen(true)}>
      <PixelIcon style={current} size={size} />
    </button>
    {open && <IconDialog group={group} current={current} close={() => setOpen(false)} />}
  </>
}

function IconDialog({ group, current, close }: { group: Group; current: Design; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState(current)
  const [drawing, setDrawing] = useState(current.pixels ? current : cache.get(group.id))
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  async function regenerate() {
    setBusy(true)
    setStatus('Drawing a new icon…')
    try {
      const response = await fetch('/api/ai/project-icons', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ names: [group.name], regenerate: true }),
      })
      const result = design.safeParse((await response.json()).icons?.[0])
      if (!result.success || !result.data.pixels) {
        setStatus('No usable drawing returned. Try again later or choose a classic icon.')
        return
      }
      const next = result.data
      if (drawing && next.pixels === drawing.pixels && next.color === drawing.color && next.accent === drawing.accent) {
        setStatus('AI returned the same drawing. Try again for another version.')
        return
      }
      setDrawing(next)
      setPreview(next)
      setStatus('New AI drawing ready to preview.')
    } catch {
      setStatus('Could not reach the AI. Try again or choose a classic icon.')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setSaving(true)
    try {
      const key = await keyFor(group.id)
      localStorage.setItem(key + '-choice', JSON.stringify(preview))
      choices.set(group.id, preview)
      if (preview.pixels) {
        cache.set(group.id, preview)
        try { localStorage.setItem(key, JSON.stringify(preview)) } catch {}
      }
      window.dispatchEvent(new Event('loadlight:icon-change'))
      close()
    } catch {
      setStatus('Could not save this icon. Check browser storage and try again.')
      setSaving(false)
    }
  }

  return <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!saving) close() }}
    aria-label="Project icon" className="vista-dialog m-auto w-[min(94vw,390px)] backdrop:bg-slate-950/40"
    style={{ maxHeight: '90dvh', overflowY: 'auto' }}>
    <div className="p-4 space-y-3 text-sm text-slate-800">
      <h2 className="font-bold text-base break-words">{projectLabel(group.name)}</h2>
      <div className="flex items-center gap-4">
        <div className="p-2 bg-white/80 border border-sky-300"><PixelIcon style={preview} size={64} /></div>
        <div className="space-y-2">
          <button type="button" className="vista-btn-secondary disabled:opacity-60" disabled={busy || saving || isLocalMode()}
            onClick={regenerate}>Regenerate with AI</button>
          {drawing?.pixels && <button type="button" disabled={busy || saving} className="block text-sky-900 underline"
            onClick={() => { setPreview(drawing); setStatus('') }}>Use AI drawing</button>}
        </div>
      </div>
      <p role="status" className="text-xs">{status || (isLocalMode() ? 'Sign in to generate icons.' : 'AI uses only the project name.')}</p>
      <fieldset disabled={busy || saving}>
        <legend className="font-bold mb-1">Classic icons</legend>
        <div className="grid grid-cols-6 gap-1">
          {motifs.map(motif => {
            const icon = { ...localDesign(group.name), motif }
            return <button type="button" key={motif} title={motif} aria-label={motif}
              aria-pressed={!preview.pixels && preview.motif === motif}
              onClick={() => { setPreview(icon); setStatus('') }}
              className="flex items-center justify-center min-h-11 rounded border border-slate-300 bg-white/70 hover:bg-white aria-pressed:ring-2 aria-pressed:ring-blue-700">
              <PixelIcon style={icon} size={32} />
            </button>
          })}
        </div>
      </fieldset>
      <p className="text-xs">Saved on this device for this project name.</p>
      <div className="flex justify-end gap-2">
        <button type="button" disabled={saving} className="vista-btn-secondary" onClick={close}>Cancel</button>
        <button type="button" disabled={busy || saving} className="vista-btn-secondary font-bold disabled:opacity-60" onClick={save}>Save icon</button>
      </div>
    </div>
  </dialog>
}
