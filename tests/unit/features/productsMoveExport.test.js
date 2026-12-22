import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'

// Plan P5: products in the move from this browser to the account, and in the owner's export.

const importApi = vi.hoisted(() => ({ receipts: vi.fn(), products: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), uploadLogo: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ importApi, shopApi }))
vi.mock('../../../src/composables/useRemoteReceiptHistory', () => ({
  useRemoteReceiptHistory: () => ({ refresh: vi.fn(async () => {}), refreshProductNames: vi.fn() }),
}))

const OWNER = { id: 1, name: 'Chi', username: 'chi', role: 'owner', permissions: ['shop.update'] }
const STAFF = { id: 2, name: 'Dara', username: 'dara', role: 'staff', permissions: [] }
const product = (n) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name: `Product ${n}`, priceCents: 100, category: '', warranty: null, photoId: null, hidden: false, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' })

let wrapper
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})
beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  ;[...Object.values(importApi), ...Object.values(shopApi)].forEach((fn) => fn.mockReset())
  shopApi.get.mockResolvedValue({ shop_name: 'Server shop' })
})

async function mountBanner({ user = OWNER, receipts = 0, products = 0, shop = false, locale = 'en' } = {}) {
  vi.resetModules()
  localStorage.setItem('receipt-pdf-history', JSON.stringify(Array.from({ length: receipts }, (_, i) => ({ id: `r${i}`, receiptNumber: `R-${i}` }))))
  localStorage.setItem('receipt-pdf-creation-products', JSON.stringify(Array.from({ length: products }, (_, i) => product(i + 1))))
  if (shop) localStorage.setItem('receipt-pdf-creation-business-info', JSON.stringify({ shopName: 'ChiOuy' }))
  const { default: LegacyImportBanner } = await import('../../../src/features/import/LegacyImportBanner.vue')
  const { useSessionStore } = await import('../../../src/stores/sessionStore')
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().setUser(user)
  const i18n = createTestI18n()
  i18n.global.locale.value = locale
  wrapper = mount(LegacyImportBanner, { global: { plugins: [pinia, i18n] } })
  await flushPromises()
  return wrapper
}

describe('moving this browser\'s products to the account', () => {
  it('names what it found: receipts, products and shop info', async () => {
    await mountBanner({ receipts: 23, products: 12, shop: true })
    expect(wrapper.text()).toContain('Bring what this browser saved into your account')
    expect(wrapper.text()).toContain('We found 23 receipts, 12 products, and your shop info saved in this browser.')
  })

  it('reads as before without products, and offers products alone to staff', async () => {
    await mountBanner({ receipts: 1, shop: true })
    expect(wrapper.text()).toContain('We found 1 receipt and your shop info saved in this browser.')
    wrapper.unmount()

    await mountBanner({ user: STAFF, products: 1, shop: true })
    expect(wrapper.text()).toContain('We found 1 product saved in this browser.')
  })

  it('says it in Khmer too', async () => {
    await mountBanner({ receipts: 3, products: 2, locale: 'km' })
    // Khmer separates words with a zero-width space.
    expect(wrapper.text()).toContain('យើងបានរកឃើញវិក្កយបត្រ 3 និង\u200bផលិតផល 2 ដែលរក្សាទុកក្នុងកម្មវិធីរុករកនេះ។')
  })

  it('counts receipts and products apart once done', async () => {
    importApi.products.mockResolvedValue({ created: 1, matched: 1, skipped: 0, failed: [], ids: {} })
    importApi.receipts.mockResolvedValue({ imported: 2, skipped: 1, failed: [] })
    await mountBanner({ user: STAFF, receipts: 3, products: 2 })

    await wrapper.findAll('button').find((button) => button.text() === 'Import').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Import finished')
    expect(wrapper.text()).toContain('Receipts: 2 imported, 1 already there. Products: 1 added, 1 already there.')
  })
})

describe('the export', () => {
  it('offers the product list as CSV', async () => {
    const { default: DataPage } = await import('../../../src/features/settings/DataPage.vue')
    wrapper = mount(DataPage, { global: { plugins: [createTestI18n()] } })

    const link = wrapper.find('a[href="/api/v1/export/products.csv"]')
    expect(link.exists()).toBe(true)
    expect(link.attributes('download')).toBeDefined()
    expect(link.text()).toContain('Products (CSV)')
    expect(wrapper.text()).toContain('Shop info, team, products, receipts, agreements and payments')
  })
})
