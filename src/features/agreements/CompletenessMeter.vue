<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CheckCircle2 } from 'lucide-vue-next'
import Progress from '../../components/ui/Progress.vue'
import { REQUIRED_FIELDS } from './agreementModel'

// "6 of 8 filled. Approve unlocks when complete." with the missing fields listed (plan §5.3).
const props = defineProps({
  missing: { type: Array, required: true },
})

const { t } = useI18n()
const filled = computed(() => REQUIRED_FIELDS.length - props.missing.length)
const complete = computed(() => props.missing.length === 0)
</script>

<template>
  <div class="rounded-lg border border-[#eadfce] bg-[#faf9f7] p-4 dark:border-[#3d2e28] dark:bg-[#1e1b18]">
    <div class="flex items-center justify-between gap-3 text-sm">
      <p class="font-semibold text-black dark:text-[#f7f7f7]">
        <CheckCircle2 v-if="complete" class="mr-1 inline h-4 w-4 text-emerald-600" aria-hidden="true" />
        {{ complete ? t('agreements.completeness.ready') : t('agreements.completeness.progress', { filled, total: REQUIRED_FIELDS.length }) }}
      </p>
    </div>
    <Progress
      class="mt-2"
      :value="filled"
      :max="REQUIRED_FIELDS.length"
      :label="t('agreements.completeness.label')"
      :tone="complete ? 'green' : 'amber'"
    />
    <p v-if="!complete" class="mt-2 text-xs text-[#6b5a50] dark:text-[#b09080]">
      {{ t('agreements.completeness.missing') }}
      {{ missing.map((field) => t(`agreements.fields.${field}`)).join(', ') }}
    </p>
  </div>
</template>
