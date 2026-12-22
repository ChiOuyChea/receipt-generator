import { describe, expect, it } from 'vitest'
import { createPinia } from 'pinia'
import { createProduct, isBlankLine, useReceiptStore } from '../../../src/stores/receiptStore'
import { createTestI18n } from '../../helpers'

// The receipt store's ticket (plan: tap-to-add receipt screen): lines tapped from the product list,
// custom items, and linking a custom item to a product.

const { t } = createTestI18n('en').global
const DRAFT_KEY = 'receipt-pdf-creation-draft'

const product = (overrides = {}) => ({
  id: 'prod-1',
  name: 'iPhone 15 128GB',
  priceCents: 72900,
  category: 'Phones',
  warranty: { value: '1', unit: 'year' },
  photoUrl: 'blob:photo',
  hidden: false,
  ...overrides,
})

describe('receipt store: ticket', () => {
  it('starts with an empty ticket', () => {
    const store = useReceiptStore(createPinia())
    expect(store.products).toEqual([])
    expect(store.validateProducts(t)).toBe(false)
  })

  it('drops the blank line a draft from the old screen kept, and keeps lines with anything in them', () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        products: [
          { id: 'blank', name: '', quantity: '1', unitPrice: '', warranty: null },
          { id: 'named', name: 'Case', quantity: '1', unitPrice: '' },
          { id: 'priced', name: '', quantity: '1', unitPrice: '5' },
          { id: 'covered', name: ' ', quantity: '1', unitPrice: '', warranty: { value: '', unit: 'month' } },
        ],
      }),
    )
    const store = useReceiptStore(createPinia())
    expect(store.products.map((line) => line.id)).toEqual(['named', 'priced', 'covered'])
    expect(isBlankLine(createProduct())).toBe(true)
    expect(isBlankLine(createProduct({ productId: 'p' }))).toBe(false)
  })

  it('adds a tapped product at its list price, with its default warranty', () => {
    const store = useReceiptStore(createPinia())
    const tapped = product()
    const line = store.addFromProduct(tapped)

    expect(store.products).toEqual([line])
    expect(line).toMatchObject({ name: 'iPhone 15 128GB', quantity: '1', unitPrice: '729.00', warranty: { value: '1', unit: 'year' }, productId: 'prod-1' })
    // The line has its own copy: changing the product's warranty later leaves it alone.
    tapped.warranty.value = '2'
    expect(store.products[0].warranty).toEqual({ value: '1', unit: 'year' })
  })

  it('adds one more when a product on the ticket is tapped again, keeping its sale price', () => {
    const store = useReceiptStore(createPinia())
    const first = store.addFromProduct(product({ warranty: null }))
    store.updateProduct({ ...first, unitPrice: '700' })
    store.addFromProduct(product({ warranty: null }))
    store.addFromProduct(product({ id: 'prod-2', name: 'Case', priceCents: 500, warranty: null }))
    store.addFromProduct(product({ warranty: null }))

    expect(store.products.map((line) => [line.name, line.quantity, line.unitPrice])).toEqual([
      ['iPhone 15 128GB', '3', '700'],
      ['Case', '1', '5.00'],
    ])
    expect(store.subtotal).toBe(2105)
  })

  it('steps a quantity by one, never below 1, and keeps a typed half', () => {
    const store = useReceiptStore(createPinia())
    const line = store.addProduct()
    store.stepLine(line.id, -1)
    expect(store.products[0].quantity).toBe('1')
    store.stepLine(line.id, 1)
    expect(store.products[0].quantity).toBe('2')
    store.updateProduct({ ...store.products[0], quantity: '1.5' })
    store.stepLine(line.id, 1)
    expect(store.products[0].quantity).toBe('2.5')
    store.updateProduct({ ...store.products[0], quantity: '' })
    store.stepLine(line.id, 1)
    expect(store.products[0].quantity).toBe('1')
  })

  it('takes the last line off, and Start over leaves the ticket empty', () => {
    const store = useReceiptStore(createPinia())
    const line = store.addProduct()
    store.removeProduct(line.id)
    expect(store.products).toEqual([])

    store.addFromProduct(product())
    store.customerInfo.phoneNumber = '012'
    store.resetDraft()
    expect(store.products).toEqual([])
    expect(store.customerInfo.phoneNumber).toBe('')
  })

  it('links a custom item to a product: its spelling, keeping what the line already has', () => {
    const store = useReceiptStore(createPinia())
    const typed = store.addProduct()
    store.updateProduct({ ...typed, name: 'iphone 15 128gb', unitPrice: '700', warranty: { value: '3', unit: 'month' } })
    store.productErrors[typed.id] = { name: 'old', unitPrice: 'keep' }
    store.linkLine(typed.id, product())

    expect(store.products[0]).toMatchObject({
      id: typed.id,
      name: 'iPhone 15 128GB',
      unitPrice: '700',
      warranty: { value: '3', unit: 'month' },
      productId: 'prod-1',
    })
    expect(store.productErrors[typed.id]).toEqual({ unitPrice: 'keep' })

    // A line with no price or warranty yet takes the product's.
    const empty = store.addProduct()
    store.linkLine(empty.id, product({ id: 'prod-2', name: 'Case', priceCents: 2950 }))
    expect(store.products[1]).toMatchObject({ name: 'Case', unitPrice: '29.50', warranty: { value: '1', unit: 'year' }, productId: 'prod-2' })
  })
})
