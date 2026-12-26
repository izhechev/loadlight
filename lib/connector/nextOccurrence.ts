import { addCalendarUnits, recurrenceStepDays } from '../utils/recurrence'
import { nextTodoist } from '../utils/todoistRepeat'

type Repeat = {
  anchor: string
  wall_now: string
  rule: string | null
  cadence: string
  days: number | null
  hours: number | null
}

// UTC fields represent local clock values, including the end-of-day deadline sentinel.
export function nextOccurrence({ anchor, wall_now, rule, cadence, days, hours }: Repeat) {
  const day = wall_now.slice(0, 10)
  const date = anchor.slice(0, 10)
  if (rule) {
    const next = nextTodoist(rule, anchor, day)
    if (!next) return null
    if (next.slice(11) === anchor.slice(11, 16) || next.length === 10)
      return next.slice(0, 10) + (next.length === 10 ? 'T00:00:00Z' : anchor.slice(10))
    return next + ':00Z'
  }
  if (hours) {
    const period = hours * 3600000
    const start = Date.parse(anchor)
    const steps = Math.max(1, Math.floor((Date.parse(wall_now) - start) / period) + 1)
    return new Date(start + steps * period).toISOString()
  }
  const stride = recurrenceStepDays({ recurring: cadence, recurringDays: days })
  if (stride) {
    const period = stride * 86400000
    const steps = Math.max(1, Math.floor((Date.parse(day) - Date.parse(date)) / period) + 1)
    return new Date(Date.parse(anchor) + steps * period).toISOString()
  }
  if (cadence !== 'monthly' && cadence !== 'yearly') throw new Error('Unsupported cadence')
  const unit = cadence === 'monthly' ? 'month' : 'year'
  let next = date
  do {
    next = addCalendarUnits(next, unit, days || 1)
  } while (next <= day)
  return next + anchor.slice(10)
}
