import { computed, onBeforeUnmount, shallowRef, toValue, watch } from 'vue'

// Suggestions under a text field (an ARIA combobox), shared by the buyer name and model fields.
// They're fetched as you type, after a short pause, and answers that arrive out of order are
// dropped. Arrow keys move, Enter picks, Esc closes the list (only the list); typing just types.
//
//   query:         the field's value (ref or getter)
//   fetch(text):   resolves to the rows for that text
//   minLength:     the shortest text that searches
//   emptyOnFocus:  the empty field shows fetch('') when focused (and when emptied while focused)
//   disabled:      no suggestions while true (ref or getter)
export function useSuggestions({ query, fetch, minLength = 2, delay = 250, disabled = false, emptyOnFocus = false }) {
  const suggestions = shallowRef([])
  // The text the shown suggestions are for ('' = the empty-field list).
  const shownFor = shallowRef(null)
  const open = shallowRef(false)
  const highlighted = shallowRef(-1)
  const visible = computed(() => open.value && suggestions.value.length > 0)
  let timer = null
  let blurTimer = null
  let request = 0
  let picked = null

  async function run(text) {
    const current = ++request
    try {
      const rows = await fetch(text)
      if (current !== request) return
      suggestions.value = rows
      shownFor.value = text
      highlighted.value = -1
    } catch {
      if (current === request) suggestions.value = []
    }
  }

  function clear() {
    clearTimeout(timer)
    request += 1
    suggestions.value = []
    shownFor.value = null
  }

  const textOf = (value) => (value ?? '').trim()

  watch(
    () => toValue(query),
    (value) => {
      clearTimeout(timer)
      const text = textOf(value)
      if (toValue(disabled) || text === picked) {
        clear()
        return
      }
      if (text.length < minLength) {
        if (emptyOnFocus && text === '' && open.value) run('')
        else clear()
        return
      }
      timer = setTimeout(() => run(text), delay)
    },
  )

  function onFocus() {
    clearTimeout(blurTimer)
    open.value = true
    if (emptyOnFocus && !toValue(disabled) && textOf(toValue(query)) === '') run('')
  }

  function onBlur() {
    // Let a click on a suggestion land first.
    blurTimer = setTimeout(() => {
      open.value = false
    }, 150)
  }

  function onInput() {
    open.value = true
  }

  // `pick(row)` is called for Enter on a highlighted row.
  function onKeydown(event, pick) {
    if (!visible.value) return
    const count = suggestions.value.length
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      highlighted.value = (highlighted.value + 1) % count
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      highlighted.value = highlighted.value <= 0 ? count - 1 : highlighted.value - 1
    } else if (event.key === 'Enter' && highlighted.value >= 0) {
      event.preventDefault()
      pick(suggestions.value[highlighted.value])
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      open.value = false
    }
  }

  // A row was picked and the field now holds `value`: close, and don't search for it.
  function choose(value) {
    picked = textOf(value)
    open.value = false
    clear()
  }

  onBeforeUnmount(() => {
    clearTimeout(timer)
    clearTimeout(blurTimer)
  })

  return { suggestions, shownFor, open, highlighted, visible, onFocus, onBlur, onInput, onKeydown, choose }
}
