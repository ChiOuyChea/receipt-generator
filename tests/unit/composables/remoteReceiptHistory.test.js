import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError } from 'axios'

const receiptsApi = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  restore: vi.fn(),
  nextNumber: vi.fn(),
  productNames: vi.fn(),
  productNameDetails: vi.fn(),
}))
vi.mock('../../../src/api/endpoints', () => ({ receiptsApi }))

const OUTBOX_KEY = 'receipt-pdf-creation-outbox-v1'

const draft = {
  receiptNumber: 'ChiOuy-20261208-2',
  receiptDate: 'Dec 08, 2026',
  receiptDateElderly: '08-12-2026',
  products: [{ id: 'p1', name: 'Case', quantity: '2', unitPrice: '12.5' }],
  customerInfo: {
    customerName: 'Sokha',
    phoneNumber: '012',
    deliveryAddress: 'PP',
    deliveryFee: '2',
    discount: '0',
    fixedTotalPrice: '',
    deliveryService: 'jalat',
    deliveryServiceCustom: '',
    notes: '',
  },
  totals: { subtotal: 25, totalQuantity: 2, deliveryFee: 2, discount: 0, fixedTotal: null, finalTotal: 27 },
  templateType: 'standard',
}

function apiReceipt(id, number, createdAt = '2026-12-08T10:00:00+07:00', extra = {}) {
  return {
    id,
    receipt_number: number,
    issued_on: '2026-12-08',
    template_type: 'standard',
    customer_name: 'Sokha',
    phone: '012',
    delivery_address: 'PP',
    delivery_service: 'jalat',
    delivery_service_custom: '',
    notes: '',
    delivery_fee_cents: 200,
    discount_cents: 0,
    fixed_total_cents: null,
    subtotal_cents: 2500,
    total_quantity: 2,
    final_total_cents: 2700,
    origin: 'app',
    created_at: createdAt,
    created_by: { id: 1, name: 'Chi' },
    items: [{ name: 'Case', quantity: 2, unit_price_cents: 1250 }],
    ...extra,
  }
}

const networkError = () => new AxiosError('Network Error', 'ERR_NETWORK')
const httpError = (status, message = 'Rejected') =>
  new AxiosError(`HTTP ${status}`, 'ERR', {}, null, { status, data: { message }, headers: {}, config: {} })

// The history state is shared module state, so each test gets a fresh copy.
async function freshHistory() {
  vi.resetModules()
  const { useRemoteReceiptHistory } = await import('../../../src/composables/useRemoteReceiptHistory')
  return useRemoteReceiptHistory()
}

beforeEach(() => {
  Object.values(receiptsApi).forEach((fn) => fn.mockReset())
})

describe('API receipt history', () => {
  it('saves a receipt and adds it to the history with the server number', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockImplementation(async (payload) => apiReceipt(payload.id, 'ChiOuy-20261208-3'))

    const { entry, queued } = await history.createReceipt(draft)

    expect(queued).toBe(false)
    expect(entry.receiptNumber).toBe('ChiOuy-20261208-3')
    const payload = receiptsApi.create.mock.calls[0][0]
    expect(payload.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(payload).not.toHaveProperty('client_number')
    expect(history.history.value.map((e) => e.receiptNumber)).toEqual(['ChiOuy-20261208-3'])
    expect(history.getUniqueProductNames()).toEqual(['Case'])
  })

  it('links a receipt made at hand-over to its agreement, once, and only while the note names it', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockImplementation(async (payload) => apiReceipt(payload.id, 'ChiOuy-20261208-4'))
    localStorage.setItem('receipt-pdf-creation-agreement-link', JSON.stringify({ agreementId: 'agr-1', number: 'AGR-0007' }))

    await history.createReceipt({ ...draft, customerInfo: { ...draft.customerInfo, notes: 'Something else' } })
    expect(receiptsApi.create.mock.calls[0][0]).not.toHaveProperty('agreement_id')

    await history.createReceipt({ ...draft, customerInfo: { ...draft.customerInfo, notes: 'Paid in installments · AGR-0007' } })
    expect(receiptsApi.create.mock.calls[1][0].agreement_id).toBe('agr-1')

    await history.createReceipt({ ...draft, customerInfo: { ...draft.customerInfo, notes: 'Paid in installments · AGR-0007' } })
    expect(receiptsApi.create.mock.calls[2][0]).not.toHaveProperty('agreement_id')
  })

  it('keeps a receipt on this device when offline, with the number shown', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockRejectedValue(networkError())

    const { entry, queued } = await history.createReceipt(draft)

    expect(queued).toBe(true)
    expect(entry.receiptNumber).toBe('ChiOuy-20261208-2')
    expect(history.pendingCount.value).toBe(1)
    expect(history.history.value[0]).toMatchObject({ receiptNumber: 'ChiOuy-20261208-2', syncStatus: 'pending' })

    const stored = JSON.parse(localStorage.getItem(OUTBOX_KEY))
    expect(stored).toHaveLength(1)
    expect(stored[0].payload).toMatchObject({ client_number: 'ChiOuy-20261208-2', issued_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  })

  it('sends the date printed on a receipt made offline, with its warranties', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockRejectedValue(networkError())

    await history.createReceipt({
      ...draft,
      issuedOn: '2026-12-08',
      products: [{ ...draft.products[0], warranty: { value: '3', unit: 'month' } }],
    })

    const [{ payload, entry }] = JSON.parse(localStorage.getItem(OUTBOX_KEY))
    expect(payload).toMatchObject({ issued_on: '2026-12-08', items: [{ name: 'Case', warranty_value: 3, warranty_unit: 'month' }] })
    expect(entry).toMatchObject({ issuedOn: '2026-12-08', products: [{ warranty: { value: '3', unit: 'month' } }] })
  })

  it('does not queue a receipt the server refused', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockRejectedValue(httpError(422, 'The phone number field is required.'))

    await expect(history.createReceipt(draft)).rejects.toMatchObject({ response: { status: 422 } })
    expect(history.pendingCount.value).toBe(0)
  })

  it('syncs queued receipts in order, with the same id, once back online', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockRejectedValue(networkError())
    await history.createReceipt(draft)
    await history.createReceipt({ ...draft, receiptNumber: 'ChiOuy-20261208-3' })

    receiptsApi.create.mockReset()
    receiptsApi.create.mockImplementation(async (payload) => apiReceipt(payload.id, payload.client_number, undefined, { origin: 'offline' }))

    expect(await history.syncOutbox()).toBe(2)
    expect(receiptsApi.create.mock.calls.map(([payload]) => payload.client_number)).toEqual(['ChiOuy-20261208-2', 'ChiOuy-20261208-3'])
    expect(history.pendingCount.value).toBe(0)
    expect(localStorage.getItem(OUTBOX_KEY)).toBeNull()
    expect(history.history.value.every((e) => !e.syncStatus)).toBe(true)
  })

  it('stops syncing at a connection problem and keeps the rest', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockRejectedValue(networkError())
    await history.createReceipt(draft)
    await history.createReceipt(draft)

    expect(await history.syncOutbox()).toBe(0)
    expect(history.pendingCount.value).toBe(2)
  })

  it('marks a queued receipt the server refuses and skips it on automatic syncs', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockRejectedValue(networkError())
    await history.createReceipt(draft)

    receiptsApi.create.mockReset()
    receiptsApi.create.mockRejectedValue(httpError(422, 'The phone number field is required.'))
    await history.syncOutbox()

    expect(history.history.value[0]).toMatchObject({ syncStatus: 'failed', syncError: 'The phone number field is required.' })

    receiptsApi.create.mockClear()
    await history.syncOutbox()
    expect(receiptsApi.create).not.toHaveBeenCalled()

    await history.syncOutbox({ includeFailed: true })
    expect(receiptsApi.create).toHaveBeenCalledTimes(1)
  })

  it('loads pages, searches, and ignores stale responses', async () => {
    const history = await freshHistory()
    receiptsApi.list.mockResolvedValueOnce({ items: [apiReceipt('a', 'A'), apiReceipt('b', 'B')], nextCursor: 'c2' })
    await history.refresh()
    expect(history.hasMore.value).toBe(true)

    receiptsApi.list.mockResolvedValueOnce({ items: [apiReceipt('c', 'C'), apiReceipt('b', 'B')], nextCursor: null })
    await history.loadMore()
    expect(receiptsApi.list).toHaveBeenLastCalledWith({ search: '', cursor: 'c2' })
    expect(history.history.value.map((e) => e.id)).toEqual(['a', 'b', 'c'])
    expect(history.hasMore.value).toBe(false)

    let finishSlow
    receiptsApi.list.mockImplementationOnce(() => new Promise((resolve) => (finishSlow = resolve)))
    const slow = history.setSearch('old')
    receiptsApi.list.mockResolvedValueOnce({ items: [apiReceipt('s', 'Sokha')], nextCursor: null })
    await history.setSearch(' sokha ')
    finishSlow({ items: [apiReceipt('x', 'Stale')], nextCursor: null })
    await slow

    expect(receiptsApi.list).toHaveBeenLastCalledWith({ search: 'sokha' })
    expect(history.history.value.map((e) => e.id)).toEqual(['s'])
  })

  it('deletes optimistically and puts the receipt back if the server refuses', async () => {
    const history = await freshHistory()
    receiptsApi.list.mockResolvedValue({ items: [apiReceipt('a', 'A')], nextCursor: null })
    await history.refresh()

    receiptsApi.remove.mockRejectedValueOnce(httpError(403))
    await expect(history.removeEntry('a')).rejects.toBeTruthy()
    expect(history.history.value.map((e) => e.id)).toEqual(['a'])

    receiptsApi.remove.mockResolvedValueOnce({})
    expect(await history.removeEntry('a')).toEqual({ pending: false })
    expect(history.history.value).toEqual([])

    receiptsApi.restore.mockResolvedValueOnce(apiReceipt('a', 'A'))
    await history.restoreEntry('a')
    expect(history.history.value.map((e) => e.id)).toEqual(['a'])
  })

  it('discards a queued receipt without calling the server', async () => {
    const history = await freshHistory()
    receiptsApi.create.mockRejectedValue(networkError())
    const { entry } = await history.createReceipt(draft)

    expect(await history.removeEntry(entry.id)).toEqual({ pending: true })
    expect(receiptsApi.remove).not.toHaveBeenCalled()
    expect(history.pendingCount.value).toBe(0)
  })

  it('suggests product names from the server plus receipts waiting to sync, sorted', async () => {
    const history = await freshHistory()
    receiptsApi.productNameDetails.mockResolvedValue({ names: ['iPhone', 'Charger'], warranties: {} })
    await history.refreshProductNames()
    receiptsApi.create.mockRejectedValue(networkError())
    await history.createReceipt({ ...draft, products: [{ id: 'x', name: 'Airpods', quantity: '1', unitPrice: '99' }] })

    expect(history.getUniqueProductNames()).toEqual(['Airpods', 'Charger', 'iPhone'])
  })

  it('restores the queue saved by an earlier visit', async () => {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify([{ payload: { id: 'q1' }, entry: { id: 'q1', receiptNumber: 'Q-1', products: [] }, queuedAt: '' }]))
    const history = await freshHistory()
    expect(history.pendingCount.value).toBe(1)
    expect(history.history.value[0].receiptNumber).toBe('Q-1')
  })
})

// Auto-fill by product name (plan-warranty.md W4).
describe('the latest warranty for each product name', () => {
  const sale = (products) => ({ ...draft, products })

  it('reads the server list, keyed by name with case ignored', async () => {
    const history = await freshHistory()
    receiptsApi.productNameDetails.mockResolvedValue({
      names: ['iPhone 13', 'Case', 'IPHONE 13'],
      warranties: { 'iPhone 13': { value: 6, unit: 'month' }, 'IPHONE 13': { value: 1, unit: 'year' } },
    })
    await history.refreshProductNames()

    // The list is newest first: "iPhone 13" was sold more recently than "IPHONE 13".
    expect(Object.fromEntries(history.lastWarranties.value)).toEqual({
      'iphone 13': { value: '6', unit: 'month' },
      case: null,
    })
  })

  it('puts receipts waiting on this device and those just saved before the server list', async () => {
    const history = await freshHistory()
    receiptsApi.productNameDetails.mockResolvedValue({ names: ['iPhone 13', 'AirPods'], warranties: { 'iPhone 13': { value: 6, unit: 'month' }, AirPods: { value: 1, unit: 'year' } } })
    await history.refreshProductNames()

    receiptsApi.create.mockImplementation(async (payload) => apiReceipt(payload.id, 'ChiOuy-20261208-3'))
    await history.createReceipt(sale([{ id: 'a', name: 'iPhone 13', quantity: '1', unitPrice: '450', warranty: { value: '3', unit: 'month' } }]))
    receiptsApi.create.mockRejectedValue(networkError())
    await history.createReceipt(sale([{ id: 'b', name: 'AirPods', quantity: '1', unitPrice: '99', warranty: null }]))

    expect(Object.fromEntries(history.lastWarranties.value)).toEqual({
      'iphone 13': { value: '3', unit: 'month' },
      airpods: null,
    })
  })

  // Review of W4: once synced, a receipt made offline left the outbox and was forgotten until the
  // list was fetched again, so auto-fill went back to the older sale.
  it('keeps a receipt made offline once it has synced', async () => {
    const history = await freshHistory()
    receiptsApi.productNameDetails.mockResolvedValue({ names: ['AirPods'], warranties: { AirPods: { value: 6, unit: 'month' } } })
    await history.refreshProductNames()

    receiptsApi.create.mockRejectedValue(networkError())
    await history.createReceipt(sale([
      { id: 'a', name: 'AirPods', quantity: '1', unitPrice: '99', warranty: { value: '1', unit: 'year' } },
      { id: 'b', name: 'Smart watch', quantity: '1', unitPrice: '60', warranty: { value: '3', unit: 'month' } },
    ]))
    receiptsApi.create.mockReset()
    receiptsApi.create.mockImplementation(async (payload) => apiReceipt(payload.id, payload.client_number))
    expect(await history.syncOutbox()).toBe(1)

    expect(history.pendingCount.value).toBe(0)
    expect(Object.fromEntries(history.lastWarranties.value)).toEqual({
      airpods: { value: '1', unit: 'year' },
      'smart watch': { value: '3', unit: 'month' },
    })
    expect(history.getUniqueProductNames()).toEqual(['AirPods', 'Smart watch'])
  })

  it('keeps what it had when the list can\'t be fetched', async () => {
    const history = await freshHistory()
    receiptsApi.productNameDetails.mockResolvedValue({ names: ['iPhone 13'], warranties: { 'iPhone 13': { value: 6, unit: 'month' } } })
    await history.refreshProductNames()
    receiptsApi.productNameDetails.mockRejectedValue(networkError())
    await history.refreshProductNames()

    expect(history.lastWarranties.value.get('iphone 13')).toEqual({ value: '6', unit: 'month' })
    expect(history.getUniqueProductNames()).toEqual(['iPhone 13'])
  })
})
