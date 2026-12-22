import { beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { useServerReceiptFlow } from '../../../src/features/receipts/useServerReceiptFlow'

const t = (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key)

function setup() {
  const receipt = {
    products: [{ id: 'p', name: 'Case', quantity: '1', unitPrice: '5' }],
    customerInfo: { phoneNumber: '012' },
    totals: { finalTotal: 7 },
    receiptNumber: 'ChiOuy-20261208',
    receiptDate: 'Dec 08, 2026',
    receiptDateElderly: '08-12-2026',
  }
  const history = {
    createReceipt: vi.fn(),
    removeEntry: vi.fn(),
    restoreEntry: vi.fn(),
    getEntry: vi.fn(() => ({ receiptNumber: 'ChiOuy-20261208-2' })),
  }
  const pdf = { generatePdf: vi.fn(async () => {}), copyAsImage: vi.fn(async () => 'copied') }
  const notify = vi.fn()
  const receiptElement = shallowRef({ id: 'current' })
  const entryElement = shallowRef({ id: 'entry' })
  const flow = useServerReceiptFlow({
    receipt,
    settings: { selectedTemplate: 'standard' },
    history,
    pdf,
    getPaperConfig: () => ({ widthMm: 210 }),
    receiptElement,
    entryElement,
    notify,
    t,
  })
  return { flow, receipt, history, pdf, notify, receiptElement, entryElement }
}

let ctx
beforeEach(() => {
  ctx = setup()
})

describe('saving receipts with the API on', () => {
  it('saves first, then makes the PDF with the number the server assigned', async () => {
    const order = []
    ctx.history.createReceipt.mockImplementation(async () => {
      order.push('save')
      return { entry: { receiptNumber: 'ChiOuy-20261208-2' }, queued: false }
    })
    ctx.pdf.generatePdf.mockImplementation(async () => order.push('pdf'))

    const result = await ctx.flow.saveAndExport()

    expect(order).toEqual(['save', 'pdf'])
    expect(ctx.receipt.receiptNumber).toBe('ChiOuy-20261208-2')
    expect(ctx.pdf.generatePdf).toHaveBeenCalledWith({ id: 'current' }, 'ChiOuy-20261208-2', 'standard', { widthMm: 210 })
    expect(result).toEqual({ entry: { receiptNumber: 'ChiOuy-20261208-2' }, queued: false, pdfFailed: false })
    expect(ctx.history.createReceipt.mock.calls[0][0]).toMatchObject({ templateType: 'standard', receiptNumber: 'ChiOuy-20261208' })
  })

  it('prints the day the server dated the receipt, so its warranty end dates match', async () => {
    ctx.receipt.issuedOn = '2026-12-08'
    ctx.receipt.refreshReceiptDate = vi.fn()
    let refreshedBeforePdf = false
    ctx.pdf.generatePdf.mockImplementation(async () => {
      refreshedBeforePdf = ctx.receipt.refreshReceiptDate.mock.calls.length === 1
    })
    ctx.history.createReceipt.mockResolvedValue({ entry: { receiptNumber: 'ChiOuy-20261209', issuedOn: '2026-12-09' }, queued: false })

    await ctx.flow.saveAndExport()

    expect(ctx.history.createReceipt.mock.calls[0][0]).toMatchObject({ issuedOn: '2026-12-08' })
    const [date] = ctx.receipt.refreshReceiptDate.mock.calls[0]
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 11, 9])
    expect(refreshedBeforePdf).toBe(true)
  })

  it('sends the shop conditions as printed, for the receipt to keep', async () => {
    const shop = { warrantyTerms: 'Keep this receipt.' }
    const flow = useServerReceiptFlow({
      receipt: ctx.receipt,
      settings: { selectedTemplate: 'standard' },
      history: ctx.history,
      pdf: ctx.pdf,
      getPaperConfig: () => ({}),
      receiptElement: ctx.receiptElement,
      entryElement: ctx.entryElement,
      shop,
      notify: ctx.notify,
      t,
    })
    ctx.history.createReceipt.mockResolvedValue({ entry: { receiptNumber: 'N' }, queued: false })

    await flow.saveAndExport()

    expect(ctx.history.createReceipt.mock.calls[0][0]).toMatchObject({ warrantyTerms: 'Keep this receipt.' })
  })

  it('keeps the date when the server agrees', async () => {
    ctx.receipt.issuedOn = '2026-12-08'
    ctx.receipt.refreshReceiptDate = vi.fn()
    ctx.history.createReceipt.mockResolvedValue({ entry: { receiptNumber: 'N', issuedOn: '2026-12-08' }, queued: false })

    await ctx.flow.saveAndExport()

    expect(ctx.receipt.refreshReceiptDate).not.toHaveBeenCalled()
  })

  it('makes no PDF when the server refuses the receipt', async () => {
    ctx.history.createReceipt.mockRejectedValue({ response: { status: 422, data: { message: 'The phone number field is required.' } } })

    expect(await ctx.flow.saveAndExport()).toBeNull()
    expect(ctx.pdf.generatePdf).not.toHaveBeenCalled()
    expect(ctx.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', description: 'The phone number field is required.' }))
  })

  it('reports a PDF failure after a successful save', async () => {
    ctx.history.createReceipt.mockResolvedValue({ entry: { receiptNumber: 'N' }, queued: false })
    ctx.pdf.generatePdf.mockRejectedValue(new Error('canvas'))
    expect(await ctx.flow.saveAndExport()).toMatchObject({ pdfFailed: true })
  })

  it('downloads a past receipt by rendering it into the hidden element', async () => {
    const entry = { receiptNumber: 'OLD-1', templateType: 'elderly' }
    let renderedDuringCapture
    ctx.pdf.generatePdf.mockImplementation(async () => {
      renderedDuringCapture = ctx.flow.renderEntry.value
    })

    await ctx.flow.downloadEntryPdf(entry)

    expect(renderedDuringCapture).toBe(entry)
    expect(ctx.pdf.generatePdf).toHaveBeenCalledWith({ id: 'entry' }, 'OLD-1', 'elderly', { widthMm: 210 })
    expect(ctx.flow.renderEntry.value).toBeNull()
  })

  it('copies a past receipt as an image', async () => {
    expect(await ctx.flow.copyEntryImage({ receiptNumber: 'OLD-1', templateType: 'standard' })).toBe('copied')
    expect(ctx.pdf.copyAsImage).toHaveBeenCalledWith({ id: 'entry' }, 'standard', { widthMm: 210 }, { filename: 'OLD-1' })
  })

  it('offers Undo after deleting, which restores the receipt', async () => {
    ctx.history.removeEntry.mockResolvedValue({ pending: false })
    ctx.history.restoreEntry.mockResolvedValue({})

    await ctx.flow.deleteEntry('r1')

    const [toast, options] = ctx.notify.mock.calls[0]
    expect(toast.title).toBe('history.deletedTitle:{"number":"ChiOuy-20261208-2"}')
    expect(options).toEqual({ duration: 6000 })
    toast.action.onClick()
    expect(ctx.history.restoreEntry).toHaveBeenCalledWith('r1')
  })

  it('does not offer Undo for a receipt that never reached the server', async () => {
    ctx.history.removeEntry.mockResolvedValue({ pending: true })
    await ctx.flow.deleteEntry('q1')
    expect(ctx.notify.mock.calls[0][0]).toEqual({ type: 'success', title: 'history.discardedTitle' })
  })
})
