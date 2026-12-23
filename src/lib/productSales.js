import { parseMoneyToCents } from './money'
import { entryIssuedOn, normalizeWarranty } from './warranty'
import { findDuplicate, findSimilar, productMatchKey, tidyText } from './products'
import { orderStatus } from './orders'
import { localIsoDate, parseIsoDate } from './receiptNumber'

// Product sales (plan: product list and tap-to-add receipt screen, P4).
// - A product's sales are the receipt lines linked to it (`productId`). A line is linked when it's
//   tapped from the list, and a typed line when its name is a product's (capitals and spaces
//   aside): as the receipt is saved, and when a product gets that name or imports it.
// - A cancelled order's lines aren't sales.
// - API mode: the server counts them (receipts in the Trash left out) and sends them with each
//   product. Browser-only mode: counted here from the receipts kept in this browser (the last 50).
// - Sales: { sold, soldRecent, lastSoldOn, lastSoldAt }: how many sold in all and in the last
//   RECENT_DAYS days (best sellers first), the latest receipt date ('2026-12-22', or null), and
//   when that receipt was saved (an ISO time: the "Recent" order, latest sale first).
//
// "Import from past receipts" lists the names typed on receipts that aren't linked to a product:
// past sales per spelling ({ name, quantity, lines, lastSoldOn, priceCents, warranty }) grouped here
// into one candidate per product name (importCandidates).

export const RECENT_DAYS = 90
// The "Recent" chip: the products sold most recently.
export const RECENT_LIMIT = 12
// Ticked at first in the import: sold at least this many.
export const IMPORT_TICK_MIN_SOLD = 2

export const NO_SALES = Object.freeze({ sold: 0, soldRecent: 0, lastSoldOn: null, lastSoldAt: null })

const round = (value) => Math.round(value * 1000) / 1000

function quantityOf(line) {
  const value = Number(String(line?.quantity ?? '').replace(/,/g, ''))
  return Number.isFinite(value) && value > 0 ? value : 0
}

// The day `days` days before `today` ('2026-12-22', 89 → '2026-09-24').
function daysBefore(today, days) {
  const date = parseIsoDate(today)
  date.setDate(date.getDate() - days)
  return localIsoDate(date)
}

export function salesOf(sales, id) {
  return sales?.get(id) ?? NO_SALES
}

// API mode: the sales the server sent with each product. Map(id → sales).
export function salesFromProducts(products) {
  return new Map(
    (products ?? []).map((product) => [
      product.id,
      { sold: product.sold ?? 0, soldRecent: product.soldRecent ?? 0, lastSoldOn: product.lastSoldOn ?? null, lastSoldAt: product.lastSoldAt ?? null },
    ]),
  )
}

// Browser-only mode: the sales on the receipts kept in this browser. Map(id → sales).
export function salesFromHistory(entries, today = localIsoDate()) {
  const since = daysBefore(today, RECENT_DAYS - 1)
  const sales = new Map()
  for (const entry of entries ?? []) {
    if (orderStatus(entry) === 'cancelled') continue
    const day = entryIssuedOn(entry)
    const savedAt = typeof entry?.createdAt === 'string' && entry.createdAt ? entry.createdAt : null
    for (const line of entry?.products ?? []) {
      if (!line?.productId) continue
      const current = sales.get(line.productId) ?? { sold: 0, soldRecent: 0, lastSoldOn: null, lastSoldAt: null }
      const quantity = quantityOf(line)
      current.sold = round(current.sold + quantity)
      if (day && day >= since) current.soldRecent = round(current.soldRecent + quantity)
      if (day && (!current.lastSoldOn || day > current.lastSoldOn)) current.lastSoldOn = day
      if (savedAt && (!current.lastSoldAt || savedAt > current.lastSoldAt)) current.lastSoldAt = savedAt
      sales.set(line.productId, current)
    }
  }
  return sales
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

// Best sellers first: the most sold lately, then in all, then A to Z.
export function bestSellersFirst(products, sales) {
  return [...(products ?? [])].sort((a, b) => {
    const left = salesOf(sales, a.id)
    const right = salesOf(sales, b.id)
    return right.soldRecent - left.soldRecent || right.sold - left.sold || byName(a, b)
  })
}

// When a product last sold, to put the latest sale first: the time its receipt was saved, else
// the receipt date.
const soldWhen = (sales) => (sales.lastSoldAt ? Date.parse(sales.lastSoldAt) : NaN) || (sales.lastSoldOn ? Date.parse(`${sales.lastSoldOn}T00:00:00`) : 0)

// The products sold most recently, the latest sale first.
export function recentlySold(products, sales, limit = RECENT_LIMIT) {
  return (products ?? [])
    .filter((product) => salesOf(sales, product.id).lastSoldOn)
    .sort((a, b) => {
      const left = salesOf(sales, a.id)
      const right = salesOf(sales, b.id)
      return soldWhen(right) - soldWhen(left) || right.soldRecent - left.soldRecent || byName(a, b)
    })
    .slice(0, limit)
}

// The products page's sorts that need sales: 'mostSold' and 'lastSale' (never sold: last).
export function sortBySales(products, sort, sales) {
  if (sort === 'lastSale') {
    return [...(products ?? [])].sort((a, b) => {
      const left = salesOf(sales, a.id)
      const right = salesOf(sales, b.id)
      return (right.lastSoldOn ?? '').localeCompare(left.lastSoldOn ?? '') || soldWhen(right) - soldWhen(left) || right.sold - left.sold || byName(a, b)
    })
  }
  return [...(products ?? [])].sort((a, b) => salesOf(sales, b.id).sold - salesOf(sales, a.id).sold || byName(a, b))
}

// ── Linking typed lines ─────────────────────────────────────────────────────

// A receipt's lines with each typed line named like a product linked to it (a copy; lines already
// linked keep their product). The line keeps its own name, price and warranty.
export function linkLinesToProducts(lines, products) {
  const ids = new Map((products ?? []).map((product) => [productMatchKey(product.name), product.id]))
  return (lines ?? []).map((line) => {
    if (!line || line.productId) return line
    const id = ids.get(productMatchKey(line.name))
    return id ? { ...line, productId: id } : line
  })
}

// ── Import from past receipts ───────────────────────────────────────────────

// Browser-only mode: the past sales of each name not linked to a product, on the receipts kept in
// this browser (newest first), as the server's GET /products/past-sales gives them.
export function pastSalesFromHistory(entries) {
  const rows = new Map()
  for (const entry of entries ?? []) {
    if (orderStatus(entry) === 'cancelled') continue
    const day = entryIssuedOn(entry) || null
    for (const line of entry?.products ?? []) {
      const name = tidyText(line?.name)
      if (!name || line.productId) continue
      const row = rows.get(name) ?? { name, quantity: 0, lines: 0, lastSoldOn: null, priceCents: 0, warranty: null }
      row.quantity = round(row.quantity + quantityOf(line))
      row.lines += 1
      // The newest receipt comes first: a later line only wins with a later receipt date.
      if (row.lines === 1 || (day && (!row.lastSoldOn || day > row.lastSoldOn))) {
        row.priceCents = parseMoneyToCents(line.unitPrice) ?? 0
        row.warranty = normalizeWarranty(line.warranty)
      }
      if (day && (!row.lastSoldOn || day > row.lastSoldOn)) row.lastSoldOn = day
      rows.set(name, row)
    }
  }
  return [...rows.values()].sort((a, b) => b.quantity - a.quantity || byName(a, b))
}

const later = (a, b) => (a.lastSoldOn ?? '') > (b.lastSoldOn ?? '')

// One candidate per product name from the past sales of each spelling, most sold first:
//   { key, name, names, otherNames, priceCents, warranty, sold, lines, lastSoldOn, existing, lookalike }
// - name: the spelling used on the most lines (then the latest); names: every spelling.
// - priceCents, warranty: from the latest sale of any spelling.
// - existing: the product (hidden ones too) that already has this name: its sales are counted
//   there on import, and it isn't added again.
// - lookalike: what the name looks like without being it ("iPhone15 128" / "iPhone 15 128GB"):
//   { product } already in the list, or { key } of a candidate that sold more. Offered as
//   "Count its sales there".
export function importCandidates(rows, products) {
  const groups = new Map()
  for (const row of rows ?? []) {
    const key = productMatchKey(row.name)
    if (!key) continue
    const group = groups.get(key) ?? []
    group.push({ ...row, name: tidyText(row.name) })
    groups.set(key, group)
  }

  const candidates = [...groups.entries()].map(([key, spellings]) => {
    const main = spellings.reduce((best, row) => (row.lines > best.lines || (row.lines === best.lines && later(row, best)) ? row : best))
    const latest = spellings.reduce((best, row) => (later(row, best) ? row : best))
    const names = [...new Set(spellings.map((row) => row.name))]
    return {
      key,
      name: main.name,
      names,
      otherNames: names.filter((name) => name !== main.name),
      priceCents: latest.priceCents ?? 0,
      warranty: normalizeWarranty(latest.warranty),
      sold: round(spellings.reduce((sum, row) => sum + (row.quantity ?? 0), 0)),
      lines: spellings.reduce((sum, row) => sum + (row.lines ?? 0), 0),
      lastSoldOn: spellings.reduce((day, row) => (row.lastSoldOn && (!day || row.lastSoldOn > day) ? row.lastSoldOn : day), null),
      existing: findDuplicate(products, main.name),
      lookalike: null,
    }
  })
  candidates.sort((a, b) => b.sold - a.sold || byName(a, b))

  // A name looks like a product on sale, or like a candidate higher up (one that sold more).
  const onSale = (products ?? []).filter((product) => !product.hidden)
  const pool = [...onSale]
  for (const candidate of candidates) {
    if (candidate.existing) continue
    const match = findSimilar(pool, candidate.name)
    if (match) candidate.lookalike = match.candidateKey ? { key: match.candidateKey } : { product: match }
    pool.push({ id: `candidate:${candidate.key}`, candidateKey: candidate.key, name: candidate.name })
  }
  return candidates
}

// Ticked at first: sold a few times, not already a product, and not looking like another name.
export function tickedAtFirst(candidate) {
  return !candidate.existing && !candidate.lookalike && candidate.sold >= IMPORT_TICK_MIN_SOLD
}

// What to send for an import, from the candidates and what the person chose:
//   ticked: Set of candidate keys to add as products
//   categories: Map(key → category typed for it)
//   merged: Map(key → { product } or { key }): a name whose sales count toward another
// → { products: [{ name, priceCents, category, warranty, names }], links: [{ productId, names }] }
// A name merged into a candidate that isn't added is left alone; names already in the list always
// get their sales counted there.
export function importPlan(candidates, { ticked, categories = new Map(), merged = new Map() }) {
  const byKey = new Map(candidates.map((candidate) => [candidate.key, candidate]))
  const extraNames = new Map()
  const links = new Map()
  const linkTo = (productId, names) => links.set(productId, [...(links.get(productId) ?? []), ...names])

  for (const candidate of candidates) {
    if (candidate.existing) linkTo(candidate.existing.id, candidate.names)
  }
  // A name merged into one that's merged itself goes where that one goes.
  const finalTarget = (target) => {
    const seen = new Set()
    while (target?.key && merged.has(target.key) && !seen.has(target.key)) {
      seen.add(target.key)
      target = merged.get(target.key)
    }
    return target
  }
  for (const [key, chosen] of merged) {
    const candidate = byKey.get(key)
    const target = finalTarget(chosen)
    if (!candidate || candidate.existing || !target) continue
    if (target.product) linkTo(target.product.id, candidate.names)
    else if (byKey.has(target.key)) extraNames.set(target.key, [...(extraNames.get(target.key) ?? []), ...candidate.names])
  }

  const products = candidates
    .filter((candidate) => ticked.has(candidate.key) && !candidate.existing && !merged.has(candidate.key))
    .map((candidate) => ({
      name: candidate.name,
      priceCents: candidate.priceCents,
      category: tidyText(categories.get(candidate.key) ?? ''),
      warranty: candidate.warranty,
      names: [...candidate.otherNames, ...(extraNames.get(candidate.key) ?? [])],
    }))

  return {
    products,
    links: [...links.entries()].map(([productId, names]) => ({ productId, names: [...new Set(names)] })),
  }
}
