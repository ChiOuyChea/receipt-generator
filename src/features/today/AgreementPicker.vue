<script setup>
import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, ChevronRight, Loader2, Search } from 'lucide-vue-next'
import Dialog from '../../components/ui/Dialog.vue'
import Input from '../../components/ui/Input.vue'
import { formatCents } from '../../lib/money'
import { useAgreementsStore } from '../../stores/agreementsStore'

// "Record payment" from Today (plan-phase8-today.md §4.2): pick the agreement first. Lists the
// active ones, most recent first; type a number, a name, a phone or a model to narrow it.

const open = defineModel('open', { type: Boolean, default: false })
const emit = defineEmits(['pick'])

const { t } = useI18n()
const store = useAgreementsStore()
const search = shallowRef('')
const results = shallowRef([])
const status = shallowRef('idle')
let timer = null
let request = 0

async function load() {
  const current = (request += 1)
  status.value = 'loading'
  try {
    const found = await store.search({ search: search.value.trim(), status: 'active' })
    if (current !== request) return
    results.value = found.filter((agreement) => agreement.can?.record_payment)
    status.value = 'ready'
  } catch {
    if (current === request) status.value = 'error'
  }
}

watch(open, (isOpen) => {
  if (!isOpen) return
  search.value = ''
  results.value = []
  load()
})
watch(search, () => {
  clearTimeout(timer)
  timer = setTimeout(load, 250)
})
onBeforeUnmount(() => clearTimeout(timer))

function pick(agreement) {
  open.value = false
  emit('pick', agreement)
}
</script>

<template>
  <Dialog v-model:open="open" :title="t('today.picker.title')" :description="t('today.picker.description')" sheet-on-mobile>
    <div class="space-y-3">
      <div class="relative">
        <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a0856e]" aria-hidden="true" />
        <Input v-model="search" type="search" class="h-11 pl-9" :placeholder="t('today.picker.search')" :aria-label="t('today.picker.search')" data-autofocus data-picker-search />
      </div>

      <div v-if="status === 'loading' && !results.length" class="flex justify-center py-6" role="status" :aria-label="t('ui.loading')">
        <Loader2 class="h-5 w-5 animate-spin text-[#854836]" aria-hidden="true" />
      </div>
      <p v-else-if="status === 'error'" class="flex items-center gap-2 py-4 text-sm text-rose-700" role="alert">
        <AlertCircle class="h-4 w-4" aria-hidden="true" />
        {{ t('today.picker.failed') }}
      </p>
      <p v-else-if="status === 'ready' && !results.length" class="py-6 text-center text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('today.picker.none') }}</p>
      <ul v-else class="max-h-[50svh] divide-y divide-[#eadfce] overflow-y-auto rounded-lg border border-[#eadfce] dark:divide-[#3d2e28] dark:border-[#3d2e28]">
        <li v-for="agreement in results" :key="agreement.id">
          <button
            type="button"
            class="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFB22C] dark:hover:bg-[#2d2420]"
            :data-pick-agreement="agreement.id"
            @click="pick(agreement)"
          >
            <span class="min-w-0 flex-1 text-sm">
              <span class="block truncate font-semibold text-black dark:text-[#f7f7f7]">{{ [agreement.number, agreement.buyerName].filter(Boolean).join(' · ') }}</span>
              <span class="block truncate text-xs text-[#6b5a50] dark:text-[#b09080]">{{ [agreement.model, agreement.buyerPhone].filter(Boolean).join(' · ') }}</span>
            </span>
            <span class="shrink-0 text-right text-xs text-[#6b5a50] dark:text-[#b09080]">
              <span class="block text-sm font-bold tabular-nums text-[#854836] dark:text-[#FFB22C]">{{ formatCents(agreement.remainingCents) }}</span>
              {{ t('today.picker.left') }}
            </span>
            <ChevronRight class="h-4 w-4 shrink-0 text-[#a0856e]" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </div>
  </Dialog>
</template>
