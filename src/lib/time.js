const UNITS = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

// Khmer words for when the browser has no Khmer data for relative times (e.g. Edge and Chrome on
// Windows), which would otherwise print English ("today") inside Khmer text.
const KHMER_UNITS = { year: 'ឆ្នាំ', month: 'ខែ', week: 'សប្ដាហ៍', day: 'ថ្ងៃ', hour: 'ម៉ោង', minute: 'នាទី' }

const khmerFormatter = {
  format(value, unit) {
    if (value === 0) return unit === 'day' ? 'ថ្ងៃនេះ' : 'ឥឡូវនេះ'
    if (unit === 'day' && value === -1) return 'ម្សិលមិញ'
    if (unit === 'day' && value === 1) return 'ស្អែក'
    const count = Math.abs(value)
    return value < 0 ? `${count} ${KHMER_UNITS[unit]}មុន` : `ក្នុងរយៈពេល ${count} ${KHMER_UNITS[unit]}`
  },
}

function relativeFormatter(locale) {
  const language = String(locale).toLowerCase()
  if (language.startsWith('km')) {
    let supported = false
    try {
      supported = Intl.RelativeTimeFormat.supportedLocalesOf(['km']).length > 0
    } catch {
      supported = false
    }
    if (!supported) return khmerFormatter
  }
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
}

// "3 days ago" / "3 ថ្ងៃមុន" style text for a past ISO timestamp, in the app's language.
export function formatRelativeTime(iso, locale = 'en', now = Date.now()) {
  if (!iso) return ''
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000)
  const formatter = relativeFormatter(locale)

  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return formatter.format(Math.round(seconds / size), unit)
  }
  return formatter.format(0, 'minute')
}

const DAY_UNITS = [
  ['year', 365],
  ['month', 30],
  ['week', 7],
]

// "today" / "yesterday" / "3 days ago" for a date without a time ("2026-12-08"), counted in
// calendar days on this device, so a payment made today never reads "10 hours ago".
export function formatRelativeDay(isoDate, locale = 'en', today = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate ?? '')
  if (!match) return ''
  const day = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const base = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  const days = Math.round((day - base) / 86400000)
  const formatter = relativeFormatter(locale)

  for (const [unit, size] of DAY_UNITS) {
    if (Math.abs(days) >= size) return formatter.format(Math.round(days / size), unit)
  }
  return formatter.format(days, 'day')
}

// ── Day and clock labels (Phase 8: the Today screen) ───────────────────────────
// Khmer names are written out here: browsers on Windows have no Khmer date data and would print
// "Friday, December 11" inside Khmer text. Digits stay Latin, as in the rest of the app.
const KHMER_WEEKDAYS = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍']
const KHMER_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ']

const isKhmer = (locale) => String(locale).toLowerCase().startsWith('km')

// A calendar day ('2026-12-11'): long "Friday, 11 December 2026" / "ថ្ងៃសុក្រ ទី 11 ខែធ្នូ 2026",
// or short "Fri 11 Dec" / "សុក្រ 11 ធ្នូ".
export function formatDayLabel(isoDate, locale = 'en', { long = true } = {}) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate ?? '')
  if (!match) return ''
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (isKhmer(locale)) {
    const weekday = KHMER_WEEKDAYS[date.getDay()]
    const month = KHMER_MONTHS[date.getMonth()]
    return long ? `ថ្ងៃ${weekday} ទី ${date.getDate()} ខែ${month} ${date.getFullYear()}` : `${weekday} ${date.getDate()} ${month}`
  }
  return date.toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' })
}

// A sale's day, short: "22 Dec" this year, "22 Dec 2025" before ("22 ធ្នូ", "22 ធ្នូ 2025").
export function formatSaleDay(isoDate, locale = 'en', today = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate ?? '')
  if (!match) return ''
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const withYear = date.getFullYear() !== today.getFullYear()
  if (isKhmer(locale)) return `${date.getDate()} ${KHMER_MONTHS[date.getMonth()]}${withYear ? ` ${date.getFullYear()}` : ''}`
  return date.toLocaleDateString('en-GB', withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' })
}

// "16:05", in every language.
export function formatClock(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

// "11 Dec, 16:05" / "11 ធ្នូ 16:05": when something happened, for tooltips and small print.
export function formatDayAndClock(iso, locale = 'en') {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const month = isKhmer(locale) ? KHMER_MONTHS[date.getMonth()] : date.toLocaleDateString('en-GB', { month: 'short' })
  return isKhmer(locale) ? `${date.getDate()} ${month} ${formatClock(iso)}` : `${String(date.getDate()).padStart(2, '0')} ${month}, ${formatClock(iso)}`
}
