// What the agreement's Model field suggests (Phase 7b, plan P5): models used in earlier agreements
// (from the server) and the shop's products, as one list.
//
// - A model whose name a product has (capitals and spaces aside) shows once, as that product: its
//   photo and spelling, with the agreement it was last used in. So the same phone keeps one name.
// - Typing: matching products first (best sellers first), then the other models used before.
// - The empty field: the models used most recently. A shop with no agreements yet sees its best
//   sellers instead.
//
// A row: { key, model, product (or null), agreement (the server's row, or null) }.
import { matchesProductSearch, productMatchKey } from '../../lib/products'
import { bestSellersFirst } from '../../lib/productSales'

export const PRODUCT_SUGGESTIONS = 5
export const EMPTY_FIELD_PRODUCTS = 6

const row = (product, agreement) => ({
  key: productMatchKey(product?.name ?? agreement.model),
  model: product?.name ?? agreement.model,
  product: product ?? null,
  agreement: agreement ?? null,
})

/**
 * @param {Array} products   products on sale
 * @param {Array} models     the server's rows: { model, total_price_cents, agreement_number, used_on, uses }
 * @param {string} search    what's typed ('' for the empty field)
 * @param {Map} sales        products' sales (lib/productSales.js), for best sellers first
 */
export function modelSuggestions(products, models, search, sales) {
  const byKey = new Map((products ?? []).map((product) => [productMatchKey(product.name), product]))
  const agreementRows = (models ?? []).map((agreement) => row(byKey.get(productMatchKey(agreement.model)), agreement))

  if (!search.trim()) {
    if (agreementRows.length) return agreementRows
    return bestSellersFirst(products ?? [], sales)
      .slice(0, EMPTY_FIELD_PRODUCTS)
      .map((product) => row(product, null))
  }

  const usedBefore = new Map(agreementRows.map((item) => [item.key, item]))
  const productRows = bestSellersFirst(
    (products ?? []).filter((product) => matchesProductSearch(product, search)),
    sales,
  )
    .slice(0, PRODUCT_SUGGESTIONS)
    .map((product) => usedBefore.get(productMatchKey(product.name)) ?? row(product, null))
  const shown = new Set(productRows.map((item) => item.key))
  return [...productRows, ...agreementRows.filter((item) => !shown.has(item.key))]
}
