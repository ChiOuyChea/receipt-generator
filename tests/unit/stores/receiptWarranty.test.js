import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createProduct, useReceiptStore } from '../../../src/stores/receiptStore'
import { initStorePersistence } from '../../../src/stores/persistence'
import { createTestI18n } from '../../helpers'

const { t } = createTestI18n('en').global
const DRAFT_KEY = 'receipt-pdf-creation-draft'

afterEach(() => {
  vi.useRealTimers()
})

describe('receipt store: warranty', () => {
  it('makes new products without a warranty', () => {
    expect(createProduct()).toMatchObject({ name: '', quantity: '1', unitPrice: '', warranty: null })
    expect(useReceiptStore(createPinia()).addProduct().warranty).toBeNull()
  })

  it('loads a draft saved before warranties existed', () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ products: [{ id: 'a', name: 'Phone', quantity: '1', unitPrice: '100' }] }))
    const store = useReceiptStore(createPinia())

    expect(store.products[0].name).toBe('Phone')
    expect(store.warrantyCount).toBe(0)
    expect(store.validateProducts(t)).toBe(true)
  })

  it('saves warranties with the draft', async () => {
    const pinia = createPinia()
    initStorePersistence(pinia)
    const store = useReceiptStore(pinia)
    store.updateProduct({ ...store.addProduct(), warranty: { value: '6', unit: 'month' } })
    await nextTick()

    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)).products[0].warranty).toEqual({ value: '6', unit: 'month' })
  })

  it('counts products whose warranty will print', () => {
    const store = useReceiptStore(createPinia())
    store.products = [
      createProduct({ warranty: { value: '6', unit: 'month' } }),
      createProduct({ warranty: { value: '', unit: 'month' } }),
      createProduct(),
    ]
    expect(store.warrantyCount).toBe(1)
  })

  it('flags a ticked warranty without a usable length, naming the range of its unit', () => {
    const store = useReceiptStore(createPinia())
    store.products = [
      createProduct({ name: 'Phone', unitPrice: '100', warranty: { value: '', unit: 'month' } }),
      createProduct({ name: 'Watch', unitPrice: '50', warranty: { value: '400', unit: 'day' } }),
      createProduct({ name: 'Case', unitPrice: '5', warranty: { value: '1', unit: 'year' } }),
    ]

    expect(store.validateProducts(t)).toBe(false)
    const [phone, watch, item] = store.products
    expect(store.productErrors[phone.id]).toEqual({ warranty: 'Enter a warranty of 1–60 months.' })
    expect(store.productErrors[watch.id]).toEqual({ warranty: 'Enter a warranty of 1–365 days.' })
    expect(store.productErrors[item.id]).toBeUndefined()
  })

  it('applies one warranty to every product and can undo it', () => {
    const store = useReceiptStore(createPinia())
    store.products = [
      createProduct({ name: 'Phone', warranty: { value: '6', unit: 'month' } }),
      createProduct({ name: 'Case' }),
      createProduct({ name: 'Charger', warranty: { value: '7', unit: 'day' } }),
    ]
    const [phone, item, charger] = store.products
    store.productErrors = { [item.id]: { warranty: 'old message', name: 'keep' } }

    const previous = store.applyWarrantyToAll({ value: '1', unit: 'year' })

    expect(store.products.map((p) => p.warranty)).toEqual([
      { value: '1', unit: 'year' },
      { value: '1', unit: 'year' },
      { value: '1', unit: 'year' },
    ])
    expect(store.productErrors[item.id]).toEqual({ name: 'keep' })

    store.removeProduct(charger.id)
    store.restoreWarranties(previous)
    expect(store.products.map((p) => [p.id, p.warranty])).toEqual([
      [phone.id, { value: '6', unit: 'month' }],
      [item.id, null],
    ])
  })

  it('ignores Apply to all with an unusable warranty', () => {
    const store = useReceiptStore(createPinia())
    store.addProduct()
    expect(store.applyWarrantyToAll({ value: '', unit: 'month' })).toBeNull()
    expect(store.products[0].warranty).toBeNull()
  })

  it('keeps warranties when duplicating, dropping broken ones and handling old entries', () => {
    const store = useReceiptStore(createPinia())
    store.duplicateFrom({
      products: [
        { id: 'x', name: 'Phone', quantity: '1', unitPrice: '100', warranty: { value: 6, unit: 'month' } },
        { id: 'y', name: 'Case', quantity: '1', unitPrice: '5', warranty: { value: '0', unit: 'month' } },
        { id: 'z', name: 'Old entry', quantity: '1', unitPrice: '5' },
      ],
      customerInfo: {},
    })

    expect(store.products.map((p) => p.warranty)).toEqual([{ value: '6', unit: 'month' }, null, null])
    expect(store.products.map((p) => p.id)).not.toContain('x')
  })
})

describe('receipt store: receipt date', () => {
  it('holds the date as ISO and in both printed styles', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 13, 10, 0))
    const store = useReceiptStore(createPinia())

    expect(store.issuedOn).toBe('2026-12-13')
    expect(store.receiptDate).toBe('Dec 13, 2026')
    expect(store.receiptDateElderly).toBe('13-12-2026')
  })

  it('moves to the new day when refreshed after midnight', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 13, 23, 50))
    const store = useReceiptStore(createPinia())

    vi.setSystemTime(new Date(2026, 11, 14, 0, 5))
    store.refreshReceiptDate()

    expect(store.issuedOn).toBe('2026-12-14')
    expect(store.receiptDate).toBe('Dec 14, 2026')
    expect(store.receiptDateElderly).toBe('14-12-2026')
  })

  it('does not touch the state when the day is the same', () => {
    const store = useReceiptStore(createPinia())
    const changes = vi.fn()
    store.$subscribe(changes, { flush: 'sync' })

    store.refreshReceiptDate()
    expect(changes).not.toHaveBeenCalled()
  })
})
