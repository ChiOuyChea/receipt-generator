import { describe, expect, it } from 'vitest'
import {
  emptyForm,
  fromApiAgreement,
  hasMeaningfulInput,
  isValidPhone,
  missingFields,
  toApiContent,
} from '../../../src/features/agreements/agreementModel'

const complete = {
  ...emptyForm({ sellerName: 'ChiOuy', sellerPhone: '017 685 141', deliveryDays: 7 }),
  model: 'iPhone',
  totalPriceCents: 100000,
  buyerName: 'Sokha',
  buyerPhone: '098 765 432',
}

describe('agreement rules', () => {
  it.each([
    ['098 765 432', true],
    ['+855 98 765 432', true],
    ['012-345-678', true],
    ['1234567', false],
    ['abc 123 456', false],
    ['', false],
    [null, false],
  ])('phone %j valid: %s', (phone, valid) => {
    expect(isValidPhone(phone)).toBe(valid)
  })

  it('lists what is still needed to approve, in document order', () => {
    expect(missingFields(complete)).toEqual([])
    expect(missingFields(emptyForm({ deliveryDays: 7 }))).toEqual(['title', 'model', 'totalPrice', 'buyerName', 'buyerPhone', 'sellerName', 'sellerPhone'])
    expect(missingFields({ ...complete, totalPriceCents: 0, deliveryDays: 400, buyerPhone: '123' })).toEqual(['totalPrice', 'buyerPhone', 'deliveryDays'])
  })

  it('uses the model as the title unless the title was edited', () => {
    expect(toApiContent(complete)).toMatchObject({ title: 'iPhone', title_is_custom: false, total_price: 1000 })
    expect(toApiContent({ ...complete, titleIsCustom: true, title: 'Offer' })).toMatchObject({ title: 'Offer', title_is_custom: true })
    expect(missingFields({ ...complete, titleIsCustom: true, title: '' })).toEqual(['title'])
  })

  it('only counts real input as worth saving (not the pre-filled seller and days)', () => {
    expect(hasMeaningfulInput(emptyForm({ sellerName: 'ChiOuy', sellerPhone: '017', deliveryDays: 7 }))).toBe(false)
    expect(hasMeaningfulInput({ ...emptyForm(), model: 'A' })).toBe(true)
    expect(hasMeaningfulInput({ ...emptyForm(), totalPriceCents: 500 })).toBe(true)
  })

  it('maps the API agreement, including field names in missing and editable lists', () => {
    const agreement = fromApiAgreement({
      id: 'a1',
      number: 'AGR-0001',
      status: 'active',
      template_version: 1,
      title: 'X',
      title_is_custom: false,
      model: 'X',
      total_price_cents: 5000,
      buyer_name: 'B',
      buyer_phone: '098 765 432',
      seller_name: 'S',
      seller_phone: '017 685 141',
      delivery_days: 7,
      internal_note: '',
      approved_on: '2026-12-08',
      approved_by: { id: 1, name: 'Chi' },
      created_by: null,
      updated_by: { id: 2, name: 'Dara' },
      lock_version: 3,
      missing_fields: ['total_price'],
      editable_fields: ['buyer_phone', 'internal_note'],
      can: { approve: false },
    })

    expect(agreement).toMatchObject({
      number: 'AGR-0001',
      approvedBy: 'Chi',
      createdBy: '',
      updatedBy: 'Dara',
      lockVersion: 3,
      missingFields: ['totalPrice'],
      editableFields: ['buyerPhone', 'internalNote'],
    })
  })
})
