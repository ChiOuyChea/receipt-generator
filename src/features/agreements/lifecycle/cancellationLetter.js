import { CANCELLATION_TEXT as T, CONFIRMATION_TEXT } from '../../payments/documentText'
import { formatIsoDate } from '../../payments/paymentModel'
import { formatCents } from '../../../lib/money'
import { formatDateElderly } from '../../../lib/utils'

// Buyer cancels (plan-for-review C2): the letter's values, its model line, its footer and the
// same words as one chat message ("Copy text"). The letter is built from what the server froze
// when the cancellation was saved, or, in the dialog's preview, from the agreement as it is now.

const BRAND = /^insta\s*360\b/i

// The letter says "ម៉ូដែល៖ Insta360 ____": the stored model already starts with the brand
// ("Insta360 X4"), so it's printed as it is; a bare "X4" gets the brand in front.
export function letterModel(model) {
  const value = String(model ?? '').trim()
  if (!value) return T.modelBrand
  return BRAND.test(value) ? value : `${T.modelBrand} ${value}`
}

// The API's `buyer_cancellation` (and the buyer page's `cancellation_letter`) → the letter.
export function fromApiLetter(data) {
  if (!data) return null
  return {
    version: data.version ?? 1,
    number: data.number ?? '',
    buyerName: data.buyer_name ?? '',
    buyerPhone: data.buyer_phone ?? '',
    model: data.model ?? '',
    totalPriceCents: data.total_price_cents ?? 0,
    totalPaidCents: data.total_paid_cents ?? 0,
    requestedOn: data.requested_on ?? null,
    recordedBy: data.recorded_by ?? '',
    recordedAt: data.recorded_at ?? null,
  }
}

// The dialog's preview, before anything is saved: the agreement as it is, on the chosen date.
export function draftLetter(agreement, requestedOn, { recordedBy = '', recordedAt = null } = {}) {
  return {
    version: T.version,
    number: agreement?.number ?? '',
    buyerName: agreement?.buyerName ?? '',
    buyerPhone: agreement?.buyerPhone ?? '',
    model: agreement?.model ?? '',
    totalPriceCents: agreement?.totalPriceCents ?? 0,
    totalPaidCents: agreement?.totalPaidCents ?? 0,
    requestedOn: requestedOn || null,
    recordedBy,
    recordedAt,
  }
}

// "កត់ត្រាដោយ Dara · 22-12-2026 14:05", or whatever part is known (the buyer page has no name).
export function recordedLine(letter) {
  // The API sends microseconds; trimmed to milliseconds, which every browser (Safari too) parses.
  const at = letter?.recordedAt ? new Date(String(letter.recordedAt).replace(/(\.\d{3})\d+/, '$1')) : null
  const time = at && !Number.isNaN(at.getTime()) ? `${formatDateElderly(at)} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : ''
  return [letter?.recordedBy ? `${CONFIRMATION_TEXT.recordedBy} ${letter.recordedBy}` : '', time].filter(Boolean).join(' · ')
}

// The detail lines, label and value, in the letter's order (the agreement number last).
export function letterFacts(letter) {
  return [
    { key: 'buyerName', label: T.buyerName, value: letter.buyerName },
    { key: 'phone', label: T.phone, value: letter.buyerPhone },
    { key: 'model', label: T.model, value: letterModel(letter.model) },
    { key: 'total', label: T.total, value: formatCents(letter.totalPriceCents) },
    { key: 'totalPaid', label: T.totalPaid, value: formatCents(letter.totalPaidCents) },
    { key: 'requestedOn', label: T.requestedOn, value: formatIsoDate(letter.requestedOn) },
    { key: 'number', label: T.number, value: letter.number },
  ]
}

// Point text split around its bold phrase: [{ text, bold }].
export function pointParts(point) {
  if (!point.bold) return [{ text: point.text, bold: false }]
  const at = point.text.indexOf(point.bold)
  if (at < 0) return [{ text: point.text, bold: false }]
  return [
    { text: point.text.slice(0, at), bold: false },
    { text: point.bold, bold: true },
    { text: point.text.slice(at + point.bold.length), bold: false },
  ].filter((part) => part.text)
}

// "Copy text": the owner's wording with the blanks filled, laid out as they wrote it, plus the
// agreement number. The recorded-by footer is for the image only.
export function cancellationLetterText(letter) {
  const facts = letterFacts(letter).map((fact) => `${fact.label} ${fact.value ?? ''}`.trimEnd())
  return [
    T.title,
    T.detailsHeading,
    facts.join('\n'),
    T.contentHeading,
    T.greeting,
    ...T.points.map((point) => `${point.number} ${point.text}`),
    T.thanks,
  ].join('\n\n')
}
