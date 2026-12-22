import { defineStore } from 'pinia'
import { API_ENABLED } from '../config'
import { cleanProductDraft, productCategories, productMatchKey } from '../lib/products'
import { pastSalesFromHistory, salesFromHistory, salesFromProducts } from '../lib/productSales'
import { PRODUCTS_STORAGE_KEY, productsLocal } from '../api/adapters/productsLocal'
import { productsApi } from '../api/adapters/productsApi'
import { linkLocalSales, localReceiptEntries } from '../composables/useReceiptHistory'

// The shop's product list (lib/products.js has the rules), behind one interface:
// - browser-only mode keeps it in this browser (productsLocal);
// - API mode keeps it on the server (productsApi), with a copy here that paints at once and
//   carries on offline (`stale` then says the copy may be out of date).
// Sales (lib/productSales.js): the server counts them in API mode; browser-only mode counts the
// receipts kept in this browser, and links their typed lines to a product that gets their name.

const repository = API_ENABLED ? productsApi : productsLocal

let pending = null
let syncing = false
// Counts the changes made here, so a list asked for before one of them is read again instead of
// putting back what the change replaced.
let changes = 0

export const useProductsStore = defineStore('products', {
  state: () => ({
    items: [],
    // 'idle' | 'loading' | 'ready' | 'error'
    status: 'idle',
    // API mode: showing the copy kept in this browser, because the server couldn't be reached.
    stale: false,
  }),

  getters: {
    onSale: (state) => state.items.filter((product) => !product.hidden),
    hiddenCount: (state) => state.items.filter((product) => product.hidden).length,
    // [{ name, count }] of products on sale, A to Z.
    categories: (state) => productCategories(state.items),
    categoryNames() {
      return this.categories.map((category) => category.name)
    },
    // Map(product id → { sold, soldRecent, lastSoldOn }).
    sales: (state) => (API_ENABLED ? salesFromProducts(state.items) : salesFromHistory(localReceiptEntries())),
    needsPhotoCount: (state) => state.items.filter((product) => !product.hidden && !product.hasPhoto).length,
  },

  actions: {
    // Loads the list once; `force` reads it again (another tab or device changed it). The list on
    // screen stays while it loads.
    load({ force = false } = {}) {
      if (pending) return pending
      if (this.status === 'ready' && !force) return Promise.resolve()
      if (this.status !== 'ready') {
        const cached = repository.cached?.()
        if (cached) {
          this.items = cached
          this.status = 'ready'
        } else {
          this.status = 'loading'
        }
      }
      let asked = changes
      const read = () =>
        repository.list().then((items) => {
          if (asked !== changes) {
            asked = changes
            return read()
          }
          return items
        })
      pending = read()
        .then((items) => {
          this.items = items
          this.status = 'ready'
          this.stale = false
          this.persist()
        })
        .catch((error) => {
          if (this.status === 'ready') this.stale = API_ENABLED
          else this.status = 'error'
          throw error
        })
        .finally(() => {
          pending = null
        })
      this.startSync()
      return pending
    },

    // API mode: keeps this browser's copy in step after each change.
    persist() {
      repository.remember?.(this.items)
    },

    // Another tab of this browser changed the list: read it again (browser-only mode).
    startSync() {
      if (API_ENABLED || syncing || typeof window === 'undefined') return
      syncing = true
      window.addEventListener('storage', (event) => {
        if (event.key === PRODUCTS_STORAGE_KEY) this.load({ force: true }).catch(() => {})
      })
    },

    // draft: the form as typed ({ name, priceCents, category, warranty }). photo: a Blob or null.
    async create(draft, photo = null) {
      const product = await repository.create(cleanProductDraft(draft, this.categoryNames), photo)
      changes += 1
      this.items = [...this.items, product]
      this.persist()
      this.linkLocalSales([product])
      return product
    },

    async update(id, draft, photo = null) {
      const others = this.items.filter((product) => product.id !== id)
      const before = this.items.find((product) => product.id === id)
      const product = await repository.update(id, cleanProductDraft(draft, productCategories(others).map((c) => c.name)), photo)
      this.replace(product)
      if (!before || productMatchKey(before.name) !== productMatchKey(product.name)) this.linkLocalSales([product])
      return product
    },

    // Browser-only mode: this browser's past lines named like these products (or like the other
    // names given with each: [{ product, names }]) count as their sales. The server does this itself.
    linkLocalSales(products, extra = []) {
      if (API_ENABLED) return 0
      const links = new Map()
      for (const product of products) links.set(productMatchKey(product.name), product.id)
      for (const { productId, names } of extra) for (const name of names) links.set(productMatchKey(name), productId)
      return linkLocalSales(links)
    },

    // The names on past receipts not linked to a product, per spelling (lib/productSales.js).
    pastSales() {
      return API_ENABLED ? repository.pastSales() : Promise.resolve(pastSalesFromHistory(localReceiptEntries()))
    },

    // Adds names from past receipts as products without a photo, and counts their past sales toward
    // them. plan: lib/productSales.js importPlan. → { created, linked }
    async importProducts(plan) {
      const known = [...new Set(this.items.map((product) => product.category).filter(Boolean))]
      const products = plan.products.map((draft) => {
        const cleaned = { ...cleanProductDraft(draft, known), names: draft.names ?? [] }
        if (cleaned.category && !known.includes(cleaned.category)) known.push(cleaned.category)
        return cleaned
      })
      const result = await repository.importProducts({ products, links: plan.links ?? [] })
      changes += 1
      this.items = result.items
      this.status = 'ready'
      this.persist()

      let linked = result.linked
      if (!API_ENABLED) {
        const byKey = new Map(result.items.map((product) => [productMatchKey(product.name), product]))
        const extra = [
          ...products.map((draft) => ({ productId: byKey.get(productMatchKey(draft.name))?.id, names: [draft.name, ...draft.names] })),
          ...(plan.links ?? []),
        ].filter((link) => link.productId)
        linked = this.linkLocalSales([], extra)
      }
      return { created: result.created, linked }
    },

    async hide(id) {
      const product = await repository.setHidden(id, true)
      this.replace(product)
      return product
    },

    async restore(id) {
      const product = await repository.setHidden(id, false)
      this.replace(product)
      return product
    },

    replace(product) {
      changes += 1
      this.items = this.items.some((item) => item.id === product.id)
        ? this.items.map((item) => (item.id === product.id ? product : item))
        : [...this.items, product]
      this.persist()
    },
  },
})
