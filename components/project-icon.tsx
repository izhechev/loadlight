'use client'

import { useState, useEffect } from 'react'
import { design, localDesign, pixelPaths, type Design } from '@/lib/ai/projectIcons'
import { ClassicIcon, categoryIconName } from '@/lib/classic-icons'
import { isLocalMode } from '@/lib/data/tasks'

type Group = { name: string; id: string; emoji?: string }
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
      const stored = design.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'))
      if (stored.success) {
        cache.set(id, stored.data)
        if (localStorage.getItem(key + '-classic') === '1') preferClassic.add(id)
      }
    } catch {}
  }
  for (const id of ids) {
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
        if (!parsed.success) return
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
    if (signature === '[]' || isLocalMode()) return
    let disposed = false
    const refresh = () => {
      if (disposed) return
      const next = new Map(cache)
      preferClassic.forEach(id => {
        const value = next.get(id)
        if (value) next.set(id, { ...value, pixels: undefined })
      })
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
  const ai = icons.get(group.id)
  const style = ai ?? localDesign(group.name)
  const image = <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" className="shrink-0"
    role="img" aria-label={style.motif + (ai?.pixels ? ' · AI-drawn icon' : ai ? ' · AI-recommended icon' : ' · classic icon')}>
    {[...pixelPaths(style)].map(([fill,d]) => <path key={fill} fill={'#' + fill} d={d} />)}
  </svg>
  if (!switchable || !cache.get(group.id)?.pixels) return image
  const label = (ai?.pixels ? 'Use classic icon for ' : 'Use AI drawing for ') + group.name
  return <button type="button" aria-label={label} title={label} onClick={async () => {
    if (ai?.pixels) preferClassic.add(group.id)
    else preferClassic.delete(group.id)
    window.dispatchEvent(new Event('loadlight:icon-change'))
    try {
      const key = await keyFor(group.id)
      localStorage.setItem(key + '-classic', preferClassic.has(group.id) ? '1' : '0')
    } catch {}
  }}>{image}</button>
}
