import { http } from './http'

// Thin wrappers around /api/v1 (plan §4.5). They return the resource (`data`), not the response.

const unwrap = (response) => response.data.data

// Numbered-page details from a list's meta, when the request asked for a `page`.
const pageInfo = (meta) =>
  meta?.total === undefined
    ? {}
    : { page: meta.current_page, lastPage: meta.last_page, total: meta.total, perPage: meta.per_page, from: meta.from ?? null, to: meta.to ?? null }

export const authApi = {
  me: () => http.get('/me', { skipAuthRedirect: true }).then(unwrap),
  login: ({ username, password, remember }) =>
    http.post('/auth/login', { username, password, remember }, { skipAuthRedirect: true }).then(unwrap),
  logout: () => http.post('/auth/logout', null, { skipAuthRedirect: true }),
  changePassword: (payload) => http.put('/me/password', payload).then(unwrap),
}

export const shopApi = {
  get: () => http.get('/shop').then(unwrap),
  update: (payload) => http.put('/shop', payload).then(unwrap),
  uploadLogo: (file) => {
    const form = new FormData()
    form.append('logo', file, file.name || 'logo.jpg')
    return http.post('/shop/logo', form).then(unwrap)
  },
  deleteLogo: () => http.delete('/shop/logo').then(unwrap),
}

export const receiptsApi = {
  // Order Histories: numbered pages, with the total of everything that matches and each tab's count.
  // status: 'all' or a tab · from, to: 'YYYY-MM-DD' ('' for no limit)
  orders: ({ search, status, service, from, to, page = 1, perPage = 20 } = {}) =>
    http
      .get('/receipts', {
        params: {
          page,
          per_page: perPage,
          search: search || undefined,
          status: status && status !== 'all' ? status : undefined,
          service: service || undefined,
          from: from || undefined,
          to: to || undefined,
        },
      })
      .then(({ data: { data, meta } }) => ({
        items: data,
        page: meta.current_page,
        lastPage: meta.last_page,
        total: meta.total,
        from: meta.from,
        to: meta.to,
        orders: meta.totals.orders,
        totalCents: meta.totals.total_cents,
        counts: meta.status_counts,
      })),
  get: (id) => http.get(`/receipts/${id}`).then(unwrap),
  create: (payload) => http.post('/receipts', payload).then(unwrap),
  // status: 'open' | 'completed' | 'cancelled' → the receipt
  setStatus: (id, status) => http.put(`/receipts/${id}/status`, { status }).then(unwrap),
  remove: (id) => http.delete(`/receipts/${id}`),
  restore: (id) => http.post(`/receipts/${id}/restore`).then(unwrap),
  nextNumber: () => http.get('/receipts/next-number').then((response) => response.data.data.receipt_number),
  productNames: () => http.get('/receipts/product-names').then(unwrap),
  // → { names, warranties }: the names, plus the warranty on the latest sale of each name that had
  // one ({ "iPhone 13": { value: 6, unit: 'month' } }), for auto-filling a product's warranty.
  productNameDetails: () =>
    http
      .get('/receipts/product-names')
      .then((response) => ({ names: response.data.data, warranties: response.data.warranties ?? {} })),
}

// The product list. Saves are multipart (the photo); an edit is POSTed with `_method=PUT`, as PHP
// reads uploaded files only from POST requests.
function productForm(fields, photo, method) {
  const form = new FormData()
  if (method) form.append('_method', method)
  for (const [key, value] of Object.entries(fields)) form.append(key, value ?? '')
  if (photo) form.append('photo', photo, photo.name || 'product.jpg')
  return form
}

export const productsApi = {
  list: () => http.get('/products').then(unwrap),
  create: (fields, photo) => http.post('/products', productForm(fields, photo)).then(unwrap),
  update: (id, fields, photo) =>
    photo ? http.post(`/products/${id}`, productForm(fields, photo, 'PUT')).then(unwrap) : http.put(`/products/${id}`, fields).then(unwrap),
  hide: (id) => http.post(`/products/${id}/hide`).then(unwrap),
  restore: (id) => http.post(`/products/${id}/restore`).then(unwrap),
  // Names on past receipts not linked to a product, per spelling (P4 import).
  pastSales: () => http.get('/products/past-sales').then(unwrap),
  // → { data: every product, created, linked }
  import: (payload) => http.post('/products/import', payload).then((response) => response.data),
}

export const agreementsApi = {
  // → { items, nextCursor }; with `page`, also { page, lastPage, total, perPage, from, to }.
  // status: all | draft | active | paid | closed; attention: a flag, any or delivery;
  // sort: recent | remaining | paid | inactive | next_payment
  list: ({ status, search, cursor, page, perPage, attention, sort } = {}) =>
    http
      .get('/agreements', {
        params: {
          status: status && status !== 'all' ? status : undefined,
          search: search || undefined,
          cursor: cursor || undefined,
          page: page || undefined,
          per_page: perPage || undefined,
          attention: attention || undefined,
          sort: sort && sort !== 'recent' ? sort : undefined,
        },
      })
      .then((response) => ({ items: response.data.data, nextCursor: response.data.meta?.next_cursor ?? null, ...pageInfo(response.data.meta) })),
  summary: () => http.get('/agreements/summary').then(unwrap),
  // Models used before, with their latest price (Phase 7b). `except`: the agreement being edited.
  models: ({ search = '', except = null, limit } = {}) =>
    http.get('/agreements/models', { params: { search: search || undefined, except: except || undefined, limit } }).then(unwrap),
  get: (id) => http.get(`/agreements/${id}`).then(unwrap),
  create: (payload) => http.post('/agreements', payload).then(unwrap),
  update: (id, payload) => http.put(`/agreements/${id}`, payload).then(unwrap),
  // payload: { approved_on, consent, first_payment? }
  approve: (id, payload) => http.post(`/agreements/${id}/approve`, payload).then(unwrap),
  revertToDraft: (id) => http.post(`/agreements/${id}/revert-to-draft`).then(unwrap),
  duplicate: (id) => http.post(`/agreements/${id}/duplicate`).then(unwrap),
  remove: (id) => http.delete(`/agreements/${id}`),
  restore: (id) => http.post(`/agreements/${id}/restore`).then(unwrap),
  activity: (id) => http.get(`/agreements/${id}/activity`).then(unwrap),
  // Clause outcomes (plan §3.1): action is one of reminders, buyer-replied, terminate, refund,
  // cancel, reopen, hand-over, undo-hand-over.
  transition: (id, action, payload = {}) => {
    // Turning something off is a DELETE on the same address.
    const deletes = { 'undo-hand-over': 'hand-over', unshare: 'share' }
    const request = deletes[action] ? http.delete(`/agreements/${id}/${deletes[action]}`) : http.post(`/agreements/${id}/${action}`, payload)
    return request.then(unwrap)
  },
}

// Agreement wording versions (Phase 6). Version 1 is built into the app.
export const templatesApi = {
  // → { versions: [{ version, content, note, created_by, created_at }], latestVersion }
  list: () => http.get('/agreement-templates', { skipAuthRedirect: true }).then((response) => ({ versions: response.data.data, latestVersion: response.data.meta?.latest_version ?? 1 })),
  publish: (content, note) => http.post('/agreement-templates', { content, note }).then(unwrap),
}

// The buyer's read-only page: no login (Phase 6).
export const publicApi = {
  agreement: (token) => http.get(`/public/agreements/${token}`, { skipAuthRedirect: true, skipForbiddenToast: true }).then(unwrap),
}

// Customers: phone numbers seen on agreements and receipts (Phase 6).
export const customersApi = {
  // → { items, nextCursor }, newest activity first; with `page`, also { page, lastPage, total, … }
  list: ({ search, cursor, page, perPage } = {}) =>
    http
      .get('/customers', { params: { search: search || undefined, cursor: cursor || undefined, page: page || undefined, per_page: perPage || undefined } })
      .then((response) => ({ items: response.data.data, nextCursor: response.data.meta?.next_cursor ?? null, ...pageInfo(response.data.meta) })),
  get: (phoneKey) => http.get(`/customers/${phoneKey}`).then(unwrap),
  // → [{ phone_key, name, phone }] for the agreement editor
  suggestions: (q) => http.get('/customers/suggestions', { params: { q } }).then(unwrap),
}

export const trashApi = {
  // → { agreements: [...], receipts: [...] }, newest first (owner)
  list: () => http.get('/trash').then(unwrap),
  destroyAgreement: (id) => http.delete(`/trash/agreements/${id}`),
  destroyReceipt: (id) => http.delete(`/trash/receipts/${id}`),
}

// Payment changes resolve to { data: payment | null, agreement, payments }: the payment, the
// agreement with its new totals, and the whole list (a back-dated payment renumbers the others).
const full = (response) => response.data

function appendSlips(form, slips) {
  slips.forEach((slip, index) => form.append('slips[]', slip, slip.name || `slip-${index + 1}.jpg`))
  return form
}

function paymentForm(fields, slips) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value !== null && value !== undefined) form.append(key, value)
  }
  return appendSlips(form, slips)
}

export const paymentsApi = {
  list: (agreementId) => http.get(`/agreements/${agreementId}/payments`).then(unwrap),
  // payload: { id, amount, paid_on, method, method_other, note }; the id makes a retry safe.
  // slips: File[] sent along (multipart), stored in that order.
  create: (agreementId, payload, slips = []) =>
    http.post(`/agreements/${agreementId}/payments`, slips.length ? paymentForm(payload, slips) : payload).then(full),
  update: (id, payload) => http.put(`/payments/${id}`, payload).then(full),
  remove: (id) => http.delete(`/payments/${id}`).then(full),
  restore: (id) => http.post(`/payments/${id}/restore`).then(full),
  // Adds photos after the ones the payment has (5 at most in all).
  addSlips: (id, slips) => http.post(`/payments/${id}/slips`, appendSlips(new FormData(), slips)).then(full),
  // Removes one photo; one already gone counts as removed.
  removeSlip: (id, slipId) => http.delete(`/payments/${id}/slips/${slipId}`).then(full),

  // Payment confirmation (Phase 8, owner only): the money arrived. `version` is the payment's
  // details as shown; if they changed since, the server answers 409 with the payment as it is now.
  // Both resolve to { data: payment, payments } (balances don't move, so no agreement).
  confirm: (id, version) => http.post(`/payments/${id}/confirm`, { version }).then(full),
  unconfirm: (id, reason = null) => http.delete(`/payments/${id}/confirm`, { data: reason ? { reason } : {} }).then(full),
  // items: [{ id, version }] (at most 100) → { confirmed: [...], skipped: [{ id, reason }] }
  confirmMany: (items) => http.post('/payments/confirm', { items }).then(unwrap),
  // Every unconfirmed payment, oldest recorded first → { data: [...], meta: { next_cursor } }
  toConfirm: ({ cursor, perPage } = {}) =>
    http.get('/payments/to-confirm', { params: { cursor: cursor || undefined, per_page: perPage || undefined } }).then(full),
  // → { count, total_cents, oldest_recorded_at }
  toConfirmSummary: () => http.get('/payments/to-confirm/summary').then(unwrap),
}

// The Today screen (Phase 8): one day's payments, receipts, timeline and totals in one request.
// date: 'YYYY-MM-DD', or null for today by the server's clock.
export const dayApi = {
  get: (date = null) => http.get('/day', { params: { date: date || undefined } }).then(unwrap),
  // More of the day's timeline: entries older than `cursor` → { data, meta: { next_cursor } }
  events: (date, cursor) => http.get('/day/events', { params: { date: date || undefined, cursor } }).then(full),
}

export const importApi = {
  // Entries exactly as the old app kept them in this browser → { imported, skipped, failed }
  receipts: (entries) => http.post('/import/receipts', { receipts: entries }).then(unwrap),
  // This browser's products, multipart with their photos → { created, matched, skipped, failed, ids }
  products: (form) => http.post('/import/products', form).then(unwrap),
}

export const usersApi = {
  list: () => http.get('/users').then(unwrap),
  create: (payload) => http.post('/users', payload).then(unwrap),
  update: (id, payload) => http.patch(`/users/${id}`, payload).then(unwrap),
  resetPassword: (id, password) => http.post(`/users/${id}/reset-password`, { password }).then(unwrap),
}
