<script setup>
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from '../../components/ui/Dialog.vue'
import AgreementDocument from './AgreementDocument.vue'
import ScaledDocument from './ScaledDocument.vue'
import DocumentShareActions from './DocumentShareActions.vue'
import { useDocumentShop } from './useDocumentShop'

// The terms with nothing filled in, to send a buyer before taking their details (brief).
// Optionally with the seller and delivery days filled in (off by default).

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  defaultDeliveryDays: { type: Number, default: 7 },
})

const { t } = useI18n()
const shop = useDocumentShop()
const includeSeller = shallowRef(false)

const prefill = computed(() =>
  includeSeller.value
    ? { sellerName: shop.value.name, sellerPhone: shop.value.phone, deliveryDays: props.defaultDeliveryDays }
    : null,
)
</script>

<template>
  <Dialog v-model:open="open" :title="t('agreements.blank.title')" :description="t('agreements.blank.description')" size="lg" sheet-on-mobile>
    <label class="mb-4 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-black dark:text-[#f7f7f7]">
      <input v-model="includeSeller" type="checkbox" class="h-4 w-4 accent-[#854836]" />
      {{ t('agreements.blank.includeSeller') }}
    </label>

    <ScaledDocument>
      <AgreementDocument :agreement="null" :shop="shop" :blank-prefill="prefill" />
    </ScaledDocument>

    <template #footer>
      <DocumentShareActions :agreement="null" :shop="shop" :blank-prefill="prefill" :filename="t('agreements.blank.filename')" />
    </template>
  </Dialog>
</template>
