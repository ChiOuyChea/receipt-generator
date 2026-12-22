<script setup>
import { onBeforeUnmount, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Copy } from 'lucide-vue-next'
import { copyText } from './lifecycle/reminderMessage'
import { showToast } from '../../composables/useToast'

// The buyer's phone number in an agreement row, as a button that copies it. Rows are links
// stretched over the whole row, so this sits above them (z-[2]): a click copies and never opens
// the agreement. It is sized to the line of text (the padding is taken back with negative
// margins), so the row keeps its height while the tap target is at least 28 px tall.

const props = defineProps({
  phone: { type: String, required: true },
})

const { t } = useI18n()
const copied = shallowRef(false)
let timer = null

async function copy() {
  const ok = await copyText(props.phone)
  clearTimeout(timer)
  copied.value = ok
  if (ok) timer = setTimeout(() => (copied.value = false), 2000)
  showToast(
    ok
      ? { type: 'success', title: t('customers.phoneCopied'), description: props.phone }
      : { type: 'error', title: t('customers.phoneCopyFailed') },
  )
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button
    type="button"
    class="group relative z-[2] -my-1 -ml-1 inline-flex min-w-0 max-w-full shrink-0 items-center gap-1 rounded-md px-1 py-1 transition-colors hover:bg-[#fff1d8] hover:text-[#854836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:hover:bg-[#3a2a10] dark:hover:text-[#FFB22C]"
    :aria-label="t('agreements.list.copyPhoneFor', { phone })"
    :title="t('customers.copyPhone')"
    @click="copy"
  >
    <span class="truncate tabular-nums">{{ phone }}</span>
    <Check v-if="copied" class="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
    <Copy v-else class="h-3.5 w-3.5 shrink-0 opacity-60 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
  </button>
</template>
