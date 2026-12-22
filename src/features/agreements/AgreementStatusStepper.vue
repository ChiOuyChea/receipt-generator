<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check } from 'lucide-vue-next'
import AgreementStatusBadge from './AgreementStatusBadge.vue'
import { CLOSED_STATUSES } from './agreementModel'

// Draft → Approved → Paid in full → Handed over; closed agreements show their end state (plan §5.4).
const props = defineProps({
  agreement: { type: Object, required: true },
})

const { t } = useI18n()

const steps = computed(() => [t('agreements.steps.draft'), t('agreements.steps.approved'), t('agreements.steps.paid'), t('agreements.steps.handedOver')])
const current = computed(() => ({ draft: 0, active: 1, paid: props.agreement.handedOverOn ? 3 : 2 })[props.agreement.status] ?? 1)
const closed = computed(() => CLOSED_STATUSES.includes(props.agreement.status))
</script>

<template>
  <ol class="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm" :aria-label="t('agreements.steps.label')">
    <template v-for="(step, index) in steps" :key="step">
      <li
        class="inline-flex items-center gap-2"
        :class="index <= current && !closed ? 'font-semibold text-black dark:text-[#f7f7f7]' : 'text-[#a0856e] dark:text-[#7a6050]'"
        :aria-current="index === current && !closed ? 'step' : undefined"
      >
        <span
          class="grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold"
          :class="
            index < current && !closed
              ? 'bg-[#854836] text-white'
              : index === current && !closed
                ? 'bg-[#FFB22C] text-black'
                : 'border border-[#eadfce] dark:border-[#3d2e28]'
          "
          aria-hidden="true"
        >
          <Check v-if="index < current && !closed" class="h-3.5 w-3.5" />
          <template v-else>{{ index + 1 }}</template>
        </span>
        {{ step }}
      </li>
      <li v-if="index < steps.length - 1" class="h-px w-6 bg-[#eadfce] dark:bg-[#3d2e28]" aria-hidden="true" />
    </template>
    <li v-if="closed" class="ml-2"><AgreementStatusBadge :status="agreement.status" /></li>
  </ol>
</template>
