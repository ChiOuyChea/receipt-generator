import { onScopeDispose, shallowRef, toValue, watch } from 'vue'
import { normalizeWarranty, productNameKey, warrantyKey } from '../../lib/warranty'

// Auto-fill a product's warranty from its name (plan-warranty.md §3.1, W4). When a product's name
// matches one sold before (trimmed, case ignored) and that sale had a warranty, the product takes
// it, and the row says so. If the name then stops matching while the warranty is still the
// auto-filled one, it's taken off again. A choice the user makes in the warranty controls (ticking,
// unticking, a length, Apply to all, Undo) is never overridden, and a product that already has a
// warranty when it appears (a restored draft, Duplicate) counts as chosen.
//
// Typing waits for a pause (`delay`), so the controls don't open and close under the cursor while
// a longer name is typed. Picking a suggestion (`pick`) or leaving the field after typing
// (`settle`) fills at once, `flush` settles every row before a receipt is checked or shown, and
// `finish` also ends the hand-over wait once the receipt is being made.
//
// A product made from an agreement at hand-over (D10) arrives with its name already set: its id is
// in `receipt.warrantyAutoFillIds` until a past sale is found for it.
//
// Nothing here is stored with the product or sent anywhere.
//
//   receipt:         the receipt store
//   lastWarranties:  ref/getter → Map(name key → warranty | null), the latest sale of each name

// The warranty exactly as it stands ('' for none), to tell auto-fill's own changes from the user's.
const signature = (warranty) => (warranty ? `${warranty.value ?? ''}|${warranty.unit ?? ''}` : '')

export function useWarrantyAutoFill({ receipt, lastWarranties, delay = 500 }) {
  // id → { name, sig, manual, autoKey, expected }
  const rows = new Map()
  const timers = new Map()
  // The products whose warranty is the auto-filled one (for the row's hint).
  const filledIds = shallowRef(new Set())

  const findProduct = (id) => receipt.products.find((product) => product.id === id)
  const lookup = (name) => normalizeWarranty(toValue(lastWarranties)?.get(productNameKey(name)))

  function cancelTimer(id) {
    clearTimeout(timers.get(id))
    timers.delete(id)
  }

  function refreshFilled() {
    const ids = new Set()
    for (const product of receipt.products) {
      const row = rows.get(product.id)
      if (row?.autoKey && row.autoKey === warrantyKey(product.warranty)) ids.add(product.id)
    }
    const current = filledIds.value
    if (ids.size !== current.size || [...ids].some((id) => !current.has(id))) filledIds.value = ids
  }

  function write(product, row, warranty) {
    row.expected = signature(warranty)
    receipt.updateProduct({ ...product, warranty })
  }

  // Matches one product against past sales now. Resolves to true when it has a past warranty.
  function evaluate(id) {
    cancelTimer(id)
    const product = findProduct(id)
    const row = rows.get(id)
    if (!product || !row || row.manual) return false

    const currentKey = warrantyKey(product.warranty)
    const last = lookup(product.name)
    if (last) {
      // Something other than auto-fill put a warranty here: leave it.
      if (product.warranty && currentKey !== row.autoKey) return false
      const key = warrantyKey(last)
      row.autoKey = key
      if (currentKey !== key) write(product, row, last)
      refreshFilled()
      return true
    }

    // No past warranty for this name: take off the one auto-fill gave the old name.
    if (row.autoKey && currentKey === row.autoKey) write(product, row, null)
    row.autoKey = null
    refreshFilled()
    return false
  }

  function schedule(id) {
    cancelTimer(id)
    timers.set(id, setTimeout(() => evaluate(id), delay))
  }

  // Hand-over products waiting for a past sale: filled once one is known.
  function processPending() {
    const ids = receipt.warrantyAutoFillIds ?? []
    if (!ids.length) return
    const left = ids.filter((id) => rows.has(id) && !rows.get(id).manual && !evaluate(id))
    if (left.length !== ids.length) receipt.warrantyAutoFillIds = left
  }

  function dropPending(id) {
    const ids = receipt.warrantyAutoFillIds ?? []
    if (ids.includes(id)) receipt.warrantyAutoFillIds = ids.filter((pendingId) => pendingId !== id)
  }

  watch(
    () => receipt.products.map((product) => [product.id, productNameKey(product.name), signature(product.warranty)]),
    (products) => {
      const seen = new Set()
      for (const [id, name, sig] of products) {
        seen.add(id)
        const row = rows.get(id)
        if (!row) {
          rows.set(id, { name, sig, manual: sig !== '', autoKey: null, expected: null })
          continue
        }
        if (sig !== row.sig) {
          // A change auto-fill didn't make is the user's choice.
          if (row.expected === null || sig !== row.expected) {
            row.manual = true
            row.autoKey = null
            cancelTimer(id)
            dropPending(id)
          }
          row.expected = null
          row.sig = sig
        }
        if (name !== row.name) {
          row.name = name
          dropPending(id)
          if (!row.manual) schedule(id)
        }
      }
      for (const id of [...rows.keys()]) {
        if (!seen.has(id)) {
          rows.delete(id)
          cancelTimer(id)
        }
      }
      processPending()
      refreshFilled()
    },
    { immediate: true },
  )

  // Past sales arrive (API mode): a hand-over product may have one now. Rows already typed are
  // left alone, so a receipt just made never changes the draft afterwards.
  watch(() => toValue(lastWarranties), processPending)

  // A suggestion was picked: the name is final, fill now.
  function pick(id) {
    evaluate(id)
  }

  // The name field was left: fill now if its name changed and is waiting on the pause.
  function settle(id) {
    if (timers.has(id)) evaluate(id)
  }

  // Fill every product still waiting on a pause in typing.
  function flush() {
    for (const id of [...timers.keys()]) evaluate(id)
  }

  // The receipt is being made from what's on screen: fill what's waiting on a pause, and stop
  // waiting for past sales for hand-over products. Otherwise a reply landing while it's saved could
  // fill one in after the request was sent, and the PDF would print a warranty the server never got.
  function finish() {
    flush()
    if (receipt.warrantyAutoFillIds?.length) receipt.warrantyAutoFillIds = []
  }

  onScopeDispose(() => {
    for (const id of [...timers.keys()]) cancelTimer(id)
  })

  return { filledIds, pick, settle, flush, finish }
}
