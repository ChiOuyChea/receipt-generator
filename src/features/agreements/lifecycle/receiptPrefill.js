// "Create receipt" at hand-over (plan §5.5, gap 6: the delivery fee is charged on the receipt).
// Fills the receipt page's draft from the agreement: product = model, price = total, buyer, and a
// note with the agreement number. The delivery fee and address are added on the receipt page.
// When a product on sale has the model's name (capitals and spaces aside), the line is that
// product's (plan P5): its spelling and default warranty, at the agreement's price.
import { createProduct, useReceiptStore } from '../../../stores/receiptStore'
import { centsToDecimal } from '../../payments/paymentModel'
import { rememberAgreementLink } from '../../../lib/agreementLink'
import { findDuplicate } from '../../../lib/products'

// Whether the receipt page already holds something worth keeping.
export function receiptDraftHasContent(store = useReceiptStore()) {
  const info = store.customerInfo
  return (
    store.products.some((product) => product.name.trim() || String(product.unitPrice).trim()) ||
    Boolean(info.customerName.trim() || info.phoneNumber.trim() || info.deliveryAddress.trim() || info.notes.trim())
  )
}

// products: the shop's product list (productsStore.items), to find the model's product.
export function prefillReceiptFromAgreement(agreement, note, store = useReceiptStore(), products = []) {
  const match = findDuplicate(
    products.filter((item) => !item.hidden),
    agreement.model,
  )
  const product = createProduct({
    name: match?.name ?? agreement.model,
    unitPrice: centsToDecimal(agreement.totalPriceCents ?? 0),
    ...(match ? { productId: match.id, warranty: match.warranty ? { ...match.warranty } : null } : {}),
  })
  store.products = [product]
  // The product's default warranty wins. Without one (D10), the receipt page fills the warranty
  // this model was last sold with.
  store.warrantyAutoFillIds = product.warranty ? [] : [product.id]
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
