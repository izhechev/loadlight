'use client'

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { getReminderTasks, getProfile, isLocalMode, disableGuestMode } from '@/lib/data/tasks'
import { createClient } from '@/lib/supabase/client'
import { macAlerts, macBridge } from '@/lib/mac'
import { validReminder } from '@/lib/utils/reminders'
import { ReminderField } from './reminder-field'

const key = 'loadlight-mac-lead'
const refresh = 'loadlight:mac-sync'
const status = 'loadlight:mac-status'
const notify = (message: string) => window.dispatchEvent(new CustomEvent(status, { detail: message }))

export function MacSync() {
  const path = usePathname()
  useEffect(() => {
    const mac = macBridge()
    if (!mac) return
    let generation = 0
    const clear = () => {
      generation++
      localStorage.removeItem(key)
      void mac.postMessage({ action: 'clear' })
    }
    if (path === '/login' || path === '/signup') { clear(); return }
    if (!/^\/(dashboard|tasks|categories|settings)(\/|$)/.test(path)) return
    const sync = async () => {
      const current = ++generation
      const lead = Number(localStorage.getItem(key))
      if (!lead || !validReminder(lead)) return
      try {
        const heavy = localStorage.getItem('ll-mac-heavy') === '1'
        const tasks = await getReminderTasks()
        const profile = heavy ? await getProfile() : null
        if (generation !== current) return
        const mode = profile?.balanceMode ?? JSON.parse(localStorage.getItem('loadlight-user') || '{}').balanceMode ?? 'average'
        const alerts = macAlerts(tasks, lead, mode, Date.now(), heavy)
        const result = await mac.postMessage({ action: 'sync', alerts })
        if (generation === current) notify(result)
      } catch {
        if (generation === current) notify('Could not refresh reminders. Check your connection.')
      }
    }
    const sub = isLocalMode() ? null : createClient().auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') clear()
    })
    void sync()
    const timer = setInterval(sync, 60000)
    const events = [refresh, 'focus', 'online', 'loadlight:tasks-changed']
    for (const name of events) window.addEventListener(name, sync)
    return () => {
      generation++
      sub?.data.subscription.unsubscribe()
      clearInterval(timer)
      for (const name of events) window.removeEventListener(name, sync)
    }
  }, [path])
  return null
}

export function MacSettings({ children }: { children: ReactNode }) {
  const native = useSyncExternalStore(() => () => {}, () => !!macBridge(), () => false)
  return native ? <Controls /> : children
}

function Controls() {
  const mac = macBridge()!
  const [lead, setLead] = useState(() => Number(localStorage.getItem(key)) || 15)
  const [enabled, setEnabled] = useState(() => !!localStorage.getItem(key))
  const [heavy, setHeavy] = useState(() => localStorage.getItem('ll-mac-heavy') === '1')
  const [message, setMessage] = useState('')
  useEffect(() => {
    const update = (e: Event) => setMessage((e as CustomEvent).detail)
    window.addEventListener(status, update)
    return () => window.removeEventListener(status, update)
  }, [])
  async function send(action: string) {
    try {
      const result = await mac.postMessage({ action })
      if (action === 'enable' && result === 'ok') {
        localStorage.setItem(key, String(lead))
        localStorage.setItem('ll-mac-heavy', heavy ? '1' : '0')
        setEnabled(true)
        setMessage('Scheduling reminders…')
        window.dispatchEvent(new Event(refresh))
      } else {
        if (action === 'clear') { localStorage.removeItem(key); setEnabled(false); window.dispatchEvent(new Event(refresh)) }
        setMessage(result)
      }
    } catch { setMessage('Check System Settings → Notifications → LoadLight.') }
  }
  return <section className="skeu-card p-5 space-y-3">
    <h2 className="font-black">Mac reminders</h2>
    <p className="text-sm">Task names and times appear in Mac notifications. Open LoadLight to sync changes from other devices. The next 60 alerts stay scheduled after you quit.</p>
    <ReminderField device value={lead} onChange={v => setLead(v ?? 15)} />
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={heavy} onChange={e => setHeavy(e.target.checked)} />Heavy-day alert at 8 AM Mac time</label>
    <div className="flex flex-wrap gap-2">
      <button className="glow-button px-4 py-2" disabled={!lead || !validReminder(lead)} onClick={() => send('enable')}>{enabled ? 'Save reminders' : 'Turn on Mac reminders'}</button>
      <button className="vista-btn-secondary px-4 py-2" onClick={() => send('test')}>Send Mac test</button>
      {enabled && <button className="vista-btn-secondary px-4 py-2" onClick={() => send('clear')}>Turn off</button>}
    </div>
    <button className="text-sm underline" onClick={async () => {
      if (!isLocalMode()) {
        const { error } = await createClient().auth.signOut({ scope: 'local' })
        if (error) { setMessage('Could not sign out. Try again.'); return }
      }
      disableGuestMode()
      await send('clear')
      window.location.replace('/login')
    }}>{isLocalMode() ? 'Leave guest mode' : 'Sign out on this Mac'}</button>
    <p role="status" className="text-sm">{message}</p>
  </section>
}
