import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'
import { createAppRouter } from '../../../src/router'
import ProductsPage, { resetProductsViewForTests } from '../../../src/features/products/ProductsPage.vue'
import { PRODUCTS_STORAGE_KEY } from '../../../src/api/adapters/productsLocal'
import { RECEIPT_HISTORY_KEY } from '../../../src/api/adapters/receiptHistoryLocal'
import { reloadLocalReceiptHistoryForTests } from '../../../src/composables/useReceiptHistory'
import { useProductsStore } from '../../../src/stores/productsStore'
import { putPhoto, resetPhotoDbForTests } from '../../../src/lib/photoDb'
import { localIsoDate } from '../../../src/lib/receiptNumber'
import { dismissToast } from '../../../src/composables/useToast'

// Product sales and "Import from past receipts" (plan P4), browser-only mode: sales come from the
// receipts kept in this browser.

let wrapper

beforeEach(() => {
  resetPhotoDbForTests()
  resetProductsViewForTests()
  reloadLocalReceiptHistoryForTests()
  dismissToast()
  let count = 0
  URL.createObjectURL = vi.fn(() => `blob:photo-${++count}`)
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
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

const today = localIsoDate()
const line = (name, quantity = '1', extra = {}) => ({ id: `${name}-${quantity}`, name, quantity, unitPrice: '10', warranty: null, ...extra })
const receipt = (products, issuedOn = today) => ({ id: crypto.randomUUID(), receiptNumber: 'R', issuedOn, products, createdAt: `${issuedOn}T03:00:00.000Z` })

async function seed({ products = [], history = [] }) {
  for (const item of products) if (item.photoId) await putPhoto(item.photoId, new Blob(['jpeg'], { type: 'image/jpeg' }))
  localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(products))
  localStorage.setItem(RECEIPT_HISTORY_KEY, JSON.stringify(history))
  reloadLocalReceiptHistoryForTests()
}

async function mountPage() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push('/products')
  await router.isReady()
  wrapper = mount(ProductsPage, { attachTo: document.body, global: { plugins: [pinia, createTestI18n(), router] } })
  await flushPromises()
  return useProductsStore(pinia)
}

const $ = (selector) => document.querySelector(selector)
const $$ = (selector) => [...document.querySelectorAll(selector)]
const rows = () => wrapper.findAll('[data-product-row]')
const rowNames = () => rows().map((row) => row.find('.truncate').text())
const importRow = (key) => $(`[data-import-row="${key}"]`)
const text = (node) => node.textContent.replace(/\s+/g, ' ').trim()
const savedHistory = () => JSON.parse(localStorage.getItem(RECEIPT_HISTORY_KEY))

async function click(node) {
  node.click()
  await flushPromises()
}

async function type(node, value) {
  node.value = value
  node.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

describe('sales on the products page', () => {
  it('shows how many sold and the last sale, most sold first', async () => {
    await seed({
      products: [record('a', 'Adapter'), record('b', 'Battery'), record('c', 'Cable')],
      history: [
        receipt([line('Cable', '2', { productId: 'c' }), line('Battery', '1', { productId: 'b' })]),
        receipt([line('Cable', '1', { productId: 'c' })], '2026-01-05'),
      ],
    })
    await mountPage()

    expect(rowNames()).toEqual(['Cable', 'Battery', 'Adapter'])
    expect(text(rows()[0].find('[data-product-sales]').element)).toMatch(/^3 sold\s*Last sale \d+ \w+$/)
    expect(text(rows()[2].find('[data-product-sales]').element)).toBe('No sales yet')
    expect(rows()[0].find('[data-product-sales-short]').text()).toBe('3 sold')
    expect($('[data-sales-note]').textContent).toContain('the last 50')

    await wrapper.find('#products-sort').setValue('name')
    expect(rowNames()).toEqual(['Adapter', 'Battery', 'Cable'])
  })

  it('pages a long list, 30 at a time', async () => {
    await seed({ products: Array.from({ length: 31 }, (_, index) => record(`p${index}`, `Product ${String(index).padStart(2, '0')}`)) })
    await mountPage()

    expect(rows()).toHaveLength(30)
    await click($$('nav[aria-label] button').find((node) => node.textContent.trim() === '2'))
    expect(rowNames()).toEqual(['Product 30'])

    // A search starts from the first page again.
    await wrapper.find('input[type="search"]').setValue('Product 0')
    expect(rows()).toHaveLength(10)
  })

  it('counts past typed lines of a name toward the product that gets it', async () => {
    await seed({
      products: [record('a', 'Case')],
      history: [receipt([line('car PHONE  holder', '2'), line('Glass', '1')]), receipt([line('Clear case', '3')])],
    })
    const store = await mountPage()

    const holder = await store.create({ name: 'Car phone holder', priceCents: 1200, category: '', warranty: null }, new Blob(['jpeg']))
    expect(store.sales.get(holder.id)).toMatchObject({ sold: 2, lastSoldOn: today })
    expect(savedHistory()[0].products.map((item) => item.productId)).toEqual([holder.id, undefined])

    // Renamed: the lines of its new name count too, and the ones already counted stay.
    await store.update('a', { name: 'Clear case', priceCents: 1000, category: '', warranty: null })
    expect(store.sales.get('a')?.sold).toBe(3)
  })
})

describe('import from past receipts', () => {
  const HISTORY = [
    receipt([line('Tempered glass', '2', { unitPrice: '8' }), line('iPhone15 128GB', '1'), line('Car phone holder', '1', { unitPrice: '12' })]),
    receipt([line('tempered  GLASS', '1', { unitPrice: '7' }), line('Tempered glass', '1')], '2026-12-01'),
    receipt([line('iPhone 15 128GB', '1', { productId: 'phone' }), line('Power bank', '3', { unitPrice: '32', warranty: { value: '6', unit: 'month' } })], '2026-11-20'),
  ]

  async function openImport() {
    await click($('[data-import-products]'))
    await flushPromises()
  }

  it('adds the ticked names without a photo and counts their past sales', async () => {
    await seed({ products: [record('phone', 'iPhone 15 128GB', { category: 'Phones' })], history: HISTORY })
    const store = await mountPage()
    await openImport()

    expect($('[data-import-dialog]').textContent).toContain('4 names from your receipts')
    expect($$('[data-import-row]').map((row) => row.querySelector('p').textContent.trim())).toEqual(['Tempered glass', 'Power bank', 'Car phone holder', 'iPhone15 128GB'])
    expect(text(importRow('tempered glass'))).toContain('Also typed as “tempered GLASS”')
    // Sold 2+ times and not like another name: ticked at first.
    expect($$('[data-import-tick]').map((box) => box.checked)).toEqual([true, true, false, false])
    expect(text($('[data-import-summary]'))).toBe('2 ticked. Their past sales count toward the new products.')

    expect(text(importRow('iphone15 128gb'))).toContain('Looks like iPhone 15 128GB.')
    await click(importRow('iphone15 128gb').querySelector('[data-import-count-there]'))
    expect(text(importRow('iphone15 128gb'))).toContain('Its sales count toward iPhone 15 128GB.')
    expect(importRow('iphone15 128gb').querySelector('[data-import-tick]').disabled).toBe(true)

    await click(importRow('car phone holder').querySelector('[data-import-tick]'))
    await type(importRow('tempered glass').querySelector('input:not([type])') ?? importRow('tempered glass').querySelector('[data-import-category] input'), 'Accessories')
    expect($('[data-import-submit]').textContent.trim()).toBe('Import 3 products')
    await click($('[data-import-submit]'))

    expect($('[data-import-dialog]')).toBeNull()
    expect(wrapper.text()).toContain('3 products added')
    const added = store.items.filter((product) => product.id !== 'phone')
    expect(added.map((p) => [p.name, p.priceCents, p.category, p.hasPhoto])).toEqual([
      ['Tempered glass', 800, 'Accessories', false],
      ['Power bank', 3200, '', false],
      ['Car phone holder', 1200, '', false],
    ])
    expect(added[1].warranty).toEqual({ value: '6', unit: 'month' })
    const glass = added[0]
    expect(store.sales.get(glass.id)?.sold).toBe(4)
    expect(store.sales.get('phone')?.sold).toBe(2)
    expect(savedHistory()[0].products.map((item) => item.productId)).toEqual([glass.id, 'phone', added[2].id])
  })

  it('points out the products that need a photo, and opens one on its photo', async () => {
    await seed({ products: [record('a', 'Adapter'), record('b', 'Car phone holder', { photoId: null }), record('c', 'Cable', { photoId: null })] })
    await mountPage()

    expect(text($('[data-needs-photo-banner]'))).toContain('2 products need a photo.')
    await click($('[data-show-needs-photo]'))
    expect(rowNames()).toEqual(['Cable', 'Car phone holder'])
    expect($('[data-needs-photo-filter]').getAttribute('aria-pressed')).toBe('true')
    expect($('[data-needs-photo-banner]')).toBeNull()

    await click(rows()[0].find('[data-add-photo-row]').element)
    await flushPromises()
    expect(document.activeElement?.hasAttribute('data-photo-input')).toBe(true)
    expect($('[role="dialog"]').textContent).toContain('Add a photo so it shows on its tile')
  })

  it('says when there is nothing to import', async () => {
    await seed({ products: [record('a', 'Clear case')], history: [receipt([line('clear CASE', '2')])] })
    await mountPage()
    await openImport()

    expect(text($('[data-import-empty]'))).toContain('Every name on your receipts is already in your products.')
    expect($('[data-import-submit]')).toBeNull()
  })

  it('offers the import on an empty list', async () => {
    await seed({ history: [receipt([line('Glass', '2')])] })
    await mountPage()

    await openImport()
    expect($$('[data-import-row]')).toHaveLength(1)
  })
})
