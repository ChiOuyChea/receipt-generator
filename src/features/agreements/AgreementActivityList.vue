<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { describeActivity } from './activityText'

// The agreement's timeline: who did what, with before → after for edits (plan §5.4). The text
// comes from activityText.js, which the Today timeline shares (Phase 8).
const props = defineProps({
  entries: { type: Array, required: true },
})

const { t, locale } = useI18n()

const items = computed(() => props.entries.map((entry) => describeActivity(entry, { t, locale: locale.value })))
</script>

<template>
  <ol class="relative space-y-5 border-l border-[#eadfce] pl-5 dark:border-[#3d2e28]">
    <li v-for="item in items" :key="item.id" class="relative">
      <span class="absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full bg-[#FFB22C] ring-4 ring-white dark:ring-[#252320]" aria-hidden="true" />
      <p class="text-sm font-medium text-black dark:text-[#f7f7f7]">{{ item.text }}</p>
      <p v-if="item.quote" class="mt-1 whitespace-pre-line border-l-2 border-[#eadfce] pl-2 text-xs italic text-[#6b5a50] dark:border-[#3d2e28] dark:text-[#b09080]">“{{ item.quote }}”</p>
      <ul v-if="item.changes.length" class="mt-1 space-y-0.5 text-xs text-[#6b5a50] dark:text-[#b09080]">
        <li v-for="change in item.changes" :key="change.field">
          {{ change.label }}: <span class="line-through decoration-[#a0856e]/60">{{ change.from }}</span> → <span class="font-medium text-black dark:text-[#f7f7f7]">{{ change.to }}</span>
        </li>
      </ul>
      <p class="mt-0.5 text-xs text-[#a0856e] dark:text-[#7a6050]" :title="item.exact">{{ item.when }}</p>
    </li>
  </ol>
</template>
