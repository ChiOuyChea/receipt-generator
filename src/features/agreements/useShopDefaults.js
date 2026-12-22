import { computed, shallowRef } from 'vue'

// Shop defaults that aren't part of the shop-info store (default delivery days, number
// prefixes). Loaded once from GET /shop and shared.

const shop = shallowRef(null)
let request = null

function load({ force = false } = {}) {
  if (force) request = null
  request ??= import('../../api/endpoints')
    .then(({ shopApi }) => shopApi.get())
    .then((data) => {
      shop.value = data
      return data
    })
    .catch((error) => {
      request = null
      throw error
    })
  return request.catch(() => null)
}

function apply(data) {
  shop.value = data
  request = Promise.resolve(data)
}

export function useShopDefaults() {
  return {
    shop,
    deliveryDays: computed(() => shop.value?.default_delivery_days ?? 7),
    // Riel per dollar for riel payments (Phase 6).
    khrRate: computed(() => shop.value?.khr_rate ?? 4100),
    // The payment schedule new agreements start with (Phase 7): { every, unit }, both null for none.
    paymentSchedule: computed(() => ({ every: shop.value?.default_payment_every ?? null, unit: shop.value?.default_payment_unit ?? null })),
    load,
    apply,
  }
}
