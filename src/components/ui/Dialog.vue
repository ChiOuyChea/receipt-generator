<script>
// Open dialogs, newest last. Only the top one reacts to Esc and Tab.
const openDialogs = []
</script>

<script setup>
import { computed, onBeforeUnmount, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Button from './Button.vue'
import KbdBadge from './KbdBadge.vue'
import Separator from './Separator.vue'
import { getFocusableElements, useFocusTrap } from '../../composables/useFocusTrap'
import { useScrollLock } from '../../composables/useScrollLock'

// Accessible modal with the same look as the existing dialogs: focus trap, Esc to close,
// background scroll lock, and focus returned to the opener on close.
// `sheetOnMobile` turns it into a bottom sheet below the `sm` breakpoint (plan §4.2 "Sheet").
// Put `data-autofocus` on the element that should get focus first.

defineOptions({ inheritAttrs: false })

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  size: { type: String, default: 'md', validator: (value) => ['sm', 'md', 'lg', 'xl'].includes(value) },
  sheetOnMobile: { type: Boolean, default: false },
  // Set to false while saving, so Esc, the backdrop and the close button can't interrupt.
  dismissible: { type: Boolean, default: true },
  closeOnBackdrop: { type: Boolean, default: true },
})

const emit = defineEmits(['close'])

const { t } = useI18n()
const id = useId()
const titleId = `${id}-title`
const descriptionId = `${id}-description`

const panel = useTemplateRef('panel')
const body = useTemplateRef('body')
const footer = useTemplateRef('footer')
const backdropPressed = shallowRef(false)

const { onKeydown: trapTabKey } = useFocusTrap(panel, open, {
  initialFocus: () =>
    panel.value?.querySelector('[data-autofocus], [autofocus]') ??
    getFocusableElements(body.value)[0] ??
    getFocusableElements(footer.value)[0] ??
    null,
})
useScrollLock(open)

const overlayClasses = computed(() => [
  'fixed inset-0 z-50 flex justify-center bg-black/50',
  props.sheetOnMobile ? 'items-end p-0 sm:items-center sm:p-4' : 'items-center p-4',
])

const panelClasses = computed(() => [
  'dialog-panel flex w-full flex-col overflow-hidden bg-white text-left shadow-2xl outline-none dark:bg-[#252320]',
  { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[props.size],
  props.sheetOnMobile ? 'max-h-[92svh] rounded-t-2xl sm:max-h-[90svh] sm:rounded-2xl' : 'max-h-[90svh] rounded-2xl',
])

function close() {
  if (!props.dismissible) return
  open.value = false
  emit('close')
}

// Keys are handled on the whole document (capture phase), not just the panel: if the focused
// button becomes disabled (e.g. while a PDF is made) focus falls back to <body>, and Esc and the
// focus trap must keep working. Stopping propagation also keeps page-level Esc shortcuts from
// firing, and only the topmost dialog reacts.
function onDocumentKeydown(event) {
  if (openDialogs[openDialogs.length - 1] !== id) return
  if (event.key === 'Escape') {
    // An open list in the dialog (e.g. suggestions under a field) closes first, on its own.
    if (event.target?.closest?.('[role="combobox"][aria-expanded="true"]')) return
    event.preventDefault()
    event.stopPropagation()
    close()
  } else if (event.key === 'Tab') {
    trapTabKey(event)
  }
}

function register() {
  if (!openDialogs.includes(id)) openDialogs.push(id)
  document.addEventListener('keydown', onDocumentKeydown, true)
}

function unregister() {
  const index = openDialogs.indexOf(id)
  if (index !== -1) openDialogs.splice(index, 1)
  document.removeEventListener('keydown', onDocumentKeydown, true)
}

watch(open, (isOpen) => (isOpen ? register() : unregister()), { immediate: true })
onBeforeUnmount(unregister)

// Close only when the press both started and ended on the backdrop, so selecting text inside
// the panel and releasing outside it doesn't close the dialog.
function onBackdropPointerDown(event) {
  backdropPressed.value = event.target === event.currentTarget
}

function onBackdropClick(event) {
  if (backdropPressed.value && event.target === event.currentTarget && props.closeOnBackdrop) close()
  backdropPressed.value = false
}
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog" appear>
      <div
        v-if="open"
        :class="overlayClasses"
        :data-sheet="sheetOnMobile || undefined"
        @pointerdown="onBackdropPointerDown"
        @click="onBackdropClick"
      >
        <div
          ref="panel"
          v-bind="$attrs"
          :class="panelClasses"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :aria-describedby="description ? descriptionId : undefined"
          tabindex="-1"
        >
          <div v-if="sheetOnMobile" class="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-[#eadfce] dark:bg-[#3d2e28] sm:hidden" aria-hidden="true" />

          <div class="flex items-start justify-between gap-4 p-6">
            <div class="min-w-0">
              <h2 :id="titleId" class="text-lg font-semibold text-black dark:text-[#f7f7f7]">{{ title }}</h2>
              <p v-if="description" :id="descriptionId" class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">
                {{ description }}
              </p>
            </div>
            <div v-if="dismissible" class="flex shrink-0 items-center gap-2">
              <KbdBadge keys="Esc" />
              <Button variant="ghost" size="icon" class="h-11 w-11 sm:h-9 sm:w-9" :aria-label="t('ui.close')" @click="close">
                <X class="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <Separator />

          <div ref="body" class="min-h-0 flex-1 overflow-y-auto p-6">
            <slot />
          </div>

          <template v-if="$slots.footer">
            <Separator />
            <div
              ref="footer"
              class="flex flex-col-reverse gap-3 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-end"
            >
              <slot name="footer" :close="close" />
            </div>
          </template>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.dialog-enter-active,
.dialog-leave-active {
  transition: opacity 160ms ease;
}

.dialog-enter-active .dialog-panel,
.dialog-leave-active .dialog-panel {
  transition: transform 160ms ease;
}

.dialog-enter-from,
.dialog-leave-to {
  opacity: 0;
}

.dialog-enter-from .dialog-panel,
.dialog-leave-to .dialog-panel {
  transform: translateY(8px) scale(0.98);
}

@media (max-width: 639px) {
  [data-sheet].dialog-enter-from .dialog-panel,
  [data-sheet].dialog-leave-to .dialog-panel {
    transform: translateY(100%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dialog-enter-active,
  .dialog-leave-active,
  .dialog-enter-active .dialog-panel,
  .dialog-leave-active .dialog-panel {
    transition: none;
  }
}
</style>
