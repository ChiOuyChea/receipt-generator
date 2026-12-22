import { beforeEach, describe, expect, it, vi } from 'vitest'

const importApi = vi.hoisted(() => ({ receipts: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), uploadLogo: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ importApi, shopApi }))

const HISTORY_KEY = 'receipt-pdf-history'
const SHOP_KEY = 'receipt-pdf-creation-business-info'
const STATE_KEY = 'receipt-pdf-creation-legacy-import-v1'
const emptyShop = { shop_name: '', shop_address: '', shop_phone: '', logo_url: null }
const tinyJpeg = 'data:image/jpeg;base64,/9j/4AAQ'

async function freshImport({ receipts = [], shop = null } = {}) {
  vi.resetModules()
  localStorage.setItem(HISTORY_KEY, JSON.stringify(receipts))
  if (shop) localStorage.setItem(SHOP_KEY, JSON.stringify(shop))
  const { useLegacyImport } = await import('../../../src/features/import/useLegacyImport')
  return useLegacyImport()
}

const receipts = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, receiptNumber: `R-${i}` }))

beforeEach(() => {
  sessionStorage.clear()
  ;[...Object.values(importApi), ...Object.values(shopApi)].forEach((fn) => fn.mockReset())
  importApi.receipts.mockImplementation(async (batch) => ({ imported: batch.length, skipped: 0, failed: [] }))
  shopApi.get.mockResolvedValue(emptyShop)
})

describe('import from this browser', () => {
  it('offers itself only when this browser has something to import', async () => {
    expect((await freshImport()).shouldOffer(true)).toBe(false)
    expect((await freshImport({ receipts: receipts(1) })).shouldOffer(false)).toBe(true)

    const shopOnly = await freshImport({ shop: { shopName: 'ChiOuy' } })
    expect(shopOnly.shouldOffer(false)).toBe(false) // staff can't set shop info
    expect(shopOnly.shouldOffer(true)).toBe(true)
  })

  it('sends receipts exactly as stored, in batches of 100, and adds up the result', async () => {
    const legacy = await freshImport({ receipts: receipts(230) })
    importApi.receipts.mockImplementation(async (batch) => ({ imported: batch.length - 1, skipped: 1, failed: [] }))

    const result = await legacy.runImport({ canImportShop: false })

    expect(importApi.receipts.mock.calls.map(([batch]) => batch.length)).toEqual([100, 100, 30])
    expect(importApi.receipts.mock.calls[0][0][0]).toEqual({ id: 'r0', receiptNumber: 'R-0' })
    expect(result).toEqual({ imported: 227, skipped: 3, failed: 0, shopImported: false })
    expect(legacy.status.value).toBe('done')
    expect(JSON.parse(localStorage.getItem(STATE_KEY))).toMatchObject({ done: true, imported: 227 })
    expect(JSON.parse(localStorage.getItem(HISTORY_KEY))).toHaveLength(230) // nothing deleted
  })

  it('copies shop info and logo for the owner, only when the server has none', async () => {
    const legacy = await freshImport({ shop: { shopName: 'ChiOuy', shopAddress: 'PP', shopPhone: '012', logoDataUrl: tinyJpeg } })

    const result = await legacy.runImport({ canImportShop: true })

    expect(shopApi.update).toHaveBeenCalledWith({ shop_name: 'ChiOuy', shop_address: 'PP', shop_phone: '012' })
    expect(shopApi.uploadLogo.mock.calls[0][0]).toBeInstanceOf(File)
    expect(result.shopImported).toBe(true)
  })

  it('copies warranty conditions set in this browser too', async () => {
    const legacy = await freshImport({ shop: { shopName: '', shopAddress: '', shopPhone: '', logoDataUrl: null, warrantyTerms: 'Keep this receipt.' } })
    expect(legacy.shouldOffer(true)).toBe(true)

    await legacy.runImport({ canImportShop: true })

    expect(shopApi.update).toHaveBeenCalledWith({ shop_name: '', shop_address: '', shop_phone: '', warranty_terms: 'Keep this receipt.' })
  })

  it('never overwrites warranty conditions already on the server', async () => {
    shopApi.get.mockResolvedValue({ ...emptyShop, warranty_terms: 'Server conditions.' })
    const legacy = await freshImport({ shop: { shopName: 'ChiOuy', warrantyTerms: 'Browser conditions.' } })

    expect((await legacy.runImport({ canImportShop: true })).shopImported).toBe(false)
    expect(shopApi.update).not.toHaveBeenCalled()
  })

  it('never overwrites shop info already on the server', async () => {
    shopApi.get.mockResolvedValue({ ...emptyShop, shop_name: 'Server shop' })
    const legacy = await freshImport({ shop: { shopName: 'ChiOuy' } })

    expect((await legacy.runImport({ canImportShop: true })).shopImported).toBe(false)
    expect(shopApi.update).not.toHaveBeenCalled()
  })

  it('stops offering after a successful import, and after "Later" for this session', async () => {
    const legacy = await freshImport({ receipts: receipts(2) })
    legacy.dismiss()
    expect(legacy.shouldOffer(false)).toBe(false)

    const next = await freshImport({ receipts: receipts(2) })
    expect(next.shouldOffer(false)).toBe(false) // still the same session

    sessionStorage.clear()
    const nextSession = await freshImport({ receipts: receipts(2) })
    expect(nextSession.shouldOffer(false)).toBe(true)
    await nextSession.runImport({ canImportShop: false })
    nextSession.dismiss()

    const afterImport = await freshImport({ receipts: receipts(2) })
    sessionStorage.clear()
    expect(afterImport.shouldOffer(false)).toBe(false)

    afterImport.reopen()
    expect(afterImport.shouldOffer(false)).toBe(true)
  })

  it('reports a failed import and lets it be retried', async () => {
    const legacy = await freshImport({ receipts: receipts(1) })
    importApi.receipts.mockRejectedValueOnce(new Error('Network Error'))

    await expect(legacy.runImport({ canImportShop: false })).rejects.toThrow()
    expect(legacy.status.value).toBe('error')
    expect(legacy.shouldOffer(false)).toBe(true)

    await legacy.runImport({ canImportShop: false })
    expect(legacy.status.value).toBe('done')
  })
})
