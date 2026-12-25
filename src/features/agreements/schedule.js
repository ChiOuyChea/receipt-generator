import { parseIsoDate, localIsoDate } from '../../lib/receiptNumber'
import { formatIsoDate } from '../payments/paymentModel'

// Payment schedule (Phase 7, team only): how often the team expects a payment, every N days,
// weeks or months. Never printed and never shown to the buyer. The server works out the next
// payment date and the late / due-soon flags; the same rule is here only to preview a date
// before it is saved (app/Support/PaymentSchedule.php in receipt-pdf-api).

// The units, each with its largest count (as the server).
export const SCHEDULE_UNITS = { day: 365, week: 52, month: 12 }
export const UNIT_NAMES = Object.keys(SCHEDULE_UNITS)

// The chips offered, in order, besides None and Custom.
export const SCHEDULE_PRESETS = [
  { every: 1, unit: 'day' },
  { every: 7, unit: 'day' },
  { every: 2, unit: 'week' },
  { every: 1, unit: 'month' },
]

// What Custom… starts at when there is no schedule yet.
export const CUSTOM_START = { every: 10, unit: 'day' }

export const hasSchedule = (every, unit) => Boolean(every && unit)

// 'none', or '7-day' style; equal schedules give equal keys.
export const scheduleKey = (every, unit) => (hasSchedule(every, unit) ? `${every}-${unit}` : 'none')

export const isPreset = (every, unit) => SCHEDULE_PRESETS.some((preset) => preset.every === every && preset.unit === unit)

// A count kept within its unit's range (null when it isn't a number).
export function clampEvery(value, unit) {
  const count = Number.parseInt(value, 10)
  if (!Number.isFinite(count)) return null
  return Math.min(SCHEDULE_UNITS[unit] ?? 365, Math.max(1, count))
}

// "Every day", "Every 7 days", "Every 2 weeks", "Every month"… ('' without a schedule).
export function scheduleLabel(t, every, unit) {
  return hasSchedule(every, unit) ? t(`schedule.every.${unit}`, { count: every }, every) : ''
}

// "7 days", "2 weeks", "1 month": the interval inside a sentence.
export function intervalLabel(t, every, unit) {
  return hasSchedule(every, unit) ? t(`schedule.interval.${unit}`, { count: every }, every) : ''
}

// The next payment date from a start date (ISO), the server's rule: whole days, or calendar
// months that end on the last day of a shorter month (31 Jan + 1 month = 28 Feb).
export function nextPaymentDate(fromIso, every, unit) {
  if (!fromIso || !hasSchedule(every, unit)) return null
  const date = parseIsoDate(fromIso)
  if (unit === 'month') {
    const day = date.getDate()
    date.setDate(1)
    date.setMonth(date.getMonth() + every)
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    date.setDate(Math.min(day, lastDay))
  } else {
    date.setDate(date.getDate() + (unit === 'week' ? 7 * every : every))
  }
  return localIsoDate(date)
}

// Where an active agreement's next payment counts from: { date, kind: 'approval' | 'payment' },
// the later of approval and the last payment. Null before approval and once it's paid or closed.
export function scheduleFrom(agreement) {
  if (agreement?.status !== 'active' || !agreement.approvedOn) return null
  const last = agreement.lastPaymentOn
  return last && last > agreement.approvedOn ? { date: last, kind: 'payment' } : { date: agreement.approvedOn, kind: 'approval' }
}

export function daysFromToday(iso, today = localIsoDate()) {
  return iso ? Math.round((parseIsoDate(iso) - parseIsoDate(today)) / 86400000) : null
}

// How the next payment stands, from its days left (negative = late):
// { tone: 'late' | 'soon' | 'later', text: '3 days late' | 'Due today' | 'Due in 5 days' }
export const DUE_SOON_DAYS = 2

export function dueStatus(t, days) {
  if (days === null || days === undefined) return null
  if (days < 0) return { tone: 'late', text: t('schedule.late', { count: -days }, -days) }
  return { tone: days <= DUE_SOON_DAYS ? 'soon' : 'later', text: t('schedule.due', { count: days }, days) }
}

export { formatIsoDate }
