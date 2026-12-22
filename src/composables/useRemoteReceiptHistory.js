import { computed, readonly, shallowRef } from 'vue'
import { isNetworkError } from '../api/errors'
import { draftToEntry, fromApiReceipt, toApiReceipt } from '../api/adapters/receiptMapping'
import { agreementIdForReceipt, clearAgreementLink } from '../lib/agreementLink'
import { receiptOutbox } from '../api/receiptOutbox'
import { localIsoDate } from '../lib/receiptNumber'
import { latestWarrantiesByName, normalizeWarranty, productNameKey } from '../lib/warranty'

// Receipt history from the API (API mode). Keeps the browser-only interface
// (history, addEntry, getEntry, deleteEntry, getUniqueProductNames) and adds search, paging,
// the offline outbox and restore. State is shared by every caller, like the local history.

const loadApi = () => import('../api/endpoints').then((module) => module.receiptsApi)

const serverEntries = shallowRef([])
const outbox = shallowRef(receiptOutbox.load())
const serverProductNames = shallowRef([])
// The warranty on the latest sale of each name (from the server, only names that had one), and
// receipts saved from this tab since the names were fetched ({ at, products }, newest first).
const serverWarranties = shallowRef({})
const recentSales = shallowRef([])
const status = shallowRef('idle') // idle | loading | ready | error
const nextCursor = shallowRef(null)
const isLoadingMore = shallowRef(false)
const search = shallowRef('')
let listRequest = 0
let syncing = null
let autoSyncStarted = false

const time = (iso) => Date.parse(iso ?? '') || 0

function setOutbox(items) {
  outbox.value = items
  receiptOutbox.save(items)
}

function matchesSearch(entry) {
  const term = search.value.toLowerCase()
  if (!term) return true
  return [entry.receiptNumber, entry.customerInfo?.customerName, entry.customerInfo?.phoneNumber].some((value) =>
    (value ?? '').toLowerCase().includes(term),
  )
}

// Receipts waiting on this device come first, flagged for the history panel.
const pendingEntries = computed(() =>
  outbox.value
    .filter((item) => matchesSearch(item.entry))
    .map((item) => ({ ...item.entry, syncStatus: item.error ? 'failed' : 'pending', syncError: item.error ?? '' })),
)

const history = computed(() => [...pendingEntries.value, ...serverEntries.value])
const pendingCount = computed(() => outbox.value.length)
const hasMore = computed(() => nextCursor.value !== null)

function upsertServerEntry(entry) {
  serverEntries.value = [...serverEntries.value.filter((existing) => existing.id !== entry.id), entry].sort(
    (a, b) => time(b.createdAt) - time(a.createdAt),
  )
}

function rememberProductNames(products) {
  const names = new Set(serverProductNames.value)
  for (const product of products) {
    const name = product.name?.trim()
    if (name) names.add(name)
  }
  serverProductNames.value = [...names]
}

async function refresh() {
  const request = ++listRequest
  status.value = 'loading'
  try {
    const page = await (await loadApi()).list({ search: search.value })
    if (request !== listRequest) return
    serverEntries.value = page.items.map(fromApiReceipt)
    nextCursor.value = page.nextCursor
    status.value = 'ready'
  } catch (error) {
    if (request === listRequest) status.value = 'error'
    throw error
  }
}

async function loadMore() {
  if (!nextCursor.value || isLoadingMore.value) return
  const request = listRequest
  isLoadingMore.value = true
  try {
    const page = await (await loadApi()).list({ search: search.value, cursor: nextCursor.value })
    if (request !== listRequest) return
    const known = new Set(serverEntries.value.map((entry) => entry.id))
    serverEntries.value = [...serverEntries.value, ...page.items.map(fromApiReceipt).filter((entry) => !known.has(entry.id))]
    nextCursor.value = page.nextCursor
  } finally {
    isLoadingMore.value = false
  }
}

function setSearch(term) {
  search.value = (term ?? '').trim()
  return refresh()
}

/**
 * Saves a receipt from the receipt page before its PDF is made, so the PDF carries the number
 * the server assigns. Offline, it keeps the receipt on this device with the number already
 * shown, and it syncs later.
 * Resolves to { entry, queued }. Rejects on a server refusal (e.g. validation).
 */
async function createReceipt(draft) {
  const id = crypto.randomUUID()
  const payload = toApiReceipt({ ...draft, id })
  // Made at hand-over from an agreement: link the two (only while the draft still names it).
  const agreementId = agreementIdForReceipt(draft.customerInfo?.notes)
  if (agreementId) payload.agreement_id = agreementId

  try {
    const entry = fromApiReceipt(await (await loadApi()).create(payload))
    upsertServerEntry(entry)
    rememberProductNames(draft.products)
    recentSales.value = [{ at: Date.now(), products: draft.products }, ...recentSales.value]
    if (agreementId) clearAgreementLink()
    return { entry, queued: false }
  } catch (error) {
    if (!isNetworkError(error)) throw error

    const entry = draftToEntry(id, draft)
    setOutbox([
      ...outbox.value,
      // The date printed on it: its warranty end dates count from there.
      { payload: { ...payload, client_number: draft.receiptNumber, issued_on: draft.issuedOn || localIsoDate() }, entry, queuedAt: entry.createdAt },
    ])
    if (agreementId) clearAgreementLink()
    return { entry, queued: true }
  }
}

/**
 * Sends receipts saved on this device. Stops at the first connection problem (it retries on the
 * next trigger). A receipt the server refuses is kept and marked, so nothing is lost silently.
 * Resolves to the number of receipts synced.
 */
function syncOutbox({ includeFailed = false } = {}) {
  if (!outbox.value.length) return Promise.resolve(0)

  syncing ??= (async () => {
    const api = await loadApi()
    let synced = 0

    for (const item of outbox.value.slice()) {
      if (item.error && !includeFailed) continue
      try {
        const entry = fromApiReceipt(await api.create(item.payload))
        // Leaving the outbox, it stays a recent sale: auto-fill and suggestions keep its products.
        rememberProductNames(item.entry.products)
        recentSales.value = [{ at: time(item.entry.createdAt), products: item.entry.products }, ...recentSales.value]
        setOutbox(outbox.value.filter((queued) => queued.entry.id !== item.entry.id))
        upsertServerEntry(entry)
        synced += 1
      } catch (error) {
        const httpStatus = error.response?.status
        if (isNetworkError(error) || httpStatus === 401 || httpStatus === 419 || httpStatus >= 500) break
        const message = error.response?.data?.message || 'Rejected by the server.'
        setOutbox(outbox.value.map((queued) => (queued.entry.id === item.entry.id ? { ...queued, error: message } : queued)))
      }
    }

    return synced
  })().finally(() => {
    syncing = null
  })

  return syncing
}

// Sync whenever the connection or the tab comes back. Started once, from the app chrome.
function startAutoSync(isSignedIn) {
  if (autoSyncStarted) return
  autoSyncStarted = true

  const trigger = () => {
    if (isSignedIn()) syncOutbox().catch(() => {})
  }
  window.addEventListener('online', trigger)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') trigger()
  })
}

/** Deletes a receipt (owner), or discards one that never reached the server. */
async function removeEntry(id) {
  if (outbox.value.some((item) => item.entry.id === id)) {
    setOutbox(outbox.value.filter((item) => item.entry.id !== id))
    return { pending: true }
  }

  const previous = serverEntries.value
  serverEntries.value = previous.filter((entry) => entry.id !== id)
  try {
    await (await loadApi()).remove(id)
    return { pending: false }
  } catch (error) {
    serverEntries.value = previous
    throw error
  }
}

async function restoreEntry(id) {
  const entry = fromApiReceipt(await (await loadApi()).restore(id))
  upsertServerEntry(entry)
  return entry
}

async function refreshProductNames() {
  try {
    const { names, warranties } = await (await loadApi()).productNameDetails()
    serverProductNames.value = names
    serverWarranties.value = warranties ?? {}
    recentSales.value = []
  } catch {
    // Suggestions are a convenience; keep the ones we have.
  }
}

// The warranty on the latest sale of each product name, for auto-fill: receipts waiting on this
// device and those just saved come before what the server listed.
const lastWarranties = computed(() => {
  const local = [
    ...outbox.value.map((item) => ({ at: time(item.entry.createdAt), products: item.entry.products })),
    ...recentSales.value,
  ].sort((a, b) => b.at - a.at)
  const map = latestWarrantiesByName(local.map((sale) => sale.products))
  for (const name of serverProductNames.value) {
    const key = productNameKey(name)
    if (key && !map.has(key)) map.set(key, normalizeWarranty(serverWarranties.value[name]))
  }
  return map
})

function getUniqueProductNames() {
  const names = new Set(serverProductNames.value)
  for (const item of outbox.value) {
    for (const product of item.entry.products) {
      const name = product.name?.trim()
      if (name) names.add(name)
    }
  }
  return [...names].sort()
}

function getEntry(id) {
  return history.value.find((entry) => entry.id === id)
}

export function useRemoteReceiptHistory() {
  return {
    // Same interface as the browser-only history.
    history,
    addEntry: createReceipt,
    getEntry,
    deleteEntry: removeEntry,
    getUniqueProductNames,
    lastWarranties,
    // API mode extras.
    status: readonly(status),
    search: readonly(search),
    hasMore,
    isLoadingMore: readonly(isLoadingMore),
    pendingCount,
    refresh,
    loadMore,
    setSearch,
    createReceipt,
    removeEntry,
    restoreEntry,
    syncOutbox,
    startAutoSync,
    refreshProductNames,
  }
}
