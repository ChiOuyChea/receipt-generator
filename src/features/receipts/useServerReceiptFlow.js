import { nextTick, shallowRef } from 'vue'
import { errorMessage } from '../../api/errors'
import { parseIsoDate } from '../../lib/receiptNumber'

/**
 * API mode actions for the receipt page (plan §5.6):
 * - Create PDF saves the receipt first, so the PDF prints the number the server assigns.
 *   Offline it is kept on this device with the number shown, and syncs later.
 * - Past receipts can be downloaded as PDF or copied as an image again. They are rendered into a
 *   hidden element (`renderEntry`), using today's shop info and paper size.
 * - Delete (owner) offers Undo.
 */
export function useServerReceiptFlow({ receipt, settings, history, pdf, getPaperConfig, receiptElement, entryElement, shop, notify, t }) {
  const renderEntry = shallowRef(null)

  // → { entry, queued, pdfFailed }, or null when the server refused the receipt.
  async function saveAndExport() {
    const draft = {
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
    }

    let saved
    try {
      saved = await history.createReceipt(draft)
    } catch (error) {
      notify({ type: 'error', title: t('toast.saveFailedTitle'), description: errorMessage(error, t) })
      return null
    }

    receipt.receiptNumber = saved.entry.receiptNumber
    // The server dates the receipt (and works out warranty end dates) by the shop's day. Print that
    // day, so the PDF matches what is saved even if this device's date is off.
    if (saved.entry.issuedOn && saved.entry.issuedOn !== receipt.issuedOn) {
      receipt.refreshReceiptDate(parseIsoDate(saved.entry.issuedOn))
    }
    await nextTick()

    let pdfFailed = false
    try {
      await pdf.generatePdf(receiptElement.value, saved.entry.receiptNumber, settings.selectedTemplate, getPaperConfig())
    } catch {
      pdfFailed = true
    }

    return { ...saved, pdfFailed }
  }

  async function withEntryRendered(entry, action) {
    renderEntry.value = entry
    await nextTick()
    try {
      return await action(entryElement.value)
    } finally {
      renderEntry.value = null
    }
  }

  async function downloadEntryPdf(entry) {
    try {
      await withEntryRendered(entry, (element) =>
        pdf.generatePdf(element, entry.receiptNumber, entry.templateType, getPaperConfig()),
      )
      notify({ type: 'success', title: t('history.pdfDownloadedTitle'), description: entry.receiptNumber })
    } catch (error) {
      notify({
        type: 'error',
        title: t('toast.failedTitle'),
        description: error instanceof Error ? error.message : t('toast.failedDescription'),
      })
    }
  }

  // Resolves to copyAsImage's result ('copied' | 'shared' | 'downloaded' | 'cancelled'); rejects
  // if the image couldn't be made.
  function copyEntryImage(entry) {
    return withEntryRendered(entry, (element) =>
      pdf.copyAsImage(element, entry.templateType, getPaperConfig(), { filename: entry.receiptNumber }),
    )
  }

  async function deleteEntry(id) {
    const entry = history.getEntry(id)

    let outcome
    try {
      outcome = await history.removeEntry(id)
    } catch (error) {
      notify({ type: 'error', title: t('history.deleteFailed'), description: errorMessage(error, t) })
      return
    }

    if (outcome.pending) {
      notify({ type: 'success', title: t('history.discardedTitle') })
      return
    }

    notify(
      {
        type: 'success',
        title: t('history.deletedTitle', { number: entry?.receiptNumber ?? '' }),
        action: {
          label: t('ui.undo'),
          onClick: () =>
            history.restoreEntry(id).catch((error) =>
              notify({ type: 'error', title: t('history.restoreFailed'), description: errorMessage(error, t) }),
            ),
        },
      },
      { duration: 6000 },
    )
  }

  return { renderEntry, saveAndExport, downloadEntryPdf, copyEntryImage, deleteEntry }
}
