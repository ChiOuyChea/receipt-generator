// Orders (plan-order-histories.md): every saved receipt is an order, with a way to reach the buyer
// and a status.
//
// Status is stored as 'open', 'completed' or 'cancelled'. An open order reads "To deliver", or
// "Ready for pickup" when the buyer collects it at the shop. Receipts saved before orders had a
// status are past sales: completed.

import { localIsoDate, parseIsoDate } from './receiptNumber'
import { formatClock, formatSaleDay } from './time'
import { entryIssuedOn } from './warranty'

// The delivery service of an order the buyer collects: no address and no delivery fee.
export const PICKUP = 'pickup'

const STATUSES = ['open', 'completed', 'cancelled']
const NAMED_SERVICES = ['vireakbutham', 'jalat', 'd2d', PICKUP]

export function isPickup(customerInfo) {
  return customerInfo?.deliveryService === PICKUP
}

// The delivery service as printed and listed ('' for none).
export function deliveryServiceName(t, customerInfo) {
  const service = customerInfo?.deliveryService
  if (service === 'other') return customerInfo.deliveryServiceCustom || ''
  return NAMED_SERVICES.includes(service) ? t(`pdf.services.${service}`) : ''
}

// The customer details as saved. A pickup drops an address and fee typed before it was chosen (the
// form keeps them, in case the choice changes back).
export function savedCustomerInfo(customerInfo) {
  return isPickup(customerInfo) ? { ...customerInfo, deliveryAddress: '', deliveryFee: '0' } : { ...customerInfo }
}

// How a new order starts, as the server decides it: handed over there and then for a pickup or an
// agreement's hand-over receipt, still to deliver otherwise.
export function initialStatus(customerInfo, { handedOver = false } = {}) {
  return handedOver || isPickup(customerInfo) ? 'completed' : 'open'
}

export function orderStatus(entry) {
  return STATUSES.includes(entry?.status) ? entry.status : 'completed'
}

// → { key, tone }: the label (orders.status.<key>) and Badge tone of an order's status.
export function orderStatusBadge(entry) {
  const status = orderStatus(entry)
  if (status === 'completed') return { key: 'completed', tone: 'green' }
  if (status === 'cancelled') return { key: 'cancelled', tone: 'rose' }
  return { key: isPickup(entry.customerInfo) ? 'readyForPickup' : 'toDeliver', tone: 'amber' }
}

// ── Order Histories ─────────────────────────────────────────────────────────

// The status tabs, as the server names them, with their labels (orders.<label>).
export const ORDER_TABS = [
  { value: 'all', label: 'list.all' },
  { value: 'to_deliver', label: 'status.toDeliver' },
  { value: 'ready_for_pickup', label: 'status.readyForPickup' },
  { value: 'completed', label: 'status.completed' },
  { value: 'cancelled', label: 'status.cancelled' },
]

export const SERVICE_FILTERS = [PICKUP, 'vireakbutham', 'jalat', 'd2d', 'other']
export const DATE_FILTERS = ['all', 'today', 'yesterday', 'week', 'month', 'range']

// A date filter → the days it covers, { from, to } ('' for no limit). A week starts on Monday, and
// a range typed the wrong way round is read the right way.
export function dateRange(filter, { from = '', to = '' } = {}, today = localIsoDate()) {
  const back = (days) => {
    const date = parseIsoDate(today)
    date.setDate(date.getDate() - days)
    return localIsoDate(date)
  }
  if (filter === 'today') return { from: today, to: today }
  if (filter === 'yesterday') return { from: back(1), to: back(1) }
  if (filter === 'week') return { from: back((parseIsoDate(today).getDay() + 6) % 7), to: today }
  if (filter === 'month') return { from: `${today.slice(0, 7)}-01`, to: today }
  if (filter === 'range') return from && to && from > to ? { from: to, to: from } : { from, to }
  return { from: '', to: '' }
}

function orderTab(entry) {
  const status = orderStatus(entry)
  if (status !== 'open') return status
  return isPickup(entry.customerInfo) ? 'ready_for_pickup' : 'to_deliver'
}

function matchesOrderSearch(entry, term) {
  if (!term) return true
  const info = entry.customerInfo ?? {}
  if ([entry.receiptNumber, info.customerName, info.phoneNumber].some((value) => String(value ?? '').toLowerCase().includes(term))) return true
  // A phone number, however either one is spaced.
  const digits = /^[0-9+\-\s]+$/.test(term) ? term.replace(/\D/g, '') : ''
  return digits.length >= 3 && String(info.phoneNumber ?? '').replace(/\D/g, '').includes(digits)
}

const cents = (entry) => Math.round((Number(entry.totals?.finalTotal) || 0) * 100)

// Browser-only mode: what the server's GET /receipts?page= answers, from the orders kept in this
// browser (newest first). Cancelled orders count in no total but their own tab's.
export function listLocalOrders(entries, { search = '', status = 'all', service = '', from = '', to = '', page = 1, perPage = 20 } = {}) {
  const term = search.trim().toLowerCase()
  const filtered = (entries ?? []).filter((entry) => {
    const day = entryIssuedOn(entry)
    return matchesOrderSearch(entry, term) && (!service || entry.customerInfo?.deliveryService === service) && (!from || day >= from) && (!to || day <= to)
  })
  const counts = Object.fromEntries(ORDER_TABS.map(({ value }) => [value, value === 'all' ? filtered.length : filtered.filter((entry) => orderTab(entry) === value).length]))
  const matching = status === 'all' ? filtered : filtered.filter((entry) => orderTab(entry) === status)
  const counted = status === 'cancelled' ? matching : matching.filter((entry) => orderStatus(entry) !== 'cancelled')
  const start = (page - 1) * perPage
  const items = matching.slice(start, start + perPage)
  return {
    items,
    page,
    lastPage: Math.max(1, Math.ceil(matching.length / perPage)),
    total: matching.length,
    from: items.length ? start + 1 : null,
    to: items.length ? start + items.length : null,
    orders: counted.length,
    totalCents: counted.reduce((sum, entry) => sum + cents(entry), 0),
    counts,
  }
}

// Left out of every count and total.
export function isCancelled(entry) {
  return orderStatus(entry) === 'cancelled'
}

// "iPhone 15 case × 1, Charger × 2"
export function orderItemsText(entry) {
  return (entry.products ?? []).map((product) => `${product.name} × ${product.quantity}`).join(', ')
}

// When it was made: "Today, 10:42", "Yesterday, 16:20", "18 Dec, 15:48". The day printed on it; the
// clock only when it was saved that same day.
export function orderWhen(t, entry, locale, today = localIsoDate()) {
  const day = entryIssuedOn(entry)
  const label = day === today ? t('orders.list.date.today') : day === dateRange('yesterday', {}, today).from ? t('orders.list.date.yesterday') : formatSaleDay(day, locale)
  const made = new Date(entry.createdAt ?? '')
  return !Number.isNaN(made.getTime()) && localIsoDate(made) === day ? `${label}, ${formatClock(entry.createdAt)}` : label
}
