import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '../../src/locales/en.json'
import km from '../../src/locales/km.json'

// A string missing from one language shows its raw key on screen (as the swap note once did).

function flatten(messages, prefix = '') {
  return Object.entries(messages).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return value && typeof value === 'object' ? flatten(value, path) : [[path, value]]
  })
}

describe('locales', () => {
  it('English and Khmer have the same strings, none empty', () => {
    const enKeys = flatten(en).map(([key]) => key).sort()
    const kmKeys = flatten(km).map(([key]) => key).sort()
    expect(kmKeys).toEqual(enKeys)
    for (const [key, value] of [...flatten(en), ...flatten(km)]) {
      expect(typeof value === 'string' && value.trim() !== '', key).toBe(true)
    }
  })

  it('every lifecycle step with a note field has a note placeholder', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/features/agreements/lifecycle/LifecycleDialogs.vue'), 'utf8')
    const match = source.match(/<div v-if="\[([^\]]+)\]\.includes\(step\)">\s*<label for="lifecycle-note"/)
    expect(match, 'note field condition not found').not.toBeNull()
    const steps = [...match[1].matchAll(/'(\w+)'/g)].map((m) => m[1])
    expect(steps).toContain('swap')
    for (const step of steps) {
      expect(en.lifecycle.fields.notePlaceholder[step], step).toBeTruthy()
      expect(km.lifecycle.fields.notePlaceholder[step], step).toBeTruthy()
    }
  })
})
