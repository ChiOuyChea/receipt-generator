import { describe, expect, it } from 'vitest'
import {
  bestSellersFirst,
  importCandidates,
  importPlan,
  linkLinesToProducts,
  pastSalesFromHistory,
  recentlySold,
  salesFromHistory,
  salesFromProducts,
  salesOf,
  sortBySales,
  tickedAtFirst,
} from '../../../src/lib/productSales'

const product = (id, name, extra = {}) => ({ id, name, priceCents: 1000, category: '', warranty: null, hidden: false, ...extra })
const line = (name, quantity = '1', extra = {}) => ({ id: name, name, quantity, unitPrice: '10', warranty: null, ...extra })
const entry = (issuedOn, products, extra = {}) => ({ id: issuedOn, issuedOn, products, createdAt: `${issuedOn}T03:00:00.000Z`, ...extra })

describe('sales', () => {
  it('counts the lines linked to each product, the last 90 days apart, and the latest day', () => {
    const sales = salesFromHistory(
      [
        entry('2026-12-20', [line('Case', '2', { productId: 'case' }), line('Typed', '5')]),
        entry('2026-09-24', [line('Case', '1.5', { productId: 'case' })]),
        entry('2026-09-23', [line('Case', '4', { productId: 'case' }), line('Glass', '1', { productId: 'glass' })]),
        // Made before receipts had a date of their own: the day it was made counts.
        { id: 'old', createdAt: '2026-12-21T05:00:00.000Z', products: [line('Glass', '1', { productId: 'glass' })] },
      ],
      '2026-12-22',
    )

    expect(salesOf(sales, 'case')).toEqual({ sold: 7.5, soldRecent: 3.5, lastSoldOn: '2026-12-20', lastSoldAt: '2026-12-20T03:00:00.000Z' })
    expect(salesOf(sales, 'glass')).toEqual({ sold: 2, soldRecent: 1, lastSoldOn: '2026-12-21', lastSoldAt: '2026-12-21T05:00:00.000Z' })
    expect(salesOf(sales, 'none')).toEqual({ sold: 0, soldRecent: 0, lastSoldOn: null, lastSoldAt: null })
  })

  it('reads what the server counted', () => {
    const sales = salesFromProducts([product('a', 'A', { sold: 3, soldRecent: 1, lastSoldOn: '2026-12-01', lastSoldAt: '2026-12-01T10:00:00+07:00' }), product('b', 'B')])
    expect(salesOf(sales, 'a')).toEqual({ sold: 3, soldRecent: 1, lastSoldOn: '2026-12-01', lastSoldAt: '2026-12-01T10:00:00+07:00' })
    expect(salesOf(sales, 'b')).toEqual({ sold: 0, soldRecent: 0, lastSoldOn: null, lastSoldAt: null })
  })

  it('puts best sellers first, lists the most recent sales, and sorts by sales', () => {
    const list = [product('a', 'Adapter'), product('b', 'Battery'), product('c', 'Cable'), product('d', 'Dock')]
    const sales = new Map([
      ['a', { sold: 50, soldRecent: 1, lastSoldOn: '2026-10-01' }],
      ['b', { sold: 5, soldRecent: 5, lastSoldOn: '2026-12-22' }],
      ['c', { sold: 9, soldRecent: 5, lastSoldOn: '2026-12-22' }],
    ])

    expect(bestSellersFirst(list, sales).map((p) => p.id)).toEqual(['c', 'b', 'a', 'd'])
    expect(recentlySold(list, sales).map((p) => p.id)).toEqual(['b', 'c', 'a'])
    expect(recentlySold(list, sales, 1).map((p) => p.id)).toEqual(['b'])
    expect(sortBySales(list, 'mostSold', sales).map((p) => p.id)).toEqual(['a', 'c', 'b', 'd'])
    expect(sortBySales(list, 'lastSale', sales).map((p) => p.id)).toEqual(['c', 'b', 'a', 'd'])
    // No sales at all: A to Z.
    expect(bestSellersFirst([list[2], list[0]], new Map()).map((p) => p.id)).toEqual(['a', 'c'])
  })

  it('lists the latest sale first in Recent, by the time it was saved', () => {
    const list = [product('a', 'Adapter'), product('b', 'Battery'), product('c', 'Cable')]
    const sales = salesFromHistory(
      [
        entry('2026-12-22', [line('Cable', '1', { productId: 'c' })], { createdAt: '2026-12-22T09:30:00.000Z' }),
        entry('2026-12-22', [line('Adapter', '20', { productId: 'a' })], { createdAt: '2026-12-22T08:00:00.000Z' }),
        entry('2026-12-21', [line('Battery', '50', { productId: 'b' })]),
      ],
      '2026-12-22',
    )
    expect(recentlySold(list, sales).map((p) => p.id)).toEqual(['c', 'a', 'b'])
    expect(sortBySales(list, 'lastSale', sales).map((p) => p.id)).toEqual(['c', 'a', 'b'])
  })

  it('links a typed line named like a product, and keeps every line as it was', () => {
    const lines = [line('clear  CASE', '1', { unitPrice: '25' }), line('Screen fitting'), line('Glass', '1', { productId: 'kept' })]
    const linked = linkLinesToProducts(lines, [product('case', 'Clear case'), product('glass', 'Glass')])

    expect(linked.map((item) => item.productId)).toEqual(['case', undefined, 'kept'])
    expect(linked[0]).toMatchObject({ name: 'clear  CASE', unitPrice: '25' })
    expect(lines[0].productId).toBeUndefined()
  })
})

describe('import from past receipts', () => {
  it('lists each typed name once per spelling, with its latest price and warranty', () => {
    const rows = pastSalesFromHistory([
      entry('2026-12-20', [line('Tempered glass', '3', { unitPrice: '8' }), line('Case', '1', { productId: 'case' })]),
      // Saved later but dated later still: its price is the latest.
      entry('2026-12-21', [line(' Tempered  glass ', '1', { unitPrice: '7.5', warranty: { value: '3', unit: 'month' } })]),
      entry('2026-12-01', [line('tempered glass', '2', { unitPrice: '9' }), line('   ')]),
    ])

    expect(rows).toEqual([
      { name: 'Tempered glass', quantity: 4, lines: 2, lastSoldOn: '2026-12-21', priceCents: 750, warranty: { value: '3', unit: 'month' } },
      { name: 'tempered glass', quantity: 2, lines: 1, lastSoldOn: '2026-12-01', priceCents: 900, warranty: null },
    ])
  })

  it('groups spellings into one name, spots names already in the list and look-alikes', () => {
    const rows = [
      { name: 'Tempered glass', quantity: 150, lines: 140, lastSoldOn: '2026-12-01', priceCents: 800, warranty: null },
      { name: 'tempered  GLASS', quantity: 10, lines: 10, lastSoldOn: '2026-12-22', priceCents: 700, warranty: { value: '1', unit: 'month' } },
      { name: 'iPhone 15 128GB', quantity: 52, lines: 50, lastSoldOn: '2026-12-22', priceCents: 72900, warranty: null },
      { name: 'iPhone15 128GB', quantity: 3, lines: 3, lastSoldOn: '2026-11-30', priceCents: 72900, warranty: null },
      { name: 'Clear case', quantity: 4, lines: 4, lastSoldOn: '2026-12-02', priceCents: 2900, warranty: null },
      { name: 'Car phone holdr', quantity: 1, lines: 1, lastSoldOn: '2026-12-09', priceCents: 1200, warranty: null },
    ]
    const holder = product('holder', 'Car phone holder')
    const candidates = importCandidates(rows, [product('case', 'Clear Case'), holder])

    expect(candidates.map((c) => [c.name, c.sold])).toEqual([
      ['Tempered glass', 160],
      ['iPhone 15 128GB', 52],
      ['Clear case', 4],
      ['iPhone15 128GB', 3],
      ['Car phone holdr', 1],
    ])
    expect(candidates[0]).toMatchObject({
      key: 'tempered glass',
      names: ['Tempered glass', 'tempered GLASS'],
      otherNames: ['tempered GLASS'],
      priceCents: 700,
      warranty: { value: '1', unit: 'month' },
      lines: 150,
      lastSoldOn: '2026-12-22',
      existing: null,
      lookalike: null,
    })
    expect(candidates[2].existing?.id).toBe('case')
    expect(candidates[3].lookalike).toEqual({ key: 'iphone 15 128gb' })
    expect(candidates[4].lookalike).toEqual({ product: holder })
    expect(candidates.map(tickedAtFirst)).toEqual([true, true, false, false, false])
  })

  it('plans the products to add, the spellings to count with them, and the sales to count elsewhere', () => {
    const rows = [
      { name: 'Tempered glass', quantity: 150, lines: 140, lastSoldOn: '2026-12-01', priceCents: 800, warranty: null },
      { name: 'tempered  GLASS', quantity: 10, lines: 10, lastSoldOn: '2026-11-01', priceCents: 700, warranty: null },
      { name: 'iPhone 15 128GB', quantity: 52, lines: 50, lastSoldOn: '2026-12-22', priceCents: 72900, warranty: { value: '1', unit: 'year' } },
      { name: 'iPhone15 128GB', quantity: 3, lines: 3, lastSoldOn: '2026-11-30', priceCents: 72900, warranty: null },
      { name: 'iPhone 15 128G', quantity: 2, lines: 2, lastSoldOn: '2026-11-30', priceCents: 72900, warranty: null },
      { name: 'Clear case', quantity: 4, lines: 4, lastSoldOn: '2026-12-02', priceCents: 2900, warranty: null },
      { name: 'Car phone holdr', quantity: 1, lines: 1, lastSoldOn: '2026-12-09', priceCents: 1200, warranty: null },
      { name: 'Cable', quantity: 9, lines: 9, lastSoldOn: '2026-12-09', priceCents: 900, warranty: null },
      { name: 'Cabel', quantity: 1, lines: 1, lastSoldOn: '2026-12-09', priceCents: 900, warranty: null },
    ]
    const holder = product('holder', 'Car phone holder')
    const candidates = importCandidates(rows, [product('case', 'Clear case'), holder])
    const plan = importPlan(candidates, {
      ticked: new Set(['tempered glass', 'iphone 15 128gb', 'clear case']),
      categories: new Map([['tempered glass', ' Screen  protectors ']]),
      merged: new Map([
        ['iphone15 128gb', { key: 'iphone 15 128gb' }],
        // Merged into one that's merged itself: it goes where that one goes.
        ['iphone 15 128g', { key: 'iphone15 128gb' }],
        ['car phone holdr', { product: holder }],
        // Into a name that isn't added: left alone.
        ['cabel', { key: 'cable' }],
      ]),
    })

    expect(plan.products).toEqual([
      { name: 'Tempered glass', priceCents: 800, category: 'Screen protectors', warranty: null, names: ['tempered GLASS'] },
      { name: 'iPhone 15 128GB', priceCents: 72900, category: '', warranty: { value: '1', unit: 'year' }, names: ['iPhone15 128GB', 'iPhone 15 128G'] },
    ])
    expect(plan.links).toEqual([
      { productId: 'case', names: ['Clear case'] },
      { productId: 'holder', names: ['Car phone holdr'] },
    ])
  })
})

describe('cancelled orders', () => {
  it("aren't sales", () => {
    const line = (productId) => ({ name: 'Case', quantity: '2', unitPrice: '5', ...(productId ? { productId } : {}) })
    const entry = (status, productId) => ({ status, issuedOn: '2026-12-20', createdAt: '2026-12-20T03:00:00Z', products: [line(productId)] })
    expect(salesFromHistory([entry('cancelled', 'p'), entry('open', 'p')], '2026-12-23').get('p').sold).toBe(2)
    expect(pastSalesFromHistory([entry('cancelled'), entry(undefined)])[0].quantity).toBe(2)
  })
})
