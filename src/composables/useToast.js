import { readonly, shallowRef } from 'vue'

// One app-wide toast for screens outside the receipt page (which keeps its own).
// toast: { title, description?, type?: 'success' | 'error' | 'info', action?: { label, onClick } }

const current = shallowRef(null)
let timer = null

export function showToast(toast, { duration = 4000 } = {}) {
  current.value = toast
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (current.value === toast) current.value = null
  }, duration)
}

export function dismissToast() {
  clearTimeout(timer)
  current.value = null
}

export function useToast() {
  return { toast: readonly(current), showToast, dismissToast }
}
