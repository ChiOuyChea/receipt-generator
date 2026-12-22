import { computed, ref } from 'vue'
import { API_ENABLED } from '../config'
import { receiptHistoryLocal, RECEIPT_HISTORY_LIMIT } from '../api/adapters/receiptHistoryLocal'
import { useRemoteReceiptHistory } from './useRemoteReceiptHistory'
import { latestWarrantiesByName } from '../lib/warranty'

// Receipt history. Browser-only mode keeps the last 50 receipts in this browser, as always.
// API mode uses the server (useRemoteReceiptHistory) behind the same interface.

const repository = receiptHistoryLocal

const history = ref(API_ENABLED ? [] : repository.load())

// The warranty on the latest sale of each product name (history is newest first), for auto-fill.
const lastWarranties = computed(() => latestWarrantiesByName(history.value.map((entry) => entry.products)))

function useLocalReceiptHistory() {
  function addEntry(data) {
    const entry = {
      id: crypto.randomUUID(),
      ...data,
      createdAt: new Date().toISOString(),
    }
    history.value = [entry, ...history.value].slice(0, RECEIPT_HISTORY_LIMIT)
    repository.save(history.value)
  }

  function getEntry(id) {
    return history.value.find((e) => e.id === id)
  }

  function deleteEntry(id) {
    history.value = history.value.filter((e) => e.id !== id)
    repository.save(history.value)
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

  return { history, addEntry, getEntry, deleteEntry, getUniqueProductNames, lastWarranties }
}

export function useReceiptHistory() {
  return API_ENABLED ? useRemoteReceiptHistory() : useLocalReceiptHistory()
}
