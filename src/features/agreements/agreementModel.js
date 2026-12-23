import { fromApiLetter } from './lifecycle/cancellationLetter'

// The agreement in the app (camelCase) and the rules the editor checks live. The server checks
// the same rules again when approving (plan §3.2).

export const STATUSES = ['draft', 'active', 'paid', 'terminated', 'refunded', 'cancelled', 'swapped']
export const CLOSED_STATUSES = ['terminated', 'refunded', 'cancelled', 'swapped']

// Buyer cancels: closed as Cancelled at the buyer's request, keeping what was paid. The buyer has
// the cancellation letter, so only the owner may reopen it.
export function isBuyerCancelled(agreement) {
  return agreement?.status === 'cancelled' && agreement?.closeReason === 'buyer_request'
}

// The receipt made for it at hand-over, unless that order was cancelled: then a new one may be made,
// which takes its place.
export function hasReceipt(agreement) {
  return Boolean(agreement?.receipt) && agreement.receipt.status !== 'cancelled'
}

// Printed fields, in document order; all are needed to approve.
export const REQUIRED_FIELDS = ['title', 'model', 'totalPrice', 'buyerName', 'buyerPhone', 'sellerName', 'sellerPhone', 'deliveryDays']

const PHONE_PATTERN = /^[0-9+\-\s]{8,20}$/

export function isValidPhone(phone) {
  const value = (phone ?? '').trim()
  return PHONE_PATTERN.test(value) && value.replace(/\D/g, '').length >= 8
}

const API_TO_FIELD = {
  title: 'title',
  model: 'model',
  total_price: 'totalPrice',
  buyer_name: 'buyerName',
  buyer_phone: 'buyerPhone',
  seller_name: 'sellerName',
  seller_phone: 'sellerPhone',
  delivery_days: 'deliveryDays',
  internal_note: 'internalNote',
  title_is_custom: 'titleIsCustom',
  // The payment schedule's two parts are one field in the app (Phase 7).
  payment_every: 'paymentSchedule',
  payment_unit: 'paymentSchedule',
}

export const fieldFromApi = (name) => API_TO_FIELD[name] ?? name

export function fromApiAgreement(data) {
  return {
    id: data.id,
    number: data.number,
    status: data.status,
    templateVersion: data.template_version,
    title: data.title ?? '',
    titleIsCustom: Boolean(data.title_is_custom),
    model: data.model ?? '',
    totalPriceCents: data.total_price_cents,
    buyerName: data.buyer_name ?? '',
    buyerPhone: data.buyer_phone ?? '',
    sellerName: data.seller_name ?? '',
    sellerPhone: data.seller_phone ?? '',
    deliveryDays: data.delivery_days,
    internalNote: data.internal_note ?? '',
    // Payment schedule (Phase 7, team only) and the next payment the server works out from it.
    paymentEvery: data.payment_every ?? null,
    paymentUnit: data.payment_unit ?? null,
    nextPaymentOn: data.next_payment_on ?? null,
    nextPaymentDays: data.next_payment_days ?? null,
    approvedOn: data.approved_on,
    approvedBy: data.approved_by?.name ?? '',
    // Balance, always derived by the server from the payments (plan §3.3).
    totalPaidCents: data.total_paid_cents ?? 0,
    remainingCents: data.remaining_cents ?? data.total_price_cents ?? 0,
    progressPct: data.progress_pct ?? 0,
    paymentCount: data.payment_count ?? 0,
    lastPaymentOn: data.last_payment_on ?? null,
    paidInFullOn: data.paid_in_full_on ?? null,
    deliveryDueOn: data.delivery_due_on ?? null,
    handedOverOn: data.handed_over_on ?? null,
    handedOverBy: data.handed_over_by?.name ?? '',
    // Clause outcomes and what needs attention (plan §3.3).
    attention: data.attention ?? [],
    activityAnchor: data.activity_anchor ?? null,
    reminderDueFrom: data.reminder_due_from ?? null,
    reminderSentOn: data.reminder_sent_on ?? null,
    replyBy: data.reply_by ?? null,
    replyDaysLeft: data.reply_days_left ?? null,
    buyerRepliedOn: data.buyer_replied_on ?? null,
    deliveryDaysLeft: data.delivery_days_left ?? null,
    closedOn: data.closed_on ?? null,
    closeReason: data.close_reason ?? null,
    closeNote: data.close_note ?? '',
    refundAmountCents: data.refund_amount_cents ?? null,
    refundMethod: data.refund_method ?? null,
    // Buyer cancels: the letter's frozen values, who recorded it and when (null otherwise).
    buyerCancellation: fromApiLetter(data.buyer_cancellation),
    receipt: data.receipt ?? null,
    // Clause 5 model swap (Phase 6): { id, number } of the other agreement.
    swappedFrom: data.swapped_from ?? null,
    // Buyer link (Phase 6): the secret token while the link is on.
    shareToken: data.share_token ?? null,
    swappedTo: data.swapped_to ?? null,
    createdBy: data.created_by?.name ?? '',
    updatedBy: data.updated_by?.name ?? '',
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    lockVersion: data.lock_version,
    missingFields: (data.missing_fields ?? []).map(fieldFromApi),
    editableFields: (data.editable_fields ?? []).map(fieldFromApi),
    can: data.can ?? {},
  }
}

// Editor form → PUT/POST body (only the fields the person fills in).
export function toApiContent(form) {
  return {
    title: form.titleIsCustom ? form.title : form.model,
    title_is_custom: form.titleIsCustom,
    model: form.model,
    total_price: form.totalPriceCents === null || form.totalPriceCents === undefined ? null : form.totalPriceCents / 100,
    buyer_name: form.buyerName,
    buyer_phone: form.buyerPhone,
    seller_name: form.sellerName,
    seller_phone: form.sellerPhone,
    delivery_days: form.deliveryDays,
    internal_note: form.internalNote,
    // Both or neither (the server refuses half a schedule).
    payment_every: form.paymentEvery && form.paymentUnit ? form.paymentEvery : null,
    payment_unit: form.paymentEvery && form.paymentUnit ? form.paymentUnit : null,
  }
}

// Same checks as the server's missingFields(), for the live completeness meter.
export function missingFields(form) {
  const title = form.titleIsCustom ? form.title : form.model
  const checks = {
    title: Boolean(title?.trim()),
    model: Boolean(form.model?.trim()),
    totalPrice: Number(form.totalPriceCents) > 0,
    buyerName: Boolean(form.buyerName?.trim()),
    buyerPhone: isValidPhone(form.buyerPhone),
    sellerName: Boolean(form.sellerName?.trim()),
    sellerPhone: isValidPhone(form.sellerPhone),
    deliveryDays: Number.isInteger(form.deliveryDays) && form.deliveryDays >= 1 && form.deliveryDays <= 365,
  }
  return REQUIRED_FIELDS.filter((field) => !checks[field])
}

export function emptyForm(defaults = {}) {
  return {
    title: '',
    titleIsCustom: false,
    model: '',
    totalPriceCents: null,
    buyerName: '',
    buyerPhone: '',
    sellerName: defaults.sellerName ?? '',
    sellerPhone: defaults.sellerPhone ?? '',
    deliveryDays: defaults.deliveryDays ?? 7,
    internalNote: '',
    paymentEvery: defaults.paymentEvery ?? null,
    paymentUnit: defaults.paymentUnit ?? null,
  }
}

export function formFromAgreement(agreement) {
  return {
    title: agreement.title,
    titleIsCustom: agreement.titleIsCustom,
    model: agreement.model,
    totalPriceCents: agreement.totalPriceCents,
    buyerName: agreement.buyerName,
    buyerPhone: agreement.buyerPhone,
    sellerName: agreement.sellerName,
    sellerPhone: agreement.sellerPhone,
    deliveryDays: agreement.deliveryDays,
    internalNote: agreement.internalNote,
    paymentEvery: agreement.paymentEvery ?? null,
    paymentUnit: agreement.paymentUnit ?? null,
  }
}

// Something worth saving was typed (seller and delivery days are pre-filled defaults).
export function hasMeaningfulInput(form) {
  return Boolean(form.model?.trim() || form.totalPriceCents || form.buyerName?.trim() || form.buyerPhone?.trim() || form.internalNote?.trim() || (form.titleIsCustom && form.title?.trim()))
}
