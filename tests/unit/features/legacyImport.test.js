import { beforeEach, describe, expect, it, vi } from 'vitest'

const importApi = vi.hoisted(() => ({ receipts: vi.fn(), products: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), uploadLogo: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ importApi, shopApi }))

const HISTORY_KEY = 'receipt-pdf-history'
const SHOP_KEY = 'receipt-pdf-creation-business-info'
const PRODUCTS_KEY = 'receipt-pdf-creation-products'
const STATE_KEY = 'receipt-pdf-creation-legacy-import-v1'
const emptyShop = { shop_name: '', shop_address: '', shop_phone: '', logo_url: null }
const tinyJpeg = 'data:image/jpeg;base64,/9j/4AAQ'

async function freshImport({ receipts = [], shop = null, products = [], photos = {} } = {}) {
  vi.resetModules()
  localStorage.setItem(HISTORY_KEY, JSON.stringify(receipts))
  localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products))
  if (shop) localStorage.setItem(SHOP_KEY, JSON.stringify(shop))
  // The same fresh module the import reads photos from.
  const { putPhoto } = await import('../../../src/lib/photoDb')
  for (const [id, blob] of Object.entries(photos)) await putPhoto(id, blob)
  const { useLegacyImport } = await import('../../../src/features/import/useLegacyImport')
  return useLegacyImport()
}

// A product as browser-only mode keeps it (src/api/adapters/productsLocal.js).
const localProduct = (n, overrides = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  name: `Product ${n}`,
  priceCents: 100 * n,
  category: '',
  warranty: null,
  photoId: null,
  hidden: false,
  createdAt: '2026-12-01T03:00:00.000Z',
  updatedAt: '2026-12-01T03:00:00.000Z',
  ...overrides,
})
const fields = (form, index) =>
  Object.fromEntries([...form.entries()].filter(([key]) => key.startsWith(`products[${index}]`)).map(([key, value]) => [key.slice(`products[${index}]`.length + 1, -1), value]))

const receipts = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, receiptNumber: `R-${i}` }))

beforeEach(() => {
  sessionStorage.clear()
  ;[...Object.values(importApi), ...Object.values(shopApi)].forEach((fn) => fn.mockReset())
  importApi.receipts.mockImplementation(async (batch) => ({ imported: batch.length, skipped: 0, failed: [] }))
  importApi.products.mockImplementation(async (form) => {
    const ids = [...form.entries()].filter(([key]) => key.endsWith('[id]')).map(([, id]) => id)
    return { created: ids.length, matched: 0, skipped: 0, failed: [], ids: Object.fromEntries(ids.map((id) => [id, id])) }
  })
  localStorage.removeItem(PRODUCTS_KEY)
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

  it('offers itself for products alone, to staff too', async () => {
    expect((await freshImport({ products: [localProduct(1)] })).shouldOffer(false)).toBe(true)
  })

  it('moves products first, ten at a time with their photos, then the receipts', async () => {
    const photo = new Blob(['jpeg'], { type: 'image/jpeg' })
    const products = Array.from({ length: 23 }, (_, i) => localProduct(i + 1))
    products[0] = localProduct(1, { name: 'Clear case', category: 'Cases', warranty: { value: '6', unit: 'month' }, photoId: 'photo-1', hidden: true })
    const order = []
    importApi.products.mockImplementation(async (form) => {
      order.push('products')
      const ids = [...form.entries()].filter(([key]) => key.endsWith('[id]')).map(([, id]) => id)
      return { created: ids.length, matched: 0, skipped: 0, failed: [], ids: Object.fromEntries(ids.map((id) => [id, id])) }
    })
    importApi.receipts.mockImplementation(async (batch) => {
      order.push('receipts')
      return { imported: batch.length, skipped: 0, failed: [] }
    })
    const legacy = await freshImport({ receipts: receipts(2), products, photos: { 'photo-1': photo } })

    const result = await legacy.runImport({ canImportShop: false })

    expect(order).toEqual(['products', 'products', 'products', 'receipts'])
    const first = importApi.products.mock.calls[0][0]
    expect([...first.keys()].filter((key) => key.endsWith('[id]'))).toHaveLength(10)
    expect(fields(first, 0)).toMatchObject({
      id: products[0].id,
      name: 'Clear case',
      price_cents: '100',
      category: 'Cases',
      warranty_value: '6',
      warranty_unit: 'month',
      hidden: '1',
      created_at: '2026-12-01T03:00:00.000Z',
    })
    expect(fields(first, 0).photo).toBeInstanceOf(Blob)
    expect(fields(first, 0).photo.name).toBe('photo.jpg')
    // No photo kept: none sent, and the product shows as "Needs photo".
    expect(fields(first, 1)).toMatchObject({ name: 'Product 2', warranty_value: '', warranty_unit: '', hidden: '0' })
    expect(fields(first, 1)).not.toHaveProperty('photo')
    expect(result.products).toEqual({ created: 23, matched: 0, skipped: 0, failed: 0 })
    expect(legacy.productCount.value).toBe(23)
    expect(JSON.parse(localStorage.getItem(PRODUCTS_KEY))).toHaveLength(23) // nothing deleted
  })

  it('points a receipt line at the server\'s product when that one had the name already', async () => {
    const tapped = localProduct(1, { name: 'Tempered glass' })
    const own = localProduct(2)
    importApi.products.mockResolvedValue({ created: 1, matched: 1, skipped: 0, failed: [], ids: { [tapped.id]: 'server-glass', [own.id]: own.id } })
    const entry = { id: 'r0', receiptNumber: 'R-0', products: [{ id: 'l1', name: 'Tempered glass', productId: tapped.id }, { id: 'l2', name: 'Product 2', productId: own.id }, { id: 'l3', name: 'Typed' }] }
    const untouched = { id: 'r1', receiptNumber: 'R-1', products: [{ id: 'l4', name: 'Product 2', productId: own.id }] }
    const legacy = await freshImport({ receipts: [entry, untouched], products: [tapped, own] })

    await legacy.runImport({ canImportShop: false })

    const [sent] = importApi.receipts.mock.calls[0]
    expect(sent[0].products.map((line) => line.productId)).toEqual(['server-glass', own.id, undefined])
    expect(sent[1]).toEqual(untouched)
    // This browser keeps its own ids.
    expect(JSON.parse(localStorage.getItem(HISTORY_KEY))[0].products[0].productId).toBe(tapped.id)
  })

  it('sends a batch the server refuses one by one, so only the bad product is left out', async () => {
    const invalid = Object.assign(new Error('Unprocessable'), { response: { status: 422 } })
    importApi.products.mockImplementation(async (form) => {
      const ids = [...form.entries()].filter(([key]) => key.endsWith('[id]')).map(([, id]) => id)
      if (ids.includes(localProduct(2).id)) throw invalid
      return { created: ids.length, matched: 0, skipped: 0, failed: [], ids: Object.fromEntries(ids.map((id) => [id, id])) }
    })
    const legacy = await freshImport({ products: [localProduct(1), localProduct(2), localProduct(3)] })

    const result = await legacy.runImport({ canImportShop: false })

    expect(importApi.products).toHaveBeenCalledTimes(4)
    expect(result.products).toEqual({ created: 2, matched: 0, skipped: 0, failed: 1 })
    expect(importApi.receipts).not.toHaveBeenCalled()
  })

  it('stops when the connection fails while moving products, before any receipt', async () => {
    importApi.products.mockRejectedValueOnce(new Error('Network Error'))
    const legacy = await freshImport({ receipts: receipts(1), products: [localProduct(1)] })

    await expect(legacy.runImport({ canImportShop: false })).rejects.toThrow()
    expect(importApi.receipts).not.toHaveBeenCalled()
    expect(legacy.status.value).toBe('error')
  })
})
