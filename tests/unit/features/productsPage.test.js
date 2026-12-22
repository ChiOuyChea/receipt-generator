import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'
import { createAppRouter } from '../../../src/router'
import ProductsPage, { resetProductsViewForTests } from '../../../src/features/products/ProductsPage.vue'
import { PRODUCTS_STORAGE_KEY } from '../../../src/api/adapters/productsLocal'
import { putPhoto, resetPhotoDbForTests } from '../../../src/lib/photoDb'
import { dismissToast } from '../../../src/composables/useToast'

let wrapper

beforeEach(() => {
  resetPhotoDbForTests()
  resetProductsViewForTests()
  dismissToast()
  let count = 0
  URL.createObjectURL = vi.fn(() => `blob:photo-${++count}`)
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => wrapper?.unmount())

async function seed(records) {
  for (const record of records) if (record.photoId) await putPhoto(record.photoId, new Blob(['jpeg'], { type: 'image/jpeg' }))
  localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(records))
}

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

async function mountPage() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push('/products')
  await router.isReady()
  wrapper = mount(ProductsPage, { attachTo: document.body, global: { plugins: [pinia, createTestI18n(), router] } })
  await flushPromises()
  return wrapper
}

const dialog = () => document.querySelector('[role="dialog"]')
const inDialog = (selector) => dialog().querySelector(selector)
const dialogButton = (text) => [...dialog().querySelectorAll('button')].find((b) => b.textContent.trim() === text)
const rows = () => wrapper.findAll('[data-product-row]')
const rowNames = () => rows().map((row) => row.find('.truncate').text())

async function type(element, value) {
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

async function pickPhoto(file = new File(['jpeg-bytes'], 'case.jpg', { type: 'image/jpeg' })) {
  const input = inDialog('[data-photo-input]')
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change'))
  await flushPromises()
}

async function openAdd() {
  await wrapper.find('[data-add-product]').trigger('click')
  await flushPromises()
}

async function click(element) {
  element.click()
  await flushPromises()
}

describe('products page (browser-only)', () => {
  it('starts empty, with the Receipt | Products switch on Products', async () => {
    await mountPage()

    expect(wrapper.text()).toContain('No products yet')
    const current = wrapper.find('[data-section-switch] [aria-current="page"]')
    expect(current.text()).toBe('Products')
    expect(wrapper.find('[data-section-switch] a[href$="/"]').text()).toBe('Receipt')
  })

  it('needs a photo, a name and a price before saving', async () => {
    await mountPage()
    await openAdd()

    await click(inDialog('[data-save-product]'))

    expect(dialog().textContent).toContain('Add a photo of the product.')
    expect(dialog().textContent).toContain("Enter the product's name.")
    expect(dialog().textContent).toContain('Enter a price')
    expect(document.activeElement).toBe(inDialog('[data-photo-input]'))
    expect(localStorage.getItem(PRODUCTS_STORAGE_KEY)).toBeNull()
  })

  it('adds a product with its photo, category and default warranty', async () => {
    await mountPage()
    await openAdd()

    await pickPhoto()
    expect(inDialog('[data-photo-preview]').getAttribute('src')).toBe('blob:photo-1')
    await type(inDialog('#product-form-name'), '20W USB-C charger')
    await type(inDialog('#product-form-price'), '19')
    await type(inDialog('#product-form-category'), 'Chargers')
    await click(inDialog('#warranty-product-form'))
    await click(dialogButton('3 months'))
    await click(inDialog('[data-save-product]'))

    expect(dialog()).toBeNull()
    expect(rowNames()).toEqual(['20W USB-C charger'])
    expect(rows()[0].text()).toContain('$19.00')
    expect(rows()[0].text()).toContain('Chargers')
    expect(rows()[0].text()).toContain('3 months')
    expect(wrapper.text()).toContain('Product added')
    const [saved] = JSON.parse(localStorage.getItem(PRODUCTS_STORAGE_KEY))
    expect(saved).toMatchObject({ name: '20W USB-C charger', priceCents: 1900, category: 'Chargers', warranty: { value: '3', unit: 'month' } })
    // A product's default doesn't change what a receipt's Warranty tick starts with.
    expect(localStorage.getItem('receipt-pdf-creation-warranty-last')).toBeNull()
  })

  it('warns about a name that is taken and opens that product instead', async () => {
    await seed([record('a', 'Clear case', { priceCents: 2900 })])
    await mountPage()
    await openAdd()

    await type(inDialog('#product-form-name'), 'clear  CASE')
    const notice = inDialog('[data-name-notice]')
    expect(notice.dataset.tone).toBe('warning')
    expect(notice.textContent).toContain('You already have a product named “Clear case”.')

    await click(inDialog('[data-open-instead]'))

    expect(dialog().textContent).toContain('Edit product')
    expect(inDialog('#product-form-name').value).toBe('Clear case')
    expect(inDialog('#product-form-price').value).toBe('29.00')
  })

  it('points out a close name without stopping the save', async () => {
    await seed([record('a', 'Tempered glass')])
    await mountPage()
    await openAdd()

    await type(inDialog('#product-form-name'), 'Tempred glass')

    const notice = inDialog('[data-name-notice]')
    expect(notice.dataset.tone).toBe('hint')
    expect(notice.textContent).toContain('Similar product: Tempered glass.')
    expect(notice.textContent).toContain('Edit it instead')
  })

  it('keeps the category for "Save and add another"', async () => {
    await mountPage()
    await openAdd()

    await pickPhoto()
    await type(inDialog('#product-form-name'), 'Clear case')
    await type(inDialog('#product-form-price'), '29')
    await type(inDialog('#product-form-category'), 'Cases')
    await click(inDialog('[data-save-another]'))

    expect(dialog()).not.toBeNull()
    expect(inDialog('#product-form-name').value).toBe('')
    expect(inDialog('#product-form-price').value).toBe('')
    expect(inDialog('#product-form-category').value).toBe('Cases')
    expect(inDialog('[data-photo-preview]')).toBeNull()
    expect(document.activeElement).toBe(inDialog('#product-form-name'))
    expect(rowNames()).toEqual(['Clear case'])
  })

  it('hides a product, with Undo, and restores it from the hidden list', async () => {
    await seed([record('a', 'Clear case'), record('b', 'Leather case')])
    await mountPage()

    await rows()[0].find('button').trigger('click')
    await flushPromises()
    await click(inDialog('[data-hide-product]'))

    expect(dialog()).toBeNull()
    expect(rowNames()).toEqual(['Leather case'])
    expect(wrapper.text()).toContain('Product hidden')
    expect(wrapper.text()).toContain('Show hidden (1)')

    await wrapper.find('[data-show-hidden]').setValue(true)
    expect(rowNames()).toEqual(['Clear case', 'Leather case'])
    expect(rows()[0].text()).toContain('Hidden')

    await rows()[0].find('[data-restore-row]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Product restored')
    expect(wrapper.find('[data-show-hidden]').exists()).toBe(false)
    expect(rowNames()).toEqual(['Clear case', 'Leather case'])
  })

  it('searches, filters by category and sorts', async () => {
    await seed([
      record('a', 'iPhone 15 128GB', { category: 'Phones', priceCents: 72900 }),
      record('b', 'Clear case', { category: 'Cases', priceCents: 2900 }),
      record('c', 'Leather case', { category: 'Cases', priceCents: 3500 }),
    ])
    await mountPage()

    const filters = wrapper.findAll('[data-category-filter]')
    expect(filters.map((f) => f.text())).toEqual(['All 3', 'Cases 2', 'Phones 1'])

    await filters[1].trigger('click')
    expect(rowNames()).toEqual(['Clear case', 'Leather case'])

    await wrapper.find('#products-sort').setValue('priceHigh')
    expect(rowNames()).toEqual(['Leather case', 'Clear case'])

    await filters[0].trigger('click')
    await wrapper.find('input[type="search"]').setValue('iphone15')
    expect(rowNames()).toEqual(['iPhone 15 128GB'])

    await wrapper.find('input[type="search"]').setValue('watch')
    expect(wrapper.text()).toContain('No product matches “watch”.')
  })

  it('marks a product without a photo, and saves an edit to it without one', async () => {
    await seed([record('a', 'Car phone holder', { photoId: null })])
    await mountPage()

    expect(rows()[0].text()).toContain('Needs photo')
    expect(rows()[0].find('img').exists()).toBe(false)
    expect(rows()[0].text()).toContain('CP')

    await rows()[0].find('button').trigger('click')
    await flushPromises()
    await type(inDialog('#product-form-price'), '12')
    await click(inDialog('[data-save-product]'))

    expect(dialog()).toBeNull()
    expect(JSON.parse(localStorage.getItem(PRODUCTS_STORAGE_KEY))[0].priceCents).toBe(1200)
  })

  it('says when a picked file is not a photo', async () => {
    await mountPage()
    await openAdd()

    await pickPhoto(new File(['%PDF'], 'invoice.pdf', { type: 'application/pdf' }))

    expect(dialog().textContent).toContain('Choose a photo (JPEG, PNG or WebP).')
    expect(inDialog('[data-photo-preview]')).toBeNull()
    await nextTick()
  })
})
