'use client'

import { useState } from 'react'
import { maxLead, validReminder, reminderLabel } from '@/lib/utils/reminders'

const times = [5, 10, 15, 30, 60, 120, 1440]

export function ReminderField({ value, onChange, device = false, disabled }: {
  value?: number | null
  onChange: (minutes: number | null) => void
  device?: boolean
  disabled?: boolean
}) {
  const [custom, setCustom] = useState(false)
  const manual = custom || (value != null && value !== 0 && !times.includes(value))
  const style = 'input-skeu mt-1 block w-full rounded-lg p-2 text-base'
  return <fieldset disabled={disabled} className="space-y-2 text-sm">
    <label className="block font-bold">{device ? 'Default reminder' : 'Task reminder'}
      <select className={style} value={manual ? 'custom' : value ?? 'default'} onChange={event => {
        const next = event.target.value
        setCustom(next === 'custom')
        onChange(next === 'default' ? null : next === 'custom' ? value || 15 : Number(next))
      }}>
        {!device && <option value="default">Device default</option>}
        {!device && <option value="0">Off for this task</option>}
        {times.map(time => <option key={time} value={time}>{reminderLabel(time)}</option>)}
        <option value="custom">Custom…</option>
      </select>
    </label>
    {manual && <label className="block">Minutes before (1–10,080)
      <input type="number" inputMode="numeric" min={1} max={maxLead} step={1} className={style}
        value={Number.isFinite(value) ? value! : ''} aria-invalid={!validReminder(value)}
        onChange={event => onChange(event.target.valueAsNumber || NaN)} />
    </label>}
    {!validReminder(value) && <p role="alert">Enter a whole number from 1 to 10,080.</p>}
    {!device && <p className="text-xs">For timed starts and deadlines on devices with reminders enabled.</p>}
  </fieldset>
}
