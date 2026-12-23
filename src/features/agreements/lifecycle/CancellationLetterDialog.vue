<script setup>
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { CheckCircle2, Loader2, TextQuote } from 'lucide-vue-next'
import Button from '../../../components/ui/Button.vue'
import Dialog from '../../../components/ui/Dialog.vue'
import CaptureShareActions from '../CaptureShareActions.vue'
import { useDocumentShop } from '../useDocumentShop'
import FitWidth from '../../payments/FitWidth.vue'
import { CANCELLATION_PAPER, CONFIRMATION_WIDTH_PX } from '../../payments/paymentDocumentCss'
import CancellationLetterCard from './CancellationLetterCard.vue'
import { cancellationLetterText } from './cancellationLetter'
import { copyText } from './reminderMessage'
import { showToast } from '../../../composables/useToast'
import { formatCents } from '../../../lib/money'

// Buyer cancels (plan-for-review C3): "Cancellation recorded" right after saving, and the same
// letter again from the closed panel ("Share letter"). The letter's values are the ones frozen
// when the cancellation was saved. Copy image is the main action; Copy text sends the same words
// as one chat message.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  agreement: { type: Object, default: null },
  // Just recorded: say so, and make sending the letter the obvious next step.
  fresh: { type: Boolean, default: false },
})

const { t } = useI18n()
const shop = useDocumentShop()
const copying = shallowRef(false)

const letter = computed(() => props.agreement?.buyerCancellation ?? null)
const name = computed(() => letter.value?.buyerName || props.agreement?.buyerName || '')
const title = computed(() => (props.fresh ? t('lifecycle.letter.recordedTitle') : t('lifecycle.letter.title', { number: props.agreement?.number ?? '' })))
const description = computed(() => (props.fresh ? t('lifecycle.letter.recordedDescription', { name: name.value }) : t('lifecycle.letter.description', { name: name.value })))
const filename = computed(() => `${props.agreement?.number ?? 'agreement'}-${t('lifecycle.letter.filePart')}`)

async function copyLetterText() {
  if (!letter.value || copying.value) return
  copying.value = true
  try {
    const copied = await copyText(cancellationLetterText(letter.value))
    showToast(
      copied ? { type: 'success', title: t('lifecycle.letter.textCopied'), description: t('lifecycle.letter.textCopiedHint') } : { type: 'error', title: t('lifecycle.toast.copyFailed') },
    )
  } finally {
    copying.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="description" size="lg" sheet-on-mobile>
    <div v-if="letter" class="space-y-4" data-cancellation-letter-dialog>
      <p v-if="fresh" class="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200" role="status">
        <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {{ t('lifecycle.letter.recordedLine', { number: agreement.number, paid: formatCents(letter.totalPaidCents) }) }}
      </p>
      <FitWidth :width="CONFIRMATION_WIDTH_PX">
        <CancellationLetterCard :letter="letter" :shop="shop" />
      </FitWidth>
    </div>

    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" @click="open = false">{{ t('payments.confirmation.done') }}</Button>
        <!-- Phones: Copy image on its own row, then PDF, Share and Copy text side by side (a label
             that doesn't fit moves to its own row rather than breaking). The share buttons' own
             wrapper steps aside (contents) so all four line up as one group. -->
        <div
          v-if="letter"
          class="flex flex-wrap gap-2 sm:justify-end [&_button]:flex-1 [&_button]:whitespace-nowrap [&_button:first-child]:basis-full sm:[&_button]:flex-none sm:[&_button:first-child]:basis-auto"
          data-letter-actions
        >
          <CaptureShareActions class="contents!" template="cancellation-letter" :paper="CANCELLATION_PAPER" :filename="filename" primary-copy>
            <CancellationLetterCard :letter="letter" :shop="shop" />
          </CaptureShareActions>
          <Button variant="outline" :disabled="copying" data-copy-letter-text @click="copyLetterText">
            <Loader2 v-if="copying" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <TextQuote v-else class="h-4 w-4" aria-hidden="true" />
            {{ t('lifecycle.letter.copyText') }}
          </Button>
        </div>
      </div>
    </template>
  </Dialog>
</template>
