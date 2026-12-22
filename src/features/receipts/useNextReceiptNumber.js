import { onBeforeUnmount, onMounted } from 'vue'
import { bumpReceiptNumber } from '../../lib/receiptNumber'

const loadApi = () => import('../../api/endpoints').then((module) => module.receiptsApi)

const REFRESH_INTERVAL_MS = 15_000

// API mode: the receipt page shows the number the next receipt will get (plan §5.6). The
// server confirms the final number when the receipt is saved; it only differs if someone else
// saved a receipt in between.
export function useNextReceiptNumber(receipt) {
  let lastRefresh = 0

  async function refresh() {
    lastRefresh = Date.now()
    try {
      receipt.receiptNumber = await (await loadApi()).nextNumber()
    } catch {
      // Offline: keep showing the current number.
    }
  }

  // After a save: online, ask the server; offline, step past the number just used, so the next
  // offline receipt doesn't print the same one.
  function advance({ number, queued }) {
    if (queued) {
      receipt.receiptNumber = bumpReceiptNumber(number)
      return Promise.resolve()
    }
    return refresh()
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible' && Date.now() - lastRefresh > REFRESH_INTERVAL_MS) refresh()
  }

  onMounted(() => {
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
  })
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibilityChange))

  return { refresh, advance }
}
