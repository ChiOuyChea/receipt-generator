import { WARRANTY_UNITS, isValidWarranty, normalizeWarranty } from './warranty'

// The shop's product list (plan: product list and tap-to-add receipt screen). A product is
//   { id, name, priceCents, category, warranty, photoUrl, hasPhoto, hidden, createdAt, updatedAt }
// - name: tidy text (trimmed, single spaces). Unique among all products, hidden ones too, where
//   names that differ only in capitals or spaces count as the same.
// - priceCents: what a receipt line starts with; the line can still change it for one sale.
// - category: '' for none.
// - warranty: null, or the length a receipt line starts with ({ value, unit }, lib/warranty.js).
// - hidden: taken off the receipt screen; past receipts keep their own copy of name and price.

// A receipt item's longest name (receipt_items.name), so every product name fits on a receipt.
export const PRODUCT_NAME_MAX = 255
export const PRODUCT_CATEGORY_MAX = 40
// A receipt's largest amount ($999,999,999, StoreReceiptRequest).
export const PRODUCT_PRICE_MAX_CENTS = 99_999_999_900

// 'mostSold' and 'lastSale' need sales (lib/productSales.js sortBySales); sortProducts does the rest.
export const PRODUCT_SORTS = ['mostSold', 'lastSale', 'name', 'newest', 'priceLow', 'priceHigh']

// Trimmed, one space between words, composed Unicode (Khmer typed on different keyboards matches).
export function tidyText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
}

const length = (text) => [...text].length

// A space between two Khmer letters (after tidyText, spaces are single).
const KHMER_GAP = /(\p{Script=Khmer}) (?=\p{Script=Khmer})/gu

// Two names are the same product when they differ only in capitals or spacing. A zero-width space
// counts as a space, and words written in Khmer match however they're separated: a space, a
// zero-width space (a Khmer keyboard's space bar) or none. The server's Product::nameKey matches.
export function productMatchKey(name) {
  return tidyText(String(name ?? '').replaceAll('\u200B', ' '))
    .replace(KHMER_GAP, '$1')
    .toLocaleLowerCase()
}

// Letters, marks and digits only: "iPhone15 128" and "iphone 15-128" give the same key.
function looseKey(name) {
  return productMatchKey(name).replace(/[^\p{L}\p{M}\p{N}]/gu, '')
}

// Edit distance between two strings, giving up (limit + 1) once it's sure to pass `limit`.
function editDistance(a, b, limit) {
  const left = [...a]
  const right = [...b]
  if (Math.abs(left.length - right.length) > limit) return limit + 1
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i]
    let best = i
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost)
      best = Math.min(best, current[j])
    }
    if (best > limit) return limit + 1
    previous = current
  }
  return previous[right.length]
}

// The product (hidden ones too) already named `name`, or null.
export function findDuplicate(products, name, exceptId = null) {
  const key = productMatchKey(name)
  if (!key) return null
  return (products ?? []).find((product) => product.id !== exceptId && productMatchKey(product.name) === key) ?? null
}

// A product on sale whose name is close to `name` without being the same, or null: the same letters
// and digits ("iPhone15 128GB" / "iPhone 15 128GB"), or a typo or two in a longer name
// ("Tempred glass", "iPhone 15 128" / "iPhone 15 128GB"). The closest one wins.
export function findSimilar(products, name, exceptId = null) {
  const key = productMatchKey(name)
  const loose = looseKey(name)
  if (length(loose) < 4) return null
  let best = null
  for (const product of products ?? []) {
    if (product.id === exceptId || product.hidden || productMatchKey(product.name) === key) continue
    const other = looseKey(product.name)
    let distance = 0
    if (other !== loose) {
      if (Math.min(length(other), length(loose)) < 6) continue
      const limit = Math.min(2, Math.floor(Math.max(length(other), length(loose)) * 0.2))
      distance = editDistance(loose, other, limit)
      if (distance > limit) continue
    }
    if (!best || distance < best.distance) best = { product, distance }
  }
  return best?.product ?? null
}

// A category as it's saved: tidy, and spelled like an existing one that differs only in capitals.
export function tidyCategory(value, existing = []) {
  const text = tidyText(value)
  if (!text) return ''
  const key = text.toLocaleLowerCase()
  return existing.find((category) => category.toLocaleLowerCase() === key) ?? text
}

// The categories of products on sale, A to Z, with how many each has: [{ name, count }].
export function productCategories(products) {
  const counts = new Map()
  for (const product of products ?? []) {
    if (product.hidden || !product.category) continue
    const key = product.category.toLocaleLowerCase()
    const entry = counts.get(key) ?? { name: product.category, count: 0 }
    entry.count += 1
    counts.set(key, entry)
  }
  return [...counts.values()].sort((a, b) => a.name.localeCompare(b.name))
}

// What a form holds, cleaned for saving.
export function cleanProductDraft(draft, existingCategories = []) {
  return {
    name: tidyText(draft.name),
    priceCents: draft.priceCents,
    category: tidyCategory(draft.category, existingCategories),
    warranty: normalizeWarranty(draft.warranty),
  }
}

// Messages for what's wrong with a form ({} when it can be saved).
//   draft:    { name, priceCents, category, warranty } as typed
//   products: every product, to spot a name that's taken
//   editingId: the product being edited (its own name isn't a clash)
//   photoMissing: no photo yet where one is required
export function validateProductDraft(t, draft, { products = [], editingId = null, photoMissing = false } = {}) {
  const errors = {}
  if (photoMissing) errors.photo = t('productForm.errors.photoRequired')

  const name = tidyText(draft.name)
  const duplicate = name ? findDuplicate(products, name, editingId) : null
  if (!name) errors.name = t('productForm.errors.nameRequired')
  else if (length(name) > PRODUCT_NAME_MAX) errors.name = t('productForm.errors.nameTooLong', { max: PRODUCT_NAME_MAX })
  else if (duplicate) errors.name = t(duplicate.hidden ? 'productForm.duplicateHidden' : 'productForm.duplicate', { name: duplicate.name })

  if (!Number.isSafeInteger(draft.priceCents) || draft.priceCents < 0) errors.price = t('productForm.errors.priceRequired')
  else if (draft.priceCents > PRODUCT_PRICE_MAX_CENTS) errors.price = t('productForm.errors.priceTooHigh')

  if (length(tidyText(draft.category)) > PRODUCT_CATEGORY_MAX) {
    errors.category = t('productForm.errors.categoryTooLong', { max: PRODUCT_CATEGORY_MAX })
  }

  if (draft.warranty && !isValidWarranty(draft.warranty)) {
    const unit = draft.warranty.unit in WARRANTY_UNITS ? draft.warranty.unit : 'month'
    errors.warranty = t(`validation.warranty.${unit}`)
  }
  return errors
}

// Products matching a search: the name or category contains it, capitals and spaces ignored.
export function matchesProductSearch(product, query) {
  const key = productMatchKey(query)
  if (!key) return true
  const text = `${product.name} ${product.category ?? ''}`
  if (productMatchKey(text).includes(key)) return true
  const loose = looseKey(query)
  return loose !== '' && looseKey(text).includes(loose)
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

export function sortProducts(products, sort = 'name') {
  const list = [...(products ?? [])]
  if (sort === 'newest') return list.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')) || byName(a, b))
  if (sort === 'priceLow') return list.sort((a, b) => a.priceCents - b.priceCents || byName(a, b))
  if (sort === 'priceHigh') return list.sort((a, b) => b.priceCents - a.priceCents || byName(a, b))
  return list.sort(byName)
}

// What to say when saving a product failed (an error from productsLocal or productsApi).
export function productSaveError(t, error) {
  if (error?.code === 'network') return t('productToast.offlineDescription')
  if (error?.code === 'storage-full') return t('productToast.saveFailedDescription')
  if (error?.code === 'forbidden') return t('productToast.forbiddenDescription')
  return t('productToast.saveFailedServer')
}

// A Khmer word's first written cluster: a consonant with any subscript consonants (coeng) and
// vowel signs stacked on it ("ស្រោម" → "ស្រោ").
const KHMER_CLUSTER = /^[\u1780-\u17B3](?:\u17D2[\u1780-\u17B3]|[\u17B6-\u17D1\u17D3\u17DD])*/u

// The first letter of the first two words, for a product without a photo ("Car phone holder" → "CP").
// A Khmer cluster is as wide as two letters, so a name that starts in Khmer gets just its first one
// ("ស្រោម ទូរស័ព្ទ" → "ស្រោ"), which fits a small photo box.
export function productInitials(name) {
  const words = tidyText(name).split(' ').filter(Boolean).slice(0, 2)
  const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
  const latin = (word) => (segmenter ? (segmenter.segment(word)[Symbol.iterator]().next().value?.segment ?? '') : ([...word][0] ?? ''))
  const khmer = words.length ? KHMER_CLUSTER.exec(words[0]) : null
  if (khmer) return khmer[0]
  return words.map((word) => KHMER_CLUSTER.exec(word)?.[0] ?? latin(word)).join('').toLocaleUpperCase()
}
