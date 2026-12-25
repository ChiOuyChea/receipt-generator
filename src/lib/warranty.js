import { localIsoDate, parseIsoDate } from './receiptNumber'
import { formatDate, formatDateElderly } from './utils'

// Product warranty on receipts (plan-warranty.md). A product's warranty is null, or
// { value: '6', unit: 'month' }: the count is kept as typed (a string, like quantity and price), so
// a half-typed box is never lost. The server applies the same rules (app/Support/Warranty.php in receipt-pdf-api):
// keep the two in step.
//
// The warranty starts on the receipt date. Its end date is the last covered day: whole days, or
// calendar months and years that end on the last day of a shorter month
// (31 Jan + 1 month = 28 Feb, 29 Feb + 1 year = 28 Feb), the payment schedule's rule.

// The units, each with its largest count.
export const WARRANTY_UNITS = { day: 365, month: 60, year: 10 }
export const WARRANTY_UNIT_NAMES = Object.keys(WARRANTY_UNITS)

// The one-tap choices, in order.
export const WARRANTY_PRESETS = [
  { value: 7, unit: 'day' },
  { value: 1, unit: 'month' },
  { value: 3, unit: 'month' },
  { value: 6, unit: 'month' },
  { value: 1, unit: 'year' },
]

// What ticking "Warranty" starts with the very first time on a device.
export const DEFAULT_WARRANTY = Object.freeze({ value: '6', unit: 'month' })

// Longest warranty conditions text (the server's Warranty::TERMS_MAX).
export const WARRANTY_TERMS_MAX = 1000

// The last length picked on this device: ticking "Warranty" starts with it.
export const LAST_WARRANTY_KEY = 'receipt-pdf-creation-warranty-last'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

// The count as a whole number, or null when it isn't one ('', '1.5', 'abc').
export function warrantyCount(warranty) {
  const text = String(warranty?.value ?? '').trim()
  return /^\d+$/.test(text) ? Number.parseInt(text, 10) : null
}

export function isValidWarranty(warranty) {
  const max = WARRANTY_UNITS[warranty?.unit]
  const count = warrantyCount(warranty)
  return Boolean(max) && count !== null && count >= 1 && count <= max
}

export const hasWarranty = (product) => isValidWarranty(product?.warranty)

// The conditions a receipt prints (and keeps): the shop's text, only when a product has a warranty.
export function printedWarrantyTerms(products, terms) {
  return (products ?? []).some(hasWarranty) ? String(terms ?? '').trim() : ''
}

// A clean copy ({ value: '6', unit: 'month' }) of a valid warranty, else null. For data that comes
// from storage, the server or another receipt.
export function normalizeWarranty(warranty) {
  return isValidWarranty(warranty) ? { value: String(warrantyCount(warranty)), unit: warranty.unit } : null
}

// '6-month' for a valid warranty, else null. Equal warranties give equal keys.
export function warrantyKey(warranty) {
  return isValidWarranty(warranty) ? `${warrantyCount(warranty)}-${warranty.unit}` : null
}

export const presetKey = (preset) => `${preset.value}-${preset.unit}`

export function presetToWarranty(key) {
  const preset = WARRANTY_PRESETS.find((item) => presetKey(item) === key)
  return preset ? { value: String(preset.value), unit: preset.unit } : null
}

// A count kept within its unit's range, as text ('' when nothing usable was typed).
export function clampWarrantyValue(value, unit) {
  const count = warrantyCount({ value })
  if (count === null) return ''
  return String(Math.min(WARRANTY_UNITS[unit] ?? 1, Math.max(1, count)))
}

// The last covered day (ISO), counted from the receipt date (ISO). Null when either is missing.
export function warrantyEndDate(issuedOnIso, warranty) {
  // parseIsoDate falls back to today for anything else, which would print a wrong end date.
  if (!ISO_DATE.test(issuedOnIso ?? '') || !isValidWarranty(warranty)) return null
  const count = warrantyCount(warranty)
  const date = parseIsoDate(issuedOnIso)

  if (warranty.unit === 'day') {
    date.setDate(date.getDate() + count)
  } else {
    const months = warranty.unit === 'year' ? 12 * count : count
    const day = date.getDate()
    date.setDate(1)
    date.setMonth(date.getMonth() + months)
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    date.setDate(Math.min(day, lastDay))
  }
  return localIsoDate(date)
}

// "6 months", "1 year", "7 days" ('' without a valid warranty).
export function warrantyLength(t, warranty) {
  if (!isValidWarranty(warranty)) return ''
  const count = warrantyCount(warranty)
  return t(`warranty.length.${warranty.unit}`, { count }, count)
}

// The end date as each receipt template prints its own date: Standard "Jun 13, 2027",
// Elderly "13-06-2027".
export function formatWarrantyDate(iso, template = 'standard') {
  if (!ISO_DATE.test(iso ?? '')) return ''
  const date = parseIsoDate(iso)
  return template === 'elderly' ? formatDateElderly(date) : formatDate(date)
}

// The line printed under a product: "Warranty 6 months · until Jun 13, 2027", or just
// "Warranty 6 months" when the receipt date isn't known. '' without a valid warranty.
export function warrantyPrintedText(t, warranty, issuedOnIso, template = 'standard') {
  const length = warrantyLength(t, warranty)
  if (!length) return ''
  const end = warrantyEndDate(issuedOnIso, warranty)
  return end
    ? t('warranty.printed', { length, date: formatWarrantyDate(end, template) })
    : t('warranty.printedNoDate', { length })
}

// How a warranty stands on a given day: { active, daysLeft } (daysLeft < 0 once it has ended).
export function warrantyStatus(endIso, today = localIsoDate()) {
  if (!ISO_DATE.test(endIso ?? '')) return null
  const daysLeft = Math.round((parseIsoDate(endIso) - parseIsoDate(today)) / 86400000)
  return { active: daysLeft >= 0, daysLeft }
}

// ── Sold before (W4) ──────────────────────────────────────────────────────────

// How product names are matched to past sales: trimmed, case ignored.
export const productNameKey = (name) => String(name ?? '').trim().toLocaleLowerCase()

// The warranty on the latest sale of each product name: Map(name key → warranty | null), from
// product lists given newest first (a name's first appearance wins). null = sold last without one.
export function latestWarrantiesByName(productLists, into = new Map()) {
  for (const products of productLists) {
    for (const product of products ?? []) {
      const key = productNameKey(product?.name)
      if (key && !into.has(key)) into.set(key, normalizeWarranty(product.warranty))
    }
  }
  return into
}

// The day a saved receipt's warranties count from: its receipt date, else the day it was made.
export function entryIssuedOn(entry) {
  if (ISO_DATE.test(entry?.issuedOn ?? '')) return entry.issuedOn
  const made = new Date(entry?.createdAt ?? '')
  return Number.isNaN(made.getTime()) ? '' : localIsoDate(made)
}

// Each product on a saved receipt that has a warranty, with its end date and how it stands today:
// [{ product, end, status }].
export function entryWarranties(entry, today = localIsoDate()) {
  const issuedOn = entryIssuedOn(entry)
  return (entry?.products ?? []).flatMap((product) => {
    const end = warrantyEndDate(issuedOn, product?.warranty)
    return end ? [{ product, end, status: warrantyStatus(end, today) }] : []
  })
}

// A saved receipt's warranties at a glance, for its history badge: null without any, else
// { count, active, latestEnd } (active while any product is still covered).
export function receiptWarrantySummary(entry, today = localIsoDate()) {
  const warranties = entryWarranties(entry, today)
  if (!warranties.length) return null
  const latestEnd = warranties.reduce((latest, item) => (item.end > latest ? item.end : latest), '')
  return { count: warranties.length, active: warranties.some((item) => item.status.active), latestEnd }
}

// "182 days left", "Ends today", "Ended" (the warranty.left strings).
export function warrantyTimeLeft(t, status) {
  if (!status) return ''
  if (!status.active) return t('warranty.left.ended')
  return status.daysLeft === 0 ? t('warranty.left.today') : t('warranty.left.days', { count: status.daysLeft }, status.daysLeft)
}

export function loadLastWarranty() {
  try {
    return normalizeWarranty(JSON.parse(localStorage.getItem(LAST_WARRANTY_KEY) ?? 'null')) ?? { ...DEFAULT_WARRANTY }
  } catch {
    return { ...DEFAULT_WARRANTY }
  }
}

export function rememberWarranty(warranty) {
  const clean = normalizeWarranty(warranty)
  if (!clean) return
  try {
    localStorage.setItem(LAST_WARRANTY_KEY, JSON.stringify(clean))
  } catch {
    // Storage full or blocked: ticking falls back to the default.
  }
}
