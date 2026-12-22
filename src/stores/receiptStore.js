import { defineStore } from 'pinia'
import { toNumber, formatDate, formatDateElderly } from '../lib/utils'
import { localIsoDate } from '../lib/receiptNumber'
import { WARRANTY_UNITS, hasWarranty, isValidWarranty, normalizeWarranty } from '../lib/warranty'

const STORAGE_KEY = 'receipt-pdf-creation-draft'

// warranty: null, or { value: '6', unit: 'month' } (src/lib/warranty.js). Products saved before
// warranties existed have no warranty key, which reads as none.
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
      products: draft?.products?.length ? draft.products : [createProduct()],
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

    deliveryFee: (state) =>
      Math.max(0, toNumber(state.customerInfo.deliveryFee)),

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
    addProduct() {
      this.products.push(createProduct())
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
      if (this.products.length === 1) return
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
      this.products = [createProduct()]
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

      if (!this.customerInfo.phoneNumber.trim()) {
        this.customerErrors.phoneNumber = t('validation.phoneRequired')
      }
      if (!this.customerInfo.deliveryAddress.trim()) {
        this.customerErrors.deliveryAddress = t('validation.addressRequired')
      }
      if (this.customerInfo.deliveryFee === '' || toNumber(this.customerInfo.deliveryFee) < 0) {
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
