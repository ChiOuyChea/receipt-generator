import { beforeEach, describe, expect, it, vi } from 'vitest'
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
  }
  const notify = vi.fn()
  const flow = useServerReceiptFlow({
    receipt,
    settings: { selectedTemplate: 'standard' },
    history,
    notify,
    t,
  })
  return { flow, receipt, history, notify }
}

let ctx
beforeEach(() => {
  ctx = setup()
})

describe('saving receipts with the API on', () => {
  it('saves the draft and returns the order with the number the server assigned', async () => {
    const entry = { receiptNumber: 'ChiOuy-20261208-2' }
    ctx.receipt.issuedOn = '2026-12-08'
    ctx.history.createReceipt.mockResolvedValue({ entry, queued: false })

    expect(await ctx.flow.saveOrder()).toEqual({ entry, queued: false })
    expect(ctx.history.createReceipt.mock.calls[0][0]).toMatchObject({ templateType: 'standard', receiptNumber: 'ChiOuy-20261208', issuedOn: '2026-12-08' })
  })

  it('sends the shop conditions as printed, for the receipt to keep', async () => {
    const shop = { warrantyTerms: 'Keep this receipt.' }
    const flow = useServerReceiptFlow({
      receipt: ctx.receipt,
      settings: { selectedTemplate: 'standard' },
      history: ctx.history,
      shop,
      notify: ctx.notify,
      t,
    })
    ctx.history.createReceipt.mockResolvedValue({ entry: { receiptNumber: 'N' }, queued: false })

    await flow.saveOrder()

    expect(ctx.history.createReceipt.mock.calls[0][0]).toMatchObject({ warrantyTerms: 'Keep this receipt.' })
  })

  it('says why when the server refuses the receipt', async () => {
    ctx.history.createReceipt.mockRejectedValue({ response: { status: 422, data: { message: 'The phone number field is required.' } } })

    expect(await ctx.flow.saveOrder()).toBeNull()
    expect(ctx.notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', description: 'The phone number field is required.' }))
  })
})
