import { defineStore } from 'pinia'
import { toNumber, formatDate, formatDateElderly } from '../lib/utils'
import { localIsoDate } from '../lib/receiptNumber'
import { WARRANTY_UNITS, hasWarranty, isValidWarranty, normalizeWarranty } from '../lib/warranty'
import { centsToDecimal } from '../lib/money'
import { isPickup } from '../lib/orders'

const STORAGE_KEY = 'receipt-pdf-creation-draft'

// One line of the receipt (the ticket). warranty: null, or { value: '6', unit: 'month' }
// (src/lib/warranty.js); lines saved before warranties existed have no warranty key, which reads as
// none. A line tapped from the product list also has productId: it keeps its own copy of the name
// and price, so changing the product later never changes this receipt. A line without one is a
// custom item, typed by hand.
export function createProduct(overrides = {}) {
  return {
    id: crypto.randomUUID(),
    name: '',
    quantity: '1',
    unitPrice: '',
    warranty: null,
    ...overrides,
  }
}

// The receipt date in the forms the receipt uses: ISO for working out warranty end dates, and the
// two printed styles.
function receiptDates(now = new Date()) {
  return {
    issuedOn: localIsoDate(now),
    receiptDate: formatDate(now),
    receiptDateElderly: formatDateElderly(now),
  }
}

// A line with nothing in it yet. The screen used to start with one; a draft saved then still has it.
export function isBlankLine(line) {
  return !line.productId && !String(line.name ?? '').trim() && !String(line.unitPrice ?? '').trim() && !line.warranty
}

// A quantity as typed ("2", "1.5") changed by `step`, never below 1.
function stepQuantity(quantity, step) {
  return String(Math.max(1, Math.round((toNumber(quantity) + step) * 1000) / 1000))
}

function createReceiptNumber() {
  const datePart = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  return `ChiOuy-${datePart}`
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export const useReceiptStore = defineStore('receipt', {
  state: () => {
    const draft = loadDraft()
    return {
      // The ticket starts empty: products are tapped onto it.
      products: (draft?.products ?? []).filter((line) => line && !isBlankLine(line)),
      customerInfo: {
        customerName: draft?.customerInfo?.customerName ?? '',
        phoneNumber: draft?.customerInfo?.phoneNumber ?? '',
        deliveryAddress: draft?.customerInfo?.deliveryAddress ?? '',
        deliveryFee: draft?.customerInfo?.deliveryFee ?? '0',
        discount: draft?.customerInfo?.discount ?? '0',
        fixedTotalPrice: draft?.customerInfo?.fixedTotalPrice ?? '',
        deliveryService: draft?.customerInfo?.deliveryService ?? 'vireakbutham',
        deliveryServiceCustom: draft?.customerInfo?.deliveryServiceCustom ?? '',
        notes: draft?.customerInfo?.notes ?? '',
      },
      receiptNumber: draft?.receiptNumber ?? createReceiptNumber(),
      ...receiptDates(),
      productErrors: {},
      customerErrors: {},
      // Products to auto-fill a warranty for once a past sale is known (made from an agreement at
      // hand-over; see useWarrantyAutoFill). Not saved with the draft.
      warrantyAutoFillIds: [],
    }
  },

  getters: {
    subtotal: (state) =>
      state.products.reduce((sum, p) => sum + toNumber(p.quantity) * toNumber(p.unitPrice), 0),

    totalQuantity: (state) =>
      state.products.reduce((sum, p) => sum + toNumber(p.quantity), 0),

    // Products with a warranty that will print.
    warrantyCount: (state) => state.products.filter(hasWarranty).length,

    // Nothing to deliver when the buyer collects it: a fee typed earlier stays in the form, unused.
    deliveryFee: (state) =>
      isPickup(state.customerInfo) ? 0 : Math.max(0, toNumber(state.customerInfo.deliveryFee)),

    discount: (state) =>
      Math.max(0, toNumber(state.customerInfo.discount)),

    fixedTotal: (state) => {
      const value = toNumber(state.customerInfo.fixedTotalPrice)
      return state.customerInfo.fixedTotalPrice === '' || value < 0 ? null : value
    },

    finalTotal() {
      return this.fixedTotal === null
        ? this.subtotal + this.deliveryFee - this.discount
        : this.fixedTotal
    },

    totals() {
      return {
        subtotal: this.subtotal,
        totalQuantity: this.totalQuantity,
        deliveryFee: this.deliveryFee,
        discount: this.discount,
        fixedTotal: this.fixedTotal,
        finalTotal: this.finalTotal,
      }
    },
  },

  actions: {
    // A custom item: a line to type a name and price into. Returns it.
    addProduct() {
      const line = createProduct()
      this.products.push(line)
      return line
    },

    // A product tapped in the list: one more of it when it's on the ticket already, otherwise a new
    // line at its list price with its default warranty. Returns the line.
    addFromProduct(product) {
      const existing = this.products.find((line) => line.productId === product.id)
      if (existing) {
        const line = { ...existing, quantity: stepQuantity(existing.quantity, 1) }
        this.updateProduct(line)
        return line
      }
      const line = createProduct({
        name: product.name,
        unitPrice: centsToDecimal(product.priceCents),
        warranty: product.warranty ? { ...product.warranty } : null,
        productId: product.id,
      })
      this.products.push(line)
      return line
    },

    // The − and + beside a line's quantity.
    stepLine(id, step) {
      const line = this.products.find((item) => item.id === id)
      if (line) this.updateProduct({ ...line, quantity: stepQuantity(line.quantity, step) })
    },

    // A custom item becomes that product's line (it was saved to the list, or it's the same name):
    // the product's spelling, and its price and warranty where the line has none yet.
    linkLine(id, product) {
      const line = this.products.find((item) => item.id === id)
      if (!line) return
      this.updateProduct({
        ...line,
        productId: product.id,
        name: product.name,
        unitPrice: String(line.unitPrice ?? '').trim() ? line.unitPrice : centsToDecimal(product.priceCents),
        warranty: line.warranty ?? (product.warranty ? { ...product.warranty } : null),
      })
      if (this.productErrors[id]) delete this.productErrors[id].name
    },

    updateProduct(updatedProduct) {
      const idx = this.products.findIndex((p) => p.id === updatedProduct.id)
      if (idx !== -1) this.products[idx] = updatedProduct
    },

    // Gives every product the same warranty ("Apply to all"). Returns what to pass to
    // restoreWarranties to undo it.
    applyWarrantyToAll(warranty) {
      const clean = normalizeWarranty(warranty)
      if (!clean) return null
      const previous = Object.fromEntries(this.products.map((p) => [p.id, p.warranty ?? null]))
      this.products = this.products.map((p) => ({ ...p, warranty: { ...clean } }))
      for (const errors of Object.values(this.productErrors)) delete errors.warranty
      return previous
    },

    // Puts back the warranties applyWarrantyToAll replaced (products removed since are skipped).
    restoreWarranties(previous) {
      if (!previous) return
      this.products = this.products.map((p) => (p.id in previous ? { ...p, warranty: previous[p.id] } : p))
    },

    removeProduct(productId) {
      this.products = this.products.filter((p) => p.id !== productId)
      delete this.productErrors[productId]
    },

    reorderProducts({ fromId, toId }) {
      const arr = [...this.products]
      const fromIdx = arr.findIndex((p) => p.id === fromId)
      const toIdx = arr.findIndex((p) => p.id === toId)
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return
      const [moved] = arr.splice(fromIdx, 1)
      arr.splice(toIdx, 0, moved)
      this.products = arr
    },

    resetDraft() {
      this.products = []
      this.productErrors = {}
      this.warrantyAutoFillIds = []
      this.customerInfo = {
        customerName: '',
        phoneNumber: '',
        deliveryAddress: '',
        deliveryFee: '0',
        discount: '0',
        fixedTotalPrice: '',
        deliveryService: 'vireakbutham',
        deliveryServiceCustom: '',
        notes: '',
      }
      this.customerErrors = {}
    },

    // The order was saved: everything goes, the customer included, so one buyer's address never ends
    // up on the next one's receipt. The delivery service stays, as it's usually the same one again,
    // unless the buyer collected it.
    resetForNextOrder() {
      const { deliveryService, deliveryServiceCustom } = this.customerInfo
      const keep = isPickup(this.customerInfo) ? {} : { deliveryService, deliveryServiceCustom }
      this.resetDraft()
      this.customerInfo = { ...this.customerInfo, ...keep }
    },

    refreshReceiptNumber() {
      this.receiptNumber = createReceiptNumber()
    },

    // The receipt prints the day it is made: a page left open overnight would otherwise print the
    // day it was opened (and warranty end dates counted from it).
    refreshReceiptDate(now = new Date()) {
      const dates = receiptDates(now)
      if (dates.issuedOn === this.issuedOn) return
      Object.assign(this, dates)
    },

    duplicateFrom(entry) {
      this.products = entry.products.map((p) => ({ ...p, id: crypto.randomUUID(), warranty: normalizeWarranty(p.warranty) }))
      this.warrantyAutoFillIds = []
      this.customerInfo = {
        customerName: entry.customerInfo?.customerName ?? '',
        phoneNumber: entry.customerInfo?.phoneNumber ?? '',
        deliveryAddress: entry.customerInfo?.deliveryAddress ?? '',
        deliveryFee: entry.customerInfo?.deliveryFee ?? '0',
        discount: entry.customerInfo?.discount ?? '0',
        fixedTotalPrice: entry.customerInfo?.fixedTotalPrice ?? '',
        deliveryService: entry.customerInfo?.deliveryService ?? 'vireakbutham',
        deliveryServiceCustom: entry.customerInfo?.deliveryServiceCustom ?? '',
        notes: entry.customerInfo?.notes ?? '',
      }
      this.receiptNumber = createReceiptNumber()
      this.refreshReceiptDate()
    },

    validateProducts(t) {
      this.productErrors = {}

      if (!this.products.length) return false

      this.products.forEach((product) => {
        const errors = {}
        if (!product.name.trim()) errors.name = t('validation.productRequired')
        if (toNumber(product.quantity) <= 0) errors.quantity = t('validation.quantityPositive')
        if (product.unitPrice === '' || toNumber(product.unitPrice) < 0) errors.unitPrice = t('validation.priceValid')
        if (product.warranty && !isValidWarranty(product.warranty)) {
          const unit = product.warranty.unit in WARRANTY_UNITS ? product.warranty.unit : 'month'
          errors.warranty = t(`validation.warranty.${unit}`)
        }
        if (Object.keys(errors).length) this.productErrors[product.id] = errors
      })

      return Object.keys(this.productErrors).length === 0
    },

    validateCustomerInfo(t) {
      this.customerErrors = {}
      const pickup = isPickup(this.customerInfo)

      if (!pickup && !this.customerInfo.phoneNumber.trim()) {
        this.customerErrors.phoneNumber = t('validation.phoneRequired')
      }
      if (!pickup && !this.customerInfo.deliveryAddress.trim()) {
        this.customerErrors.deliveryAddress = t('validation.addressRequired')
      }
      if (!pickup && (this.customerInfo.deliveryFee === '' || toNumber(this.customerInfo.deliveryFee) < 0)) {
        this.customerErrors.deliveryFee = t('validation.deliveryFeeValid')
      }
      if (this.customerInfo.discount !== '' && toNumber(this.customerInfo.discount) < 0) {
        this.customerErrors.discount = t('validation.discountValid')
      }
      if (this.customerInfo.fixedTotalPrice !== '' && toNumber(this.customerInfo.fixedTotalPrice) < 0) {
        this.customerErrors.fixedTotalPrice = t('validation.fixedTotalValid')
      }

      return Object.keys(this.customerErrors).length === 0
    },

    _initPersistence() {
      this.$subscribe(() => {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            products: this.products,
            customerInfo: this.customerInfo,
            receiptNumber: this.receiptNumber,
          }),
        )
      })
    },
  },
})
