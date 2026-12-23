import { errorMessage } from '../../api/errors'

/**
 * Create on the receipt page in API mode (plan §5.6): the server assigns the order's number.
 * Offline it is kept on this device with the number shown, and syncs later. Its image and PDF are
 * made from the saved order afterwards (features/orders/ReceiptExporter.vue).
 */
export function useServerReceiptFlow({ receipt, settings, history, shop, notify, t }) {
  // → { entry, queued }, or null when the server refused the receipt.
  async function saveOrder() {
    try {
      return await history.createReceipt({
        products: receipt.products,
        customerInfo: receipt.customerInfo,
        totals: receipt.totals,
        templateType: settings.selectedTemplate,
        receiptNumber: receipt.receiptNumber,
        receiptDate: receipt.receiptDate,
        receiptDateElderly: receipt.receiptDateElderly,
        issuedOn: receipt.issuedOn,
        // The shop's conditions as printed now: the receipt keeps this copy (plan-warranty.md D6).
        warrantyTerms: shop?.warrantyTerms ?? '',
      })
    } catch (error) {
      notify({ type: 'error', title: t('toast.saveFailedTitle'), description: errorMessage(error, t) })
      return null
    }
  }

  return { saveOrder }
}
