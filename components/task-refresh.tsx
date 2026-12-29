'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { isLocalMode } from '@/lib/data/tasks'
import { createClient } from '@/lib/supabase/client'
import { watchRevision } from '@/lib/task-refresh'

export function TaskRefresh() {
  const path = usePathname()
  const active = /^\/(tasks|categories|dashboard|settings)(\/|$)/.test(path)
  useEffect(() => {
    if (!active || isLocalMode()) return
    const db = createClient()
    let owner: string | undefined
    let dispose: (() => void) | undefined
    const subscription = db.auth.onAuthStateChange((_, session) => {
      const id = session?.user.id
      if (owner === id) return
      owner = id
      dispose?.()
      if (!id) return
      // Run outside the Supabase auth callback to avoid re-entering the session lock.
      const start = setTimeout(() => {
        const watcher = watchRevision(async () => {
          const { data, error } = await db.from('task_refresh').select('revision').eq('user_id', id).maybeSingle()
          if (error) throw error
          return data?.revision ?? null
        }, () => window.dispatchEvent(new CustomEvent('loadlight:tasks-changed')))
        const channel = db.channel('task-refresh-' + id)
        const filter = { schema: 'public', table: 'task_refresh', filter: 'user_id=eq.' + id }
        channel.on('postgres_changes', { ...filter, event: 'INSERT' }, e => watcher.changed(e.new.revision))
          .on('postgres_changes', { ...filter, event: 'UPDATE' }, e => watcher.changed(e.new.revision))
          .subscribe(state => {
            if (state === 'SUBSCRIBED') void watcher.check()
          })
        const wake = () => { if (!document.hidden) void watcher.check() }
        const events = ['focus', 'online', 'loadlight:mac-sync']
        events.forEach(event => window.addEventListener(event, wake))
        document.addEventListener('visibilitychange', wake)
        const timer = setInterval(wake, 30000)
        void watcher.check()
        dispose = () => {
          watcher.stop()
          clearInterval(timer)
          events.forEach(event => window.removeEventListener(event, wake))
          document.removeEventListener('visibilitychange', wake)
          void db.removeChannel(channel)
        }
      }, 0)
      dispose = () => clearTimeout(start)
    })
    return () => {
      subscription.data.subscription.unsubscribe()
      dispose?.()
    }
  }, [active])
  return null
}
