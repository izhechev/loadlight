'use client'

import { useState, useEffect } from 'react'
import { design, localDesign, sprites, tones, type Design } from '@/lib/ai/projectIcons'
import { ClassicIcon, categoryIconName } from '@/lib/classic-icons'
import { isLocalMode } from '@/lib/data/tasks'

type Group = { name: string; id: string; emoji?: string }
const cache = new Map<string, Design>()
const pending = new Map<string, Promise<void>>()
const retryAfter = new Map<string, number>()

async function keyFor(id: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id))
  return 'll-icon-v1-' + Array.from(new Uint8Array(digest)).join('-')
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
      if (stored.success) cache.set(id, stored.data)
    } catch {}
  }
  for (const id of ids) {
    const job = pending.get(id)
    if (job) jobs.add(job)
    else if (!cache.has(id) && Date.now() >= (retryAfter.get(id) ?? 0)) missing.push(id)
  }
  while (missing.length) {
    const batch = missing.splice(0, 20)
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
    resolveIcons(JSON.parse(signature)).then(() => {
      if (!disposed) setIcons(new Map(cache))
    })
    return () => { disposed = true }
  }, [signature])
  return icons
}

export function pixelPaths({ motif, color, accent }: Design) {
  const [highlight, base, shade, dark] = tones[color]
  const palette: Record<string,string> = { '1': highlight, '2': base, '3': shade, '4': dark, w: 'ffffff', g: tones[accent][1], k: '182539' }
  const pixels = new Map<number, string>()
  const rows = sprites[motif].split('/')
  const left = Math.floor((16 - Math.max(...rows.map(row => row.length))) / 2)
  const top = Math.floor((16 - rows.length) / 2)
  rows.forEach((row, y) => [...row].forEach((value, x) => {
    if (value === '.') return
    const pos = (top + y) * 16 + left + x
    for (const offset of [-16,-1,1,16]) if (!pixels.has(pos + offset)) pixels.set(pos + offset, '22314a')
    pixels.set(pos, palette[value])
  }))
  const paths = new Map<string, string>()
  pixels.forEach((fill, pos) => paths.set(fill, (paths.get(fill) ?? '') + 'M' + (pos % 16) + ' ' + Math.floor(pos / 16) + 'h1v1h-1z'))
  return paths
}

export function GroupIcon({ group, icons, size }: { group: Group; icons: Map<string, Design>; size: number }) {
  if (!group.id.startsWith('project:') && group.id !== 'unassigned')
    return <ClassicIcon name={categoryIconName(group)} size={size} alt={group.name} />
  const ai = icons.get(group.id)
  const style = ai ?? localDesign(group.name)
  return <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" className="shrink-0"
    role="img" aria-label={style.motif + (ai ? ' · AI project icon' : ' · project icon')}>
    {[...pixelPaths(style)].map(([fill,d]) => <path key={fill} fill={'#' + fill} d={d} />)}
  </svg>
}
