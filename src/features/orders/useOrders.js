import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { API_ENABLED } from '../../config'
import { errorMessage } from '../../api/errors'
import { fromApiReceipt } from '../../api/adapters/receiptMapping'
import { useReceiptHistory } from '../../composables/useReceiptHistory'
import { showToast } from '../../composables/useToast'
import { listLocalOrders } from '../../lib/orders'

// Orders for Order Histories and an order's page (plan-order-histories.md §3.3, §3.4), from the
// server with the API on, else from this browser. Every change says how it went in a toast.

const loadApi = () => import('../../api/endpoints').then((module) => module.receiptsApi)

// Counts changes to saved orders: the list on screen reads itself again. Shared, because Undo can
// be pressed after leaving the page it was offered on.
const version = shallowRef(0)

// Orders changed some other way (the import of this browser's receipts).
export function ordersChanged() {
  version.value += 1
}

export function useOrders() {
  const { t } = useI18n()
  const history = useReceiptHistory()

  // Orders waiting on this device (API mode), newest first.
  const pending = computed(() => (API_ENABLED ? [...history.pendingOrders.value].reverse() : []))

  // query: { search, status, service, from, to, page, perPage }
  // → { items, page, lastPage, total, from, to, orders, totalCents, counts }
  async function list(query) {
    if (!API_ENABLED) return listLocalOrders(history.history.value, query)
    const result = await (await loadApi()).orders(query)
    return { ...result, items: result.items.map(fromApiReceipt) }
  }

  // The order, or null when there is none.
  async function get(id) {
    const waiting = pending.value.find((entry) => entry.id === id)
    if (waiting) return waiting
    if (!API_ENABLED) return history.getEntry(id) ?? null
    try {
      return fromApiReceipt(await (await loadApi()).get(id))
    } catch (error) {
      if (error.response?.status === 404) return null
      throw error
    }
  }

  const failure = (error) => (API_ENABLED ? errorMessage(error, t) : t('toast.saveFailedStorage'))

  // → the order as it is now, or null when it couldn't be changed.
  async function setStatus(order, status, { undo = false } = {}) {
    const before = order.status
    try {
      const changed = await history.setStatus(order.id, status)
      version.value += 1
      showToast(
        {
          type: 'success',
          title: t(`orders.toast.${status}`),
          description: order.receiptNumber,
          ...(undo ? { action: { label: t('ui.undo'), onClick: () => setStatus(changed, before) } } : {}),
        },
        { duration: undo ? 6000 : 4000 },
      )
      return changed
    } catch (error) {
      showToast({ type: 'error', title: t('orders.statusFailed'), description: failure(error) })
      return null
    }
  }

  async function restore(order) {
    try {
      await history.restoreEntry(API_ENABLED ? order.id : order)
      version.value += 1
    } catch (error) {
      showToast({ type: 'error', title: t('history.restoreFailed'), description: failure(error) })
    }
  }

  // Deletes an order (Undo brings it back), or drops one that never reached the server.
  // → whether it's gone.
  async function remove(order) {
    let outcome
    try {
      outcome = await history.deleteEntry(order.id)
    } catch (error) {
      showToast({ type: 'error', title: t('history.deleteFailed'), description: failure(error) })
      return false
    }
    version.value += 1
    if (outcome?.pending) showToast({ type: 'success', title: t('history.discardedTitle') })
    else {
      showToast(
        { type: 'success', title: t('history.deletedTitle', { number: order.receiptNumber }), action: { label: t('ui.undo'), onClick: () => restore(order) } },
        { duration: 6000 },
      )
    }
    return true
  }

  // Sends what's waiting on this device, those the server refused before included.
  async function sync() {
    await history.syncOutbox({ includeFailed: true })
    const left = pending.value.length
    if (left) showToast({ type: 'error', title: t('orders.sync.left', { count: left }, left), description: pending.value.some((entry) => entry.syncError) ? '' : t('errors.network') })
    else showToast({ type: 'success', title: t('orders.sync.done') })
  }

  return { version, pending, list, get, setStatus, remove, sync }
}
