import { fromApiPayment } from '../payments/paymentModel'
import { fromApiReceipt } from '../../api/adapters/receiptMapping'

// The Today screen's data (Phase 8, plan-phase8-today.md §4): the day as the API sends it, in the
// app's shapes, plus the small pure helpers the screen needs (kept here so they can be tested).

export const METHOD_ORDER = ['cash', 'aba', 'acleda', 'wing', 'other', null]
// "Confirm all" sends this many payments per request (open item §11.5).
export const CONFIRM_BATCH = 100

function fromApiTotals(totals = {}) {
  return {
    paymentCount: totals.payment_count ?? 0,
    recordedCents: totals.recorded_cents ?? 0,
    khrAmount: totals.khr_amount ?? 0,
    khrCents: totals.khr_cents ?? 0,
    toConfirmCount: totals.to_confirm_count ?? 0,
    toConfirmCents: totals.to_confirm_cents ?? 0,
    confirmedCount: totals.confirmed_count ?? 0,
    confirmedCents: totals.confirmed_cents ?? 0,
    receiptCount: totals.receipt_count ?? 0,
    receiptsTotalCents: totals.receipts_total_cents ?? 0,
    byMethod: (totals.by_method ?? []).map((row) => ({
      method: row.method ?? null,
      count: row.count ?? 0,
      totalCents: row.total_cents ?? 0,
      usdCount: row.usd_count ?? 0,
      usdCents: row.usd_cents ?? 0,
      khrCount: row.khr_count ?? 0,
      khrAmount: row.khr_amount ?? 0,
      khrCents: row.khr_cents ?? 0,
      toConfirmCount: row.to_confirm_count ?? 0,
      toConfirmCents: row.to_confirm_cents ?? 0,
    })),
  }
}

// rememberAgreement: turns an API agreement into the app's (and keeps it in the agreements store).
export function fromApiDay(data, { rememberAgreement = (agreement) => agreement } = {}) {
  const followUp = data.follow_up
  const other = data.other_days_to_confirm
  return {
    date: data.date,
    today: data.today,
    isToday: Boolean(data.is_today),
    totals: fromApiTotals(data.totals),
    payments: (data.payments ?? []).map(fromApiPayment),
    paymentsLimit: data.payments_limit ?? 500,
    receipts: (data.receipts ?? []).map(fromApiReceipt),
    followUp: followUp
      ? {
          late: (followUp.late ?? []).map(rememberAgreement),
          lateCount: followUp.late_count ?? 0,
          dueSoon: (followUp.due_soon ?? []).map(rememberAgreement),
          dueSoonCount: followUp.due_soon_count ?? 0,
          otherAttention: { total: 0, ...(followUp.other_attention ?? {}) },
        }
      : null,
    events: data.events ?? [],
    eventsNextCursor: data.events_next_cursor ?? null,
    otherDaysToConfirm: other ? { count: other.count ?? 0, totalCents: other.total_cents ?? 0, oldestRecordedAt: other.oldest_recorded_at ?? null } : null,
  }
}

// Every day the timeline has loaded so far, after a silent refresh: the fresh first page, then
// older entries already shown below it (so "Show more" isn't undone every minute).
export function mergeEvents(fresh, previous) {
  if (!previous?.length) return fresh
  const oldest = fresh.length ? Math.min(...fresh.map((entry) => entry.id)) : Infinity
  return [...fresh, ...previous.filter((entry) => entry.id < oldest)]
}

const SECTION_OF_EVENT = (event) => (event.startsWith('payment_') || ['paid_in_full', 'reopened_balance', 'refunded'].includes(event) ? 'payments' : 'agreements')

// The timeline: activity entries and the day's receipts, newest first. A "Confirm all" (one batch)
// becomes one line. → [{ key, kind: 'event' | 'batch' | 'receipt', at, section, person, ... }]
export function buildTimeline(events, receipts) {
  const items = []
  const batches = new Map()
  for (const entry of events) {
    const person = entry.causer?.name ?? ''
    if (entry.event === 'payment_confirmed' && entry.batch_uuid) {
      const batch = batches.get(entry.batch_uuid)
      if (batch) {
        batch.entries.push(entry)
        batch.totalCents += entry.properties?.amount_cents ?? 0
        continue
      }
      const created = { key: `batch-${entry.batch_uuid}`, kind: 'batch', at: entry.created_at, section: 'payments', person, entries: [entry], totalCents: entry.properties?.amount_cents ?? 0 }
      batches.set(entry.batch_uuid, created)
      items.push(created)
      continue
    }
    items.push({ key: `event-${entry.id}`, kind: 'event', at: entry.created_at, section: SECTION_OF_EVENT(entry.event), person, entry })
  }
  for (const receipt of receipts) {
    items.push({ key: `receipt-${receipt.id}`, kind: 'receipt', at: receipt.createdAt, section: 'receipts', person: receipt.createdBy, receipt })
  }
  // A batch of one is just that entry.
  const flattened = items.map((item) => (item.kind === 'batch' && item.entries.length === 1 ? { ...item, kind: 'event', key: `event-${item.entries[0].id}`, entry: item.entries[0] } : item))
  return flattened.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))
}

// Payments shown with the list's filters: status ('all' | 'open' | 'received') and method
// ('' for any; 'none' for payments with no method).
export function filterPayments(payments, { status = 'all', method = '' } = {}) {
  return payments.filter((payment) => {
    if (status === 'open' && payment.confirmedAt) return false
    if (status === 'received' && !payment.confirmedAt) return false
    if (method === 'none') return !payment.method
    return !method || payment.method === method
  })
}

export function chunk(list, size = CONFIRM_BATCH) {
  const out = []
  for (let index = 0; index < list.length; index += size) out.push(list.slice(index, index + size))
  return out
}

export const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
