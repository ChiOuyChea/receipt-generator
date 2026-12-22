import { computed, readonly, shallowRef } from 'vue'
import { receiptHistoryLocal } from '../../api/adapters/receiptHistoryLocal'
import { businessInfoLocal } from '../../api/adapters/businessInfoLocal'
import { dataUrlToFile } from '../../lib/files'

// One-time import of what this browser saved before the API (plan §6, "Legacy import flow"):
// receipt history and, for the owner, shop info. Nothing in this browser is deleted, and the
// server skips receipts it already has, so importing again is harmless.

const STATE_KEY = 'receipt-pdf-creation-legacy-import-v1'
const DISMISS_KEY = 'receipt-pdf-creation-legacy-import-later'
const BATCH_SIZE = 100

const loadApi = () => import('../../api/endpoints')

function readJson(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

function writeJson(storage, key, value) {
  try {
    if (value === null) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage blocked: the banner may show again next time, which is harmless.
  }
}

const localReceipts = shallowRef(receiptHistoryLocal.load())
const localShop = shallowRef(businessInfoLocal.load())
const saved = shallowRef(readJson(localStorage, STATE_KEY))
const dismissed = shallowRef(Boolean(readJson(sessionStorage, DISMISS_KEY)))
const status = shallowRef('idle') // idle | importing | done | error
const result = shallowRef(null)
const error = shallowRef(null)

const hasLocalShop = computed(() => {
  const shop = localShop.value
  return Boolean(shop && (shop.shopName || shop.shopAddress || shop.shopPhone || shop.logoDataUrl || shop.warrantyTerms))
})

function hasLocalData(canImportShop) {
  return localReceipts.value.length > 0 || (canImportShop && hasLocalShop.value)
}

const isServerShopEmpty = (shop) => !shop.shop_name && !shop.shop_address && !shop.shop_phone && !shop.logo_url && !shop.warranty_terms

async function importShop({ shopApi }) {
  const shop = localShop.value
  if (!isServerShopEmpty(await shopApi.get())) return false

  await shopApi.update({
    shop_name: shop.shopName ?? '',
    shop_address: shop.shopAddress ?? '',
    shop_phone: shop.shopPhone ?? '',
    ...(shop.warrantyTerms ? { warranty_terms: shop.warrantyTerms } : {}),
  })
  if (shop.logoDataUrl?.startsWith('data:')) {
    await shopApi.uploadLogo(dataUrlToFile(shop.logoDataUrl, 'logo.jpg'))
  }
  return true
}

/**
 * @param {{ canImportShop: boolean }} options  only the owner may set shop info
 * @returns {Promise<{ imported: number, skipped: number, failed: number, shopImported: boolean }>}
 */
async function runImport({ canImportShop }) {
  status.value = 'importing'
  error.value = null

  try {
    const api = await loadApi()
    const totals = { imported: 0, skipped: 0, failed: 0, shopImported: false }

    const entries = localReceipts.value
    for (let start = 0; start < entries.length; start += BATCH_SIZE) {
      const batch = await api.importApi.receipts(entries.slice(start, start + BATCH_SIZE))
      totals.imported += batch.imported
      totals.skipped += batch.skipped
      totals.failed += batch.failed.length
    }

    if (canImportShop && hasLocalShop.value) {
      totals.shopImported = await importShop(api)
    }

    result.value = totals
    saved.value = { done: true, at: new Date().toISOString(), ...totals }
    writeJson(localStorage, STATE_KEY, saved.value)
    status.value = 'done'
    return totals
  } catch (importError) {
    error.value = importError
    status.value = 'error'
    throw importError
  }
}

// "Later": hide the offer until the next session.
function dismiss() {
  dismissed.value = true
  writeJson(sessionStorage, DISMISS_KEY, true)
  if (status.value !== 'importing') status.value = 'idle'
}

// From the account menu: show the offer again (e.g. to import again after more receipts).
function reopen() {
  localReceipts.value = receiptHistoryLocal.load()
  localShop.value = businessInfoLocal.load()
  dismissed.value = false
  writeJson(sessionStorage, DISMISS_KEY, null)
  saved.value = null
  status.value = 'idle'
}

export function useLegacyImport() {
  return {
    receiptCount: computed(() => localReceipts.value.length),
    hasLocalShop,
    hasLocalData,
    // Offer it until it has been done once, unless the user chose "Later" this session.
    shouldOffer: (canImportShop) => (status.value !== 'idle' || (!saved.value?.done && !dismissed.value)) && hasLocalData(canImportShop),
    status: readonly(status),
    result: readonly(result),
    error: readonly(error),
    runImport,
    dismiss,
    reopen,
  }
}
