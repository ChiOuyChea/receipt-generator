import { formatDate, formatDateElderly, toNumber } from '../../lib/utils'
import { parseIsoDate } from '../../lib/receiptNumber'
import { initialStatus, savedCustomerInfo } from '../../lib/orders'
import { hasWarranty, normalizeWarranty, printedWarrantyTerms, warrantyCount } from '../../lib/warranty'

// Converts between the receipt page's data (camelCase, amounts as typed strings) and the API
// (snake_case, amounts in cents). History entries keep the exact shape the old browser-only
// history used, so the order pages and "Duplicate" work unchanged.
//
// Warranties (plan-warranty.md): a product's warranty is sent only when it has one, so receipts
// without one send exactly what they did before. Entries carry `issuedOn` (the receipt date as
// ISO, which warranty end dates count from) and `warrantyTerms` (the conditions printed on it).

const fromCents = (cents) => cents / 100
const amountText = (cents) => String(cents / 100)

// The API's warranty fields, only for a product that has a warranty.
const apiWarranty = (product) =>
  hasWarranty(product) ? { warranty_value: warrantyCount(product.warranty), warranty_unit: product.warranty.unit } : {}

// Receipt page draft → POST /receipts body.
export function toApiReceipt({ id, products, customerInfo: typed, templateType, warrantyTerms }) {
  const customerInfo = savedCustomerInfo(typed)
  const terms = printedWarrantyTerms(products, warrantyTerms)

  return {
    id,
    template_type: templateType === 'elderly' ? 'elderly' : 'standard',
    customer_name: customerInfo.customerName?.trim() ?? '',
    phone: customerInfo.phoneNumber.trim(),
    delivery_address: customerInfo.deliveryAddress.trim(),
    delivery_service: customerInfo.deliveryService || null,
    delivery_service_custom: customerInfo.deliveryServiceCustom || null,
    delivery_fee: toNumber(customerInfo.deliveryFee),
    discount: customerInfo.discount === '' ? 0 : toNumber(customerInfo.discount),
    fixed_total: customerInfo.fixedTotalPrice === '' ? null : toNumber(customerInfo.fixedTotalPrice),
    notes: customerInfo.notes || null,
    ...(terms ? { warranty_terms: terms } : {}),
    items: products.map((product) => ({
      // Which product a tapped line came from (the server drops one it doesn't know).
      ...(product.productId ? { product_id: product.productId } : {}),
      name: product.name.trim(),
      quantity: toNumber(product.quantity),
      unit_price: toNumber(product.unitPrice),
      ...apiWarranty(product),
    })),
  }
}

// API receipt → history entry (same shape as the browser-only history).
export function fromApiReceipt(receipt) {
  const issuedOn = parseIsoDate(receipt.issued_on)
  const fixedTotal = receipt.fixed_total_cents === null ? null : fromCents(receipt.fixed_total_cents)

  return {
    id: receipt.id,
    receiptNumber: receipt.receipt_number,
    receiptDate: formatDate(issuedOn),
    receiptDateElderly: formatDateElderly(issuedOn),
    issuedOn: receipt.issued_on ?? '',
    products: (receipt.items ?? []).map((item, index) => ({
      id: `${receipt.id}-${index}`,
      name: item.name,
      quantity: String(item.quantity),
      unitPrice: amountText(item.unit_price_cents),
      warranty: normalizeWarranty({ value: item.warranty_value, unit: item.warranty_unit }),
      ...(item.product_id ? { productId: item.product_id } : {}),
    })),
    warrantyTerms: receipt.warranty_terms ?? '',
    customerInfo: {
      customerName: receipt.customer_name ?? '',
      phoneNumber: receipt.phone ?? '',
      deliveryAddress: receipt.delivery_address ?? '',
      deliveryFee: amountText(receipt.delivery_fee_cents),
      discount: amountText(receipt.discount_cents),
      fixedTotalPrice: fixedTotal === null ? '' : String(fixedTotal),
      deliveryService: receipt.delivery_service ?? '',
      deliveryServiceCustom: receipt.delivery_service_custom ?? '',
      notes: receipt.notes ?? '',
    },
    totals: {
      subtotal: fromCents(receipt.subtotal_cents),
      totalQuantity: Number(receipt.total_quantity),
      deliveryFee: fromCents(receipt.delivery_fee_cents),
      discount: fromCents(receipt.discount_cents),
      fixedTotal,
      finalTotal: fromCents(receipt.final_total_cents),
    },
    templateType: receipt.template_type,
    createdAt: receipt.created_at,
    createdBy: receipt.created_by?.name ?? '',
    status: receipt.status ?? 'completed',
    statusChangedAt: receipt.status_changed_at ?? '',
    statusChangedBy: receipt.status_changed_by?.name ?? '',
    agreementId: receipt.agreement_id ?? null,
    origin: receipt.origin,
  }
}

// Receipt page draft → history entry, for a receipt saved on this device while offline.
// handedOver: made at an agreement's hand-over.
export function draftToEntry(id, draft, { handedOver = false } = {}) {
  return {
    id,
    receiptNumber: draft.receiptNumber,
    receiptDate: draft.receiptDate,
    receiptDateElderly: draft.receiptDateElderly,
    issuedOn: draft.issuedOn ?? '',
    products: draft.products.map((product) => ({ ...product, warranty: normalizeWarranty(product.warranty) })),
    warrantyTerms: printedWarrantyTerms(draft.products, draft.warrantyTerms),
    customerInfo: savedCustomerInfo(draft.customerInfo),
    totals: { ...draft.totals },
    templateType: draft.templateType,
    createdAt: new Date().toISOString(),
    createdBy: '',
    status: initialStatus(draft.customerInfo, { handedOver }),
    origin: 'offline',
  }
}
