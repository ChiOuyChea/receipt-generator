// "ChiOuy-20261208" → "ChiOuy-20261208-2" → "ChiOuy-20261208-3". Used offline, so receipts
// made while the server is unreachable don't all print the same number.
export function bumpReceiptNumber(number) {
  const match = /^(.*-\d{8})(?:-(\d+))?$/.exec(number ?? '')
  if (!match) return number
  return `${match[1]}-${(Number(match[2]) || 1) + 1}`
}

// Today's date on this device as YYYY-MM-DD (local time, not UTC).
export function localIsoDate(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// "2026-12-08" → a Date at local midnight on that day (new Date('2026-12-08') would be UTC).
export function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '')
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date()
}
