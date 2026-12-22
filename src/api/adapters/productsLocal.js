import { normalizeWarranty } from '../../lib/warranty'
import { findDuplicate } from '../../lib/products'
import { deletePhoto, getPhoto, putPhoto } from '../../lib/photoDb'

// Browser-only mode: the product list in this browser. The records sit in localStorage and the
// photos in IndexedDB (lib/photoDb.js), each record pointing at its photo by `photoId`.
// API mode uses the server behind the same interface (list, create, update, setHidden,
// importProducts). Sales are counted from the receipts kept in this browser (lib/productSales.js).
//
// Errors carry a `code`: 'duplicate-name', 'not-found' or 'storage-full'.

export const PRODUCTS_STORAGE_KEY = 'receipt-pdf-creation-products'

function productError(code) {
  const error = new Error(code)
  error.code = code
  return error
}

function readRecords() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PRODUCTS_STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((record) => record && typeof record.id === 'string') : []
  } catch {
    return []
  }
}

function writeRecords(records) {
  try {
    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(records))
  } catch {
    throw productError('storage-full')
  }
}

// Object URLs of the photos already read, by photo id (one per photo, kept while the page is open).
const photoUrls = new Map()

async function photoUrl(photoId) {
  if (!photoId) return null
  if (!photoUrls.has(photoId)) {
    const blob = await getPhoto(photoId).catch(() => null)
    if (!blob) return null
    photoUrls.set(photoId, URL.createObjectURL(blob))
  }
  return photoUrls.get(photoId)
}

function forgetPhoto(photoId) {
  const url = photoUrls.get(photoId)
  if (url) URL.revokeObjectURL(url)
  photoUrls.delete(photoId)
  return deletePhoto(photoId).catch(() => {})
}

async function toProduct(record) {
  const url = await photoUrl(record.photoId)
  return {
    id: record.id,
    name: String(record.name ?? ''),
    priceCents: Number.isSafeInteger(record.priceCents) ? record.priceCents : 0,
    category: String(record.category ?? ''),
    warranty: normalizeWarranty(record.warranty),
    photoUrl: url,
    hasPhoto: Boolean(url),
    hidden: Boolean(record.hidden),
    createdAt: record.createdAt ?? null,
    updatedAt: record.updatedAt ?? null,
  }
}

async function storePhoto(photo) {
  if (!photo) return null
  const photoId = crypto.randomUUID()
  try {
    await putPhoto(photoId, photo)
  } catch {
    throw productError('storage-full')
  }
  return photoId
}

function fieldsOf(draft) {
  return {
    name: draft.name,
    priceCents: draft.priceCents,
    category: draft.category ?? '',
    warranty: normalizeWarranty(draft.warranty),
  }
}

export const productsLocal = {
  async list() {
    return Promise.all(readRecords().map(toProduct))
  },

  // The records as kept, with their photoId: for the move to the API (features/import).
  records() {
    return readRecords()
  },

  // draft: a cleaned form (lib/products cleanProductDraft). photo: a Blob, or null.
  async create(draft, photo = null) {
    if (findDuplicate(readRecords(), draft.name)) throw productError('duplicate-name')
    const photoId = await storePhoto(photo)
    const now = new Date().toISOString()
    const record = { id: crypto.randomUUID(), ...fieldsOf(draft), photoId, hidden: false, createdAt: now, updatedAt: now }
    try {
      writeRecords([...readRecords(), record])
    } catch (error) {
      if (photoId) await forgetPhoto(photoId)
      throw error
    }
    return toProduct(record)
  },

  // photo: a Blob to replace the current one, or null to keep it.
  async update(id, draft, photo = null) {
    const records = readRecords()
    const index = records.findIndex((record) => record.id === id)
    if (index === -1) throw productError('not-found')
    if (findDuplicate(records, draft.name, id)) throw productError('duplicate-name')

    const previousPhotoId = records[index].photoId ?? null
    const photoId = photo ? await storePhoto(photo) : previousPhotoId
    const record = { ...records[index], ...fieldsOf(draft), photoId, updatedAt: new Date().toISOString() }
    records[index] = record
    try {
      writeRecords(records)
    } catch (error) {
      if (photo && photoId) await forgetPhoto(photoId)
      throw error
    }
    if (photo && previousPhotoId) await forgetPhoto(previousPhotoId)
    return toProduct(record)
  },

  // Names from past receipts, added without a photo ("Needs photo"). plan.products: cleaned drafts
  // (lib/productSales.js importPlan). A name already in the list isn't added again.
  // → { items: every product, created, linked: 0 } (the store links this browser's receipts).
  async importProducts(plan) {
    const records = readRecords()
    const now = new Date().toISOString()
    let created = 0
    for (const draft of plan.products ?? []) {
      if (!draft.name || findDuplicate(records, draft.name)) continue
      records.push({ id: crypto.randomUUID(), ...fieldsOf(draft), photoId: null, hidden: false, createdAt: now, updatedAt: now })
      created += 1
    }
    if (created) writeRecords(records)
    return { items: await Promise.all(records.map(toProduct)), created, linked: 0 }
  },

  async setHidden(id, hidden) {
    const records = readRecords()
    const index = records.findIndex((record) => record.id === id)
    if (index === -1) throw productError('not-found')
    records[index] = { ...records[index], hidden: Boolean(hidden), updatedAt: new Date().toISOString() }
    writeRecords(records)
    return toProduct(records[index])
  },
}
