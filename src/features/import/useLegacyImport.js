import { computed, readonly, shallowRef } from 'vue'
import { receiptHistoryLocal } from '../../api/adapters/receiptHistoryLocal'
import { businessInfoLocal } from '../../api/adapters/businessInfoLocal'
import { productsLocal } from '../../api/adapters/productsLocal'
import { getPhoto } from '../../lib/photoDb'
import { dataUrlToFile } from '../../lib/files'

// One-time import of what this browser saved before the API (plan §6, "Legacy import flow"):
// the product list (plan P5), receipt history and, for the owner, shop info. Nothing in this
// browser is deleted, and the server skips what it already has, so importing again is harmless.
//
// Products go first, keeping their ids, so each receipt line still points at the product it was
// tapped from. A product whose name the server has already maps to that one instead.

const STATE_KEY = 'receipt-pdf-creation-legacy-import-v1'
const DISMISS_KEY = 'receipt-pdf-creation-legacy-import-later'
const BATCH_SIZE = 100
// Products travel with their photos (up to about 300 KB each), so a few at a time.
const PRODUCT_BATCH_SIZE = 10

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
const localProducts = shallowRef(readLocalProducts())
const saved = shallowRef(readJson(localStorage, STATE_KEY))
const dismissed = shallowRef(Boolean(readJson(sessionStorage, DISMISS_KEY)))
const status = shallowRef('idle') // idle | importing | done | error
const result = shallowRef(null)
const error = shallowRef(null)

const hasLocalShop = computed(() => {
  const shop = localShop.value
  return Boolean(shop && (shop.shopName || shop.shopAddress || shop.shopPhone || shop.logoDataUrl || shop.warrantyTerms))
})

function readLocalProducts() {
  try {
    return productsLocal.records()
  } catch {
    return []
  }
}

function hasLocalData(canImportShop) {
  return localReceipts.value.length > 0 || localProducts.value.length > 0 || (canImportShop && hasLocalShop.value)
}

const PHOTO_EXTENSIONS = { 'image/png': 'png', 'image/webp': 'webp' }

// One batch as multipart form data: products[0][id], products[0][photo]…
async function productBatchForm(records) {
  const form = new FormData()
  for (const [index, record] of records.entries()) {
    const field = (name) => `products[${index}][${name}]`
    form.append(field('id'), record.id)
    form.append(field('name'), record.name ?? '')
    form.append(field('price_cents'), String(record.priceCents ?? 0))
    form.append(field('category'), record.category ?? '')
    form.append(field('warranty_value'), record.warranty?.value ? String(record.warranty.value) : '')
    form.append(field('warranty_unit'), record.warranty?.value ? (record.warranty.unit ?? '') : '')
    form.append(field('hidden'), record.hidden ? '1' : '0')
    form.append(field('created_at'), record.createdAt ?? '')
    // A photo lost with a private window just isn't sent: the product shows as "Needs photo".
    const photo = record.photoId ? await getPhoto(record.photoId).catch(() => null) : null
    if (photo) form.append(field('photo'), photo, `photo.${PHOTO_EXTENSIONS[photo.type] ?? 'jpg'}`)
  }
  return form
}

const isInvalid = (error) => error?.response?.status === 422

// → { created, matched, skipped, failed, ids: { browser id: server id } }
async function importProducts({ importApi }) {
  const totals = { created: 0, matched: 0, skipped: 0, failed: 0, ids: {} }
  const add = (batch) => {
    totals.created += batch.created
    totals.matched += batch.matched
    totals.skipped += batch.skipped
    totals.failed += batch.failed.length
    Object.assign(totals.ids, batch.ids)
  }

  const records = localProducts.value
  for (let start = 0; start < records.length; start += PRODUCT_BATCH_SIZE) {
    const batch = records.slice(start, start + PRODUCT_BATCH_SIZE)
    try {
      add(await importApi.products(await productBatchForm(batch)))
    } catch (error) {
      // One product the server can't read refuses its whole batch: send those one by one, so
      // only that one is left out.
      if (!isInvalid(error) || batch.length === 1) throw error
      for (const record of batch) {
        try {
          add(await importApi.products(await productBatchForm([record])))
        } catch (single) {
          if (!isInvalid(single)) throw single
          totals.failed += 1
        }
      }
    }
  }
  return totals
}

// Lines whose product the server knows under another id (it had that name already) get its id.
// Every other entry is sent exactly as stored.
function withServerProductIds(entries, ids) {
  const moved = new Map(Object.entries(ids).filter(([browserId, serverId]) => browserId !== serverId))
  if (!moved.size) return entries
  const remap = (line) => (moved.has(line?.productId) ? { ...line, productId: moved.get(line.productId) } : line)
  return entries.map((entry) => (Array.isArray(entry?.products) && entry.products.some((line) => moved.has(line?.productId)) ? { ...entry, products: entry.products.map(remap) } : entry))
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
 * @returns {Promise<{ imported: number, skipped: number, failed: number, shopImported: boolean,
 *   products?: { created: number, matched: number, skipped: number, failed: number } }>}
 *   `products` only when this browser has some.
 */
async function runImport({ canImportShop }) {
  status.value = 'importing'
  error.value = null

  try {
    const api = await loadApi()
    const totals = { imported: 0, skipped: 0, failed: 0, shopImported: false }

    let ids = {}
    if (localProducts.value.length) {
      const products = await importProducts(api)
      ids = products.ids
      totals.products = { created: products.created, matched: products.matched, skipped: products.skipped, failed: products.failed }
    }

    const entries = withServerProductIds(localReceipts.value, ids)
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
  localProducts.value = readLocalProducts()
  dismissed.value = false
  writeJson(sessionStorage, DISMISS_KEY, null)
  saved.value = null
  status.value = 'idle'
}

export function useLegacyImport() {
  return {
    receiptCount: computed(() => localReceipts.value.length),
    productCount: computed(() => localProducts.value.length),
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
