import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia } from 'pinia'
import { initStorePersistence } from '../../../src/stores/persistence'
import { useBusinessInfoStore } from '../../../src/stores/businessInfoStore'
import { useSettingsStore } from '../../../src/stores/settingsStore'
import { useReceiptStore } from '../../../src/stores/receiptStore'

const BUSINESS_INFO_KEY = 'receipt-pdf-creation-business-info'

describe('initStorePersistence', () => {
  it('saves shop info without the receipt page being mounted', async () => {
    const pinia = createPinia()
    initStorePersistence(pinia)

    useBusinessInfoStore(pinia).updateInfo({ shopName: 'Chi Shop', shopPhone: '012 345 678' })
    await nextTick()

    expect(JSON.parse(localStorage.getItem(BUSINESS_INFO_KEY))).toEqual({
      shopName: 'Chi Shop',
      shopAddress: '',
      shopPhone: '012 345 678',
      logoDataUrl: null,
      warrantyTerms: '',
    })
  })

  it('loads shop info saved by the current app', () => {
    localStorage.setItem(BUSINESS_INFO_KEY, JSON.stringify({ shopName: 'Saved', shopAddress: 'PP', shopPhone: '1' }))
    const store = useBusinessInfoStore(createPinia())
    expect(store.shopName).toBe('Saved')
    expect(store.shopAddress).toBe('PP')
    expect(store.logoDataUrl).toBeNull()
  })

  it('saves the receipt draft and settings under their existing keys', async () => {
    const pinia = createPinia()
    initStorePersistence(pinia)

    useReceiptStore(pinia).customerInfo.customerName = 'Sokha'
    useSettingsStore(pinia).selectedTemplate = 'elderly'
    await nextTick()

    expect(JSON.parse(localStorage.getItem('receipt-pdf-creation-draft')).customerInfo.customerName).toBe('Sokha')
    expect(JSON.parse(localStorage.getItem('receipt-pdf-creation-settings')).selectedTemplate).toBe('elderly')
  })

  it('subscribes only once even if called again', async () => {
    const pinia = createPinia()
    initStorePersistence(pinia)
    initStorePersistence(pinia)

    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    useBusinessInfoStore(pinia).updateInfo({ shopName: 'Once' })
    await nextTick()

    expect(setItem.mock.calls.filter(([key]) => key === BUSINESS_INFO_KEY)).toHaveLength(1)
  })
})
