import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatRelativeDay, formatRelativeTime } from '../../../src/lib/time'

describe('formatRelativeDay', () => {
  const today = new Date(2026, 11, 9, 22, 30) // late evening: still "today", never "N hours ago"

  it('counts calendar days, not hours', () => {
    expect(formatRelativeDay('2026-12-09', 'en', today)).toBe('today')
    expect(formatRelativeDay('2026-12-08', 'en', today)).toBe('yesterday')
    expect(formatRelativeDay('2026-12-06', 'en', today)).toBe('3 days ago')
    expect(formatRelativeDay('2026-11-25', 'en', today)).toBe('2 weeks ago')
    expect(formatRelativeDay('2026-08-26', 'en', today)).toBe('3 months ago')
  })

  it('is empty for a missing date', () => {
    expect(formatRelativeDay(null, 'en', today)).toBe('')
  })
})

describe('Khmer without browser data', () => {
  afterEach(() => vi.restoreAllMocks())

  it('uses Khmer words instead of falling back to English', () => {
    vi.spyOn(Intl.RelativeTimeFormat, 'supportedLocalesOf').mockReturnValue([])
    const today = new Date(2026, 11, 9, 12, 0)
    expect(formatRelativeDay('2026-12-09', 'km', today)).toBe('ថ្ងៃនេះ')
    expect(formatRelativeDay('2026-12-08', 'km', today)).toBe('ម្សិលមិញ')
    expect(formatRelativeDay('2026-12-06', 'km', today)).toBe('3 ថ្ងៃមុន')
    expect(formatRelativeTime(new Date(2026, 11, 9, 11, 59, 40).toISOString(), 'km', today.getTime())).toBe('ឥឡូវនេះ')
    expect(formatRelativeTime(new Date(2026, 11, 9, 9, 0).toISOString(), 'km', today.getTime())).toBe('3 ម៉ោងមុន')
    // English keeps using the browser.
    expect(formatRelativeDay('2026-12-08', 'en', today)).toBe('yesterday')
  })
})
