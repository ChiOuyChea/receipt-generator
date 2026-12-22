import { useReceiptStore } from './receiptStore'
import { useSettingsStore } from './settingsStore'
import { useBusinessInfoStore } from './businessInfoStore'

const initializedPinias = new WeakSet()

// Starts localStorage autosave for every store, once per Pinia instance, at app start-up.
// This used to run inside ReceiptPage's setup, which meant shop-info edits made on any other
// screen would not be saved and re-mounting the page added duplicate subscriptions.
export function initStorePersistence(pinia) {
  if (initializedPinias.has(pinia)) return
  initializedPinias.add(pinia)

  useReceiptStore(pinia)._initPersistence()
  useSettingsStore(pinia)._initPersistence()
  useBusinessInfoStore(pinia)._initPersistence()
}
