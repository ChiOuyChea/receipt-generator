import { describe, expect, it } from 'vitest'
import { generateTemporaryPassword } from '../../../src/lib/password'
import { formatRelativeTime } from '../../../src/lib/time'

describe('generateTemporaryPassword', () => {
  it('makes readable passwords without look-alike characters', () => {
    for (let i = 0; i < 50; i += 1) {
      const password = generateTemporaryPassword()
      expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
      expect(password).not.toMatch(/[01ilo]/)
    }
  })

  it('does not repeat', () => {
    const passwords = new Set(Array.from({ length: 100 }, () => generateTemporaryPassword()))
    expect(passwords.size).toBe(100)
  })
})

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-08T12:00:00Z').getTime()

  it.each([
    ['2026-12-08T11:59:30Z', 'this minute'],
    ['2026-12-08T09:00:00Z', '3 hours ago'],
    ['2026-12-07T12:00:00Z', 'yesterday'],
    ['2026-11-20T12:00:00Z', '3 weeks ago'],
  ])('%s → %s', (iso, expected) => {
    expect(formatRelativeTime(iso, 'en', now)).toBe(expected)
  })

  it('returns nothing for a missing time', () => {
    expect(formatRelativeTime(null)).toBe('')
  })
})
