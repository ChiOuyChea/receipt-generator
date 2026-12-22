<script setup>
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronLeft, ChevronRight, ExternalLink, Trash2 } from 'lucide-vue-next'
import Dialog from '../../components/ui/Dialog.vue'
import { formatCents } from '../../lib/money'
import { formatIsoDate } from './paymentModel'

// The transfer slips of a payment, large, one at a time: Previous / Next (and the arrow keys)
// with thumbnails below when there are several. Slips are served only to signed-in team members.
// The payment form also uses it to preview the photos it is about to save: it passes `slips`
// ([{ key, url }], possibly blob: URLs), the one to `start` at, and `removable` to offer "Remove".

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  payment: { type: Object, default: null },
  // Shown instead of the payment's own slips.
  slips: { type: Array, default: null },
  start: { type: Number, default: 0 },
  title: { type: String, default: '' },
  removable: { type: Boolean, default: false },
})

const emit = defineEmits(['remove'])

const { t } = useI18n()
const index = shallowRef(0)

const slips = computed(() => props.slips ?? props.payment?.slips ?? [])
const current = computed(() => slips.value[index.value] ?? null)
const several = computed(() => slips.value.length > 1)
const slipKey = (slip) => slip.key ?? slip.id

const dialogTitle = computed(() => props.title || t('payments.slip.title', { number: props.payment?.number ?? '' }, Math.max(1, slips.value.length)))
const altText = computed(() => {
  if (!props.payment) return t('payments.form.slipAlt', { number: index.value + 1 })
  return several.value
    ? t('payments.slip.altMany', { number: props.payment.number, current: index.value + 1, total: slips.value.length })
    : t('payments.slip.alt', { number: props.payment.number })
})

// Each time it opens, or another payment is shown, start at the asked-for slip (the first one by default).
watch(
  () => [open.value, props.payment?.id],
  ([isOpen]) => {
    if (isOpen) index.value = Math.min(Math.max(0, props.start), Math.max(0, slips.value.length - 1))
  },
)
// A slip taken away while open: stay at the same place (the next slip moves into it), and close
// once none are left.
watch(slips, (list) => {
  if (index.value >= list.length) index.value = Math.max(0, list.length - 1)
  if (!list.length && open.value) open.value = false
})

function go(step) {
  const count = slips.value.length
  if (count > 1) index.value = (index.value + step + count) % count
}

// Arrow keys flip through the slips wherever focus is in the dialog (not while typing).
function onKeydown(event) {
  if (!several.value || event.defaultPrevented || event.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return
  if (event.key === 'ArrowLeft') go(-1)
  else if (event.key === 'ArrowRight') go(1)
  else return
  event.preventDefault()
}

watch(
  open,
  (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
  { immediate: true },
)
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

const navButton =
  'absolute top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]'
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="dialogTitle"
    :description="payment ? `${formatCents(payment.amountCents)} · ${formatIsoDate(payment.paidOn)}` : ''"
    size="lg"
  >
    <div v-if="current" class="space-y-3">
      <div class="relative">
        <img
          :key="slipKey(current)"
          :src="current.url"
          :alt="altText"
          class="mx-auto max-h-[50svh] w-auto rounded-md object-contain sm:max-h-[60svh]"
        />
        <template v-if="several">
          <button type="button" :class="[navButton, 'left-2']" :aria-label="t('payments.slip.previous')" @click="go(-1)">
            <ChevronLeft class="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" :class="[navButton, 'right-2']" :aria-label="t('payments.slip.next')" @click="go(1)">
            <ChevronRight class="h-5 w-5" aria-hidden="true" />
          </button>
        </template>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <p v-if="several" class="text-sm font-medium tabular-nums text-[#6b5a50] dark:text-[#b09080]" aria-live="polite">
          {{ t('payments.slip.counter', { current: index + 1, total: slips.length }) }}
        </p>
        <div class="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium">
          <button
            v-if="removable"
            type="button"
            class="inline-flex min-h-10 items-center gap-1.5 text-rose-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-rose-400"
            @click="emit('remove', current)"
          >
            <Trash2 class="h-4 w-4" aria-hidden="true" />
            {{ t('payments.slip.remove') }}
          </button>
          <a
            :href="current.url"
            target="_blank"
            rel="noopener"
            class="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
          >
            <ExternalLink class="h-4 w-4" aria-hidden="true" />
            {{ t('payments.slip.openFull') }}
          </a>
        </div>
      </div>

      <ul v-if="several" class="flex gap-2 overflow-x-auto pb-1" :aria-label="t('payments.slip.all')">
        <li v-for="(slip, slipIndex) in slips" :key="slipKey(slip)" class="shrink-0">
          <button
            type="button"
            class="block h-16 w-16 overflow-hidden rounded-md border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
            :class="slipIndex === index ? 'border-[#FFB22C]' : 'border-transparent opacity-70 hover:opacity-100'"
            :aria-label="t('payments.slip.show', { current: slipIndex + 1, total: slips.length })"
            :aria-current="slipIndex === index ? 'true' : undefined"
            @click="index = slipIndex"
          >
            <img :src="slip.url" alt="" class="h-full w-full object-cover" />
          </button>
        </li>
      </ul>
    </div>
  </Dialog>
</template>
