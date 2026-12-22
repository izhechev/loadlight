'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { isLocalMode } from '@/lib/data/tasks'

import { ReminderField } from './reminder-field'
import { validReminder } from '@/lib/utils/reminders'

async function device(action: string, sub: PushSubscription, lead?: number) {
  const { data, error } = await createClient().rpc('ll_device', {
    action,
    url: sub.endpoint,
    keys_in: sub.toJSON().keys,
    zone_in: Intl.DateTimeFormat().resolvedOptions().timeZone,
    lead,
  })
  if (error)
    throw new Error(
      'Unable to save reminder settings. Please sign in and try again.',
    )
  return data as number | null
}

export function IPhoneReminders() {
  const [minutes, setMinutes] = useState(15)
  const [saved, setSaved] = useState(0)
  const [setup, setSetup] = useState<{
    reg: ServiceWorkerRegistration
    key: Uint8Array<ArrayBuffer>
  }>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [desktop, setDesktop] = useState(false)
  const [apple, setApple] = useState(false)

  useEffect(() => {
    let active = true
    async function init() {
      if (
        !/iPhone|iPad|iPod/.test(navigator.userAgent) &&
        !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      ) {
        setDesktop(!isLocalMode())
        return
      }
      setApple(true)
      if (!matchMedia('(display-mode: standalone)').matches)
        return setMessage(
          'Add LoadLight to your Home Screen, then open it from the icon.',
        )
      if (isLocalMode())
        return setMessage('Sign in to sync your tasks and enable reminders.')
      if (!(
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window
      ))
        return setMessage('Update to iOS 16.4 or newer for push notifications.')
      if (Notification.permission === 'denied')
        return setMessage(
          'Allow notifications for LoadLight in iPhone Settings, then reopen the app.',
        )
      const response = await fetch('/api/push')
      if (!response.ok) throw new Error()
      const { publicKey } = await response.json()
      await navigator.serviceWorker.register('/push-sw.js')
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      const current = sub && (await device('status', sub))
      if (!active) return
      if (current) {
        setSaved(current)
        setMinutes(current)
        await device('enable', sub, current)
      } else if (sub) {
        await sub.unsubscribe()
      }
      setSetup({
        reg,
        key: Uint8Array.from(
          atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')),
          (c) => c.charCodeAt(0),
        ),
      })
    }
    init().catch(() => {
      if (active)
        setMessage('Could not load push settings. Reopen Settings to retry.')
    })
    return () => {
      active = false
    }
  }, [])

  async function change(disable: boolean) {
    if (!setup || busy) return
    setBusy(true)
    setMessage('')
    try {
      if (disable) {
        const sub = await setup.reg.pushManager.getSubscription()
        if (sub) {
          await device('disable', sub)
          await sub.unsubscribe()
        }
        setSaved(0)
        setMessage('Reminders are off on this device.')
        return
      }
      const sub = await setup.reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: setup.key,
      })
      try {
        await device('enable', sub, minutes)
      } catch (error) {
        if (!saved) await sub.unsubscribe()
        throw error
      }
      setSaved(minutes)
      setMessage('Reminders saved for this device.')
    } catch {
      setMessage(
        Notification.permission === 'denied'
          ? 'Allow LoadLight notifications in iPhone Settings.'
          : 'Could not change reminders. Check your connection and sign-in, then retry.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function test() {
    setBusy(true)
    try {
      const sub = await setup?.reg.pushManager.getSubscription()
      const response = await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(desktop ? { registeredPhone: true } : { endpoint: sub?.endpoint }),
      })
      if (response.status === 404) return setMessage('Open LoadLight from your iPhone Home Screen and turn on reminders first.')
      if (response.status === 409) return setMessage('Multiple devices registered. Tap Send test on the iPhone you want to test.')
      if (response.status === 410) return setMessage('Registration expired. Turn reminders off and back on from your iPhone.')
      if (response.status === 403) return setMessage('Sign in again and retry the test.')
      if (response.status === 429)
        return setMessage('Wait a minute between tests.')
      if (!response.ok) throw new Error()
      setMessage('Apple accepted the test. Check Notification Centre on your iPhone.')
    } catch {
      setMessage('Test failed. Turn reminders off and back on, then try again.')
    } finally {
      setBusy(false)
    }
  }

  if (desktop) return (
    <section className="skeu-card p-5 space-y-3 text-sm">
      <h2 className="font-black">iPhone reminders</h2>
      <p>Enable reminders in LoadLight on your iPhone, then send a test here.</p>
      <button type="button" className="vista-btn-secondary" disabled={busy} onClick={test}>Send test to iPhone</button>
      <p role="status">{busy ? 'Sending…' : message}</p>
    </section>
  )
  if (!apple) return null
  return (
    <section className="skeu-card p-5 space-y-3 text-sm">
      <h2 className="font-black">iPhone reminders</h2>
      <p>
        Get the task name and time on your Lock Screen, even when LoadLight
        is closed. Reminders cover scheduled starts and deadlines with a time.
      </p>
      {setup && (
        <>
          <ReminderField device disabled={busy} value={minutes} onChange={n => setMinutes(n ?? 15)} />
          <div className="flex flex-wrap gap-2">
            {saved !== minutes && validReminder(minutes) && (
              <button
                className="glow-button px-4 py-3"
                disabled={busy}
                onClick={() => change(false)}
              >
                {saved ? 'Save reminder' : 'Turn on reminders'}
              </button>
            )}
            {!!saved && (
              <button
                className="vista-btn-secondary px-4 py-3"
                disabled={busy}
                onClick={test}
              >
                Send test
              </button>
            )}
            {!!saved && (
              <button
                className="vista-btn-secondary px-4 py-3"
                disabled={busy}
                onClick={() => change(true)}
              >
                Turn off reminders
              </button>
            )}
          </div>
        </>
      )}
      <p role="status">{busy ? 'Saving…' : message}</p>
    </section>
  )
}
