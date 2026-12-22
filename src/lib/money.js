// Money helpers for new features. Amounts are stored as integer cents so sums never drift
// (0.1 + 0.2 !== 0.3). The existing receipt math keeps using its own number helpers.

const AMOUNT_PATTERN = /^(\d*)(?:\.(\d{0,2}))?$/

const usdFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const inputFormatter = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Turns what a person types ("1,000", "$25.5", ".75") into integer cents.
// Returns null for empty or invalid input: letters, minus signs, more than two decimals.
export function parseMoneyToCents(input) {
  if (input === null || input === undefined) return null

  const normalized = String(input).replace(/[\s,$]/g, '')
  const match = AMOUNT_PATTERN.exec(normalized)
  if (!match) return null

  const [, whole, fraction = ''] = match
  if (whole === '' && fraction === '') return null

  const cents = Number(whole || '0') * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

// 125050 → "$1,250.50"
export function formatCents(cents) {
  return usdFormatter.format((Number.isFinite(cents) ? cents : 0) / 100)
}

// 125050 → "1,250.50" (what a money input shows after the user leaves the field)
export function formatCentsForInput(cents) {
  return Number.isFinite(cents) ? inputFormatter.format(cents / 100) : ''
}

// 35050 → "350.50": an exact decimal string, never a float (what a receipt line's price holds).
export function centsToDecimal(cents) {
  const whole = Math.floor(cents / 100)
  return `${whole}.${String(cents % 100).padStart(2, '0')}`
}
