// LoadLight stores the local clock in the UTC fields of each timestamp.
const dayMs = 86400000
const weekdays = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
]
const months = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]
const index = (list: string[], word: string) =>
  list.findIndex((v) => v === word || v.slice(0, 3) === word)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
function boundary(value: string) {
  const literal = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const named = value.match(/^([a-z]+) (\d{1,2}) (\d{4})$/)
  if (!literal && (!named || index(months, named[1]) < 0)) return null
  const date = literal
    ? value
    : [
        named![3],
        String(index(months, named![1]) + 1).padStart(2, '0'),
        named![2].padStart(2, '0'),
      ].join('-')
  return Number.isFinite(Date.parse(date)) && iso(Date.parse(date)) === date
    ? date
    : null
}
export function parseRepeat(raw: string) {
  let rule = raw.toLowerCase().trim().replace(/\s+/g, ' ')
  const end = rule.match(/ ending (.+)$/)
  const until = end ? boundary(end[1]) : null
  if (end && !until) return null
  if (end) rule = rule.slice(0, end.index)
  const start = rule.match(/ starting (.+)$/)
  const from = start ? boundary(start[1]) : null
  if (start && !from) return null
  if (start) rule = rule.slice(0, start.index)
  if (from && until && from > until) return null
  const time = rule.match(/ (?:at |@ ?)(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?$/)
  let clock = ''
  if (time) {
    const hour = Number(time[1])
    if (time[3] ? hour < 1 || hour > 12 : hour > 23) return null
    clock =
      String(
        time[3] ? (hour % 12) + (time[3] === 'pm' ? 12 : 0) : hour,
      ).padStart(2, '0') +
      ':' +
      (time[2] ?? '00')
    rule = rule.slice(0, time.index)
  }
  if (!rule.startsWith('every ')) return null
  const body = rule.slice(6)
  const base = { clock, until, from }
  const interval = body.match(/^(?:(\d+) )?(day|week|month|year)s?$/)
  if (interval) {
    const count = Number(interval[1] ?? 1)
    if (count < 1 || count > 365) return null
    const unit = interval[2] as 'day' | 'week' | 'month' | 'year'
    return {
      ...base,
      cadence: (
        {
          day: 'daily',
          week: 'weekly',
          month: 'monthly',
          year: 'yearly',
        } as const
      )[unit],
      step: unit === 'week' ? 7 * count : count,
    }
  }
  const days = body.split(/,\s*/).map((s) => index(weekdays, s))
  if (days.every((d) => d >= 0))
    return { ...base, cadence: 'weekly' as const, days }
  const fixed = body.match(/^(\d{1,2})(?:st|nd|rd|th)?(?: ([a-z]+))?$/)
  if (!fixed) return null
  const day = Number(fixed[1])
  if (day < 1 || day > 31) return null
  if (!fixed[2]) return { ...base, cadence: 'monthly' as const, day }
  const month = index(months, fixed[2])
  if (month < 0 || new Date(Date.UTC(2000, month, day)).getUTCMonth() !== month)
    return null
  return { ...base, cadence: 'yearly' as const, day, month }
}

export function nextTodoist(
  raw: string,
  current: string,
  completedDay = current.slice(0, 10),
) {
  const r = parseRepeat(raw)
  if (!r) throw new Error('Unsupported repeat rule')
  const anchor = Date.parse(current.slice(0, 10))
  const earliest = Math.max(
    anchor + dayMs,
    Date.parse(completedDay) + dayMs,
    r.from ? Date.parse(r.from) : 0,
  )
  if (!Number.isFinite(earliest)) throw new Error('Invalid scheduled date')
  const clock = r.clock || current.slice(11, 16)
  const origin = new Date(anchor)
  let candidate = earliest
  if ('days' in r) {
    while (!r.days.includes(new Date(candidate).getUTCDay())) candidate += dayMs
  } else if (r.cadence === 'daily' || r.cadence === 'weekly') {
    const period = r.step * dayMs
    candidate = anchor + Math.ceil((earliest - anchor) / period) * period
  } else {
    const year = origin.getUTCFullYear()
    const month = 'month' in r ? r.month : origin.getUTCMonth()
    const day = 'day' in r ? r.day : origin.getUTCDate()
    const stride =
      ('step' in r ? r.step : 1) * (r.cadence === 'yearly' ? 12 : 1)
    let offset = 0
    do {
      const last = new Date(Date.UTC(year, month + offset + 1, 0)).getUTCDate()
      candidate = Date.UTC(year, month + offset, Math.min(day, last))
      offset += stride
    } while (candidate < earliest)
  }
  const date = iso(candidate)
  if (r.until && date > r.until) return null
  return date + (clock && clock !== '00:00' ? 'T' + clock : '')
}
