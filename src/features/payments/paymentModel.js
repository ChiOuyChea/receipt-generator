// Payments in the app (camelCase) and the rules the payment form checks live. The server checks
// the same rules again, with the agreement locked (plan §3.4).
import { formatDateElderly } from '../../lib/utils'
import { localIsoDate, parseIsoDate } from '../../lib/receiptNumber'
import { centsToRiel, MAX_RATE, MIN_RATE, rielToCents } from '../../lib/riel'

export const PAYMENT_METHODS = ['cash', 'aba', 'acleda', 'wing', 'other']
// Quick amounts offered as chips (cents); only those that fit the remaining balance are shown.
export const QUICK_AMOUNTS_CENTS = [1000, 2000, 5000, 10000]
export const EARLIEST_PAYMENT_DATE = '2000-01-01'
export const SLIP_MAX_BYTES = 2 * 1024 * 1024
// Slip photos per payment, at most (the server's AgreementPaymentSlip::MAX_PER_PAYMENT).
export const SLIP_MAX_COUNT = 5

// Payment method as printed on the Khmer confirmation and statement.
export const KHMER_METHODS = { cash: 'សាច់ប្រាក់', aba: 'ABA', acleda: 'ACLEDA', wing: 'Wing', other: 'ផ្សេងៗ' }

function slipsFromApi(data) {
  if (Array.isArray(data.slips)) return data.slips.map((slip) => ({ id: slip.id, url: slip.url }))
  // A server from before several slips sends only the one.
  return data.slip_url ? [{ id: 'slip', url: data.slip_url }] : []
}

// The slip part of a payment form: photos already saved, those to remove, and new ones to add.
// added: [{ key, file, previewUrl }] (previewUrl is an object URL the form revokes).
export function emptySlips(existing = []) {
  return { existing: [...existing], removedIds: [], added: [] }
}

export function slipCount(slips) {
  return slips.existing.length + slips.added.length
}

// Frees the previews of photos not saved (call before the form's slips are replaced).
export function releaseSlipPreviews(slips) {
  slips?.added?.forEach((slip) => URL.revokeObjectURL(slip.previewUrl))
}

export function fromApiPayment(data) {
  return {
    id: data.id,
    agreementId: data.agreement_id,
    number: data.number,
    amountCents: data.amount_cents,
    // Riel payments (Phase 6): the riel received and the rate used; amountCents is what counts.
    currency: data.currency ?? 'USD',
    amountKhr: data.amount_khr ?? null,
    khrRate: data.khr_rate ?? null,
    paidOn: data.paid_on,
    method: data.method ?? null,
    methodOther: data.method_other ?? '',
    note: data.note ?? '',
    // Transfer-slip photos, in the order they were added: [{ id, url }].
    slips: slipsFromApi(data),
    hasSlip: Boolean(data.has_slip) || slipsFromApi(data).length > 0,
    paidAfterCents: data.paid_after_cents,
    remainingAfterCents: data.remaining_after_cents,
    createdBy: data.created_by?.name ?? '',
    updatedBy: data.updated_by?.name ?? '',
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    // Phase 8: the owner checked that the money arrived. Confirmed with no person = confirmed
    // when checks started (or carried over from a swap). `version` goes back when confirming.
    confirmedAt: data.confirmed_at ?? null,
    confirmedBy: data.confirmed_by?.name ?? '',
    confirmedBeforeChecks: Boolean(data.confirmed_before_checks),
    version: data.version ?? null,
    can: { ...NO_PAYMENT_RIGHTS, ...(data.can ?? {}) },
    // Outside an agreement's page (Today, to-confirm queue): which agreement, and when recorded.
    ...(data.agreement ? { agreement: fromPaymentAgreement(data.agreement) } : {}),
    ...(data.recorded_on ? { recordedOn: data.recorded_on, backDated: Boolean(data.back_dated) } : {}),
  }
}

// Before Phase 8 a payment carried only update and delete; the rest default to "no".
const NO_PAYMENT_RIGHTS = { update: false, delete: false, add_slip: false, remove_slip: false, confirm: false, unconfirm: false }

function fromPaymentAgreement(data) {
  return {
    id: data.id,
    number: data.number,
    status: data.status,
    title: data.title ?? '',
    model: data.model ?? '',
    buyerName: data.buyer_name ?? '',
    buyerPhone: data.buyer_phone ?? '',
    totalPriceCents: data.total_price_cents ?? 0,
  }
}

// What the owner checks when confirming (the server's AgreementPayment::CONFIRMED_FIELDS).
const CONFIRMED_FORM_FIELDS = ['currency', 'amountCents', 'amountKhr', 'khrRate', 'paidOn', 'method', 'methodOther']

// Whether saving this form would change what was checked, so the payment needs confirming again.
export function confirmedDetailsChanged(form, payment) {
  if (!payment?.confirmedAt) return false
  const before = formFromPayment(payment)
  const same = (a, b) => (a ?? null) === (b ?? null) || ((a ?? '') === '' && (b ?? '') === '')
  return CONFIRMED_FORM_FIELDS.some((field) => {
    if (field === 'methodOther' && form.method !== 'other' && before.method !== 'other') return false
    if (['amountKhr', 'khrRate'].includes(field) && form.currency !== 'KHR' && before.currency !== 'KHR') return false
    return !same(form[field], before[field])
  })
}

// Payments the owner hasn't confirmed yet, oldest recorded first (the order to check them in).
export function paymentsToConfirm(payments) {
  return payments.filter((payment) => !payment.confirmedAt).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || (a.id < b.id ? -1 : 1))
}

export function emptyPaymentForm({ today = localIsoDate(), amountCents = null } = {}) {
  return { currency: 'USD', amountCents, amountKhr: null, khrRate: null, paidOn: today, method: null, methodOther: '', note: '' }
}

export function formFromPayment(payment) {
  return {
    currency: payment.currency ?? 'USD',
    amountKhr: payment.amountKhr ?? null,
    khrRate: payment.khrRate ?? null,
    amountCents: payment.amountCents,
    paidOn: payment.paidOn,
    method: payment.method,
    methodOther: payment.methodOther,
    note: payment.note,
  }
}

// 35050 → "350.50": an exact decimal string, never a float.
export function centsToDecimal(cents) {
  const whole = Math.floor(cents / 100)
  return `${whole}.${String(cents % 100).padStart(2, '0')}`
}

// The dollar value a riel amount counts for, like the server (PaymentAmount): rounded down. What
// remains is shown in riel rounded down too, and paying that much settles the balance in full, even
// at a rate like 4,123 where rounding down twice would otherwise leave a cent behind.
export function rielValueCents(amountKhr, rate, available = Infinity) {
  const cents = rielToCents(amountKhr, rate)
  if (cents < available && amountKhr >= centsToRiel(available, rate)) return available
  return cents
}

// Payment form → API body.
export function toApiPayment(form) {
  const methodOther = form.method === 'other' ? form.methodOther?.trim() : ''
  const money =
    form.currency === 'KHR'
      ? { currency: 'KHR', amount_khr: form.amountKhr, khr_rate: form.khrRate }
      : { amount: centsToDecimal(form.amountCents) }
  return {
    ...money,
    paid_on: form.paidOn,
    method: form.method || null,
    method_other: methodOther || null,
    note: form.note?.trim() || null,
  }
}

// What this payment may be at most: what remains, plus its own old amount when editing.
export function availableCents(agreement, editing = null) {
  return Math.max(0, (agreement?.remainingCents ?? 0) + (editing?.amountCents ?? 0))
}

// → { amount?: 'required' | 'positive' | 'overRemaining' | 'rielTooSmall', khrRate?: 'rate',
//     paidOn?: 'required' | 'future' | 'tooOld' }
export function validatePaymentForm(form, { available, today = localIsoDate() }) {
  const errors = {}
  if (form.currency === 'KHR') {
    const rateOk = Number.isInteger(form.khrRate) && form.khrRate >= MIN_RATE && form.khrRate <= MAX_RATE
    if (!rateOk) errors.khrRate = 'rate'
    if (form.amountKhr === null || form.amountKhr === undefined) errors.amount = 'required'
    else if (form.amountKhr <= 0) errors.amount = 'positive'
    else if (rateOk && rielValueCents(form.amountKhr, form.khrRate, available) < 1) errors.amount = 'rielTooSmall'
    else if (rateOk && rielValueCents(form.amountKhr, form.khrRate, available) > available) errors.amount = 'overRemaining'
  } else if (form.amountCents === null || form.amountCents === undefined) errors.amount = 'required'
  else if (form.amountCents <= 0) errors.amount = 'positive'
  else if (form.amountCents > available) errors.amount = 'overRemaining'

  if (!form.paidOn) errors.paidOn = 'required'
  else if (form.paidOn > today) errors.paidOn = 'future'
  else if (form.paidOn < EARLIEST_PAYMENT_DATE) errors.paidOn = 'tooOld'
  return errors
}

// Soft warnings that never block saving: dated before the approval, or looks like a double entry.
export function paymentWarnings(form, { approvedOn = null, payments = [], editingId = null } = {}) {
  const duplicate =
    form.amountCents > 0 && form.paidOn
      ? (payments.find((p) => p.id !== editingId && p.amountCents === form.amountCents && p.paidOn === form.paidOn) ?? null)
      : null
  return {
    beforeApproval: Boolean(approvedOn && form.paidOn && form.paidOn < approvedOn),
    duplicate,
  }
}

// Totals after this payment, for the live line in the form.
export function projectBalance(agreement, amountCents, editing = null) {
  const total = agreement?.totalPriceCents ?? 0
  const paid = Math.max(0, (agreement?.totalPaidCents ?? 0) - (editing?.amountCents ?? 0)) + Math.max(0, amountCents ?? 0)
  const remaining = Math.max(0, total - paid)
  return {
    paidCents: paid,
    remainingCents: remaining,
    percent: total > 0 ? Math.min(100, Math.floor((paid * 100) / total)) : 0,
    completes: (amountCents ?? 0) > 0 && total > 0 && paid >= total,
  }
}

// Same order as the server's ledger: date, then when it was recorded, then id.
function compareLedger(a, b) {
  if (a.paidOn !== b.paidOn) return a.paidOn < b.paidOn ? -1 : 1
  const created = (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
  if (created !== 0) return created
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

// Payments with "#N" and the balance after each, recomputed locally (e.g. right after a delete).
export function withLedger(payments, totalPriceCents) {
  let paid = 0
  return [...payments].sort(compareLedger).map((payment, index) => {
    paid += payment.amountCents
    return { ...payment, number: index + 1, paidAfterCents: paid, remainingAfterCents: Math.max(0, totalPriceCents - paid) }
  })
}

// The number a new (or edited) payment on this date would get.
export function numberForDate(payments, paidOn, editingId = null) {
  if (!paidOn) return payments.filter((p) => p.id !== editingId).length + 1
  return payments.filter((p) => p.id !== editingId && p.paidOn <= paidOn).length + 1
}

export function addDaysIso(iso, days) {
  const date = parseIsoDate(iso)
  date.setDate(date.getDate() + days)
  return localIsoDate(date)
}

export function yesterdayIso(today = localIsoDate()) {
  return addDaysIso(today, -1)
}

export function formatIsoDate(iso) {
  return iso ? formatDateElderly(parseIsoDate(iso)) : ''
}

// Clause 2: delivery is due `deliveryDays` after the agreement is paid in full.
export function deliveryDueOn(paidInFullOn, deliveryDays) {
  return paidInFullOn && deliveryDays ? addDaysIso(paidInFullOn, deliveryDays) : null
}

// Whole days from today until an ISO date (negative once it has passed).
export function daysUntil(iso, today = localIsoDate()) {
  if (!iso) return null
  return Math.round((parseIsoDate(iso) - parseIsoDate(today)) / 86400000)
}
