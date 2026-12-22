import { normalizeWarranty } from '../../lib/warranty'

// API mode: the product list on the server, behind the same interface as productsLocal
// (list, create, update, setHidden, pastSales, importProducts). Errors carry a `code`, as there:
//   'duplicate-name' (with `product`: the one that has the name), 'not-found', 'forbidden',
//   'invalid' (with `fields`), 'network' (no answer: offline), 'server' (anything else).
//
// A copy of the list is kept in this browser, so the receipt screen still has products offline and
// the list paints at once. The server is the source of truth: changes need a connection.

// The HTTP client is loaded on first use, so browser-only builds never download it.
const api = () => import('../endpoints').then((module) => module.productsApi)

export const PRODUCTS_CACHE_KEY = 'receipt-pdf-creation-products-cache-v1'

export function fromApi(product) {
  return {
    id: product.id,
    name: product.name ?? '',
    priceCents: Number.isSafeInteger(product.price_cents) ? product.price_cents : 0,
    category: product.category ?? '',
    warranty: normalizeWarranty({ value: product.warranty_value, unit: product.warranty_unit }),
    photoUrl: product.photo_url ?? null,
    hasPhoto: Boolean(product.has_photo),
    hidden: Boolean(product.hidden),
    createdAt: product.created_at ?? null,
    updatedAt: product.updated_at ?? null,
    // Sales the server counted (lib/productSales.js).
    sold: Number(product.sold) || 0,
    soldRecent: Number(product.sold_recent) || 0,
    lastSoldOn: product.last_sold_on ?? null,
    lastSoldAt: product.last_sold_at ?? null,
  }
}

// One spelling's past sales (GET /products/past-sales), as lib/productSales.js uses them.
export function pastSaleFromApi(row) {
  return {
    name: row.name ?? '',
    quantity: Number(row.quantity) || 0,
    lines: Number(row.lines) || 0,
    lastSoldOn: row.last_sold_on ?? null,
    priceCents: Number.isSafeInteger(row.price_cents) ? row.price_cents : 0,
    warranty: normalizeWarranty({ value: row.warranty_value, unit: row.warranty_unit }),
  }
}

// The most products (and links) sent in one import: the server takes up to 500
// (ImportProductsRequest::MAX_PRODUCTS), and a long-running shop can tick 2000 names.
export const IMPORT_BATCH = 200

const inBatches = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

// An import plan (lib/productSales.js importPlan) as POST /products/import takes it.
export function importToApi(plan) {
  return {
    products: plan.products.map((product) => ({ ...toApi(product), names: product.names ?? [] })),
    links: plan.links.map((link) => ({ product_id: link.productId, names: link.names })),
  }
}

// draft: a cleaned form (lib/products cleanProductDraft).
export function toApi(draft) {
  const warranty = normalizeWarranty(draft.warranty)
  return {
    name: draft.name,
    price_cents: draft.priceCents,
    category: draft.category ?? '',
    warranty_value: warranty ? Number(warranty.value) : null,
    warranty_unit: warranty?.unit ?? null,
  }
}

function productError(code, extra = {}) {
  return Object.assign(new Error(code), { code, ...extra })
}

function translate(error) {
  const response = error?.response
  if (!response) return productError('network', { cause: error })
  const { status, data } = response
  if (status === 409 && data?.code === 'duplicate-name') {
    return productError('duplicate-name', { product: data.product ? fromApi(data.product) : null })
  }
  if (status === 404) return productError('not-found')
  if (status === 403) return productError('forbidden')
  if (status === 422) {
    const fields = Object.fromEntries(Object.entries(data?.errors ?? {}).map(([field, messages]) => [field, messages[0]]))
    return productError('invalid', { fields })
  }
  return productError('server', { status })
}

async function call(run) {
  try {
    return await run(await api())
  } catch (error) {
    // Only a failed request is explained; anything else is a bug and goes up as it is.
    throw error?.isAxiosError ? translate(error) : error
  }
}

export const productsApi = {
  // The list kept in this browser, or null.
  cached() {
    try {
      const parsed = JSON.parse(localStorage.getItem(PRODUCTS_CACHE_KEY) ?? 'null')
      return Array.isArray(parsed) ? parsed : null
    } catch {
      return null
    }
  },

  remember(items) {
    try {
      localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(items))
    } catch {
      // Only a convenience: the server has the list.
    }
  },

  list: () => call(async (endpoint) => (await endpoint.list()).map(fromApi)),
  create: (draft, photo = null) => call(async (endpoint) => fromApi(await endpoint.create(toApi(draft), photo))),
  update: (id, draft, photo = null) => call(async (endpoint) => fromApi(await endpoint.update(id, toApi(draft), photo))),
  setHidden: (id, hidden) => call(async (endpoint) => fromApi(await (hidden ? endpoint.hide(id) : endpoint.restore(id)))),
  pastSales: () => call(async (endpoint) => (await endpoint.pastSales()).map(pastSaleFromApi)),
  // → { items: every product, created, linked }. A big import goes in batches, one after another;
  // a name already in the list is linked rather than added again, so sending it again is safe.
  importProducts: (plan) =>
    call(async (endpoint) => {
      const products = inBatches(plan.products ?? [], IMPORT_BATCH)
      const links = inBatches(plan.links ?? [], IMPORT_BATCH)
      const totals = { items: [], created: 0, linked: 0 }
      for (let i = 0; i < Math.max(1, products.length, links.length); i++) {
        const result = await endpoint.import(importToApi({ products: products[i] ?? [], links: links[i] ?? [] }))
        totals.items = (result.data ?? []).map(fromApi)
        totals.created += result.created ?? 0
        totals.linked += result.linked ?? 0
      }
      return totals
    }),
}
