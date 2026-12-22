import { nextTick, onBeforeUnmount, toValue, watch } from 'vue'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',')

export function getFocusableElements(container) {
  if (!container) return []
  return [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter((el) => !el.closest('[inert], [hidden]'))
}

// Keeps keyboard focus inside `container` while `active` is true, and returns focus to the
// element that opened it afterwards. Bind the returned `onKeydown` to the container.
// `initialFocus` may return the element to focus first; otherwise the first focusable element
// (or the container itself) gets focus.
export function useFocusTrap(container, active, { initialFocus } = {}) {
  let returnFocusTo = null

  function restoreFocus() {
    if (returnFocusTo && typeof returnFocusTo.focus === 'function' && document.contains(returnFocusTo)) {
      returnFocusTo.focus()
    }
    returnFocusTo = null
  }

  function onKeydown(event) {
    if (event.key !== 'Tab') return

    const root = toValue(container)
    if (!root) return

    const focusable = getFocusableElements(root)
    if (focusable.length === 0) {
      event.preventDefault()
      root.focus()
      return
    }

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const current = document.activeElement
    const outside = !root.contains(current)

    if (event.shiftKey && (current === first || current === root || outside)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (current === last || outside)) {
      event.preventDefault()
      first.focus()
    }
  }

  watch(
    () => toValue(active),
    async (isActive) => {
      if (!isActive) {
        restoreFocus()
        return
      }

      returnFocusTo = document.activeElement
      await nextTick()

      const root = toValue(container)
      if (!root) return

      const target = initialFocus?.() ?? getFocusableElements(root)[0] ?? root
      target.focus()
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    if (toValue(active)) restoreFocus()
  })

  return { onKeydown }
}
