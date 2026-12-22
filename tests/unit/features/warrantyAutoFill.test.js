import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createProduct, useReceiptStore } from '../../../src/stores/receiptStore'
import { useWarrantyAutoFill } from '../../../src/features/receipts/useWarrantyAutoFill'
import { prefillReceiptFromAgreement } from '../../../src/features/agreements/lifecycle/receiptPrefill'
import {
  entryIssuedOn,
  entryWarranties,
  latestWarrantiesByName,
  productNameKey,
  receiptWarrantySummary,
  warrantyTimeLeft,
} from '../../../src/lib/warranty'
import { createTestI18n } from '../../helpers'

// Auto-fill by product name and the warranty summaries of saved receipts (plan-warranty.md W4).

const SIX_MONTHS = { value: '6', unit: 'month' }
const ONE_YEAR = { value: '1', unit: 'year' }

describe('past sales', () => {
  it('matches names trimmed, with case ignored', () => {
    expect(productNameKey('  iPhone 13 ')).toBe('iphone 13')
    expect(productNameKey(undefined)).toBe('')
  })

  it('takes the warranty of each name\'s latest sale, newest list first', () => {
    const map = latestWarrantiesByName([
      [{ name: 'iPhone 13', warranty: ONE_YEAR }, { name: 'Case', warranty: null }],
      [{ name: 'iphone 13 ', warranty: SIX_MONTHS }, { name: 'Case', warranty: SIX_MONTHS }, { name: 'Charger', warranty: { value: '99', unit: 'year' } }],
      [{ name: '  ' }, { name: 'Old', quantity: '1' }],
    ])
    expect(Object.fromEntries(map)).toEqual({
      'iphone 13': ONE_YEAR,
      // Sold last without one.
      case: null,
      // Not a valid warranty: none.
      charger: null,
      old: null,
    })
  })
})

describe('saved receipts', () => {
  const entry = {
    issuedOn: '2026-01-05',
    products: [
      { id: 'a', name: 'AirPods', warranty: { value: '1', unit: 'month' } },
      { id: 'b', name: 'iPhone 13', warranty: ONE_YEAR },
      { id: 'c', name: 'Case', warranty: null },
    ],
  }

  it('counts from the receipt date, else the day the receipt was made', () => {
    expect(entryIssuedOn(entry)).toBe('2026-01-05')
    expect(entryIssuedOn({ createdAt: new Date(2026, 2, 4, 15).toISOString() })).toBe('2026-03-04')
    expect(entryIssuedOn({})).toBe('')
  })

  it('lists each product with a warranty, its end date and how it stands', () => {
    expect(entryWarranties(entry, '2026-03-01')).toEqual([
      { product: entry.products[0], end: '2026-02-05', status: { active: false, daysLeft: -24 } },
      { product: entry.products[1], end: '2027-01-05', status: { active: true, daysLeft: 310 } },
    ])
  })

  it('sums them up for the history badge', () => {
    expect(receiptWarrantySummary(entry, '2026-03-01')).toEqual({ count: 2, active: true, latestEnd: '2027-01-05' })
    expect(receiptWarrantySummary(entry, '2027-01-05').active).toBe(true)
    expect(receiptWarrantySummary(entry, '2027-01-06')).toEqual({ count: 2, active: false, latestEnd: '2027-01-05' })
    expect(receiptWarrantySummary({ issuedOn: '2026-01-05', products: [{ name: 'Case' }] })).toBeNull()
    // Saved before warranties existed.
    expect(receiptWarrantySummary({ receiptNumber: 'ChiOuy-1', products: [{ name: 'Case', quantity: '1' }] })).toBeNull()
  })

  it('says how long is left', () => {
    const { t } = createTestI18n().global
    expect(warrantyTimeLeft(t, { active: true, daysLeft: 182 })).toBe('182 days left')
    expect(warrantyTimeLeft(t, { active: true, daysLeft: 1 })).toBe('1 day left')
    expect(warrantyTimeLeft(t, { active: true, daysLeft: 0 })).toBe('Ends today')
    expect(warrantyTimeLeft(t, { active: false, daysLeft: -3 })).toBe('Ended')
    expect(warrantyTimeLeft(t, null)).toBe('')
  })
})

describe('useWarrantyAutoFill', () => {
  let scope
  let store
  let lastWarranties
  let autoFill

  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    setActivePinia(createPinia())
    store = useReceiptStore()
    lastWarranties = shallowRef(new Map([['iphone 13', SIX_MONTHS], ['airpods pro', ONE_YEAR], ['case', null]]))
  })

  afterEach(() => {
    scope?.stop()
    vi.useRealTimers()
  })

  async function start(products = [createProduct({ id: 'p1' })]) {
    store.products = products
    scope = effectScope()
    autoFill = scope.run(() => useWarrantyAutoFill({ receipt: store, lastWarranties }))
    await nextTick()
  }

  const product = (id = 'p1') => store.products.find((item) => item.id === id)
  const filled = (id = 'p1') => autoFill.filledIds.value.has(id)

  async function type(name, id = 'p1') {
    store.updateProduct({ ...product(id), name })
    await nextTick()
  }

  async function pause() {
    vi.advanceTimersByTime(500)
    await nextTick()
  }

  // What the warranty controls do when the user changes them.
  async function choose(warranty, id = 'p1') {
    store.updateProduct({ ...product(id), warranty })
    await nextTick()
  }

  it('fills the last sale\'s warranty once typing pauses', async () => {
    await start()
    await type('iPhone')
    await type('iPhone 13')
    vi.advanceTimersByTime(400)
    expect(product().warranty).toBeNull()

    await pause()
    expect(product().warranty).toEqual(SIX_MONTHS)
    expect(filled()).toBe(true)
  })

  it('ignores case and spaces around the name', async () => {
    await start()
    await type('  IPHONE 13 ')
    await pause()
    expect(product().warranty).toEqual(SIX_MONTHS)
  })

  it('changes nothing when the last sale had no warranty, or the name is new', async () => {
    await start([createProduct({ id: 'p1' }), createProduct({ id: 'p2' })])
    await type('Case')
    await type('Something new', 'p2')
    await pause()
    expect(store.products.map((item) => item.warranty)).toEqual([null, null])
    expect(autoFill.filledIds.value.size).toBe(0)
  })

  it('follows the name while the warranty is still the auto-filled one', async () => {
    await start()
    await type('iPhone 13')
    await pause()
    await type('AirPods Pro')
    await pause()
    expect(product().warranty).toEqual(ONE_YEAR)
    expect(filled()).toBe(true)

    // No longer a product sold before: taken off again.
    await type('AirPods Pro 2')
    await pause()
    expect(product().warranty).toBeNull()
    expect(filled()).toBe(false)
  })

  it('never overrides a length the user picked', async () => {
    await start()
    await type('iPhone 13')
    await pause()
    await choose({ value: '3', unit: 'month' })
    expect(filled()).toBe(false)

    await type('AirPods Pro')
    await pause()
    expect(product().warranty).toEqual({ value: '3', unit: 'month' })
  })

  it('never puts back a warranty the user took off', async () => {
    await start()
    await type('iPhone 13')
    await pause()
    await choose(null)

    await type('iPhone 13 ')
    await type('AirPods Pro')
    await pause()
    expect(product().warranty).toBeNull()
  })

  it('leaves a warranty ticked before the name was typed', async () => {
    await start()
    await choose({ value: '7', unit: 'day' })
    await type('iPhone 13')
    await pause()
    expect(product().warranty).toEqual({ value: '7', unit: 'day' })
    expect(filled()).toBe(false)
  })

  it('leaves products as they came: a restored draft or a duplicate is not filled', async () => {
    await start([createProduct({ id: 'p1', name: 'iPhone 13' }), createProduct({ id: 'p2', name: 'Case', warranty: ONE_YEAR })])
    await pause()
    expect(store.products.map((item) => item.warranty)).toEqual([null, ONE_YEAR])

    // A product that came with a warranty counts as chosen.
    await type('AirPods Pro', 'p2')
    await pause()
    expect(product('p2').warranty).toEqual(ONE_YEAR)
  })

  it('counts Apply to all and Undo as the user\'s choice', async () => {
    await start([createProduct({ id: 'p1' }), createProduct({ id: 'p2' })])
    const previous = store.applyWarrantyToAll(ONE_YEAR)
    await nextTick()
    // Undo, from the toast a moment later.
    store.restoreWarranties(previous)
    await nextTick()

    await type('iPhone 13')
    await pause()
    expect(product().warranty).toBeNull()
  })

  it('fills at once when a suggestion is picked or the field is left after typing', async () => {
    await start([createProduct({ id: 'p1' }), createProduct({ id: 'p2' })])
    store.updateProduct({ ...product(), name: 'iPhone 13' })
    autoFill.pick('p1')
    expect(product().warranty).toEqual(SIX_MONTHS)

    await type('AirPods Pro', 'p2')
    autoFill.settle('p2')
    expect(product('p2').warranty).toEqual(ONE_YEAR)
  })

  it('does nothing when the field is left without a change', async () => {
    await start([createProduct({ id: 'p1', name: 'iPhone 13' })])
    autoFill.settle('p1')
    expect(product().warranty).toBeNull()
  })

  it('settles every product still waiting before a receipt is checked or made', async () => {
    await start([createProduct({ id: 'p1' }), createProduct({ id: 'p2' })])
    await type('iPhone 13')
    await type('AirPods Pro', 'p2')
    autoFill.flush()
    expect(store.products.map((item) => item.warranty)).toEqual([SIX_MONTHS, ONE_YEAR])
  })

  it('forgets removed products', async () => {
    await start([createProduct({ id: 'p1' }), createProduct({ id: 'p2' })])
    await type('iPhone 13')
    store.removeProduct('p1')
    await nextTick()
    await pause()
    expect(store.products.map((item) => item.id)).toEqual(['p2'])
  })

  describe('a receipt made from an agreement at hand-over (D10)', () => {
    const agreement = { id: 'a1', number: 'A-001', model: 'iPhone 13', totalPriceCents: 45000, buyerName: 'Sokha', buyerPhone: '012' }

    it('fills the warranty this model was last sold with', async () => {
      prefillReceiptFromAgreement(agreement, 'Agreement A-001', store)
      expect(store.warrantyAutoFillIds).toEqual([store.products[0].id])
      scope = effectScope()
      autoFill = scope.run(() => useWarrantyAutoFill({ receipt: store, lastWarranties }))
      await nextTick()

      expect(store.products[0].warranty).toEqual(SIX_MONTHS)
      expect(autoFill.filledIds.value.has(store.products[0].id)).toBe(true)
      expect(store.warrantyAutoFillIds).toEqual([])
    })

    it('waits for past sales to arrive (API mode)', async () => {
      lastWarranties.value = new Map()
      prefillReceiptFromAgreement(agreement, 'Agreement A-001', store)
      scope = effectScope()
      autoFill = scope.run(() => useWarrantyAutoFill({ receipt: store, lastWarranties }))
      await nextTick()
      expect(store.products[0].warranty).toBeNull()

      lastWarranties.value = new Map([['iphone 13', ONE_YEAR]])
      await nextTick()
      expect(store.products[0].warranty).toEqual(ONE_YEAR)
    })

    // Review of W4: a reply landing while the receipt was saved filled it in after the request had
    // gone, so the PDF printed a warranty the server never got.
    it('stops waiting once the receipt is being made', async () => {
      lastWarranties.value = new Map()
      prefillReceiptFromAgreement(agreement, 'Agreement A-001', store)
      scope = effectScope()
      autoFill = scope.run(() => useWarrantyAutoFill({ receipt: store, lastWarranties }))
      await nextTick()

      autoFill.finish()
      expect(store.warrantyAutoFillIds).toEqual([])
      lastWarranties.value = new Map([['iphone 13', ONE_YEAR]])
      await nextTick()
      expect(store.products[0].warranty).toBeNull()
    })

    it('fills a name still waiting on the pause when the receipt is made', async () => {
      await start()
      await type('iPhone 13')
      autoFill.finish()
      expect(product().warranty).toEqual(SIX_MONTHS)
    })

    it('stops waiting once the name is changed by hand, and starts empty after a reset', async () => {
      lastWarranties.value = new Map()
      prefillReceiptFromAgreement(agreement, 'Agreement A-001', store)
      scope = effectScope()
      autoFill = scope.run(() => useWarrantyAutoFill({ receipt: store, lastWarranties }))
      await nextTick()
      await type('iPhone 13 Pro', store.products[0].id)
      expect(store.warrantyAutoFillIds).toEqual([])

      prefillReceiptFromAgreement(agreement, 'Agreement A-001', store)
      store.resetDraft()
      expect(store.warrantyAutoFillIds).toEqual([])
    })

    it('is not saved with the draft', async () => {
      store._initPersistence()
      prefillReceiptFromAgreement(agreement, 'Agreement A-001', store)
      await nextTick()
      expect(JSON.parse(localStorage.getItem('receipt-pdf-creation-draft'))).not.toHaveProperty('warrantyAutoFillIds')
    })
  })
})
