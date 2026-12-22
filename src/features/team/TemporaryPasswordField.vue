<script setup>
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Copy, RefreshCw } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Input from '../../components/ui/Input.vue'
import { generateTemporaryPassword } from '../../lib/password'

// A temporary password the owner will pass on, so it is shown in plain text with
// Generate and Copy buttons.

defineOptions({ inheritAttrs: false })

const model = defineModel({ type: String, default: '' })

defineProps({
  invalid: { type: Boolean, default: false },
})

const { t } = useI18n()
const copied = shallowRef(false)

function generate() {
  model.value = generateTemporaryPassword()
  copied.value = false
}

async function copy() {
  try {
    await navigator.clipboard.writeText(model.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    copied.value = false
  }
}
</script>

<template>
  <div class="flex gap-2">
    <Input
      v-bind="$attrs"
      v-model="model"
      :invalid="invalid"
      :aria-invalid="invalid || undefined"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      class="font-mono"
    />
    <Button variant="outline" size="icon" class="h-10 w-10 shrink-0" :aria-label="t('team.generate')" :title="t('team.generate')" @click="generate">
      <RefreshCw class="h-4 w-4" aria-hidden="true" />
    </Button>
    <Button
      variant="outline"
      size="icon"
      class="h-10 w-10 shrink-0"
      :disabled="!model"
      :aria-label="copied ? t('team.passwordCopied') : t('team.copyPassword')"
      :title="copied ? t('team.passwordCopied') : t('team.copyPassword')"
      @click="copy"
    >
      <Check v-if="copied" class="h-4 w-4 text-emerald-600" aria-hidden="true" />
      <Copy v-else class="h-4 w-4" aria-hidden="true" />
    </Button>
  </div>
</template>
