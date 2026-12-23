import { computed, ref } from 'vue'
import { API_ENABLED } from '../config'
import { receiptHistoryLocal, RECEIPT_HISTORY_LIMIT } from '../api/adapters/receiptHistoryLocal'
import { useRemoteReceiptHistory } from './useRemoteReceiptHistory'
import { latestWarrantiesByName } from '../lib/warranty'
import { productMatchKey } from '../lib/products'

// Receipt history. Browser-only mode keeps the last 50 receipts in this browser, as always.
// API mode uses the server (useRemoteReceiptHistory) behind the same interface.

const repository = receiptHistoryLocal

const history = ref(API_ENABLED ? [] : repository.load())

// The warranty on the latest sale of each product name (history is newest first), for auto-fill.
const lastWarranties = computed(() => latestWarrantiesByName(history.value.map((entry) => entry.products)))

// Tests: read this browser's receipts again (the list is read once, when the app loads).
export function reloadLocalReceiptHistoryForTests() {
  history.value = API_ENABLED ? [] : repository.load()
}

// Browser-only mode: the receipts kept in this browser, newest first (reactive), for product sales.
export function localReceiptEntries() {
  return API_ENABLED ? [] : history.value
}

// Browser-only mode: links the lines not linked to a product yet whose names are in `links`
// (Map(product name key → product id)), so they count as that product's sales (lib/productSales.js).
// Returns how many lines were linked.
export function linkLocalSales(links) {
  if (API_ENABLED || !links?.size) return 0
  let linked = 0
  const entries = history.value.map((entry) => {
    let changed = false
    const products = (entry.products ?? []).map((line) => {
      if (!line || line.productId) return line
      const id = links.get(productMatchKey(line.name))
      if (!id) return line
      changed = true
      linked += 1
      return { ...line, productId: id }
    })
    return changed ? { ...entry, products } : entry
  })
  if (linked) {
    history.value = entries
    // Linking is extra: when the browser's storage is full, the product was still saved, and the
    // links on screen are saved with the next receipt.
    try {
      repository.save(entries)
    } catch {
      // Nothing to undo.
    }
  }
  return linked
}

function useLocalReceiptHistory() {
  function addEntry(data) {
    const entry = {
      id: crypto.randomUUID(),
      ...data,
      createdAt: new Date().toISOString(),
    }
    // Saved first: when the browser's storage is full this throws, and nothing was added.
    const entries = [entry, ...history.value].slice(0, RECEIPT_HISTORY_LIMIT)
    repository.save(entries)
    history.value = entries
    return entry
  }

  // An order's status (open, completed, cancelled). Resolves to the order as it is now.
  async function setStatus(id, status) {
    const entries = history.value.map((e) => (e.id === id ? { ...e, status, statusChangedAt: new Date().toISOString() } : e))
    repository.save(entries)
    history.value = entries
    return getEntry(id)
  }

  function getEntry(id) {
    return history.value.find((e) => e.id === id)
  }

  function deleteEntry(id) {
    history.value = history.value.filter((e) => e.id !== id)
    repository.save(history.value)
  }

  // Undo: a deleted entry goes back to its place, by when it was made.
  async function restoreEntry(entry) {
    const entries = [...history.value.filter((e) => e.id !== entry.id), entry]
      .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
      .slice(0, RECEIPT_HISTORY_LIMIT)
    repository.save(entries)
    history.value = entries
    return entry
  }

  function getUniqueProductNames() {
    const names = new Set()
    for (const entry of history.value) {
      if (entry.products) {
        for (const product of entry.products) {
          const name = product.name?.trim()
          if (name) names.add(name)
        }
      }
    }
    return [...names].sort()
  }

  return { history, addEntry, setStatus, getEntry, deleteEntry, restoreEntry, getUniqueProductNames, lastWarranties }
}

export function useReceiptHistory() {
  return API_ENABLED ? useRemoteReceiptHistory() : useLocalReceiptHistory()
}
