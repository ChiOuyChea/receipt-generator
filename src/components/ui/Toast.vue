<script setup>
import { computed } from 'vue'
import { CheckCircle2, AlertCircle, Info } from 'lucide-vue-next'
import { API_ENABLED } from '../../config'

// toast: { title, description?, type?: 'success' | 'error' | 'info', action?: { label, onClick } }
// `action` is optional (e.g. Undo after a soft delete); without it the toast looks as before.
const props = defineProps({
  toast: {
    type: Object,
    default: null,
  },
})

const emit = defineEmits(['dismiss'])

// With the API on, the app has a top bar; toasts sit below it so they never cover the
// account menu. Browser-only mode keeps the original position. Toasts are click-through
// (only the action button takes clicks), so they never block the buttons underneath.
const positionClass = API_ENABLED ? 'top-[4.5rem]' : 'top-4'

const iconComponent = computed(() => {
  if (props.toast?.type === 'success') return CheckCircle2
  if (props.toast?.type === 'error') return AlertCircle
  return Info
})

function runAction() {
  props.toast?.action?.onClick?.()
  emit('dismiss')
}
</script>

<template>
  <Transition name="toast">
    <div
      v-if="toast"
      class="pointer-events-none fixed right-4 z-50 flex max-w-sm items-start gap-3 rounded-lg border border-[#eadfce] bg-white p-4 text-left shadow-lg dark:border-[#3d2e28] dark:bg-[#252320]"
      :class="positionClass"
      role="status"
      aria-live="polite"
    >
      <component
        :is="iconComponent"
        class="mt-0.5 h-5 w-5"
        :class="toast.type === 'error' ? 'text-rose-600' : 'text-[#854836]'"
        aria-hidden="true"
      />
      <div>
        <p class="text-sm font-semibold text-black dark:text-[#f7f7f7]">{{ toast.title }}</p>
        <p v-if="toast.description" class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ toast.description }}</p>
      </div>
      <button
        v-if="toast.action"
        type="button"
        class="pointer-events-auto -my-1 ml-1 shrink-0 rounded-md px-2 py-1 text-sm font-semibold text-[#854836] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
        @click="runAction"
      >
        {{ toast.action.label }}
      </button>
    </div>
  </Transition>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>
