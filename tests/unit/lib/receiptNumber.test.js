import { describe, expect, it } from 'vitest'
import { bumpReceiptNumber, localIsoDate, parseIsoDate } from '../../../src/lib/receiptNumber'

describe('receipt number helpers', () => {
  it.each([
    ['ChiOuy-20261208', 'ChiOuy-20261208-2'],
    ['ChiOuy-20261208-2', 'ChiOuy-20261208-3'],
    ['SHOP-A-20261208-9', 'SHOP-A-20261208-10'],
    ['custom', 'custom'],
  ])('bumps %s to %s', (number, expected) => {
    expect(bumpReceiptNumber(number)).toBe(expected)
  })

  it('uses the device date, not UTC', () => {
    expect(localIsoDate(new Date(2026, 11, 8, 23, 30))).toBe('2026-12-08')
    expect(localIsoDate(new Date(2026, 0, 5, 0, 10))).toBe('2026-01-05')
  })

  it('reads an API date as local midnight', () => {
    const date = parseIsoDate('2026-12-08')
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2026, 11, 8, 0])
  })
})
