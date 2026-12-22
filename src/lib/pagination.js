// Page buttons for a pager: the first and last page, the current one with its neighbours, and
// gaps ('gap') where pages are skipped. At most 7 slots, so the pager keeps its width as pages
// change. A gap never stands for a single page: that page is shown instead.
//   pageItems(1, 10) → [1, 2, 3, 4, 5, 'gap', 10]
//   pageItems(6, 10) → [1, 'gap', 5, 6, 7, 'gap', 10]
export function pageItems(page, lastPage) {
  const last = Math.max(1, Math.floor(lastPage) || 1)
  const current = Math.min(Math.max(1, Math.floor(page) || 1), last)
  if (last <= 7) return Array.from({ length: last }, (_, index) => index + 1)

  const shown = new Set([1, last, current - 1, current, current + 1])
  // Near either end, fill that side so the count of slots stays the same.
  if (current <= 4) [2, 3, 4, 5].forEach((value) => shown.add(value))
  if (current >= last - 3) [last - 4, last - 3, last - 2, last - 1].forEach((value) => shown.add(value))

  const pages = [...shown].filter((value) => value >= 1 && value <= last).sort((a, b) => a - b)
  const items = []
  pages.forEach((value, index) => {
    const previous = pages[index - 1]
    if (previous !== undefined && value - previous === 2) items.push(previous + 1)
    else if (previous !== undefined && value - previous > 2) items.push('gap')
    items.push(value)
  })
  return items
}
