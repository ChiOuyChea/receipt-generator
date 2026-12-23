<script setup>
import { useI18n } from 'vue-i18n'
import { listGridClass } from './listColumns'

// Column titles above the agreements list, on the same grid as the rows. Hidden from screen
// readers: each row's cells say what they are themselves.

defineProps({
  actionColumn: { type: Boolean, default: false },
  // Rows offer "⋯" (Buyer cancels): the last column is wider.
  menuColumn: { type: Boolean, default: false },
})

const { t } = useI18n()
</script>

<template>
  <div
    aria-hidden="true"
    class="hidden items-end gap-x-4 border-b border-[#eadfce] px-6 py-2 text-xs font-medium uppercase tracking-wide text-[#a0856e] dark:border-[#3d2e28] dark:text-[#7a6050] md:grid"
    :class="listGridClass(actionColumn, menuColumn)"
  >
    <span>{{ t('agreements.list.columns.agreement') }}</span>
    <span>{{ t('agreements.list.columns.model') }}</span>
    <!-- Below xl the schedule sits under the next payment date. -->
    <span class="hidden xl:block">{{ t('agreements.list.columns.schedule') }}</span>
    <span>{{ t('agreements.list.columns.next') }}</span>
    <span class="text-right">{{ t('agreements.list.columns.amount') }}</span>
  </div>
</template>
