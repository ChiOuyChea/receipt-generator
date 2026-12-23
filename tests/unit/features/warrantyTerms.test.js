import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, shallowRef } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '../../../src/App.vue'
import DayReceiptList from '../../../src/features/today/DayReceiptList.vue'
import { createAppRouter } from '../../../src/router'
import { initStorePersistence } from '../../../src/stores/persistence'
import { createProduct, useReceiptStore } from '../../../src/stores/receiptStore'
import { useBusinessInfoStore } from '../../../src/stores/businessInfoStore'
import { BUSINESS_INFO_KEY } from '../../../src/api/adapters/businessInfoLocal'
import { RECEIPT_HISTORY_KEY } from '../../../src/api/adapters/receiptHistoryLocal'
import { printedWarrantyTerms } from '../../../src/lib/warranty'
import { createTestI18n, flushPromises } from '../../helpers'

// Warranty conditions (plan-warranty.md W3), browser-only mode: set in Business info, printed on
// receipts that include a warranty, and kept on each saved receipt as it was printed.

// The PDF and image are made from the element the page hands over: keep its text instead.
const captured = vi.hoisted(() => ({ texts: [] }))
vi.mock('../../../src/composables/usePdfGenerator', async (importOriginal) => ({
  ...(await importOriginal()),
  usePdfGenerator: () => ({
    isGenerating: shallowRef(false),
    isCopying: shallowRef(false),
    generatePdf: async (element) => {
      captured.texts.push(element.textContent)
    },
    copyAsImage: async (element) => {
      captured.texts.push(element.textContent)
      return 'downloaded'
    },
    shareAsImage: async () => 'shared',
  }),
}))

const TERMS = 'Covers factory defects only.\nNot water or screen damage.'
const warrantyProduct = () => createProduct({ id: 'p1', name: 'iPhone 13', unitPrice: '450', warranty: { value: '6', unit: 'month' } })
const plainProduct = () => createProduct({ id: 'p2', name: 'Phone case', unitPrice: '5' })

let wrapper
beforeEach(() => {
  captured.texts = []
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('printedWarrantyTerms', () => {
  it('is the shop text, trimmed, only when a product has a warranty', () => {
    expect(printedWarrantyTerms([warrantyProduct()], `  ${TERMS}  `)).toBe(TERMS)
    expect(printedWarrantyTerms([plainProduct()], TERMS)).toBe('')
    expect(printedWarrantyTerms([warrantyProduct()], '   ')).toBe('')
    expect(printedWarrantyTerms([warrantyProduct()], undefined)).toBe('')
    expect(printedWarrantyTerms(undefined, TERMS)).toBe('')
  })
})

describe('warranty conditions on the receipt page', () => {
  async function mountPage() {
    const pinia = createPinia()
    const router = createAppRouter(createMemoryHistory())
    wrapper = mount(App, { global: { plugins: [pinia, createTestI18n(), router] }, attachTo: document.body })
    initStorePersistence(pinia)
    await router.push('/')
    await router.isReady()
    return { store: useReceiptStore(pinia), shop: useBusinessInfoStore(pinia) }
  }

  const button = (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text)
  const click = async (selector) => {
    document.querySelector(selector).click()
    await flushPromises()
  }
  const summaryRow = (label) => [...document.querySelectorAll('dl > div')].find((row) => row.querySelector('dt')?.textContent.trim() === label)

  it('saves the conditions from Business info, with a character count', async () => {
    const { shop } = await mountPage()
    document.querySelector('[aria-label="Business Information"]').click()
    await nextTick()

    const textarea = document.getElementById('biz-warranty-terms')
    expect(textarea.getAttribute('maxlength')).toBe('1000')
    expect(textarea.getAttribute('placeholder')).toContain('Covers factory defects only')
    expect(document.getElementById('biz-warranty-terms-hint').textContent).toContain('Printed on receipts that include a warranty')
    expect(document.body.textContent).toContain('0/1000')

    textarea.value = `  ${TERMS}  `
    textarea.dispatchEvent(new Event('input'))
    await nextTick()
    // Characters as the server counts them.
    expect(document.body.textContent).toContain(`${TERMS.length + 4}/1000`)

    button('Save').click()
    await nextTick()

    expect(shop.warrantyTerms).toBe(TERMS)
    expect(JSON.parse(localStorage.getItem(BUSINESS_INFO_KEY)).warrantyTerms).toBe(TERMS)
    expect(document.getElementById('biz-warranty-terms')).toBeNull()
  })

  it('offers to add conditions when a product has a warranty, opening the box ready to type', async () => {
    const { store, shop } = await mountPage()
    shop.warrantyTerms = ''
    store.products = [plainProduct()]
    await nextTick()
    expect(summaryRow('Warranty conditions')).toBeUndefined()

    store.products = [warrantyProduct(), plainProduct()]
    await nextTick()
    const row = summaryRow('Warranty conditions')
    expect(row.querySelector('dd').textContent.trim()).toBe('Add')

    expect(row.querySelector('button').getAttribute('aria-label')).toBe('Add warranty conditions')
    row.querySelector('button').click()
    await flushPromises()
    expect(document.activeElement?.id).toBe('biz-warranty-terms')

    document.querySelector('[aria-labelledby="business-info-title"] [aria-label="Close dialog"]').click()
    await flushPromises()
    expect(document.getElementById('biz-warranty-terms')).toBeNull()

    // Opened from the toolbar, the dialog doesn't jump to the conditions box.
    document.querySelector('[aria-label="Business Information"]').click()
    await flushPromises()
    expect(document.activeElement?.id).not.toBe('biz-warranty-terms')
    document.querySelector('[aria-labelledby="business-info-title"] [aria-label="Close dialog"]').click()
    await flushPromises()

    shop.warrantyTerms = TERMS
    await nextTick()
    expect(summaryRow('Warranty conditions').querySelector('dd').textContent.trim()).toBe('Printed')
  })

  it('prints the shop conditions on a draft with a warranty, and none without', async () => {
    const { store, shop } = await mountPage()
    shop.warrantyTerms = TERMS
    store.products = [warrantyProduct(), plainProduct()]
    await nextTick()
    await click('[data-ticket-preview]')

    const preview = () => [...document.querySelectorAll('.pdf-warranty-terms, .pde-warranty-terms')].map((node) => node.textContent)
    expect(preview().some((text) => text.includes('Covers factory defects only.'))).toBe(true)

    store.products = [plainProduct()]
    await nextTick()
    expect(preview()).toEqual([])
  })

  it('keeps the conditions a receipt was printed with in its history entry', async () => {
    const { store, shop } = await mountPage()
    shop.warrantyTerms = TERMS
    store.products = [warrantyProduct(), plainProduct()]
    store.customerInfo.phoneNumber = '012 345 678'
    store.customerInfo.deliveryAddress = 'Phnom Penh'
    await nextTick()

    button('Continue').click()
    await nextTick()
    document.querySelector('form[class*="max-w-2xl"]').dispatchEvent(new Event('submit'))
    await flushPromises()

    await click('[data-order-copy]')
    expect(captured.texts.at(-1)).toContain('Covers factory defects only.')
    const [entry] = JSON.parse(localStorage.getItem(RECEIPT_HISTORY_KEY))
    expect(entry.warrantyTerms).toBe(TERMS)
    expect(entry.issuedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    // Changing the conditions later doesn't change what that receipt was sold with.
    shop.warrantyTerms = 'New conditions.'
    await nextTick()
    expect(JSON.parse(localStorage.getItem(RECEIPT_HISTORY_KEY))[0].warrantyTerms).toBe(TERMS)
  })

  it('keeps no conditions on a receipt without a warranty', async () => {
    const { store, shop } = await mountPage()
    shop.warrantyTerms = TERMS
    store.products = [plainProduct()]
    store.customerInfo.phoneNumber = '012 345 678'
    store.customerInfo.deliveryAddress = 'Phnom Penh'
    await nextTick()

    button('Continue').click()
    await nextTick()
    document.querySelector('form[class*="max-w-2xl"]').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(JSON.parse(localStorage.getItem(RECEIPT_HISTORY_KEY))[0].warrantyTerms).toBe('')
    await click('[data-order-copy]')
    expect(captured.texts.at(-1)).not.toContain('Covers factory defects only.')
  })

  it('clears the conditions with Reset to defaults', async () => {
    const { shop } = await mountPage()
    shop.warrantyTerms = TERMS
    document.querySelector('[aria-label="Business Information"]').click()
    await nextTick()
    expect(document.getElementById('biz-warranty-terms').value).toBe(TERMS)

    button('Reset to defaults').click()
    await nextTick()
    expect(shop.warrantyTerms).toBe('')
    expect(document.getElementById('biz-warranty-terms').value).toBe('')
  })

  it('reads shop info saved before warranties as having no conditions', () => {
    localStorage.setItem(BUSINESS_INFO_KEY, JSON.stringify({ shopName: 'ChiOuy', shopAddress: '', shopPhone: '', logoDataUrl: null }))
    setActivePinia(createPinia())
    expect(useBusinessInfoStore().warrantyTerms).toBe('')
  })
})

describe('the Today list', () => {
  it('prints the conditions each saved receipt was sold with', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useBusinessInfoStore().warrantyTerms = 'Today’s conditions.'
    const entry = {
      id: 'r1',
      receiptNumber: 'ChiOuy-20261201',
      receiptDate: 'Dec 01, 2026',
      receiptDateElderly: '01-12-2026',
      issuedOn: '2026-12-01',
      warrantyTerms: 'Conditions on Dec 1.',
      products: [{ id: 'a', name: 'iPhone 13', quantity: '1', unitPrice: '450', warranty: { value: '6', unit: 'month' } }],
      customerInfo: { customerName: 'Dara', phoneNumber: '012', deliveryAddress: 'PP', notes: '' },
      totals: { subtotal: 450, deliveryFee: 0, discount: 0, finalTotal: 450 },
      templateType: 'standard',
      createdAt: '2026-12-01T03:00:00Z',
    }
    wrapper = mount(DayReceiptList, { props: { receipts: [entry] }, global: { plugins: [pinia, createTestI18n()] }, attachTo: document.body })

    document.querySelector('[aria-label="Copy receipt ChiOuy-20261201 as an image"]').click()
    await flushPromises()

    expect(captured.texts.at(-1)).toContain('Conditions on Dec 1.')
    expect(captured.texts.at(-1)).not.toContain('Today’s conditions.')
    expect(captured.texts.at(-1)).toContain('Warranty 6 months · until Jun 01, 2027')
  })
})
