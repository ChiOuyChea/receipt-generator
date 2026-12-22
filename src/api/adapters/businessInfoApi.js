// The HTTP client is loaded on first use, so browser-only builds never download it.
const shop = () => import('../endpoints').then((module) => module.shopApi)

// Shop info from the API, mapped to the store's existing camelCase shape so the receipt page
// and the shop dialog don't change. `logoDataUrl` holds a same-origin URL in this mode.
//
// The local cache uses its own versioned key: the old `receipt-pdf-creation-business-info`
// key is left untouched for the one-time import from this browser (plan §6).
export const SHOP_CACHE_KEY = 'receipt-pdf-creation-shop-cache-v1'

export function fromApi(shop) {
  return {
    shopName: shop.shop_name ?? '',
    shopAddress: shop.shop_address ?? '',
    shopPhone: shop.shop_phone ?? '',
    logoDataUrl: shop.logo_url ?? null,
    warrantyTerms: shop.warranty_terms ?? '',
  }
}

const FIELD_MAP = { shopName: 'shop_name', shopAddress: 'shop_address', shopPhone: 'shop_phone', warrantyTerms: 'warranty_terms' }

export function toApi(partial) {
  return Object.fromEntries(
    Object.entries(partial)
      .filter(([key]) => key in FIELD_MAP)
      .map(([key, value]) => [FIELD_MAP[key], value]),
  )
}

export const businessInfoApi = {
  load() {
    try {
      const raw = localStorage.getItem(SHOP_CACHE_KEY)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  },

  save(info) {
    try {
      localStorage.setItem(SHOP_CACHE_KEY, JSON.stringify(info))
    } catch {
      // The cache is only for instant first paint; the server is the source of truth.
    }
  },

  fetch: async () => fromApi(await (await shop()).get()),
  update: async (partial) => fromApi(await (await shop()).update(toApi(partial))),
  uploadLogo: async (file) => fromApi(await (await shop()).uploadLogo(file)),
  deleteLogo: async () => fromApi(await (await shop()).deleteLogo()),
}
