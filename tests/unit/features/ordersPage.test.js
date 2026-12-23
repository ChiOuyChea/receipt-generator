import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, shallowRef } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '../../../src/App.vue'
import { createAppRouter } from '../../../src/router'
import { initStorePersistence } from '../../../src/stores/persistence'
import { createProduct, useReceiptStore } from '../../../src/stores/receiptStore'
import { RECEIPT_HISTORY_KEY } from '../../../src/api/adapters/receiptHistoryLocal'
import { reloadLocalReceiptHistoryForTests } from '../../../src/composables/useReceiptHistory'
import { dismissToast } from '../../../src/composables/useToast'
import { localIsoDate } from '../../../src/lib/receiptNumber'
import { resetOrdersViewForTests } from '../../../src/features/orders/OrdersPage.vue'
import { createTestI18n, flushPromises } from '../../helpers'

// Order Histories and an order's page (plan-order-histories.md O3), browser-only mode.

const pdf = vi.hoisted(() => ({ generatePdf: null, copyAsImage: null }))
vi.mock('../../../src/composables/usePdfGenerator', async (importOriginal) => ({
  ...(await importOriginal()),
  usePdfGenerator: () => ({
    isGenerating: shallowRef(false),
    isCopying: shallowRef(false),
    generatePdf: (...args) => pdf.generatePdf(...args),
    copyAsImage: (...args) => pdf.copyAsImage(...args),
  }),
}))

// One moment for them all: the list keeps the order they're written in.
const NOW = Date.now()
const daysAgo = (days) => {
  const date = new Date(NOW)
  date.setDate(date.getDate() - days)
  return date
}
function order(id, extra = {}, { days = 0, customer = {}, total = 10 } = {}) {
  const made = daysAgo(days)
  return {
    id,
    receiptNumber: `N-${id}`,
    receiptDate: 'Dec 23, 2026',
    issuedOn: localIsoDate(made),
    createdAt: made.toISOString(),
    templateType: 'standard',
    status: 'open',
    products: [{ id: `${id}-1`, name: 'Clear case', quantity: '2', unitPrice: '5', warranty: null }],
    customerInfo: { customerName: 'Sokha', phoneNumber: '012 345 678', deliveryAddress: 'Street 271', deliveryFee: '0', discount: '0', fixedTotalPrice: '', deliveryService: 'jalat', deliveryServiceCustom: '', notes: '', ...customer },
    totals: { subtotal: total, totalQuantity: 2, deliveryFee: 0, discount: 0, fixedTotal: null, finalTotal: total },
    ...extra,
  }
}

let wrapper
let router
beforeEach(() => {
  resetOrdersViewForTests()
  dismissToast()
  pdf.generatePdf = vi.fn(async () => {})
  pdf.copyAsImage = vi.fn(async () => 'copied')
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

async function open(path, orders) {
  localStorage.setItem(RECEIPT_HISTORY_KEY, JSON.stringify(orders))
  reloadLocalReceiptHistoryForTests()
  const pinia = createPinia()
  router = createAppRouter(createMemoryHistory())
  wrapper = mount(App, { global: { plugins: [pinia, createTestI18n(), router] }, attachTo: document.body })
  initStorePersistence(pinia)
  await router.push(path)
  await router.isReady()
  await vi.dynamicImportSettled()
  await flushPromises()
  return { receipt: useReceiptStore(pinia) }
}

const $ = (selector) => document.querySelector(selector)
const rows = () => [...document.querySelectorAll('[data-order]')].map((node) => node.dataset.order)
const button = (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text)
const tab = (label) => [...document.querySelectorAll('[role="tab"]')].find((node) => node.textContent.trim().startsWith(label))
const saved = () => JSON.parse(localStorage.getItem(RECEIPT_HISTORY_KEY))
const totals = () => $('[data-order-totals]').textContent.replace(/\s+/g, ' ').trim()
async function click(element) {
  element.click()
  await flushPromises()
  await vi.dynamicImportSettled()
}
async function choose(selector, value) {
  const element = $(selector)
  element.value = value
  element.dispatchEvent(new Event('input'))
  element.dispatchEvent(new Event('change'))
  await flushPromises()
}

const SHOP = [
  order('a', {}, { total: 10 }),
  order('b', { status: 'completed' }, { customer: { deliveryService: 'pickup', phoneNumber: '', customerName: '' }, total: 20 }),
  order('c', {}, { days: 1, customer: { deliveryService: 'pickup', customerName: 'Dara', phoneNumber: '098 765 432' }, total: 30 }),
  order('d', { status: 'cancelled' }, { days: 40, total: 100 }),
  // Saved before orders had a status.
  order('e', { status: undefined }, { days: 41, total: 5 }),
]

describe('Order Histories', () => {
  it('lists every order with its tab counts, leaving cancelled ones out of the total', async () => {
    await open('/orders', SHOP)
    expect($('h1').textContent).toBe('Order Histories')
    expect($('[data-section-switch] [aria-current="page"]').textContent.trim()).toBe('Order Histories')
    expect(rows()).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect([...document.querySelectorAll('[role="tab"]')].map((node) => node.textContent.replace(/\s+/g, ' ').trim())).toEqual(['All 5', 'To deliver 1', 'Ready for pickup 1', 'Completed 2', 'Cancelled 1'])
    expect(totals()).toBe('4 orders · $65.00Cancelled orders not counted')
    expect($('[data-order="b"]').textContent).toContain('Walk-in')
    expect($('[data-order="b"]').textContent).toContain('Self pickup')
    expect($('[data-order="c"]').textContent).toContain('Yesterday')

    await click(tab('Cancelled'))
    expect(rows()).toEqual(['d'])
    expect(totals()).toBe('1 order · $100.00')
  })

  it('filters by date and delivery, and clears both', async () => {
    await open('/orders', SHOP)
    await choose('[data-order-date]', 'today')
    expect(rows()).toEqual(['a', 'b'])
    await choose('[data-order-service]', 'pickup')
    expect(rows()).toEqual(['b'])
    await choose('[data-order-date]', 'yesterday')
    expect(rows()).toEqual(['c'])
    await choose('[data-order-service]', 'd2d')
    expect(rows()).toEqual([])
    await click($('[data-clear-filters]'))
    expect(rows()).toHaveLength(5)

    await choose('[data-order-date]', 'range')
    // Typed the wrong way round.
    await choose('[data-order-from]', localIsoDate(daysAgo(39)))
    await choose('[data-order-to]', localIsoDate(daysAgo(40)))
    expect(rows()).toEqual(['d'])
  })

  it('finds a phone number however it is spaced', async () => {
    await open('/orders', SHOP)
    $('[data-order-search]').value = '098765'
    $('[data-order-search]').dispatchEvent(new Event('input'))
    await new Promise((resolve) => setTimeout(resolve, 350))
    await flushPromises()
    expect(rows()).toEqual(['c'])
  })

  it('completes an open order from its row, with Undo', async () => {
    await open('/orders', SHOP)
    expect($('[data-order="b"] [data-order-complete]')).toBeNull()
    await click($('[data-order="a"] [data-order-complete]'))
    expect(saved().find((entry) => entry.id === 'a').status).toBe('completed')
    expect($('[data-order="a"] [data-order-status]').textContent.trim()).toBe('Completed')
    await click(button('Undo'))
    expect($('[data-order="a"] [data-order-status]').textContent.trim()).toBe('To deliver')
  })

  it('copies the image and downloads the PDF from the row', async () => {
    await open('/orders', SHOP)
    await click($('[data-order="a"] [data-order-copy]'))
    expect(pdf.copyAsImage.mock.calls[0][3]).toEqual({ filename: 'N-a' })
    await click($('[data-order="a"] [data-order-pdf]'))
    expect(pdf.generatePdf.mock.calls[0][1]).toBe('N-a')
  })

  it('pages through many orders, and is as it was left after opening one', async () => {
    await open('/orders', Array.from({ length: 45 }, (_, n) => order(`p${n}`)))
    expect(rows()).toHaveLength(20)
    expect(totals()).toBe('45 orders · $450.00')
    await click(document.querySelector('[aria-label="Page 3"]') ?? button('3'))
    expect(rows()).toEqual(['p40', 'p41', 'p42', 'p43', 'p44'])

    await click($('[data-order="p41"] a'))
    expect(router.currentRoute.value).toMatchObject({ name: 'order', params: { id: 'p41' } })
    await click($('[data-back-to-orders]'))
    expect(rows()).toEqual(['p40', 'p41', 'p42', 'p43', 'p44'])
  })

  it('says so when there are none yet', async () => {
    await open('/orders', [])
    expect(document.body.textContent).toContain('No orders yet')
    await click(button('New receipt'))
    expect(router.currentRoute.value.name).toBe('receipts')
  })
})

describe("an order's page", () => {
  it('shows the receipt and the details', async () => {
    await open('/orders/w', [
      order('w', { products: [{ id: 'x', name: 'iPhone 13', quantity: '1', unitPrice: '450', warranty: { value: '6', unit: 'month' } }] }, { total: 450, customer: { notes: 'Call first' } }),
    ])
    expect($('h1').textContent).toBe('N-w')
    expect($('[data-order-receipt] .pdf-receipt').textContent).toContain('iPhone 13')
    expect($('[data-order-total]').textContent).toBe('$450.00')
    expect($('[data-warranty-detail]').textContent).toContain('6 months')
    expect(document.body.textContent).toContain('Street 271')
    expect(document.body.textContent).toContain('Call first')
  })

  it('completes, reopens, and asks before cancelling', async () => {
    await open('/orders/a', SHOP)
    await click($('[data-order-complete]'))
    expect($('[data-order-status]').textContent.trim()).toBe('Completed')
    expect($('[data-status-change]').textContent).toContain('Changed')
    await click($('[data-order-reopen]'))
    expect($('[data-order-status]').textContent.trim()).toBe('To deliver')

    await click($('[data-order-cancel]'))
    expect(saved()[0].status).toBe('open')
    await click(button('Keep order'))
    expect(saved()[0].status).toBe('open')
    await click($('[data-order-cancel]'))
    await click($('[role="dialog"]').querySelector('.bg-rose-600'))
    expect(saved()[0].status).toBe('cancelled')
    expect($('[data-order-status]').textContent.trim()).toBe('Cancelled')
  })

  it('deletes with Undo, back on the list', async () => {
    await open('/orders/c', SHOP)
    await click($('[data-order-delete]'))
    expect(router.currentRoute.value.name).toBe('orders')
    expect(rows()).toEqual(['a', 'b', 'd', 'e'])
    await click(button('Undo'))
    expect(rows()).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(saved().map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('duplicates onto the receipt screen, asking before it replaces a started one', async () => {
    const { receipt } = await open('/orders/a', SHOP)
    receipt.products = [createProduct({ id: 'z', name: 'Started', unitPrice: '1' })]
    await nextTick()
    await click($('[data-order-duplicate]'))
    expect(router.currentRoute.value.name).toBe('order')
    await click(button('Replace it'))
    expect(router.currentRoute.value.name).toBe('receipts')
    expect(receipt.products.map((line) => line.name)).toEqual(['Clear case'])
    expect(receipt.customerInfo.customerName).toBe('Sokha')
  })

  it("says so when the order isn't there", async () => {
    await open('/orders/missing', SHOP)
    expect(document.body.textContent).toContain("This order doesn't exist")
  })
})
