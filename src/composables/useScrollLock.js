import { onBeforeUnmount, toValue, watch } from 'vue'

// Shared across all callers so stacked dialogs only unlock when the last one closes.
let lockCount = 0
let overflowBeforeLock = ''

// Stops the page behind an open dialog from scrolling while `active` is true.
export function useScrollLock(active) {
  let isLocked = false

  function lock() {
    if (isLocked) return
    isLocked = true
    if (lockCount === 0) {
      overflowBeforeLock = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    lockCount += 1
  }

  function unlock() {
    if (!isLocked) return
    isLocked = false
    lockCount -= 1
    if (lockCount === 0) {
      document.body.style.overflow = overflowBeforeLock
    }
  }

  watch(() => toValue(active), (isActive) => (isActive ? lock() : unlock()), { immediate: true })
  onBeforeUnmount(unlock)
}
