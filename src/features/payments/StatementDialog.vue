<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import CaptureShareActions from '../agreements/CaptureShareActions.vue'
import FitWidth from './FitWidth.vue'
import PaymentStatement from './PaymentStatement.vue'
import { STATEMENT_PAPER, STATEMENT_WIDTH_PX } from './paymentDocumentCss'

// Every payment with its running balance, ready to copy or save as one PDF page (plan §3.6).

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  agreement: { type: Object, default: null },
  payments: { type: Array, default: () => [] },
  shop: { type: Object, required: true },
})

const { t } = useI18n()
const filename = computed(() => `${props.agreement?.number ?? 'agreement'}-${t('payments.statement.filePart')}`)
</script>

<template>
  <Dialog v-model:open="open" :title="t('payments.statement.title')" :description="t('payments.statement.description')" size="lg" sheet-on-mobile>
    <FitWidth v-if="agreement" :width="STATEMENT_WIDTH_PX">
      <PaymentStatement :agreement="agreement" :payments="payments" :shop="shop" />
    </FitWidth>

    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" @click="open = false">{{ t('ui.close') }}</Button>
        <CaptureShareActions v-if="agreement" template="statement" :paper="STATEMENT_PAPER" :filename="filename" primary-copy>
          <PaymentStatement :agreement="agreement" :payments="payments" :shop="shop" />
        </CaptureShareActions>
      </div>
    </template>
  </Dialog>
</template>
