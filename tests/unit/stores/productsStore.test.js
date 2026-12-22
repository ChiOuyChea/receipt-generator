import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useProductsStore } from '../../../src/stores/productsStore'
import { PRODUCTS_STORAGE_KEY, productsLocal } from '../../../src/api/adapters/productsLocal'
import { RECEIPT_HISTORY_KEY } from '../../../src/api/adapters/receiptHistoryLocal'
import { localReceiptEntries, reloadLocalReceiptHistoryForTests } from '../../../src/composables/useReceiptHistory'
import { getPhoto, putPhoto, resetPhotoDbForTests } from '../../../src/lib/photoDb'

// jsdom has no IndexedDB, so photos go to photoDb's in-memory fallback here; the real browser run
// covers IndexedDB.

let urlCount = 0

beforeEach(() => {
  setActivePinia(createPinia())
  resetPhotoDbForTests()
  urlCount = 0
  URL.createObjectURL = vi.fn(() => `blob:photo-${++urlCount}`)
  URL.revokeObjectURL = vi.fn()
})

const photo = () => new Blob(['jpeg'], { type: 'image/jpeg' })
const stored = () => JSON.parse(localStorage.getItem(PRODUCTS_STORAGE_KEY))
const draft = (extra = {}) => ({ name: 'Clear case', priceCents: 2900, category: '', warranty: null, ...extra })

describe('products store (browser-only)', () => {
  it('starts empty, then adds a product with its photo and keeps it in this browser', async () => {
    const store = useProductsStore()
    await store.load()
    expect(store.status).toBe('ready')
    expect(store.items).toEqual([])

    const created = await store.create(draft({ name: '  Clear   case ', warranty: { value: '6', unit: 'month' } }), photo())

    expect(created).toMatchObject({ name: 'Clear case', priceCents: 2900, hasPhoto: true, photoUrl: 'blob:photo-1', hidden: false })
    expect(created.warranty).toEqual({ value: '6', unit: 'month' })
    expect(store.items).toHaveLength(1)
    const [record] = stored()
    expect(record).toMatchObject({ id: created.id, name: 'Clear case', priceCents: 2900, hidden: false })
    expect(await getPhoto(record.photoId)).toBeInstanceOf(Blob)
  })

  it('reads the list back, marking a product whose photo is gone as needing one', async () => {
    await putPhoto('p1', photo())
    localStorage.setItem(
      PRODUCTS_STORAGE_KEY,
      JSON.stringify([
        { id: 'a', name: 'Charger', priceCents: 1900, category: 'Chargers', warranty: { value: '6', unit: 'month' }, photoId: 'p1' },
        { id: 'b', name: 'Cable', priceCents: 900, category: 'Chargers', warranty: null, photoId: 'lost' },
        { id: 'c', name: 'Old phone', priceCents: 1, category: 'Phones', photoId: null, hidden: true },
      ]),
    )
    const store = useProductsStore()
    await store.load()

    expect(store.items.map((p) => [p.name, p.hasPhoto])).toEqual([['Charger', true], ['Cable', false], ['Old phone', false]])
    expect(store.onSale.map((p) => p.id)).toEqual(['a', 'b'])
    expect(store.hiddenCount).toBe(1)
    expect(store.categories).toEqual([{ name: 'Chargers', count: 2 }])
  })

  it('refuses a name that is taken, capitals and spaces ignored', async () => {
    const store = useProductsStore()
    await store.load()
    await store.create(draft(), photo())

    await expect(store.create(draft({ name: 'CLEAR  CASE' }), photo())).rejects.toMatchObject({ code: 'duplicate-name' })
    expect(store.items).toHaveLength(1)
  })

  it('files a new product under an existing category spelled differently', async () => {
    const store = useProductsStore()
    await store.load()
    await store.create(draft({ category: 'Cases' }), photo())
    const second = await store.create(draft({ name: 'Leather case', category: ' cases ' }), photo())

    expect(second.category).toBe('Cases')
    expect(store.categories).toEqual([{ name: 'Cases', count: 2 }])
  })

  it('edits a product, replacing its photo and dropping the old one', async () => {
    const store = useProductsStore()
    await store.load()
    const created = await store.create(draft(), photo())
    const oldPhotoId = stored()[0].photoId

    const updated = await store.update(created.id, draft({ name: 'Clear MagSafe case', priceCents: 3500 }), photo())

    expect(updated).toMatchObject({ id: created.id, name: 'Clear MagSafe case', priceCents: 3500, photoUrl: 'blob:photo-2' })
    expect(stored()[0].photoId).not.toBe(oldPhotoId)
    expect(await getPhoto(oldPhotoId)).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo-1')
  })

  it('keeps the photo when an edit brings none', async () => {
    const store = useProductsStore()
    await store.load()
    const created = await store.create(draft(), photo())

    const updated = await store.update(created.id, draft({ priceCents: 3100 }))

    expect(updated).toMatchObject({ priceCents: 3100, hasPhoto: true, photoUrl: created.photoUrl })
  })

  it('hides and restores a product', async () => {
    const store = useProductsStore()
    await store.load()
    const created = await store.create(draft(), photo())

    await store.hide(created.id)
    expect(store.onSale).toEqual([])
    expect(stored()[0].hidden).toBe(true)

    await store.restore(created.id)
    expect(store.onSale.map((p) => p.id)).toEqual([created.id])
  })

  it('says when this browser has no room left, and keeps nothing half-saved', async () => {
    const store = useProductsStore()
    await store.load()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    await expect(store.create(draft(), photo())).rejects.toMatchObject({ code: 'storage-full' })
    expect(store.items).toEqual([])
    setItem.mockRestore()
    expect(localStorage.getItem(PRODUCTS_STORAGE_KEY)).toBeNull()
  })

  it("keeps a new product saved when its past sales can't be written back", async () => {
    localStorage.setItem(RECEIPT_HISTORY_KEY, JSON.stringify([{ id: 'r1', products: [{ id: 'l1', name: 'Clear case', quantity: '1', unitPrice: '29' }] }]))
    reloadLocalReceiptHistoryForTests()
    const store = useProductsStore()
    await store.load()
    const setItem = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === RECEIPT_HISTORY_KEY) throw new DOMException('full', 'QuotaExceededError')
      return setItem.call(this, key, value)
    })

    const created = await store.create(draft(), photo())
    spy.mockRestore()

    expect(stored().map((record) => record.id)).toEqual([created.id])
    expect(localReceiptEntries()[0].products[0].productId).toBe(created.id)
    localStorage.removeItem(RECEIPT_HISTORY_KEY)
    reloadLocalReceiptHistoryForTests()
  })

  it('reads the list again when it changed while being read, instead of putting the old one back', async () => {
    const store = useProductsStore()
    await store.load()
    const list = productsLocal.list.bind(productsLocal)
    let answerOld
    const spy = vi
      .spyOn(productsLocal, 'list')
      .mockImplementationOnce(() => new Promise((resolve) => (answerOld = resolve)))
      .mockImplementation(list)

    const loading = store.load({ force: true })
    const created = await store.create(draft(), photo())
    answerOld([])
    await loading

    expect(store.items.map((product) => product.id)).toEqual([created.id])
    expect(spy).toHaveBeenCalledTimes(2)
    spy.mockRestore()
  })
})
