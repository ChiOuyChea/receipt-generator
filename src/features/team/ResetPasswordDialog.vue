<script setup>
import { shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Loader2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import TemporaryPasswordField from './TemporaryPasswordField.vue'
import { errorMessage, fieldErrors } from '../../api/errors'
import { generateTemporaryPassword } from '../../lib/password'

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  user: { type: Object, default: null },
  // (password) => Promise
  submit: { type: Function, required: true },
})

const { t } = useI18n()
const password = shallowRef('')
const error = shallowRef('')
const saving = shallowRef(false)

watch(open, (isOpen) => {
  if (!isOpen) return
  password.value = generateTemporaryPassword()
  error.value = ''
})

async function onSubmit() {
  if (password.value.length < 8) {
    error.value = t('account.passwordHint')
    return
  }

  saving.value = true
  error.value = ''
  try {
    await props.submit(password.value)
    open.value = false
  } catch (requestError) {
    error.value = fieldErrors(requestError).password ?? errorMessage(requestError, t)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="t('team.resetTitle', { name: user?.name ?? '' })"
    :description="t('team.resetDescription')"
    size="sm"
    sheet-on-mobile
    :dismissible="!saving"
  >
    <form id="reset-password-form" novalidate @submit.prevent="onSubmit">
      <label for="reset-password" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('team.temporaryPassword') }}</label>
      <TemporaryPasswordField id="reset-password" v-model="password" :invalid="Boolean(error)" data-autofocus />
      <p v-if="error" role="alert" class="mt-1 text-sm text-rose-600">{{ error }}</p>
    </form>

    <template #footer>
      <Button variant="outline" :disabled="saving" @click="open = false">{{ t('ui.cancel') }}</Button>
      <Button type="submit" form="reset-password-form" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ t('team.resetSubmit') }}
      </Button>
    </template>
  </Dialog>
</template>
