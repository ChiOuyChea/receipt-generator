<script setup>
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Loader2, Lock, X } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import FileDrop from '../../components/ui/FileDrop.vue'
import { formatIsoDate, SLIP_MAX_BYTES, SLIP_MAX_COUNT } from './paymentModel'
import { errorMessage } from '../../api/errors'
import { shrinkImage } from '../../lib/images'
import { formatCents } from '../../lib/money'
import { usePaymentsStore } from '../../stores/paymentsStore'

// Add slip photos to a payment someone can't edit (Phase 8): a staff member on a payment the owner
// confirmed. A slip only adds proof, so it's allowed; the amount, date and method stay as checked.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  payment: { type: Object, default: null },
})

const emit = defineEmits(['saved'])

const { t } = useI18n()
const store = usePaymentsStore()

// { key, file, previewUrl }
const added = shallowRef([])
const preparing = shallowRef(0)
const busy = shallowRef(false)
const error = shallowRef('')
let nextKey = 0

const existing = computed(() => props.payment?.slips ?? [])
const room = computed(() => Math.max(0, SLIP_MAX_COUNT - existing.value.length - added.value.length - preparing.value))
const description = computed(() => (props.payment ? `#${props.payment.number} · ${formatCents(props.payment.amountCents)} · ${formatIsoDate(props.payment.paidOn)}` : ''))

function release() {
  added.value.forEach((slip) => URL.revokeObjectURL(slip.previewUrl))
  added.value = []
}

watch(open, (isOpen) => {
  if (isOpen) {
    release()
    error.value = ''
  }
})
onBeforeUnmount(release)

async function addFiles(files) {
  error.value = ''
  const taken = files.slice(0, room.value)
  const skipped = files.length - taken.length
  preparing.value += taken.length
  let failed = 0
  for (const file of taken) {
    try {
      const number = existing.value.length + added.value.length + 1
      const shrunk = await shrinkImage(file, { maxBytes: SLIP_MAX_BYTES, name: `slip-${props.payment?.paidOn ?? 'payment'}-${number}.jpg` })
      added.value = [...added.value, { key: `add-${(nextKey += 1)}`, file: shrunk, previewUrl: URL.createObjectURL(shrunk) }]
    } catch {
      failed += 1
    } finally {
      preparing.value -= 1
    }
  }
  if (failed) error.value = t('payments.form.slipTooLarge')
  else if (skipped) error.value = t('payments.form.slipsSkipped', { max: SLIP_MAX_COUNT, count: skipped }, skipped)
}

function removeAdded(key) {
  const slip = added.value.find((item) => item.key === key)
  if (slip) URL.revokeObjectURL(slip.previewUrl)
  added.value = added.value.filter((item) => item.key !== key)
}

async function save() {
  if (!props.payment || !added.value.length || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const saved = await store.addSlips(props.payment, added.value.map((slip) => slip.file))
    release()
    open.value = false
    emit('saved', saved)
  } catch (requestError) {
    const fields = requestError.response?.data?.errors
    error.value = fields ? Object.values(fields).flat()[0] : errorMessage(requestError, t)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="t('payments.addSlips.title')" :description="description" sheet-on-mobile :dismissible="!busy">
    <div v-if="payment" class="space-y-3">
      <p class="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100">
        <Lock class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {{ t('payments.addSlips.hint') }}
      </p>
      <ul v-if="existing.length || added.length || preparing" class="grid grid-cols-3 gap-2 sm:grid-cols-5" :aria-label="t('payments.form.slips')">
        <li v-for="(slip, index) in existing" :key="slip.id" class="aspect-square overflow-hidden rounded-lg border border-[#eadfce] dark:border-[#3d2e28]">
          <img :src="slip.url" :alt="t('payments.form.slipAlt', { number: index + 1 })" class="h-full w-full object-cover" />
        </li>
        <li v-for="(slip, index) in added" :key="slip.key" class="relative aspect-square overflow-hidden rounded-lg border border-[#eadfce] dark:border-[#3d2e28]">
          <img :src="slip.previewUrl" :alt="t('payments.form.slipAlt', { number: existing.length + index + 1 })" class="h-full w-full object-cover" />
          <span class="pointer-events-none absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-white">{{ t('payments.form.slipNew') }}</span>
          <button
            type="button"
            class="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
            :aria-label="t('payments.form.removeSlipNumber', { number: existing.length + index + 1 })"
            @click="removeAdded(slip.key)"
          >
            <X class="h-4 w-4" aria-hidden="true" />
          </button>
        </li>
        <li v-for="n in preparing" :key="`preparing-${n}`" class="grid aspect-square place-items-center rounded-lg border border-dashed border-[#eadfce] text-[#854836] dark:border-[#3d2e28] dark:text-[#FFB22C]" role="status" :aria-label="t('payments.form.slipPreparing')">
          <Loader2 class="h-5 w-5 animate-spin" aria-hidden="true" />
        </li>
      </ul>
      <FileDrop
        v-if="room > 0"
        multiple
        accept="image/jpeg,image/png,image/webp"
        :max-size-mb="25"
        :label="existing.length || added.length ? t('payments.form.addMoreSlips') : t('payments.form.addSlips')"
        @select="addFiles"
      />
      <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.form.slipsHint', { max: SLIP_MAX_COUNT }) }}</p>
      <p v-if="error" role="alert" class="text-sm text-rose-600">{{ error }}</p>
    </div>

    <template #footer>
      <Button variant="outline" :disabled="busy" @click="open = false">{{ t('ui.cancel') }}</Button>
      <Button :disabled="!added.length || busy || preparing > 0" @click="save">
        <Loader2 v-if="busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ t('payments.addSlips.save', { count: added.length }, added.length) }}
      </Button>
    </template>
  </Dialog>
</template>
