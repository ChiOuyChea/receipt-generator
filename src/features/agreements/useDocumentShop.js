import { computed } from 'vue'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'

// Shop details for the document header, from the shared shop info.
export function useDocumentShop() {
  const businessInfo = useBusinessInfoStore()
  return computed(() => ({
    name: businessInfo.shopName,
    address: businessInfo.shopAddress,
    phone: businessInfo.shopPhone,
    logoUrl: businessInfo.effectiveLogoUrl,
  }))
}
