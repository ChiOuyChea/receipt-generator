import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, shallowRef } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '../../../src/App.vue'
import { createAppRouter } from '../../../src/router'
import { initStorePersistence } from '../../../src/stores/persistence'
import { useReceiptStore } from '../../../src/stores/receiptStore'
import { useProductsStore } from '../../../src/stores/productsStore'
import { PRODUCTS_STORAGE_KEY } from '../../../src/api/adapters/productsLocal'
import { RECEIPT_HISTORY_KEY } from '../../../src/api/adapters/receiptHistoryLocal'
import { putPhoto, resetPhotoDbForTests } from '../../../src/lib/photoDb'
import { dismissToast } from '../../../src/composables/useToast'
import { reloadLocalReceiptHistoryForTests } from '../../../src/composables/useReceiptHistory'
import { localIsoDate } from '../../../src/lib/receiptNumber'
import { createTestI18n, flushPromises } from '../../helpers'

// The tap-to-add receipt screen (plan P3), browser-only mode: the product tiles, the ticket, custom
// items and "Save to products".

vi.mock('../../../src/composables/usePdfGenerator', async (importOriginal) => ({
  ...(await importOriginal()),
  usePdfGenerator: () => ({
    isGenerating: shallowRef(false),
    isCopying: shallowRef(false),
    generatePdf: async () => {},
    copyAsImage: async () => 'downloaded',
    shareAsImage: async () => 'shared',
  }),
}))

let wrapper
const realMatchMedia = window.matchMedia

beforeEach(() => {
  resetPhotoDbForTests()
  // Receipts made by an earlier test would count as sales.
  reloadLocalReceiptHistoryForTests()
  dismissToast()
  let count = 0
  URL.createObjectURL = vi.fn(() => `blob:photo-${++count}`)
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  window.matchMedia = realMatchMedia
})

const record = (id, name, extra = {}) => ({
  id,
  name,
  priceCents: 1000,
  category: '',
  warranty: null,
  photoId: `photo-${id}`,
  hidden: false,
  createdAt: '2026-12-01T00:00:00Z',
  ...extra,
})

const SHOP = [
  record('phone', 'iPhone 15', { priceCents: 72900, category: 'Phones', warranty: { value: '1', unit: 'year' } }),
  record('clear', 'Clear case', { priceCents: 2900, category: 'Cases' }),
  record('leather', 'Leather case', { priceCents: 3500, category: 'Cases' }),
  record('old', 'Old charger', { priceCents: 500, hidden: true }),
]

async function seed(records) {
  for (const item of records) if (item.photoId) await putPhoto(item.photoId, new Blob(['jpeg'], { type: 'image/jpeg' }))
  localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(records))
}

async function mountPage({ products = SHOP } = {}) {
  if (products.length) await seed(products)
  const pinia = createPinia()
  const router = createAppRouter(createMemoryHistory())
  wrapper = mount(App, { global: { plugins: [pinia, createTestI18n(), router] }, attachTo: document.body })
  initStorePersistence(pinia)
  await router.push('/')
  await router.isReady()
  await flushPromises()
  await flushPromises()
  return { receipt: useReceiptStore(pinia), products: useProductsStore(pinia) }
}

const $ = (selector) => document.querySelector(selector)
const $$ = (selector) => [...document.querySelectorAll(selector)]
const button = (text) => $$('button').find((node) => node.textContent.trim() === text)
const labelled = (label) => $$('button').find((node) => node.getAttribute('aria-label') === label)
const tile = (id) => $(`[data-product-tile="${id}"]`)
const tileNames = () => $$('[data-product-tile]').map((node) => node.querySelector('.line-clamp-2').textContent.trim())
const lines = () => $$('[data-ticket-line]')

async function click(element) {
  element.click()
  await flushPromises()
}

async function type(element, value) {
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

describe('receipt screen: the product tiles', () => {
  it('shows the products on sale as photo tiles, by category and search', async () => {
    await mountPage()

    expect(tileNames()).toEqual(['Clear case', 'iPhone 15', 'Leather case'])
    expect(tile('phone').textContent).toContain('$729.00')
    expect(tile('phone').querySelector('img').getAttribute('src')).toMatch(/^blob:photo-/)
    expect($$('[data-picker-category]').map((chip) => chip.textContent.replace(/\s+/g, ' ').trim())).toEqual(['All 3', 'Cases 2', 'Phones 1'])

    await click($$('[data-picker-category]')[1])
    expect(tileNames()).toEqual(['Clear case', 'Leather case'])

    await type($('[data-picker-search]'), 'leath')
    expect(tileNames()).toEqual(['Leather case'])

    await type($('[data-picker-search]'), 'zzz')
    expect(tileNames()).toEqual([])
    expect($('[data-picker-no-match]').textContent).toContain('No product matches “zzz”')
    // A custom item is still there for it.
    expect($('[data-picker-custom]')).not.toBeNull()
  })

  it('puts best sellers first, with a Recent chip for the latest sales', async () => {
    const daysAgo = (days) => localIsoDate(new Date(Date.now() - days * 86400000))
    const sale = (issuedOn, productId, name, quantity) => ({
      id: `${productId}-${issuedOn}`,
      issuedOn,
      createdAt: `${issuedOn}T03:00:00.000Z`,
      products: [{ id: 'l', name, quantity, unitPrice: '1', productId }],
    })
    localStorage.setItem(
      RECEIPT_HISTORY_KEY,
      JSON.stringify([sale(daysAgo(0), 'clear', 'Clear case', '1'), sale(daysAgo(10), 'leather', 'Leather case', '5'), sale(daysAgo(200), 'phone', 'iPhone 15', '9')]),
    )
    reloadLocalReceiptHistoryForTests()
    await mountPage()

    // Sold most lately first; the phone sold more, but not in the last 90 days.
    expect(tileNames()).toEqual(['Leather case', 'Clear case', 'iPhone 15'])
    expect($$('[data-picker-category]').map((chip) => chip.textContent.replace(/\s+/g, ' ').trim())).toEqual(['All 3', 'Recent 3', 'Cases 2', 'Phones 1'])

    await click($('[data-picker-recent]'))
    expect(tileNames()).toEqual(['Clear case', 'Leather case', 'iPhone 15'])
    expect($('[data-picker-recent]').getAttribute('aria-pressed')).toBe('true')
    await type($('[data-picker-search]'), 'leath')
    expect(tileNames()).toEqual(['Leather case'])
  })

  it('adds a tapped product with its warranty, and one more on each tap', async () => {
    const { receipt } = await mountPage()
    expect($('[data-ticket-empty]').textContent).toContain('Nothing on the ticket yet')

    await click(tile('phone'))
    const [line] = receipt.products
    expect(line).toMatchObject({ name: 'iPhone 15', quantity: '1', unitPrice: '729.00', productId: 'phone', warranty: { value: '1', unit: 'year' } })
    expect(document.getElementById(`warranty-${line.id}`).checked).toBe(true)
    expect(tile('phone').querySelector('[data-tile-count]').textContent.trim()).toBe('×1')
    expect(tile('phone').getAttribute('aria-label')).toBe('Add iPhone 15, $729.00, 1 on the ticket')
    expect($('[data-picker-announce]').textContent).toBe('Added iPhone 15. 1 on the ticket.')

    await click(tile('phone'))
    expect(receipt.products).toHaveLength(1)
    expect(receipt.products[0].quantity).toBe('2')
    expect(tile('phone').querySelector('[data-tile-count]').textContent.trim()).toBe('×2')
    expect(lines()[0].querySelector('[data-line-total]').textContent).toBe('$1,458.00')
    expect($('[data-ticket-count]').textContent.trim()).toBe('2 items')
    expect($('[data-final-total]').textContent).toBe('$1,458.00')
  })

  it('jumps to the search with "/", and Enter adds the only match', async () => {
    const { receipt } = await mountPage()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
    expect(document.activeElement).toBe($('[data-picker-search]'))

    await type($('[data-picker-search]'), 'clear')
    $('[data-picker-search]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()
    expect(receipt.products.map((line) => line.name)).toEqual(['Clear case'])
  })

  it('offers to add the first product when there are none', async () => {
    await mountPage({ products: [] })
    expect($('[data-picker-empty]').textContent).toContain('No products yet')
    await click($('[data-picker-add-product]'))
    expect($('#product-form-name').closest('[role="dialog"]').textContent).toContain('Add product')
  })
})

describe('receipt screen: the ticket', () => {
  it('changes a price for this sale only, showing the list price beside it', async () => {
    const { receipt, products } = await mountPage()
    await click(tile('clear'))
    const id = receipt.products[0].id

    await click($('[data-line-price]'))
    const input = document.getElementById(`price-${id}`)
    expect(document.activeElement).toBe(input)
    await type(input, '25')

    expect(receipt.products[0].unitPrice).toBe('25')
    expect($('[data-list-price]').textContent).toContain('List price $29.00')
    expect(products.items.find((item) => item.id === 'clear').priceCents).toBe(2900)

    await click(button('Use list price'))
    expect(receipt.products[0].unitPrice).toBe('29.00')
    expect($('[data-list-price]')).toBeNull()
  })

  it("shows a product line's warranty as one line, opening the length on Change", async () => {
    const { receipt } = await mountPage()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 22, 10))
    receipt.refreshReceiptDate()
    await click(tile('phone'))
    const id = receipt.products[0].id

    expect($('[data-warranty-summary]').textContent.trim()).toBe('1 year · until Dec 22, 2027')
    expect(document.getElementById(`warranty-count-${id}`)).toBeNull()

    expect($('[data-warranty-change]').textContent.replace(/\s+/g, ' ').trim()).toBe('1 year · until Dec 22, 2027 Change')
    await click($('[data-warranty-change]'))
    const count = document.getElementById(`warranty-count-${id}`)
    expect(document.activeElement).toBe(count)
    await type(count, '2')
    expect(receipt.products[0].warranty).toEqual({ value: '2', unit: 'year' })

    await click($('[data-warranty-done]'))
    expect($('[data-warranty-summary]').textContent.trim()).toBe('2 years · until Dec 22, 2028')
    expect(document.activeElement).toBe($('[data-warranty-change]'))

    // Ticking a line without one opens the length straight away.
    await click(tile('clear'))
    const caseId = receipt.products[1].id
    await click(document.getElementById(`warranty-${caseId}`))
    expect(document.activeElement).toBe(document.getElementById(`warranty-count-${caseId}`))
    vi.useRealTimers()
  })

  it('steps the quantity, and takes a line off with Undo', async () => {
    const { receipt } = await mountPage()
    await click(tile('phone'))
    await click(tile('clear'))

    await click(labelled('One more Clear case'))
    expect(receipt.products[1].quantity).toBe('2')
    await click(labelled('One less Clear case'))
    expect(receipt.products[1].quantity).toBe('1')
    expect(labelled('One less Clear case').disabled).toBe(true)

    await click(labelled('Remove iPhone 15'))
    expect(receipt.products.map((line) => line.name)).toEqual(['Clear case'])
    expect(document.body.textContent).toContain('Taken off the ticket')
    await click(button('Undo'))
    expect(receipt.products.map((line) => line.name)).toEqual(['iPhone 15', 'Clear case'])
  })

  it('adds a custom item with Ctrl+Shift+Enter, and uses the product of the same name', async () => {
    const { receipt } = await mountPage()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, shiftKey: true, bubbles: true }))
    await flushPromises()

    const [line] = receipt.products
    expect(line.productId).toBeUndefined()
    expect(document.activeElement?.id).toBe(`name-${line.id}`)
    expect($('[data-custom-line]').textContent).toContain('Not in your products.')

    await type(document.getElementById(`name-${line.id}`), 'leather  CASE')
    expect($('[data-same-name]').textContent).toContain('“Leather case” is in your products.')
    await click(button('Use it'))

    expect(receipt.products[0]).toMatchObject({ id: line.id, name: 'Leather case', unitPrice: '35.00', productId: 'leather' })
    expect($('[data-custom-line]')).toBeNull()
  })

  it('saves a custom item to the products, then links the line to it', async () => {
    const { receipt, products } = await mountPage()
    await click($('[data-picker-custom]'))
    const id = receipt.products[0].id
    await type(document.getElementById(`name-${id}`), 'SIM card + setup')
    await type(document.getElementById(`price-${id}`), '5')

    await click($('[data-save-to-products]'))
    expect($('#product-form-name').value).toBe('SIM card + setup')
    expect($('#product-form-price').value).toBe('5.00')

    const photo = $('[data-photo-input]')
    Object.defineProperty(photo, 'files', { value: [new File(['jpeg'], 'sim.jpg', { type: 'image/jpeg' })], configurable: true })
    photo.dispatchEvent(new Event('change'))
    await flushPromises()
    await click($('[data-save-product]'))

    const saved = products.items.find((item) => item.name === 'SIM card + setup')
    expect(saved.priceCents).toBe(500)
    expect(receipt.products[0]).toMatchObject({ id, productId: saved.id, name: 'SIM card + setup', unitPrice: '5' })
    expect(document.body.textContent).toContain('SIM card + setup is on this receipt, and ready to tap next time.')
    expect(tileNames()).toContain('SIM card + setup')
  })

  it("won't go on with an empty ticket", async () => {
    await mountPage()
    await click(button('Continue'))
    expect(document.body.textContent).toContain('Add a product first')
    // The delivery dialog stays in the page while closed: it's still hidden.
    expect($('[aria-labelledby="customer-dialog-title"]').classList.contains('hidden')).toBe(true)
    expect(document.activeElement).toBe($('[data-picker-search]'))
  })

  it('starts over, clearing the ticket and the customer, with Undo', async () => {
    const { receipt } = await mountPage()
    expect($('[data-start-over]').disabled).toBe(true)
    await click(tile('phone'))
    receipt.customerInfo.phoneNumber = '012 345 678'
    await nextTick()

    await click($('[data-start-over]'))
    expect(receipt.products).toEqual([])
    expect(receipt.customerInfo.phoneNumber).toBe('')

    await click(button('Undo'))
    expect(receipt.products.map((line) => line.name)).toEqual(['iPhone 15'])
    expect(receipt.customerInfo.phoneNumber).toBe('012 345 678')
  })

  it('makes the receipt from tapped products, keeping which product each line was', async () => {
    const { receipt } = await mountPage()
    await click(tile('phone'))
    await click(tile('clear'))
    await click($('[data-picker-custom]'))
    const custom = receipt.products[2].id
    await type(document.getElementById(`name-${custom}`), 'Screen fitting')
    await type(document.getElementById(`price-${custom}`), '3')
    receipt.customerInfo.phoneNumber = '012 345 678'
    receipt.customerInfo.deliveryAddress = 'Phnom Penh'
    await nextTick()

    await click(button('Continue'))
    $('form[class*="max-w-2xl"]').dispatchEvent(new Event('submit'))
    await flushPromises()

    const [entry] = JSON.parse(localStorage.getItem(RECEIPT_HISTORY_KEY))
    expect(entry.products.map((line) => [line.name, line.unitPrice, line.productId ?? null])).toEqual([
      ['iPhone 15', '729.00', 'phone'],
      ['Clear case', '29.00', 'clear'],
      ['Screen fitting', '3', null],
    ])
    expect(entry.totals.subtotal).toBe(761)
    // A fresh, empty ticket for the next sale.
    expect(receipt.products).toEqual([])
    expect($('[data-ticket-empty]')).not.toBeNull()
  })
})

describe('receipt screen: sales', () => {
  it("counts a typed line named like a product as that product's sale", async () => {
    const { receipt } = await mountPage()
    expect($('[data-picker-recent]')).toBeNull()
    await click($('[data-picker-custom]'))
    const id = receipt.products[0].id
    await type(document.getElementById(`name-${id}`), 'leather  CASE')
    await type(document.getElementById(`price-${id}`), '30')
    receipt.customerInfo.phoneNumber = '012 345 678'
    receipt.customerInfo.deliveryAddress = 'Phnom Penh'
    await nextTick()

    await click(button('Continue'))
    $('form[class*="max-w-2xl"]').dispatchEvent(new Event('submit'))
    await flushPromises()

    const [entry] = JSON.parse(localStorage.getItem(RECEIPT_HISTORY_KEY))
    // Printed as typed, at the price typed; counted as the product's sale.
    expect(entry.products.map((line) => [line.name, line.unitPrice, line.productId])).toEqual([['leather  CASE', '30', 'leather']])
    await click($('[data-picker-recent]'))
    expect(tileNames()).toEqual(['Leather case'])
  })
})

describe('receipt screen: phone', () => {
  const phoneScreen = () => {
    window.matchMedia = (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })
  }

  it('keeps tapping in the picker, with the count and total in the bar', async () => {
    phoneScreen()
    await mountPage()
    await click(tile('phone'))
    await click(tile('clear'))

    const bar = $('[data-ticket-bar]')
    expect(bar.textContent).toContain('2 items')
    expect(bar.textContent).toContain('$758.00')
    expect($('[data-ticket]').getAttribute('role')).toBeNull()
  })

  it('opens the ticket as a sheet, and closes it with Esc', async () => {
    phoneScreen()
    await mountPage()
    await click(tile('phone'))

    // A real click focuses the button first, so focus can come back to it.
    $('[data-view-ticket]').focus()
    await click($('[data-view-ticket]'))
    const sheet = $('[data-ticket]')
    expect(sheet.getAttribute('role')).toBe('dialog')
    expect(sheet.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement?.id).toBe('ticket-title')
    expect(document.body.style.overflow).toBe('hidden')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(sheet.getAttribute('role')).toBeNull()
    expect(document.activeElement).toBe($('[data-view-ticket]'))
  })

  it('opens the sheet for a custom item, with the cursor in its name', async () => {
    phoneScreen()
    const { receipt } = await mountPage()
    await click($('[data-picker-custom]'))
    expect($('[data-ticket]').getAttribute('role')).toBe('dialog')
    expect(document.activeElement?.id).toBe(`name-${receipt.products[0].id}`)
  })

  it('leaves Tab to a dialog opened over the sheet', async () => {
    phoneScreen()
    const { receipt } = await mountPage()
    await click($('[data-picker-custom]'))
    await type(document.getElementById(`name-${receipt.products[0].id}`), 'SIM card')
    await click($('[data-save-to-products]'))
    const name = $('#product-form-name')
    name.focus()

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    name.dispatchEvent(tab)
    await flushPromises()
    expect(tab.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(name)
  })
})
