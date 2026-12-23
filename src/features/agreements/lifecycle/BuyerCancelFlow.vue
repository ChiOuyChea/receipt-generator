<script setup>
import { computed, nextTick, shallowRef, useTemplateRef } from 'vue'
import { useAgreementsStore } from '../../../stores/agreementsStore'
import CancellationLetterDialog from './CancellationLetterDialog.vue'
import LifecycleDialogs from './LifecycleDialogs.vue'

// Buyer cancels from a list (plan-for-review C4): the same dialog as on the agreement page, then
// "Cancellation recorded" with the letter. Used by the agreements list and the customer page.
// `start(agreement)` opens it; `done` tells the page to refresh its rows and totals; `review`
// asks the page to open the payment review (owner) on top.

const emit = defineEmits(['done', 'review'])

const store = useAgreementsStore()
const dialogs = useTemplateRef('dialogs')
const agreementId = shallowRef(null)
const agreement = computed(() => (agreementId.value ? store.byId[agreementId.value] : null))
const letterOpen = shallowRef(false)

async function start(target) {
  agreementId.value = target.id
  await nextTick()
  dialogs.value?.openStep('buyerCancel')
}

function onDone({ agreement: updated }) {
  letterOpen.value = true
  emit('done', updated)
}

defineExpose({ start })
</script>

<template>
  <LifecycleDialogs ref="dialogs" :agreement="agreement" @done="onDone" @review="emit('review', agreement)" />
  <CancellationLetterDialog v-model:open="letterOpen" :agreement="agreement" fresh />
</template>
