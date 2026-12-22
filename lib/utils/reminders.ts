export const maxLead = 7 * 24 * 60

export function validReminder(value?: number | null) {
  return value == null || (Number.isInteger(value) && value >= 0 && value <= maxLead)
}

export function reminderLabel(value?: number | null) {
  if (value == null) return 'Device default'
  if (value === 0) return 'Off'
  const [amount, unit] = value % 1440 === 0 ? [value / 1440, 'day']
    : value % 60 === 0 ? [value / 60, 'hour'] : [value, 'minute']
  return amount + ' ' + unit + (amount === 1 ? '' : 's') + ' before'
}
