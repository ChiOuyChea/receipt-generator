import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, shallowRef } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '../../../src/App.vue'
import ReceiptHistoryPanel from '../../../src/components/receipt/ReceiptHistoryPanel.vue'
import AutocompleteInput from '../../../src/components/ui/AutocompleteInput.vue'
import { createAppRouter } from '../../../src/router'
import { initStorePersistence } from '../../../src/stores/persistence'
import { createProduct, useReceiptStore } from '../../../src/stores/receiptStore'
import { createTestI18n, flushPromises } from '../../helpers'

// Warranty extras (plan-warranty.md W4), browser-only mode: auto-fill from this browser's history,
// and the warranty badge and lines in Receipt History.

// Set by a test to see the page as the PDF is drawn.
let onGeneratePdf = () => {}
vi.mock('../../../src/composables/usePdfGenerator', async (importOriginal) => ({
  ...(await importOriginal()),
  usePdfGenerator: () => ({
    isGenerating: shallowRef(false),
    isCopying: shallowRef(false),
    generatePdf: async () => onGeneratePdf(),
    copyAsImage: async () => 'downloaded',
    shareAsImage: async () => 'shared',
  }),
}))

let wrapper
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  onGeneratePdf = () => {}
  vi.useRealTimers()
})

const button = (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text)

describe('AutocompleteInput', () => {
  it('says when a suggestion is picked and when the field is left', async () => {
    wrapper = mount(AutocompleteInput, { props: { modelValue: 'iph', suggestions: ['iPhone 13'] }, attachTo: document.body })
    const input = wrapper.find('input')
    await input.trigger('focus')
    await wrapper.find('button').trigger('mousedown')
    expect(wrapper.emitted('update:modelValue')).toEqual([['iPhone 13']])
    expect(wrapper.emitted('select')).toEqual([['iPhone 13']])

    await input.trigger('blur')
    expect(wrapper.emitted('blur')).toHaveLength(1)
  })
})

describe('receipt page', () => {
  async function mountPage() {
    const pinia = createPinia()
    const router = createAppRouter(createMemoryHistory())
    wrapper = mount(App, { global: { plugins: [pinia, createTestI18n(), router] }, attachTo: document.body })
    initStorePersistence(pinia)
    await router.push('/')
    await router.isReady()
    return useReceiptStore(pinia)
  }

  async function makeReceipt(store, products) {
    store.products = products
    store.customerInfo.phoneNumber = '012 345 678'
    store.customerInfo.deliveryAddress = 'Phnom Penh'
    await nextTick()
    button('Continue').click()
    await nextTick()
    document.querySelector('form[class*="max-w-2xl"]').dispatchEvent(new Event('submit'))
    await flushPromises()
  }

  it('fills a product\'s warranty from its last sale in this browser, and says so', async () => {
    const store = await mountPage()
    await makeReceipt(store, [
      createProduct({ id: 'p1', name: 'iPhone 13', unitPrice: '450', warranty: { value: '1', unit: 'year' } }),
      createProduct({ id: 'p2', name: 'Phone case', unitPrice: '5' }),
    ])

    store.products = [createProduct({ id: 'n1' }), createProduct({ id: 'n2' })]
    await nextTick()
    const name = wrapper.find('#name-n1')
    await name.setValue('iphone 13')
    // Leaving the field fills at once (typing alone waits for a pause).
    await name.trigger('blur')
    await nextTick()

    expect(store.products[0].warranty).toEqual({ value: '1', unit: 'year' })
    expect(document.getElementById('warranty-n1').checked).toBe(true)
    const hint = document.querySelector('[data-warranty-auto-filled]')
    expect(hint.textContent.trim()).toBe('Filled from the last sale of this product')
    expect(hint.parentElement.getAttribute('role')).toBe('status')

    // Sold last without one: nothing changes.
    const second = wrapper.find('#name-n2')
    await second.setValue('Phone case')
    await second.trigger('blur')
    await nextTick()
    expect(store.products[1].warranty).toBeNull()

    // Changing the length by hand: the hint goes, the choice stays.
    await wrapper.find('#warranty-count-n1').setValue('2')
    expect(document.querySelector('[data-warranty-auto-filled]')).toBeNull()
    expect(store.products[0].warranty).toEqual({ value: '2', unit: 'year' })
  })

  it('fills a name still waiting on the pause before the receipt is checked', async () => {
    const store = await mountPage()
    await makeReceipt(store, [createProduct({ id: 'p1', name: 'AirPods Pro', unitPrice: '189', warranty: { value: '3', unit: 'month' } })])

    store.products = [createProduct({ id: 'n1', unitPrice: '189' })]
    await nextTick()
    await wrapper.find('#name-n1').setValue('AirPods Pro')
    button('Continue').click()
    await nextTick()

    expect(store.products[0].warranty).toEqual({ value: '3', unit: 'month' })
  })

  // Review of W4: a hand-over product still waiting for a past sale could be filled in while the
  // receipt was saved, so the PDF and the saved receipt differed.
  it('stops the hand-over wait before the receipt is saved and printed', async () => {
    const store = await mountPage()
    let waitingAtPdf
    onGeneratePdf = () => {
      waitingAtPdf = [...store.warrantyAutoFillIds]
    }
    store.products = [createProduct({ id: 'h1', name: 'Galaxy S24', unitPrice: '500' })]
    store.warrantyAutoFillIds = ['h1']
    store.customerInfo.phoneNumber = '012 345 678'
    store.customerInfo.deliveryAddress = 'Phnom Penh'
    await nextTick()
    expect(store.warrantyAutoFillIds).toEqual(['h1'])

    button('Continue').click()
    await nextTick()
    document.querySelector('form[class*="max-w-2xl"]').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(waitingAtPdf).toEqual([])
  })

  it('shows the warranty badge in Receipt History', async () => {
    const store = await mountPage()
    await makeReceipt(store, [createProduct({ id: 'p1', name: 'iPhone 13', unitPrice: '450', warranty: { value: '6', unit: 'month' } })])

    button('Receipt History').click()
    await nextTick()
    const badge = document.querySelector('[data-warranty-badge]')
    expect(badge.textContent.trim()).toMatch(/^Under warranty · until \w{3} \d{2}, \d{4}$/)
  })
})

describe('Receipt History', () => {
  const entries = [
    {
      id: 'e1',
      receiptNumber: 'ChiOuy-20261213',
      issuedOn: '2026-12-13',
      createdAt: '2026-12-13T03:00:00.000Z',
      templateType: 'standard',
      customerInfo: { customerName: 'Sokha', phoneNumber: '012', deliveryAddress: 'PP' },
      totals: { finalTotal: 455 },
      products: [
        { id: 'a', name: 'iPhone 13', quantity: '1', unitPrice: '450', warranty: { value: '6', unit: 'month' } },
        { id: 'b', name: 'Phone case', quantity: '1', unitPrice: '5', warranty: null },
        { id: 'c', name: 'Charger', quantity: '1', unitPrice: '10', warranty: { value: '7', unit: 'day' } },
      ],
    },
    {
      id: 'e2',
      receiptNumber: 'ChiOuy-20260105',
      issuedOn: '2026-01-05',
      createdAt: '2026-01-05T03:00:00.000Z',
      templateType: 'elderly',
      customerInfo: { customerName: 'Dara', phoneNumber: '099', deliveryAddress: 'PP' },
      totals: { finalTotal: 189 },
      products: [{ id: 'd', name: 'AirPods Pro', quantity: '1', unitPrice: '189', warranty: { value: '1', unit: 'month' } }],
    },
    // Saved before warranties existed.
    { id: 'e3', receiptNumber: 'ChiOuy-20251201', createdAt: '2025-12-01T03:00:00.000Z', templateType: 'standard', customerInfo: {}, totals: {}, products: [{ id: 'e', name: 'Case', quantity: '1', unitPrice: '5' }] },
  ]

  function mountPanel(locale = 'en') {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 20, 10))
    wrapper = mount(ReceiptHistoryPanel, { props: { open: true, history: entries }, attachTo: document.body, global: { plugins: [createTestI18n(locale)] } })
  }

  const badges = () => [...document.querySelectorAll('[data-warranty-badge]')].map((node) => node.textContent.trim())

  it('marks each receipt with a warranty: running (with its latest end) or ended', () => {
    mountPanel()
    expect(badges()).toEqual(['Under warranty · until Jun 13, 2027', 'Warranty ended'])
    const [running, ended] = document.querySelectorAll('[data-warranty-badge]')
    expect(running.className).toContain('emerald')
    expect(ended.className).not.toContain('emerald')
  })

  it('lists each product\'s warranty and how it stands in the details', async () => {
    mountPanel()
    document.querySelectorAll('button[aria-label="View"]')[0].click()
    await nextTick()

    expect([...document.querySelectorAll('[data-warranty-detail]')].map((node) => node.textContent.trim())).toEqual([
      '6 months · until Jun 13, 2027 · 175 days left',
      '7 days · until Dec 20, 2026 · Ends today',
    ])
  })

  it('reads in Khmer', () => {
    mountPanel('km')
    expect(badges()).toEqual(['កំពុងធានា · រហូតដល់ Jun 13, 2027', 'ផុតការធានា'])
  })
})
