<script setup>
import { computed, shallowRef, useId, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Button from './Button.vue'
import Dialog from './Dialog.vue'
import Input from './Input.vue'

// Confirmation for destructive or irreversible actions only (plan §5.8).
// `confirmText` adds a typed confirmation, e.g. for "Delete forever" in Trash.
// Focus starts on Cancel (or the typing field), never on the destructive button.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  confirmLabel: { type: String, default: '' },
  cancelLabel: { type: String, default: '' },
  destructive: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  confirmText: { type: String, default: '' },
})

const emit = defineEmits(['confirm'])

const { t } = useI18n()
const inputId = useId()
const typedText = shallowRef('')

watch(open, (isOpen) => {
  if (isOpen) typedText.value = ''
})

const canConfirm = computed(
  () => !props.loading && (!props.confirmText || typedText.value.trim() === props.confirmText),
)

function confirm() {
  if (canConfirm.value) emit('confirm')
}
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="description" size="sm" :dismissible="!loading">
    <form v-if="confirmText" @submit.prevent="confirm">
      <label :for="inputId" class="mb-1 block text-sm font-medium text-[#854836]">
        {{ t('ui.typeToConfirm', { text: confirmText }) }}
      </label>
      <Input :id="inputId" v-model="typedText" autocomplete="off" spellcheck="false" data-autofocus />
    </form>
    <slot />

    <template #footer>
      <Button variant="outline" :disabled="loading" @click="open = false">
        {{ cancelLabel || t('ui.cancel') }}
      </Button>
      <Button :variant="destructive ? 'destructive' : 'default'" :disabled="!canConfirm" @click="confirm">
        <Loader2 v-if="loading" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ confirmLabel || t('ui.confirm') }}
      </Button>
    </template>
  </Dialog>
</template>
