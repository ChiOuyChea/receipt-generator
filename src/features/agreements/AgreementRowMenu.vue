<script setup>
import { computed, nextTick, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ExternalLink, MoreHorizontal, UserX } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'

// The "⋯" on an agreement row (plan-for-review C4): "Open agreement" and "Buyer cancels…", one
// tap further than the row's own "+ Payment" so the destructive step can't be hit by accident.
// From `sm` up it's a small menu under the button, drawn on top of the page (a row can't hold it:
// each row is its own layer and the list card clips). On phones it's a bottom sheet.

const props = defineProps({
  agreement: { type: Object, required: true },
})

const emit = defineEmits(['buyer-cancel'])

const { t } = useI18n()
const trigger = useTemplateRef('trigger')
const panel = useTemplateRef('panel')
const menuOpen = shallowRef(false)
const sheetOpen = shallowRef(false)
const position = shallowRef({})

const label = computed(() => t('lifecycle.rowMenu.label', { number: props.agreement.number }))
const sheetTitle = computed(() => [props.agreement.number, props.agreement.buyerName?.trim()].filter(Boolean).join(' · '))
const to = computed(() => ({ name: 'agreement', params: { id: props.agreement.id } }))

// Under the button, right edges lined up; above it when there isn't room below.
function place() {
  const rect = trigger.value.getBoundingClientRect()
  const right = `${Math.max(8, window.innerWidth - rect.right)}px`
  position.value = window.innerHeight - rect.bottom < 160 ? { bottom: `${window.innerHeight - rect.top + 6}px`, right } : { top: `${rect.bottom + 6}px`, right }
}

function items() {
  return [...(panel.value?.querySelectorAll('[role="menuitem"]') ?? [])]
}

async function toggle() {
  if (menuOpen.value) {
    closeMenu()
    return
  }
  if (!window.matchMedia('(min-width: 640px)').matches) {
    sheetOpen.value = true
    return
  }
  place()
  menuOpen.value = true
  await nextTick()
  items()[0]?.focus()
}

function closeMenu({ focus = true } = {}) {
  if (!menuOpen.value) return
  menuOpen.value = false
  if (focus) trigger.value?.focus()
}

async function buyerCancel() {
  // Focus goes back to "⋯" first, so the dialog that opens next returns it there.
  closeMenu()
  if (sheetOpen.value) {
    sheetOpen.value = false
    await nextTick()
  }
  emit('buyer-cancel', props.agreement)
}

function onMenuKeydown(event) {
  const list = items()
  const index = list.indexOf(document.activeElement)
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    list[(index + step + list.length) % list.length]?.focus()
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    ;(event.key === 'Home' ? list[0] : list.at(-1))?.focus()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeMenu()
  } else if (event.key === 'Tab') {
    closeMenu({ focus: false })
  }
}

function onPointerDown(event) {
  if (panel.value?.contains(event.target) || trigger.value?.contains(event.target)) return
  closeMenu({ focus: false })
}
function onViewportChange() {
  closeMenu({ focus: false })
}

watch(menuOpen, (open) => {
  const method = open ? 'addEventListener' : 'removeEventListener'
  document[method]('pointerdown', onPointerDown, true)
  window[method]('scroll', onViewportChange, true)
  window[method]('resize', onViewportChange)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
})
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#eadfce] bg-white text-[#6b5a50] transition-colors hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-2 dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#b09080] dark:hover:bg-[#2d2420] md:h-9 md:w-9"
    :aria-label="label"
    :title="label"
    aria-haspopup="menu"
    :aria-expanded="menuOpen || sheetOpen"
    data-row-menu
    @click="toggle"
  >
    <MoreHorizontal class="h-4 w-4" aria-hidden="true" />
  </button>

  <Teleport to="body">
    <div
      v-if="menuOpen"
      ref="panel"
      role="menu"
      :aria-label="label"
      class="fixed z-50 w-72 rounded-xl border border-[#eadfce] bg-white p-1.5 text-black shadow-xl dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#f7f7f7]"
      :style="position"
      data-row-menu-panel
      @keydown="onMenuKeydown"
    >
      <RouterLink
        :to="to"
        role="menuitem"
        class="flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm hover:bg-[#fff8ed] focus:bg-[#fff8ed] focus:outline-none dark:hover:bg-[#2d2420] dark:focus:bg-[#2d2420]"
        @click="closeMenu({ focus: false })"
      >
        <ExternalLink class="h-4 w-4 shrink-0 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
        {{ t('lifecycle.rowMenu.open') }}
      </RouterLink>
      <div class="my-1 border-t border-[#eadfce] dark:border-[#3d2e28]" role="none" />
      <button
        type="button"
        role="menuitem"
        class="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-rose-50 focus:bg-rose-50 focus:outline-none dark:hover:bg-rose-900/20 dark:focus:bg-rose-900/20"
        @click="buyerCancel"
      >
        <UserX class="mt-0.5 h-4 w-4 shrink-0 text-rose-700 dark:text-rose-300" aria-hidden="true" />
        <!-- Sizes sit on the spans: style.css resets a button's font. -->
        <span class="min-w-0">
          <span class="block text-sm font-semibold text-rose-700 dark:text-rose-300">{{ t('lifecycle.actions.buyerCancel') }}</span>
          <span class="block text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.rowMenu.buyerCancelHint') }}</span>
        </span>
      </button>
    </div>
  </Teleport>

  <!-- Phones: the same two actions in a bottom sheet. -->
  <Dialog v-model:open="sheetOpen" :title="sheetTitle" size="sm" sheet-on-mobile>
    <div class="space-y-2" data-row-menu-sheet>
      <RouterLink
        :to="to"
        class="flex h-12 items-center gap-3 rounded-lg px-3 text-base text-black hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
        @click="sheetOpen = false"
      >
        <ExternalLink class="h-5 w-5 shrink-0 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
        {{ t('lifecycle.rowMenu.open') }}
      </RouterLink>
      <button
        type="button"
        class="flex w-full items-start gap-3 rounded-lg bg-rose-50 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 dark:bg-rose-900/20"
        @click="buyerCancel"
      >
        <UserX class="mt-0.5 h-5 w-5 shrink-0 text-rose-700 dark:text-rose-300" aria-hidden="true" />
        <span class="min-w-0">
          <span class="block text-base font-semibold text-rose-700 dark:text-rose-300">{{ t('lifecycle.actions.buyerCancel') }}</span>
          <span class="block text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.rowMenu.buyerCancelHint') }}</span>
        </span>
      </button>
    </div>
    <template #footer>
      <Button variant="outline" class="h-12 w-full" @click="sheetOpen = false">{{ t('ui.close') }}</Button>
    </template>
  </Dialog>
</template>
