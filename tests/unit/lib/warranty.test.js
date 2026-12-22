import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WARRANTY,
  LAST_WARRANTY_KEY,
  WARRANTY_PRESETS,
  clampWarrantyValue,
  formatWarrantyDate,
  hasWarranty,
  isValidWarranty,
  loadLastWarranty,
  normalizeWarranty,
  presetKey,
  presetToWarranty,
  rememberWarranty,
  warrantyEndDate,
  warrantyKey,
  warrantyLength,
  warrantyPrintedText,
  warrantyStatus,
} from '../../../src/lib/warranty'
import { createTestI18n } from '../../helpers'
// The server runs the same cases (api/tests/Unit/WarrantyTest.php), so the two can't drift apart.
import endDateFixture from '../../../api/tests/fixtures/warranty-end-dates.json'

const w = (value, unit) => ({ value: String(value), unit })

describe('warranty rules', () => {
  it('accepts whole counts within each unit', () => {
    expect(isValidWarranty(w(1, 'day'))).toBe(true)
    expect(isValidWarranty(w(365, 'day'))).toBe(true)
    expect(isValidWarranty(w(60, 'month'))).toBe(true)
    expect(isValidWarranty(w(10, 'year'))).toBe(true)
    expect(isValidWarranty({ value: 6, unit: 'month' })).toBe(true)
  })

  it('refuses empty, zero, fractional, out-of-range and unknown units', () => {
    for (const bad of [null, undefined, {}, w('', 'month'), w(0, 'month'), w('1.5', 'month'), w(366, 'day'), w(61, 'month'), w(11, 'year'), w(3, 'week'), w('abc', 'day'), w(-1, 'day')]) {
      expect(isValidWarranty(bad)).toBe(false)
    }
    expect(hasWarranty({ name: 'Old product without a warranty key' })).toBe(false)
  })

  it('normalizes stored warranties and drops broken ones', () => {
    expect(normalizeWarranty({ value: 6, unit: 'month' })).toEqual({ value: '6', unit: 'month' })
    expect(normalizeWarranty({ value: '007', unit: 'day' })).toEqual({ value: '7', unit: 'day' })
    expect(normalizeWarranty({ value: '0', unit: 'day' })).toBeNull()
    expect(normalizeWarranty(undefined)).toBeNull()
  })

  it('keys presets and warranties the same way', () => {
    expect(WARRANTY_PRESETS.map(presetKey)).toEqual(['7-day', '1-month', '3-month', '6-month', '1-year'])
    expect(warrantyKey(w('06', 'month'))).toBe('6-month')
    expect(warrantyKey(w('', 'month'))).toBeNull()
    expect(presetToWarranty('1-year')).toEqual({ value: '1', unit: 'year' })
    expect(presetToWarranty('9-week')).toBeNull()
  })

  it('clamps a typed count into its unit', () => {
    expect(clampWarrantyValue('99', 'month')).toBe('60')
    expect(clampWarrantyValue('0', 'day')).toBe('1')
    expect(clampWarrantyValue('400', 'day')).toBe('365')
    expect(clampWarrantyValue('', 'day')).toBe('')
    expect(clampWarrantyValue('12', 'year')).toBe('10')
  })
})

describe('warrantyEndDate', () => {
  it('adds days', () => {
    expect(warrantyEndDate('2026-12-13', w(7, 'day'))).toBe('2026-12-20')
    expect(warrantyEndDate('2026-12-30', w(3, 'day'))).toBe('2027-01-02')
  })

  it('adds calendar months, ending a short month on its last day', () => {
    expect(warrantyEndDate('2026-12-13', w(6, 'month'))).toBe('2027-06-13')
    expect(warrantyEndDate('2027-01-31', w(1, 'month'))).toBe('2027-02-28')
    expect(warrantyEndDate('2028-01-31', w(1, 'month'))).toBe('2028-02-29')
    expect(warrantyEndDate('2026-08-31', w(3, 'month'))).toBe('2026-11-30')
  })

  it('adds years, 29 Feb ending on 28 Feb', () => {
    expect(warrantyEndDate('2026-12-13', w(1, 'year'))).toBe('2027-12-13')
    expect(warrantyEndDate('2028-02-29', w(1, 'year'))).toBe('2029-02-28')
    expect(warrantyEndDate('2028-02-29', w(4, 'year'))).toBe('2032-02-29')
  })

  it.each(endDateFixture.cases)('matches the server: $issued_on + $value $unit → $ends_on', ({ issued_on, value, unit, ends_on }) => {
    expect(warrantyEndDate(issued_on, w(value, unit))).toBe(ends_on)
  })

  it('has no end date without a receipt date or a valid warranty', () => {
    expect(warrantyEndDate('', w(6, 'month'))).toBeNull()
    expect(warrantyEndDate('Dec 13, 2026', w(6, 'month'))).toBeNull()
    expect(warrantyEndDate('2026-12-13', w('', 'month'))).toBeNull()
  })
})

describe('warranty text', () => {
  const { t } = createTestI18n('en').global
  const km = createTestI18n('km').global.t

  it('names the length with plurals', () => {
    expect(warrantyLength(t, w(1, 'month'))).toBe('1 month')
    expect(warrantyLength(t, w(6, 'month'))).toBe('6 months')
    expect(warrantyLength(t, w(1, 'year'))).toBe('1 year')
    expect(warrantyLength(t, w(7, 'day'))).toBe('7 days')
    expect(warrantyLength(t, null)).toBe('')
  })

  it('prints the length and end date in each template’s date style', () => {
    expect(warrantyPrintedText(t, w(6, 'month'), '2026-12-13')).toBe('Warranty 6 months · until Jun 13, 2027')
    expect(warrantyPrintedText(t, w(6, 'month'), '2026-12-13', 'elderly')).toBe('Warranty 6 months · until 13-06-2027')
    expect(warrantyPrintedText(km, w(6, 'month'), '2026-12-13')).toBe('ធានា 6 ខែ · រហូតដល់ Jun 13, 2027')
  })

  it('prints only the length when the receipt date is unknown, nothing without a warranty', () => {
    expect(warrantyPrintedText(t, w(1, 'year'), '')).toBe('Warranty 1 year')
    expect(warrantyPrintedText(t, null, '2026-12-13')).toBe('')
    expect(warrantyPrintedText(t, w(0, 'day'), '2026-12-13')).toBe('')
  })

  it('formats dates and ignores anything that is not an ISO date', () => {
    expect(formatWarrantyDate('2027-06-13')).toBe('Jun 13, 2027')
    expect(formatWarrantyDate('2027-06-13', 'elderly')).toBe('13-06-2027')
    expect(formatWarrantyDate('')).toBe('')
  })
})

describe('warrantyStatus', () => {
  it('is active through the end date itself', () => {
    expect(warrantyStatus('2027-06-13', '2027-06-13')).toEqual({ active: true, daysLeft: 0 })
    expect(warrantyStatus('2027-06-13', '2027-06-01')).toEqual({ active: true, daysLeft: 12 })
    expect(warrantyStatus('2027-06-13', '2027-06-14')).toEqual({ active: false, daysLeft: -1 })
    expect(warrantyStatus(null)).toBeNull()
  })
})

describe('last length used', () => {
  it('starts at 6 months', () => {
    expect(loadLastWarranty()).toEqual(DEFAULT_WARRANTY)
  })

  it('remembers a valid length and ignores invalid ones', () => {
    rememberWarranty(w(1, 'year'))
    rememberWarranty(w('', 'month'))
    expect(loadLastWarranty()).toEqual({ value: '1', unit: 'year' })
  })

  it('falls back to the default when storage holds something broken', () => {
    localStorage.setItem(LAST_WARRANTY_KEY, '{not json')
    expect(loadLastWarranty()).toEqual(DEFAULT_WARRANTY)
    localStorage.setItem(LAST_WARRANTY_KEY, JSON.stringify({ value: '0', unit: 'day' }))
    expect(loadLastWarranty()).toEqual(DEFAULT_WARRANTY)
  })
})
