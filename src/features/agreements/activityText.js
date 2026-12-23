import { formatCents } from '../../lib/money'
import { formatRiel } from '../../lib/riel'
import { formatRelativeTime } from '../../lib/time'
import { formatDateElderly } from '../../lib/utils'
import { parseIsoDate } from '../../lib/receiptNumber'
import { scheduleLabel } from './schedule'

// One activity entry as people read it: who did what, with before → after for edits (plan §5.4).
// Shared by the agreement's Activity tab and the Today timeline (Phase 8), so both say the same.

const FIELD_KEYS = {
  title: 'agreements.fields.title',
  model: 'agreements.fields.model',
  total_price_cents: 'agreements.fields.totalPrice',
  buyer_name: 'agreements.fields.buyerName',
  buyer_phone: 'agreements.fields.buyerPhone',
  seller_name: 'agreements.fields.sellerName',
  seller_phone: 'agreements.fields.sellerPhone',
  delivery_days: 'agreements.fields.deliveryDays',
  internal_note: 'agreements.fields.internalNote',
  // Team only (Phase 7): { every, unit } or null before and after.
  payment_schedule: 'schedule.label',
  // Payment edits
  amount_cents: 'payments.form.amount',
  amount_khr: 'payments.form.rielAmount',
  khr_rate: 'payments.form.rate',
  currency: 'payments.form.currency',
  paid_on: 'payments.form.date',
  method: 'payments.form.method',
  method_other: 'payments.form.methodOther',
  note: 'payments.form.note',
}

const MONEY_FIELDS = new Set(['total_price_cents', 'amount_cents'])
const isoDate = (value) => (value ? formatDateElderly(parseIsoDate(value)) : '')

function display(t, field, value) {
  if (field === 'payment_schedule') return value?.every && value?.unit ? scheduleLabel(t, value.every, value.unit) : t('schedule.none')
  if (value === null || value === undefined || value === '') return '—'
  if (MONEY_FIELDS.has(field)) return formatCents(value)
  if (field === 'paid_on') return isoDate(value)
  if (field === 'amount_khr' || field === 'khr_rate') return formatRiel(value)
  if (field === 'method') return t(`payments.methods.${value}`)
  return String(value)
}

// entry: an activity entry from the API ({ id, event, properties, causer, created_at }).
// → { id, event, text, quote, changes: [{ field, label, from, to }], when, exact }
export function describeActivity(entry, { t, locale }) {
  const name = entry.causer?.name ?? t('agreements.activity.system')
  const properties = entry.properties ?? {}
  const changes = Object.entries(properties.changes ?? {}).map(([field, change]) => ({
    field,
    label: t(FIELD_KEYS[field] ?? `agreements.fields.${field}`),
    from: display(t, field, change.old),
    to: display(t, field, change.new),
  }))
  const date = isoDate(
    properties.approved_on ??
      properties.paid_on ??
      properties.paid_in_full_on ??
      properties.sent_on ??
      properties.replied_on ??
      properties.closed_on ??
      properties.refunded_on ??
      properties.handed_over_on ??
      properties.requested_on,
  )
  // Buyer cancels names the money kept, not a payment.
  const amountCents = entry.event === 'buyer_cancelled' ? properties.total_paid_cents : properties.amount_cents
  const amount =
    amountCents === undefined
      ? ''
      : formatCents(amountCents) + (properties.currency === 'KHR' && properties.amount_khr ? ` (${formatRiel(properties.amount_khr)})` : '')
  const copyOf = properties.duplicated_from ?? ''
  const reason = entry.event === 'terminated' && properties.reason ? t(`lifecycle.reasons.${properties.reason}`) : ''
  const key = `agreements.activity.${entry.event}`
  // Slip events say how many photos ("added 3 slip photos"); older entries have no count.
  const slipCount = entry.event.startsWith('payment_slip_') ? (properties.count ?? 1) : null
  // A note or reason written with the step, shown as a quote under it.
  const quote = ['reopened', 'payment_unconfirmed'].includes(entry.event) ? properties.reason : properties.note
  const named = {
    name,
    date,
    amount,
    number: copyOf,
    reason,
    receipt: properties.receipt_number ?? '',
    to: entry.event === 'reopened' && properties.to ? t(`agreements.status.${properties.to}`) : (properties.to ?? ''),
    from: properties.from ?? '',
    model: properties.model ?? '',
  }
  // Payment confirmation (Phase 8): recorded as already checked, or an edit that needs a new check.
  const suffix = [
    copyOf ? ` ${t('agreements.activity.copyOf', { number: copyOf })}` : '',
    entry.event === 'payment_recorded' && properties.confirmed ? ` · ${t('agreements.activity.recordedConfirmed')}` : '',
    entry.event === 'payment_updated' && properties.confirmation_cleared ? ` · ${t('agreements.activity.confirmationCleared')}` : '',
  ].join('')

  return {
    id: entry.id,
    event: entry.event,
    text: (slipCount === null ? t(key, named) : t(key, { ...named, count: slipCount }, slipCount)) + suffix,
    quote: quote || '',
    changes,
    when: formatRelativeTime(entry.created_at, locale),
    exact: new Date(entry.created_at).toLocaleString(locale === 'km' ? 'km-KH' : 'en-GB'),
  }
}
