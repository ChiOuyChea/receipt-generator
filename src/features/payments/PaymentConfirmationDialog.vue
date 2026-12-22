<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CheckCircle2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import CaptureShareActions from '../agreements/CaptureShareActions.vue'
import FitWidth from './FitWidth.vue'
import PaymentConfirmationCard from './PaymentConfirmationCard.vue'
import { CONFIRMATION_PAPER, CONFIRMATION_WIDTH_PX } from './paymentDocumentCss'
import { formatCents } from '../../lib/money'

// "Payment recorded" sheet (plan §5.5) and the same confirmation for any earlier payment:
// the card as the buyer will see it, with Copy image as the main action.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  agreement: { type: Object, default: null },
  payment: { type: Object, default: null },
  shop: { type: Object, required: true },
  // Just recorded: say so, and make copying the obvious next step.
  fresh: { type: Boolean, default: false },
})

const { t } = useI18n()

const title = computed(() =>
  props.fresh ? t('payments.confirmation.recordedTitle') : t('payments.confirmation.title', { number: props.payment?.number ?? '' }),
)
const filename = computed(() => (props.agreement && props.payment ? `${props.agreement.number}-${t('payments.confirmation.filePart')}${props.payment.number}` : 'payment'))
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="t('payments.confirmation.description')" sheet-on-mobile>
    <div v-if="agreement && payment" class="space-y-4">
      <p v-if="fresh" class="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200" role="status">
        <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {{ t('payments.confirmation.recordedLine', { number: payment.number, amount: formatCents(payment.amountCents) }) }}
      </p>
      <FitWidth :width="CONFIRMATION_WIDTH_PX">
        <PaymentConfirmationCard :agreement="agreement" :payment="payment" :shop="shop" />
      </FitWidth>
    </div>

    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" @click="open = false">{{ t('payments.confirmation.done') }}</Button>
        <CaptureShareActions
          v-if="agreement && payment"
          template="payment-confirmation"
          :paper="CONFIRMATION_PAPER"
          :filename="filename"
          primary-copy
        >
          <PaymentConfirmationCard :agreement="agreement" :payment="payment" :shop="shop" />
        </CaptureShareActions>
      </div>
    </template>
  </Dialog>
</template>
