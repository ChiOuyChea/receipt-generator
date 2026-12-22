import { describe, expect, it } from 'vitest'
import { formatCents, formatCentsForInput, parseMoneyToCents } from '../../../src/lib/money'

describe('parseMoneyToCents', () => {
  it.each([
    ['10', 1000],
    ['10.5', 1050],
    ['10.50', 1050],
    ['10.', 1000],
    ['.75', 75],
    ['0', 0],
    ['1,000', 100000],
    ['$1,250.05', 125005],
    [' 25 ', 2500],
    [1000, 100000],
  ])('parses %j as %i cents', (input, expected) => {
    expect(parseMoneyToCents(input)).toBe(expected)
  })

  it.each([[''], ['.'], ['abc'], ['-5'], ['1.234'], ['1.2.3'], [null], [undefined], ['99999999999999999']])(
    'rejects %j',
    (input) => {
      expect(parseMoneyToCents(input)).toBeNull()
    },
  )

  it('never produces float drift', () => {
    expect(parseMoneyToCents('0.1') + parseMoneyToCents('0.2')).toBe(parseMoneyToCents('0.3'))
  })
})

describe('formatting', () => {
  it('formats cents as USD', () => {
    expect(formatCents(125050)).toBe('$1,250.50')
    expect(formatCents(0)).toBe('$0.00')
    expect(formatCents(null)).toBe('$0.00')
  })

  it('formats cents for an input field', () => {
    expect(formatCentsForInput(125050)).toBe('1,250.50')
    expect(formatCentsForInput(5)).toBe('0.05')
    expect(formatCentsForInput(null)).toBe('')
  })

  it('round-trips through the input format', () => {
    for (const cents of [0, 1, 99, 100, 123456789]) {
      expect(parseMoneyToCents(formatCentsForInput(cents))).toBe(cents)
    }
  })
})
