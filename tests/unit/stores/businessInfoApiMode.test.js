import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../../src/config', () => ({ API_ENABLED: true }))
const shopApi = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), uploadLogo: vi.fn(), deleteLogo: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ shopApi }))

const { useBusinessInfoStore } = await import('../../../src/stores/businessInfoStore')
const { fromApi, toApi, SHOP_CACHE_KEY } = await import('../../../src/api/adapters/businessInfoApi')

const LEGACY_KEY = 'receipt-pdf-creation-business-info'
const server = (overrides = {}) => ({
  shop_name: 'ChiOuy Shop',
  shop_address: 'Phnom Penh',
  shop_phone: '012 000 000',
  logo_url: '/api/v1/shop/logo?v=1',
  receipt_number_prefix: 'ChiOuy',
  agreement_number_prefix: 'AGR',
  default_delivery_days: 7,
  ...overrides,
})

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(shopApi).forEach((fn) => fn.mockReset())
})

describe('shop info with the API on', () => {
  it('maps API fields to the existing store shape and back', () => {
    expect(fromApi(server())).toEqual({
      shopName: 'ChiOuy Shop',
      shopAddress: 'Phnom Penh',
      shopPhone: '012 000 000',
      logoDataUrl: '/api/v1/shop/logo?v=1',
      warrantyTerms: '',
    })
    expect(toApi({ shopName: 'A', shopPhone: '1', logoDataUrl: 'x' })).toEqual({ shop_name: 'A', shop_phone: '1' })
    expect(fromApi(server({ warranty_terms: 'Keep this receipt.' })).warrantyTerms).toBe('Keep this receipt.')
    expect(toApi({ warrantyTerms: 'Keep this receipt.' })).toEqual({ warranty_terms: 'Keep this receipt.' })
  })

  it('starts from its own cache, not the old browser-only key', () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ shopName: 'Legacy' }))
    localStorage.setItem(SHOP_CACHE_KEY, JSON.stringify({ shopName: 'Cached' }))
    expect(useBusinessInfoStore().shopName).toBe('Cached')
  })

  it('pulls the latest shop info from the server', async () => {
    shopApi.get.mockResolvedValue(server({ shop_name: 'Changed on the phone' }))
    const store = useBusinessInfoStore()
    await store.refresh()
    expect(store.shopName).toBe('Changed on the phone')
    expect(store.effectiveLogoUrl).toBe('/api/v1/shop/logo?v=1')
  })

  it('saves edits on the server and applies its reply', async () => {
    shopApi.update.mockResolvedValue(server({ shop_name: 'New name' }))
    const store = useBusinessInfoStore()

    await store.updateInfo({ shopName: 'New name' })

    expect(shopApi.update).toHaveBeenCalledWith({ shop_name: 'New name' })
    expect(store.shopName).toBe('New name')
  })

  it('rolls back an edit the server refuses', async () => {
    const store = useBusinessInfoStore()
    store.applyServer(fromApi(server()))
    shopApi.update.mockRejectedValue({ response: { status: 403, data: {} } })

    await expect(store.updateInfo({ shopName: 'Not allowed' })).rejects.toBeTruthy()

    expect(store.shopName).toBe('ChiOuy Shop')
  })

  it('caches under the new key and never overwrites the old browser-only key', async () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ shopName: 'Legacy' }))
    shopApi.get.mockResolvedValue(server())
    const store = useBusinessInfoStore()
    store._initPersistence()

    await store.refresh()
    await nextTick()

    expect(JSON.parse(localStorage.getItem(SHOP_CACHE_KEY)).shopName).toBe('ChiOuy Shop')
    expect(JSON.parse(localStorage.getItem(LEGACY_KEY))).toEqual({ shopName: 'Legacy' })
  })

  it('resets by clearing the fields, then removing the logo', async () => {
    shopApi.update.mockResolvedValue(server({ shop_name: '', shop_address: '', shop_phone: '' }))
    shopApi.deleteLogo.mockResolvedValue(server({ shop_name: '', shop_address: '', shop_phone: '', logo_url: null }))
    const store = useBusinessInfoStore()

    await store.resetToDefaults()

    expect(shopApi.update).toHaveBeenCalledWith({ shop_name: '', shop_address: '', shop_phone: '', warranty_terms: '' })
    expect(store.logoDataUrl).toBeNull()
    expect(store.effectiveLogoUrl).not.toBeNull()
  })
})
