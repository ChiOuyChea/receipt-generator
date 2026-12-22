// Riel ↔ dollar cents, in whole numbers, exactly like the server (app/Support/Riel.php).
// Rates are riel per dollar, e.g. 4,100. Every conversion rounds down, in both directions.

export const MIN_RATE = 1000
export const MAX_RATE = 10000
export const DEFAULT_RATE = 4100

// 410,000 ៛ at 4,100 → 10,000 cents. Rounded down: 40,000 ៛ → $9.75 (not $9.76).
export function rielToCents(riel, rate) {
  if (!(riel > 0) || !(rate > 0)) return 0
  return Math.floor((riel * 100) / rate)
}

// $650.00 at 4,100 → 2,665,000 ៛. Rounded down: $10.01 at 4,123 → 41,271 ៛ (not 41,272).
export function centsToRiel(cents, rate) {
  if (!(cents > 0) || !(rate > 0)) return 0
  return Math.floor((cents * rate) / 100)
}

const rielFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

// 410000 → "410,000៛"
export function formatRiel(riel) {
  return `${rielFormatter.format(Number.isFinite(riel) ? riel : 0)}៛`
}

// What a person types ("410,000", "410000៛") → whole riel, or null.
export function parseRiel(input) {
  const digits = String(input ?? '').replace(/[\s,៛]/g, '')
  if (!/^\d+$/.test(digits)) return null
  const value = Number(digits)
  return Number.isSafeInteger(value) ? value : null
}
