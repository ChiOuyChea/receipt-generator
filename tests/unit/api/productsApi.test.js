import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError } from 'axios'

const endpoint = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), hide: vi.fn(), restore: vi.fn(), pastSales: vi.fn(), import: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ productsApi: endpoint }))

const { productsApi, fromApi, toApi, PRODUCTS_CACHE_KEY } = await import('../../../src/api/adapters/productsApi')

const serverProduct = (extra = {}) => ({
  id: 'p1',
  name: 'Clear case',
  price_cents: 2900,
  category: 'Cases',
  warranty_value: 6,
  warranty_unit: 'month',
  photo_url: '/api/v1/products/p1/photo?v=abc',
  has_photo: true,
  hidden: false,
  hidden_at: null,
  created_at: '2026-12-22T03:00:00+07:00',
  updated_at: '2026-12-22T03:00:00+07:00',
  ...extra,
})

const httpError = (status, data = {}) => new AxiosError('x', 'ERR', {}, null, { status, data, headers: {}, config: {} })

beforeEach(() => {
  Object.values(endpoint).forEach((fn) => fn.mockReset())
})

describe('products from the server', () => {
  it('maps a product to the app\'s shape and back', () => {
    expect(fromApi(serverProduct())).toEqual({
      id: 'p1',
      name: 'Clear case',
      priceCents: 2900,
      category: 'Cases',
      warranty: { value: '6', unit: 'month' },
      photoUrl: '/api/v1/products/p1/photo?v=abc',
      hasPhoto: true,
      hidden: false,
      createdAt: '2026-12-22T03:00:00+07:00',
      updatedAt: '2026-12-22T03:00:00+07:00',
      sold: 0,
      soldRecent: 0,
      lastSoldOn: null,
      lastSoldAt: null,
    })
    expect(fromApi(serverProduct({ sold: 160, sold_recent: 1.5, last_sold_on: '2026-12-20' }))).toMatchObject({ sold: 160, soldRecent: 1.5, lastSoldOn: '2026-12-20' })
    expect(fromApi(serverProduct({ warranty_value: null, warranty_unit: null, category: '', photo_url: null, has_photo: false }))).toMatchObject({
      warranty: null,
      category: '',
      photoUrl: null,
      hasPhoto: false,
    })
    expect(toApi({ name: 'Clear case', priceCents: 2900, category: '', warranty: { value: '06', unit: 'month' } })).toEqual({
      name: 'Clear case',
      price_cents: 2900,
      category: '',
      warranty_value: 6,
      warranty_unit: 'month',
    })
    expect(toApi({ name: 'A', priceCents: 0, category: 'X', warranty: null })).toMatchObject({ warranty_value: null, warranty_unit: null })
  })

  it('sends a new product with its photo, and an edit with or without one', async () => {
    const photo = new Blob(['jpeg'], { type: 'image/jpeg' })
    endpoint.create.mockResolvedValue(serverProduct())
    endpoint.update.mockResolvedValue(serverProduct({ price_cents: 3100 }))

    await productsApi.create({ name: 'Clear case', priceCents: 2900, category: 'Cases', warranty: null }, photo)
    expect(endpoint.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Clear case', price_cents: 2900 }), photo)

    const updated = await productsApi.update('p1', { name: 'Clear case', priceCents: 3100, category: 'Cases', warranty: null }, null)
    expect(endpoint.update).toHaveBeenCalledWith('p1', expect.objectContaining({ price_cents: 3100 }), null)
    expect(updated.priceCents).toBe(3100)
  })

  it('hides and restores through their own calls', async () => {
    endpoint.hide.mockResolvedValue(serverProduct({ hidden: true }))
    endpoint.restore.mockResolvedValue(serverProduct())

    expect((await productsApi.setHidden('p1', true)).hidden).toBe(true)
    expect((await productsApi.setHidden('p1', false)).hidden).toBe(false)
    expect(endpoint.hide).toHaveBeenCalledWith('p1')
    expect(endpoint.restore).toHaveBeenCalledWith('p1')
  })

  it('names what went wrong', async () => {
    const draft = { name: 'Clear case', priceCents: 1, category: '', warranty: null }

    endpoint.create.mockRejectedValueOnce(httpError(409, { code: 'duplicate-name', product: serverProduct({ hidden: true }) }))
    await expect(productsApi.create(draft, new Blob())).rejects.toMatchObject({ code: 'duplicate-name', product: { id: 'p1', hidden: true } })

    endpoint.create.mockRejectedValueOnce(httpError(422, { errors: { price_cents: ['Too high.'] } }))
    await expect(productsApi.create(draft, new Blob())).rejects.toMatchObject({ code: 'invalid', fields: { price_cents: 'Too high.' } })

    endpoint.hide.mockRejectedValueOnce(httpError(403))
    await expect(productsApi.setHidden('p1', true)).rejects.toMatchObject({ code: 'forbidden' })

    endpoint.update.mockRejectedValueOnce(httpError(404))
    await expect(productsApi.update('p1', draft)).rejects.toMatchObject({ code: 'not-found' })

    endpoint.list.mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
    await expect(productsApi.list()).rejects.toMatchObject({ code: 'network' })

    endpoint.list.mockRejectedValueOnce(httpError(500))
    await expect(productsApi.list()).rejects.toMatchObject({ code: 'server' })
  })

  it('reads past sales and sends an import', async () => {
    endpoint.pastSales.mockResolvedValue([
      { name: 'Tempered glass', quantity: 160, lines: 150, last_sold_on: '2026-12-22', price_cents: 800, warranty_value: null, warranty_unit: null },
      { name: 'iPhone 15', quantity: 2.5, lines: 2, last_sold_on: '2026-12-20', price_cents: 72900, warranty_value: 1, warranty_unit: 'year' },
    ])
    expect(await productsApi.pastSales()).toEqual([
      { name: 'Tempered glass', quantity: 160, lines: 150, lastSoldOn: '2026-12-22', priceCents: 800, warranty: null },
      { name: 'iPhone 15', quantity: 2.5, lines: 2, lastSoldOn: '2026-12-20', priceCents: 72900, warranty: { value: '1', unit: 'year' } },
    ])

    endpoint.import.mockResolvedValue({ data: [serverProduct({ has_photo: false, photo_url: null, sold: 4 })], created: 1, linked: 4 })
    const result = await productsApi.importProducts({
      products: [{ name: 'Clear case', priceCents: 2900, category: 'Cases', warranty: { value: '6', unit: 'month' }, names: ['clear  CASE'] }],
      links: [{ productId: 'p9', names: ['iPhone15'] }],
    })
    expect(endpoint.import).toHaveBeenCalledWith({
      products: [{ name: 'Clear case', price_cents: 2900, category: 'Cases', warranty_value: 6, warranty_unit: 'month', names: ['clear  CASE'] }],
      links: [{ product_id: 'p9', names: ['iPhone15'] }],
    })
    expect(result).toMatchObject({ created: 1, linked: 4, items: [{ id: 'p1', hasPhoto: false, sold: 4 }] })
  })

  it('sends a big import in batches the server takes, adding up what each did', async () => {
    endpoint.import
      .mockResolvedValueOnce({ data: [serverProduct({ id: 'a' })], created: 200, linked: 300 })
      .mockResolvedValueOnce({ data: [serverProduct({ id: 'a' }), serverProduct({ id: 'b' })], created: 150, linked: 10 })
    const products = Array.from({ length: 350 }, (_, i) => ({ name: `Item ${i}`, priceCents: 100, category: '', warranty: null }))

    const result = await productsApi.importProducts({ products, links: [{ productId: 'p9', names: ['iPhone15'] }] })

    expect(endpoint.import).toHaveBeenCalledTimes(2)
    const [[first], [second]] = endpoint.import.mock.calls
    expect([first.products.length, first.links.length, second.products.length, second.links.length]).toEqual([200, 1, 150, 0])
    expect(second.products[0].name).toBe('Item 200')
    expect(result).toMatchObject({ created: 350, linked: 310, items: [{ id: 'a' }, { id: 'b' }] })
  })

  it('keeps a copy of the list in this browser', () => {
    expect(productsApi.cached()).toBeNull()
    productsApi.remember([fromApi(serverProduct())])
    expect(productsApi.cached()).toEqual([fromApi(serverProduct())])
    localStorage.setItem(PRODUCTS_CACHE_KEY, '{broken')
    expect(productsApi.cached()).toBeNull()
  })
})
