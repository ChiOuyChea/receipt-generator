import { describe, expect, it } from 'vitest'
import {
  PRODUCT_PRICE_MAX_CENTS,
  cleanProductDraft,
  findDuplicate,
  findSimilar,
  matchesProductSearch,
  productCategories,
  productInitials,
  productMatchKey,
  sortProducts,
  tidyCategory,
  tidyText,
  validateProductDraft,
} from '../../../src/lib/products'

const product = (id, name, extra = {}) => ({ id, name, priceCents: 100, category: '', hidden: false, ...extra })
// A stand-in for vue-i18n's t: the key and its params, so tests can see which message was picked.
const t = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key)

describe('product names', () => {
  it('tidies spaces and matches names that differ only in capitals or spaces', () => {
    expect(tidyText('  iPhone   15\t128GB ')).toBe('iPhone 15 128GB')
    expect(productMatchKey(' IPHONE 15  128gb')).toBe(productMatchKey('iPhone 15 128GB'))
  })

  // A Khmer keyboard's space bar types a zero-width space; phones type a space; many write none.
  it('matches Khmer names however their words are separated, and keeps Latin words apart', () => {
    const zeroWidth = 'ស្រោម\u200Bទូរស័ព្ទ'
    expect(productMatchKey(zeroWidth)).toBe(productMatchKey('ស្រោម ទូរស័ព្ទ'))
    expect(productMatchKey(zeroWidth)).toBe(productMatchKey('ស្រោមទូរស័ព្ទ'))
    expect(productMatchKey('ស្រោម  ទូរស័ព្ទ កៅស៊ូ')).toBe('ស្រោមទូរស័ព្ទកៅស៊ូ')
    // Between Latin and Khmer, or Latin words, a space still counts; a zero-width one is a space.
    expect(productMatchKey('iPhone 15 ស្រោម')).toBe('iphone 15 ស្រោម')
    expect(productMatchKey('Car\u200Bphone')).toBe(productMatchKey('car phone'))
    expect(productMatchKey('Car phone')).not.toBe(productMatchKey('Carphone'))
    // The name itself keeps what was typed.
    expect(tidyText(zeroWidth)).toBe(zeroWidth)
    expect(findDuplicate([product('k', 'ស្រោម ទូរស័ព្ទ')], zeroWidth)?.id).toBe('k')
  })

  it('finds a clash among all products, hidden ones too, but not the product itself', () => {
    const products = [product('a', 'iPhone 15 128GB'), product('b', 'Leather case', { hidden: true })]
    expect(findDuplicate(products, 'iphone  15 128gb')?.id).toBe('a')
    expect(findDuplicate(products, 'LEATHER CASE')?.id).toBe('b')
    expect(findDuplicate(products, 'iPhone 15 128GB', 'a')).toBeNull()
    expect(findDuplicate(products, '   ')).toBeNull()
  })

  it('points out close names: the same letters, or a typo or two in a longer name', () => {
    const products = [product('a', 'iPhone 15 128GB'), product('b', 'Tempered glass'), product('c', 'Case')]
    expect(findSimilar(products, 'iPhone15 128GB')?.id).toBe('a')
    expect(findSimilar(products, 'iPhone 15-128GB')?.id).toBe('a')
    expect(findSimilar(products, 'iPhone 15 128')?.id).toBe('a')
    expect(findSimilar(products, 'Tempred glass')?.id).toBe('b')
  })

  it('leaves different products, short names, hidden products and the same name alone', () => {
    const products = [product('a', 'iPhone 15'), product('b', 'Case'), product('c', 'Tempered glass', { hidden: true })]
    expect(findSimilar(products, 'iPhone 15 Pro')).toBeNull()
    expect(findSimilar(products, 'Cases')).toBeNull()
    expect(findSimilar(products, 'Tempred glass')).toBeNull()
    expect(findSimilar(products, 'iphone 15')).toBeNull()
    expect(findSimilar(products, 'iPhone 15x', 'a')).toBeNull()
  })

  it('makes initials from the first two words, Khmer clusters whole', () => {
    expect(productInitials('Car phone holder')).toBe('CP')
    expect(productInitials('case')).toBe('C')
    // A Khmer cluster is wide: one is enough.
    expect(productInitials('ស្រោម ទូរស័ព្ទ')).toBe('ស្រោ')
    expect(productInitials('')).toBe('')
  })
})

describe('categories', () => {
  it('reuses the spelling of a category that differs only in capitals', () => {
    expect(tidyCategory('  phones ', ['Phones', 'Cases'])).toBe('Phones')
    expect(tidyCategory('Power  banks', ['Phones'])).toBe('Power banks')
    expect(tidyCategory('   ', ['Phones'])).toBe('')
  })

  it('counts the categories of products on sale, A to Z', () => {
    const products = [
      product('a', 'A', { category: 'Phones' }),
      product('b', 'B', { category: 'cases' }),
      product('c', 'C', { category: 'Phones' }),
      product('d', 'D', { category: 'Watches', hidden: true }),
      product('e', 'E'),
    ]
    expect(productCategories(products)).toEqual([
      { name: 'cases', count: 1 },
      { name: 'Phones', count: 2 },
    ])
  })
})

describe('the product form', () => {
  const valid = { name: 'Clear case', priceCents: 2900, category: '', warranty: null }

  it('accepts a complete form', () => {
    expect(validateProductDraft(t, valid)).toEqual({})
    expect(validateProductDraft(t, { ...valid, priceCents: 0 })).toEqual({})
  })

  it('needs a name, a price and (when asked) a photo', () => {
    const errors = validateProductDraft(t, { ...valid, name: '  ', priceCents: null }, { photoMissing: true })
    expect(errors).toEqual({
      photo: 'productForm.errors.photoRequired',
      name: 'productForm.errors.nameRequired',
      price: 'productForm.errors.priceRequired',
    })
  })

  it('refuses a taken name, saying when the clash is hidden, but not the product being edited', () => {
    const products = [product('a', 'Clear case'), product('b', 'Old case', { hidden: true })]
    expect(validateProductDraft(t, valid, { products }).name).toBe('productForm.duplicate {"name":"Clear case"}')
    expect(validateProductDraft(t, { ...valid, name: 'old CASE' }, { products }).name).toBe('productForm.duplicateHidden {"name":"Old case"}')
    expect(validateProductDraft(t, valid, { products, editingId: 'a' })).toEqual({})
  })

  it('checks the price, category and warranty limits', () => {
    expect(validateProductDraft(t, { ...valid, priceCents: PRODUCT_PRICE_MAX_CENTS + 1 }).price).toBe('productForm.errors.priceTooHigh')
    expect(validateProductDraft(t, { ...valid, category: 'x'.repeat(41) }).category).toBe('productForm.errors.categoryTooLong {"max":40}')
    expect(validateProductDraft(t, { ...valid, warranty: { value: '99', unit: 'month' } }).warranty).toBe('validation.warranty.month')
    expect(validateProductDraft(t, { ...valid, warranty: { value: '6', unit: 'month' } })).toEqual({})
  })

  it('cleans a form for saving', () => {
    expect(cleanProductDraft({ name: ' Clear   case ', priceCents: 2900, category: 'cases', warranty: { value: '06', unit: 'month' } }, ['Cases'])).toEqual({
      name: 'Clear case',
      priceCents: 2900,
      category: 'Cases',
      warranty: { value: '6', unit: 'month' },
    })
  })
})

describe('finding and ordering products', () => {
  it('searches the name and category, capitals and spaces ignored', () => {
    const phone = product('a', 'iPhone 15 128GB', { category: 'Phones' })
    expect(matchesProductSearch(phone, 'iphone15')).toBe(true)
    expect(matchesProductSearch(phone, '15 128')).toBe(true)
    expect(matchesProductSearch(phone, 'phones')).toBe(true)
    expect(matchesProductSearch(phone, 'case')).toBe(false)
    expect(matchesProductSearch(phone, '  ')).toBe(true)
  })

  it('sorts by name (numbers in order), newest, or price', () => {
    const list = [
      product('a', 'iPhone 15', { priceCents: 72900, createdAt: '2026-12-01T00:00:00Z' }),
      product('b', 'case', { priceCents: 2900, createdAt: '2026-12-03T00:00:00Z' }),
      product('c', 'iPhone 9', { priceCents: 19900, createdAt: '2026-12-02T00:00:00Z' }),
    ]
    expect(sortProducts(list, 'name').map((p) => p.id)).toEqual(['b', 'c', 'a'])
    expect(sortProducts(list, 'newest').map((p) => p.id)).toEqual(['b', 'c', 'a'])
    expect(sortProducts(list, 'priceLow').map((p) => p.id)).toEqual(['b', 'c', 'a'])
    expect(sortProducts(list, 'priceHigh').map((p) => p.id)).toEqual(['a', 'c', 'b'])
  })
})
