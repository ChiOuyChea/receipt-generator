import { describe, expect, it } from 'vitest'
import { draftToEntry, fromApiReceipt, toApiReceipt } from '../../../src/api/adapters/receiptMapping'

const customerInfo = {
  customerName: ' Sokha ',
  phoneNumber: ' 012 345 678 ',
  deliveryAddress: 'Phnom Penh',
  deliveryFee: '2',
  discount: '',
  fixedTotalPrice: '',
  deliveryService: 'jalat',
  deliveryServiceCustom: '',
  notes: '',
}

const apiReceipt = {
  id: 'r1',
  receipt_number: 'ChiOuy-20261208-2',
  issued_on: '2026-12-08',
  template_type: 'elderly',
  customer_name: 'Sokha',
  phone: '012 345 678',
  delivery_address: 'Phnom Penh',
  delivery_service: 'jalat',
  delivery_service_custom: '',
  notes: 'Paid by ABA',
  delivery_fee_cents: 200,
  discount_cents: 150,
  fixed_total_cents: null,
  subtotal_cents: 122400,
  total_quantity: 3,
  final_total_cents: 122450,
  origin: 'app',
  created_at: '2026-12-08T10:00:00+07:00',
  created_by: { id: 2, name: 'Dara' },
  items: [
    { name: 'iPhone', quantity: 1, unit_price_cents: 119900 },
    { name: 'Case', quantity: 2, unit_price_cents: 1250 },
  ],
}

describe('receipt mapping', () => {
  it('turns the receipt page draft into the API body', () => {
    expect(
      toApiReceipt({
        id: 'abc',
        templateType: 'standard',
        customerInfo,
        products: [{ id: 'p', name: ' Case ', quantity: '2', unitPrice: '12.5' }],
      }),
    ).toEqual({
      id: 'abc',
      template_type: 'standard',
      customer_name: 'Sokha',
      phone: '012 345 678',
      delivery_address: 'Phnom Penh',
      delivery_service: 'jalat',
      delivery_service_custom: null,
      delivery_fee: 2,
      discount: 0,
      fixed_total: null,
      notes: null,
      items: [{ name: 'Case', quantity: 2, unit_price: 12.5 }],
    })
  })

  it('keeps a fixed total', () => {
    expect(toApiReceipt({ id: 'x', templateType: 'elderly', customerInfo: { ...customerInfo, fixedTotalPrice: '1150' }, products: [] }))
      .toMatchObject({ template_type: 'elderly', fixed_total: 1150 })
  })

  it('turns an API receipt into the history entry shape the panel and Duplicate use', () => {
    const entry = fromApiReceipt(apiReceipt)

    expect(entry).toMatchObject({
      id: 'r1',
      receiptNumber: 'ChiOuy-20261208-2',
      receiptDate: 'Dec 08, 2026',
      receiptDateElderly: '08-12-2026',
      templateType: 'elderly',
      createdBy: 'Dara',
      customerInfo: { customerName: 'Sokha', deliveryFee: '2', discount: '1.5', fixedTotalPrice: '', notes: 'Paid by ABA' },
      totals: { subtotal: 1224, totalQuantity: 3, deliveryFee: 2, discount: 1.5, fixedTotal: null, finalTotal: 1224.5 },
    })
    expect(entry.products).toEqual([
      { id: 'r1-0', name: 'iPhone', quantity: '1', unitPrice: '1199', warranty: null },
      { id: 'r1-1', name: 'Case', quantity: '2', unitPrice: '12.5', warranty: null },
    ])
  })

  it('makes a history entry for a receipt saved offline', () => {
    const draft = {
      receiptNumber: 'ChiOuy-20261208',
      receiptDate: 'Dec 08, 2026',
      receiptDateElderly: '08-12-2026',
      products: [{ id: 'p', name: 'Case', quantity: '1', unitPrice: '5' }],
      customerInfo,
      totals: { finalTotal: 7 },
      templateType: 'standard',
    }
    const entry = draftToEntry('id-1', draft)

    expect(entry).toMatchObject({ id: 'id-1', receiptNumber: 'ChiOuy-20261208', origin: 'offline', totals: { finalTotal: 7 } })
    expect(entry.products).not.toBe(draft.products)
  })
})

describe('warranties in the receipt mapping', () => {
  const products = [
    { id: 'a', name: 'iPhone', quantity: '1', unitPrice: '450', warranty: { value: '6', unit: 'month' } },
    { id: 'b', name: 'Case', quantity: '1', unitPrice: '5', warranty: null },
    // Old drafts have no warranty key; a half-typed box never reaches the server (the page blocks it).
    { id: 'c', name: 'Cable', quantity: '1', unitPrice: '3' },
    { id: 'd', name: 'Charger', quantity: '1', unitPrice: '9', warranty: { value: '', unit: 'month' } },
  ]

  it('sends a warranty only for products that have one, and the conditions only then', () => {
    const body = toApiReceipt({ id: 'w', templateType: 'standard', customerInfo, products, warrantyTerms: '  Keep this receipt.  ' })

    expect(body.items).toEqual([
      { name: 'iPhone', quantity: 1, unit_price: 450, warranty_value: 6, warranty_unit: 'month' },
      { name: 'Case', quantity: 1, unit_price: 5 },
      { name: 'Cable', quantity: 1, unit_price: 3 },
      { name: 'Charger', quantity: 1, unit_price: 9 },
    ])
    expect(body.warranty_terms).toBe('Keep this receipt.')

    const without = toApiReceipt({ id: 'w', templateType: 'standard', customerInfo, products: products.slice(1), warrantyTerms: 'Keep this receipt.' })
    expect(without).not.toHaveProperty('warranty_terms')
    expect(toApiReceipt({ id: 'w', templateType: 'standard', customerInfo, products, warrantyTerms: '  ' })).not.toHaveProperty('warranty_terms')
  })

  it('reads warranties, the receipt date and the conditions back', () => {
    const entry = fromApiReceipt({
      ...apiReceipt,
      warranty_terms: 'Keep this receipt.',
      items: [
        { name: 'iPhone', quantity: 1, unit_price_cents: 45000, warranty_value: 6, warranty_unit: 'month', warranty_ends_on: '2027-06-08' },
        { name: 'Case', quantity: 2, unit_price_cents: 500, warranty_value: null, warranty_unit: null, warranty_ends_on: null },
      ],
    })

    expect(entry.issuedOn).toBe('2026-12-08')
    expect(entry.warrantyTerms).toBe('Keep this receipt.')
    expect(entry.products.map((product) => product.warranty)).toEqual([{ value: '6', unit: 'month' }, null])
  })

  it('reads a receipt from a server without warranties as having none', () => {
    const entry = fromApiReceipt(apiReceipt)
    expect(entry.warrantyTerms).toBe('')
    expect(entry.products.every((product) => product.warranty === null)).toBe(true)
  })

  it('keeps the warranty, date and conditions on a receipt saved offline', () => {
    const draft = {
      receiptNumber: 'ChiOuy-20261213',
      receiptDate: 'Dec 13, 2026',
      receiptDateElderly: '13-12-2026',
      issuedOn: '2026-12-13',
      warrantyTerms: 'Keep this receipt.',
      products,
      customerInfo,
      totals: { finalTotal: 467 },
      templateType: 'standard',
    }
    const entry = draftToEntry('id-2', draft)

    expect(entry.issuedOn).toBe('2026-12-13')
    expect(entry.warrantyTerms).toBe('Keep this receipt.')
    expect(entry.products.map((product) => product.warranty)).toEqual([{ value: '6', unit: 'month' }, null, null, null])
    // A copy: editing the draft afterwards doesn't change the saved entry.
    expect(entry.products[0].warranty).not.toBe(products[0].warranty)
    expect(draftToEntry('id-3', { ...draft, products: products.slice(1) }).warrantyTerms).toBe('')
  })
})

describe('product links in the receipt mapping', () => {
  it('sends which product a tapped line came from, and nothing for a custom item', () => {
    const body = toApiReceipt({
      id: 'abc',
      templateType: 'standard',
      customerInfo,
      products: [
        { id: 'l1', name: 'iPhone 15', quantity: '1', unitPrice: '729.00', warranty: null, productId: 'prod-1' },
        { id: 'l2', name: 'SIM card', quantity: '1', unitPrice: '5', warranty: null },
      ],
    })
    expect(body.items).toEqual([
      { product_id: 'prod-1', name: 'iPhone 15', quantity: 1, unit_price: 729 },
      { name: 'SIM card', quantity: 1, unit_price: 5 },
    ])
  })

  it('reads the link back, so Duplicate keeps it', () => {
    const entry = fromApiReceipt({
      ...apiReceipt,
      items: [
        { product_id: 'prod-1', name: 'iPhone', quantity: 1, unit_price_cents: 119900 },
        { product_id: null, name: 'Case', quantity: 2, unit_price_cents: 1250 },
      ],
    })
    expect(entry.products[0].productId).toBe('prod-1')
    expect(entry.products[1]).not.toHaveProperty('productId')
  })
})
