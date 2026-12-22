<script>
// The owner's last choice, kept on this device (plan-phase8-today.md §11.2: off the first time).
const STORAGE_KEY = 'receipt-pdf-creation-payments-checked-v1'

export function rememberedCheckedMoney() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function rememberCheckedMoney(value) {
  try {
    localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
  } catch {
    // Private mode or full storage: the choice just isn't remembered.
  }
}
</script>

<script setup>
import { useI18n } from 'vue-i18n'
import { BadgeCheck } from 'lucide-vue-next'
import { useSessionStore } from '../../stores/sessionStore'

// "I've checked the money" (Phase 8): shown to the owner only, when recording a payment, so a
// payment the owner received in person needn't be confirmed again later. Staff never see it.

const checked = defineModel({ type: Boolean, default: false })

defineProps({
  id: { type: String, default: 'checked-money' },
})

const { t } = useI18n()
const session = useSessionStore()

function onChange(event) {
  checked.value = event.target.checked
  rememberCheckedMoney(event.target.checked)
}
</script>

<template>
  <label
    v-if="session.can('payments.confirm')"
    :for="id"
    class="flex cursor-pointer items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-900/15"
  >
    <input :id="id" :checked="checked" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700" @change="onChange" />
    <span>
      <span class="flex items-center gap-1.5 font-semibold text-black dark:text-[#f7f7f7]">
        <BadgeCheck class="h-4 w-4 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
        {{ t('payments.confirm.checkedMoney') }}
      </span>
      <span class="block text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.confirm.checkedMoneyHint') }}</span>
    </span>
  </label>
</template>
