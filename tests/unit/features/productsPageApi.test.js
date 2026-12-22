import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { AxiosError } from 'axios'
import { createTestI18n, flushPromises } from '../../helpers'

// The Products page with the API on: the list comes from the server, only the owner hides and
// restores, and a copy kept in this browser shows while offline.

vi.mock('../../../src/config', () => ({ API_ENABLED: true }))
const productsApi = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), hide: vi.fn(), restore: vi.fn(), pastSales: vi.fn(), import: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ productsApi }))

const { default: ProductsPage, resetProductsViewForTests } = await import('../../../src/features/products/ProductsPage.vue')
const { useSessionStore } = await import('../../../src/stores/sessionStore')
const { PRODUCTS_CACHE_KEY, fromApi } = await import('../../../src/api/adapters/productsApi')
const { dismissToast, useToast } = await import('../../../src/composables/useToast')

const OWNER = { id: 1, name: 'Chi', username: 'chi', role: 'owner', permissions: ['products.hide'] }
const STAFF = { id: 2, name: 'Dara', username: 'dara', role: 'staff', permissions: [] }

const serverProduct = (id, name, extra = {}) => ({
  id,
  name,
  price_cents: 1000,
  category: '',
  warranty_value: null,
  warranty_unit: null,
  photo_url: `/api/v1/products/${id}/photo?v=1`,
  has_photo: true,
  hidden: false,
  created_at: '2026-12-22T03:00:00+07:00',
  updated_at: '2026-12-22T03:00:00+07:00',
  ...extra,
})

const httpError = (status, data = {}) => new AxiosError('x', 'ERR', {}, null, { status, data, headers: {}, config: {} })

let wrapper

beforeEach(() => {
  Object.values(productsApi).forEach((fn) => fn.mockReset())
  resetProductsViewForTests()
  dismissToast()
})
afterEach(() => wrapper?.unmount())

async function mountPage(user = OWNER) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().setUser(user)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/products', name: 'products', component: ProductsPage }] })
  await router.push('/products')
  wrapper = mount(ProductsPage, { attachTo: document.body, global: { plugins: [pinia, createTestI18n(), router] } })
  await flushPromises()
  return wrapper
}

const rows = () => wrapper.findAll('[data-product-row]')
const rowNames = () => rows().map((row) => row.find('.truncate').text())
const dialog = () => document.querySelector('[role="dialog"]')
const inDialog = (selector) => dialog().querySelector(selector)

async function type(element, value) {
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

describe('products page with the API on', () => {
  it('lists the server\'s products with their photos, in a simple page heading', async () => {
    productsApi.list.mockResolvedValue([serverProduct('a', 'Leather case'), serverProduct('b', 'Clear case')])
    await mountPage()

    expect(wrapper.find('h1').text()).toBe('Products')
    expect(wrapper.find('[data-section-switch]').exists()).toBe(false)
    expect(rowNames()).toEqual(['Clear case', 'Leather case'])
    expect(rows()[0].find('img').attributes('src')).toBe('/api/v1/products/b/photo?v=1')
    expect(JSON.parse(localStorage.getItem(PRODUCTS_CACHE_KEY)).map((p) => p.name)).toEqual(['Leather case', 'Clear case'])
  })

  it('lets the owner hide a product and restore it', async () => {
    productsApi.list.mockResolvedValue([serverProduct('a', 'Clear case')])
    productsApi.hide.mockResolvedValue(serverProduct('a', 'Clear case', { hidden: true }))
    productsApi.restore.mockResolvedValue(serverProduct('a', 'Clear case'))
    await mountPage(OWNER)

    await rows()[0].find('button').trigger('click')
    await flushPromises()
    inDialog('[data-hide-product]').click()
    await flushPromises()

    expect(productsApi.hide).toHaveBeenCalledWith('a')
    expect(useToast().toast.value?.title).toBe('Product hidden')
    await wrapper.find('[data-show-hidden]').setValue(true)
    await rows()[0].find('[data-restore-row]').trigger('click')
    await flushPromises()
    expect(productsApi.restore).toHaveBeenCalledWith('a')
  })

  it('gives staff no Hide or Restore, but lets them edit a hidden product', async () => {
    productsApi.list.mockResolvedValue([serverProduct('a', 'Clear case'), serverProduct('b', 'Old case', { hidden: true })])
    await mountPage(STAFF)

    await rows()[0].find('button').trigger('click')
    await flushPromises()
    expect(inDialog('[data-hide-product]')).toBeNull()
    expect(inDialog('[data-save-product]')).not.toBeNull()
    dialog().querySelector('button[aria-label]')?.click()
    await flushPromises()

    await wrapper.find('[data-show-hidden]').setValue(true)
    const hiddenRow = rows().find((row) => row.text().includes('Old case'))
    expect(hiddenRow.find('[data-restore-row]').exists()).toBe(false)
    expect(hiddenRow.text()).toContain('Edit')
  })

  it('shows the product another device just saved with the name typed', async () => {
    productsApi.list.mockResolvedValue([])
    productsApi.create.mockRejectedValue(httpError(409, { code: 'duplicate-name', product: serverProduct('z', 'Clear case') }))
    await mountPage()
    await wrapper.find('[data-add-product]').trigger('click')
    await flushPromises()

    const input = inDialog('[data-photo-input]')
    Object.defineProperty(input, 'files', { value: [new File(['jpeg'], 'case.jpg', { type: 'image/jpeg' })], configurable: true })
    input.dispatchEvent(new Event('change'))
    await flushPromises()
    await type(inDialog('#product-form-name'), 'clear case')
    await type(inDialog('#product-form-price'), '29')
    inDialog('[data-save-product]').click()
    await flushPromises()

    const notice = inDialog('[data-name-notice]')
    expect(notice.dataset.tone).toBe('error')
    expect(notice.textContent).toContain('You already have a product named “Clear case”.')
    expect(notice.textContent).toContain('Edit it instead')
    expect(rowNames()).toEqual(['Clear case'])
  })

  it('says when it is offline, and keeps the form open', async () => {
    productsApi.list.mockResolvedValue([serverProduct('a', 'Clear case')])
    productsApi.update.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'))
    await mountPage()

    await rows()[0].find('button').trigger('click')
    await flushPromises()
    await type(inDialog('#product-form-price'), '31')
    inDialog('[data-save-product]').click()
    await flushPromises()

    expect(dialog().textContent).toContain("You're offline. Connect to the internet and try again.")
    expect(productsApi.update).toHaveBeenCalledWith('a', expect.objectContaining({ price_cents: 3100 }), null)
  })

  it('shows the copy kept on this device when the server can\'t be reached', async () => {
    localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify([fromApi(serverProduct('a', 'Clear case'))]))
    productsApi.list.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'))
    await mountPage()

    expect(rowNames()).toEqual(['Clear case'])
    expect(wrapper.find('[data-stale-notice]').text()).toContain("Couldn't reach the server")

    productsApi.list.mockResolvedValue([serverProduct('a', 'Clear case'), serverProduct('b', 'Leather case')])
    await wrapper.find('[data-stale-notice] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-stale-notice]').exists()).toBe(false)
    expect(rowNames()).toEqual(['Clear case', 'Leather case'])
  })

  it('reads the list again on each visit, keeping the list on screen meanwhile', async () => {
    productsApi.list.mockResolvedValue([serverProduct('a', 'Clear case')])
    await mountPage()
    const plugins = wrapper.vm.$.appContext.app.config.globalProperties
    const { $pinia: pinia, $router: router } = plugins
    wrapper.unmount()

    let answer
    productsApi.list.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    wrapper = mount(ProductsPage, { attachTo: document.body, global: { plugins: [pinia, createTestI18n(), router] } })
    await flushPromises()
    expect(rowNames()).toEqual(['Clear case'])

    answer([serverProduct('a', 'Clear case'), serverProduct('b', 'Charger')])
    await flushPromises()
    expect(productsApi.list).toHaveBeenCalledTimes(2)
    expect(rowNames()).toEqual(['Charger', 'Clear case'])
  })

  it('shows the sales the server counted, and imports through the server', async () => {
    productsApi.list.mockResolvedValue([
      serverProduct('a', 'Adapter'),
      serverProduct('c', 'Cable', { sold: 12, sold_recent: 2, last_sold_on: '2026-12-20' }),
    ])
    productsApi.pastSales.mockResolvedValue([
      { name: 'Tempered glass', quantity: 3, lines: 3, last_sold_on: '2026-12-21', price_cents: 800, warranty_value: null, warranty_unit: null },
    ])
    productsApi.import.mockResolvedValue({
      data: [
        serverProduct('a', 'Adapter'),
        serverProduct('c', 'Cable', { sold: 12, sold_recent: 2, last_sold_on: '2026-12-20' }),
        serverProduct('g', 'Tempered glass', { price_cents: 800, has_photo: false, photo_url: null, sold: 3, last_sold_on: '2026-12-21' }),
      ],
      created: 1,
      linked: 3,
    })
    await mountPage()

    expect(rowNames()).toEqual(['Cable', 'Adapter'])
    expect(rows()[0].find('[data-product-sales]').text()).toContain('12 sold')
    expect(document.querySelector('[data-sales-note]')).toBeNull()

    await wrapper.find('[data-import-products]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-import-dialog]').textContent).not.toContain('kept in this browser')
    document.querySelector('[data-import-submit]').click()
    await flushPromises()

    expect(productsApi.import).toHaveBeenCalledWith({
      products: [{ name: 'Tempered glass', price_cents: 800, category: '', warranty_value: null, warranty_unit: null, names: [] }],
      links: [],
    })
    expect(rowNames()).toEqual(['Cable', 'Tempered glass', 'Adapter'])
    expect(rows()[1].text()).toContain('Needs photo')
    expect(useToast().toast.value?.title).toBe('1 product added')
  })

  it('says when the past receipts can\'t be reached', async () => {
    productsApi.list.mockResolvedValue([serverProduct('a', 'Adapter')])
    productsApi.pastSales.mockRejectedValue(new AxiosError('offline', 'ERR_NETWORK'))
    await mountPage()

    await wrapper.find('[data-import-products]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-import-failed]').textContent).toContain('Importing needs a connection.')
  })
})
