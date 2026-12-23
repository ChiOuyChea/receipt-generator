import { beforeEach, describe, expect, it, vi } from 'vitest'

const HISTORY_KEY = 'receipt-pdf-history'

// History lives in module state that is read from localStorage on import,
// so each test imports a fresh copy after seeding storage.
async function loadHistory(seed) {
  vi.resetModules()
  if (seed !== undefined) localStorage.setItem(HISTORY_KEY, typeof seed === 'string' ? seed : JSON.stringify(seed))
  const { useReceiptHistory } = await import('../../../src/composables/useReceiptHistory')
  return useReceiptHistory()
}

function stored() {
  return JSON.parse(localStorage.getItem(HISTORY_KEY))
}

describe('useReceiptHistory (local adapter)', () => {
  beforeEach(() => localStorage.clear())

  it('keeps the same public interface', async () => {
    const api = await loadHistory()
    expect(Object.keys(api).sort()).toEqual(['addEntry', 'deleteEntry', 'getEntry', 'getUniqueProductNames', 'history', 'lastWarranties', 'restoreEntry', 'setStatus'])
  })

  it('reads existing entries saved by the current app', async () => {
    const { history } = await loadHistory([{ id: 'a', receiptNumber: 'ChiOuy-20261208' }])
    expect(history.value).toEqual([{ id: 'a', receiptNumber: 'ChiOuy-20261208' }])
  })

  it('treats corrupted or non-array storage as empty', async () => {
    expect((await loadHistory('{not json')).history.value).toEqual([])
    expect((await loadHistory({ not: 'an array' })).history.value).toEqual([])
  })

  it('adds newest first, saves under the same key and keeps at most 50', async () => {
    const { history, addEntry } = await loadHistory()
    for (let i = 1; i <= 52; i += 1) addEntry({ receiptNumber: `R-${i}` })

    expect(history.value).toHaveLength(50)
    expect(history.value[0].receiptNumber).toBe('R-52')
    expect(history.value[0].id).toEqual(expect.any(String))
    expect(history.value[0].createdAt).toEqual(expect.any(String))
    expect(stored()).toHaveLength(50)
    expect(stored()[0].receiptNumber).toBe('R-52')
  })

  it('gets and deletes entries', async () => {
    const { history, getEntry, deleteEntry } = await loadHistory([{ id: 'a' }, { id: 'b' }])
    expect(getEntry('b')).toEqual({ id: 'b' })
    deleteEntry('a')
    expect(history.value).toEqual([{ id: 'b' }])
    expect(stored()).toEqual([{ id: 'b' }])
  })

  it('lists unique, trimmed, sorted product names', async () => {
    const { getUniqueProductNames } = await loadHistory([
      { id: '1', products: [{ name: ' iPhone ' }, { name: 'Case' }] },
      { id: '2', products: [{ name: 'iPhone' }, { name: '' }] },
      { id: '3' },
    ])
    expect(getUniqueProductNames()).toEqual(['Case', 'iPhone'])
  })
})
