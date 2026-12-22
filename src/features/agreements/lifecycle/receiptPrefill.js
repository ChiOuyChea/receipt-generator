// "Create receipt" at hand-over (plan §5.5, gap 6: the delivery fee is charged on the receipt).
// Fills the receipt page's draft from the agreement: product = model, price = total, buyer, and a
// note with the agreement number. The delivery fee and address are added on the receipt page.
import { createProduct, useReceiptStore } from '../../../stores/receiptStore'
import { centsToDecimal } from '../../payments/paymentModel'
import { rememberAgreementLink } from '../../../lib/agreementLink'

// Whether the receipt page already holds something worth keeping.
export function receiptDraftHasContent(store = useReceiptStore()) {
  const info = store.customerInfo
  return (
    store.products.some((product) => product.name.trim() || String(product.unitPrice).trim()) ||
    Boolean(info.customerName.trim() || info.phoneNumber.trim() || info.deliveryAddress.trim() || info.notes.trim())
  )
}

export function prefillReceiptFromAgreement(agreement, note, store = useReceiptStore()) {
  const product = createProduct({ name: agreement.model, unitPrice: centsToDecimal(agreement.totalPriceCents ?? 0) })
  store.products = [product]
  // No warranty of its own (D10): the receipt page fills the one this model was last sold with.
  store.warrantyAutoFillIds = [product.id]
  store.customerInfo = {
    ...store.customerInfo,
    customerName: agreement.buyerName,
    phoneNumber: agreement.buyerPhone,
    deliveryAddress: '',
    deliveryFee: '0',
    discount: '0',
    fixedTotalPrice: '',
    notes: note,
  }
  store.productErrors = {}
  store.customerErrors = {}
  rememberAgreementLink(agreement.id, agreement.number)
}
