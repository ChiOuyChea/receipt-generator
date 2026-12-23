import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, shallowRef } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '../../../src/App.vue'
import ReceiptPreview from '../../../src/components/receipt/ReceiptPreview.vue'
import ReceiptPreviewElderly from '../../../src/components/receipt/ReceiptPreviewElderly.vue'
import { createAppRouter } from '../../../src/router'
import { initStorePersistence } from '../../../src/stores/persistence'
import { createProduct, useReceiptStore } from '../../../src/stores/receiptStore'
import { RECEIPT_HISTORY_KEY } from '../../../src/api/adapters/receiptHistoryLocal'
import { reloadLocalReceiptHistoryForTests } from '../../../src/composables/useReceiptHistory'
import { dismissToast } from '../../../src/composables/useToast'
import { createTestI18n, flushPromises } from '../../helpers'

// Create an order without a PDF, the "Order saved" screen, and Self pickup
// (plan-order-histories.md O2), browser-only mode.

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

let wrapper
beforeEach(() => {
  reloadLocalReceiptHistoryForTests()
  dismissToast()
  pdf.generatePdf = vi.fn(async () => {})
  pdf.copyAsImage = vi.fn(async () => 'copied')
})
afterEach(() => {
  vi.restoreAllMocks()
  wrapper?.unmount()
  wrapper = null
})

const $ = (selector) => document.querySelector(selector)
const button = (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text)
const orders = () => JSON.parse(localStorage.getItem(RECEIPT_HISTORY_KEY) ?? '[]')
const click = async (element) => {
  element.click()
  await flushPromises()
}

async function mountPage(customer = {}) {
  const pinia = createPinia()
  const router = createAppRouter(createMemoryHistory())
  wrapper = mount(App, { global: { plugins: [pinia, createTestI18n(), router] }, attachTo: document.body })
  initStorePersistence(pinia)
  await router.push('/')
  await router.isReady()
  const store = useReceiptStore(pinia)
  store.products = [createProduct({ id: 'p1', name: 'iPhone 13', unitPrice: '450' })]
  store.customerInfo = { ...store.customerInfo, customerName: 'Sokha', phoneNumber: '012 345 678', deliveryAddress: 'Phnom Penh', deliveryFee: '2', deliveryService: 'jalat', ...customer }
  await nextTick()
  await click(button('Continue'))
  return store
}

async function create() {
  $('form[class*="max-w-2xl"]').dispatchEvent(new Event('submit'))
  await flushPromises()
}

describe('Create', () => {
  it('saves the order, downloads nothing, and shows it saved over an empty form', async () => {
    const store = await mountPage()
    expect($('[data-create-order]').textContent.trim()).toBe('Create')
    const number = store.receiptNumber
    await create()

    expect(pdf.generatePdf).not.toHaveBeenCalled()
    expect(pdf.copyAsImage).not.toHaveBeenCalled()
    expect(orders()).toHaveLength(1)
    expect(orders()[0]).toMatchObject({ receiptNumber: number, status: 'open', customerInfo: { deliveryAddress: 'Phnom Penh', deliveryFee: '2' }, totals: { finalTotal: 452 } })

    const saved = $('[data-order-saved]')
    expect(saved.textContent).toContain('Order saved')
    expect(saved.textContent).toContain(number)
    expect(saved.textContent).toContain('$452.00')
    expect($('[data-order-status]').textContent.trim()).toBe('To deliver')
    expect($('[data-order-waiting]')).toBeNull()

    // The next buyer never gets this one's details; the delivery service is usually the same.
    expect(store.products).toEqual([])
    expect(store.customerInfo).toMatchObject({ customerName: '', phoneNumber: '', deliveryAddress: '', deliveryFee: '0', deliveryService: 'jalat' })
  })

  it('copies the image and downloads the PDF of the saved order, from its screen', async () => {
    await mountPage()
    await create()
    const { receiptNumber } = orders()[0]
    let drawn
    pdf.copyAsImage = vi.fn(async (element) => {
      drawn = element.textContent
      return 'copied'
    })

    await click($('[data-order-copy]'))
    expect(drawn).toContain(receiptNumber)
    expect(drawn).toContain('iPhone 13')
    expect($('[data-order-copy]').textContent.trim()).toBe('Image copied')

    await click($('[data-order-pdf]'))
    expect(pdf.generatePdf.mock.calls[0].slice(1, 3)).toEqual([receiptNumber, 'standard'])
    expect($('[data-order-pdf]').textContent.trim()).toBe('PDF downloaded')

    await click($('[data-order-new]'))
    expect($('[data-order-saved]')).toBeNull()
  })

  it('keeps the order when its PDF fails, saying so', async () => {
    await mountPage()
    await create()
    pdf.generatePdf = vi.fn(async () => Promise.reject(new Error('Canvas broke')))
    await click($('[data-order-pdf]'))

    expect(document.body.textContent).toContain('Canvas broke')
    expect($('[data-order-pdf]').textContent.trim()).toBe('Download PDF')
    expect(orders()).toHaveLength(1)
  })

  it('keeps the form when the browser has no room to save', async () => {
    const store = await mountPage()
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === RECEIPT_HISTORY_KEY) throw new DOMException('full', 'QuotaExceededError')
      return setItem.call(this, key, value)
    })
    await create()

    expect($('[data-order-saved]')).toBeNull()
    expect(document.body.textContent).toContain("This browser's storage is full")
    expect(store.products).toHaveLength(1)
    expect(store.customerInfo.customerName).toBe('Sokha')
  })
})

describe('Self pickup', () => {
  it('needs no address, fee or phone, and gives them back when delivery is chosen again', async () => {
    const store = await mountPage()
    await click($('[data-delivery-service="pickup"]'))

    expect($('[data-delivery-service="pickup"]').getAttribute('aria-pressed')).toBe('true')
    expect($('#delivery-address')).toBeNull()
    expect($('#delivery-fee')).toBeNull()
    expect($('label[for="phone-number"]').textContent).toBe('Phone Number (optional)')
    expect(store.finalTotal).toBe(450)

    await click($('[data-delivery-service="d2d"]'))
    expect($('#delivery-address').value).toBe('Phnom Penh')
    expect($('#delivery-fee').value).toBe('2')
    expect(store.finalTotal).toBe(452)
  })

  it('saves completed, and can be switched to ready for pickup and back', async () => {
    const store = await mountPage({ deliveryService: 'pickup', phoneNumber: '', deliveryAddress: 'left over' })
    await create()

    expect(orders()[0]).toMatchObject({ status: 'completed', customerInfo: { deliveryService: 'pickup', deliveryAddress: '', deliveryFee: '0' }, totals: { deliveryFee: 0, finalTotal: 450 } })
    expect($('[data-order-status]').textContent.trim()).toBe('Completed')
    expect($('[data-order-saved]').textContent).toContain('Self pickup')
    // The next order starts as a delivery again.
    expect(store.customerInfo.deliveryService).toBe('vireakbutham')

    await click($('[data-order-waiting]'))
    expect($('[data-order-status]').textContent.trim()).toBe('Ready for pickup')
    expect(orders()[0].status).toBe('open')
    await click($('[data-order-waiting]'))
    expect(orders()[0].status).toBe('completed')
  })

  it('still asks for the address and phone of a delivery', async () => {
    const store = await mountPage({ phoneNumber: '', deliveryAddress: '' })
    await create()
    expect(orders()).toEqual([])
    expect(Object.keys(store.customerErrors).sort()).toEqual(['deliveryAddress', 'phoneNumber'])
  })
})

describe('printed receipts', () => {
  const print = (component, customerInfo) => {
    const printed = mount(component, {
      props: {
        products: [createProduct({ id: 'p1', name: 'Case', unitPrice: '5' })],
        customerInfo: { customerName: 'Sokha', phoneNumber: '', deliveryAddress: '', deliveryFee: '0', discount: '0', notes: '', deliveryServiceCustom: '', ...customerInfo },
        totals: { subtotal: 5, totalQuantity: 1, deliveryFee: 0, discount: 0, fixedTotal: null, finalTotal: 5 },
        receiptNumber: 'N-1',
        receiptDate: 'Dec 23, 2026',
      },
      global: { plugins: [createPinia(), createTestI18n()] },
    })
    const text = printed.text()
    printed.unmount()
    return text
  }

  for (const [name, component] of [['standard', ReceiptPreview], ['elderly', ReceiptPreviewElderly]]) {
    it(`prints Self pickup without an address, and a delivery as before (${name})`, () => {
      const pickup = print(component, { deliveryService: 'pickup' })
      expect(pickup).toContain('Self pickup')
      expect(pickup).not.toContain('Delivery Address')
      expect(pickup).not.toContain('Phone Number')
      expect(pickup).toContain('Delivery fee')
      expect(print(component, { deliveryService: 'pickup', phoneNumber: '012 999' })).toContain('012 999')

      const delivery = print(component, { deliveryService: 'jalat', phoneNumber: '012', deliveryAddress: 'Street 271' })
      expect(delivery).toContain('Street 271')
      expect(delivery).not.toContain('Self pickup')
    })
  }
})
