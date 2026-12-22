<script setup>
import { shallowRef } from 'vue'
import { Eye, EyeOff } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Input from '../../components/ui/Input.vue'

// Password field with a show/hide toggle. Attributes (id, autocomplete, …) go to the input.

defineOptions({ inheritAttrs: false })

const model = defineModel({ type: String, default: '' })

defineProps({
  invalid: { type: Boolean, default: false },
})

const { t } = useI18n()
const visible = shallowRef(false)
</script>

<template>
  <div class="relative">
    <Input
      v-bind="$attrs"
      v-model="model"
      :type="visible ? 'text' : 'password'"
      :invalid="invalid"
      :aria-invalid="invalid || undefined"
      class="pr-11"
      autocapitalize="off"
      spellcheck="false"
    />
    <button
      type="button"
      class="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-md text-[#854836] hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:text-white"
      :aria-label="visible ? t('auth.hidePassword') : t('auth.showPassword')"
      :aria-pressed="visible"
      @click="visible = !visible"
    >
      <EyeOff v-if="visible" class="h-4 w-4" aria-hidden="true" />
      <Eye v-else class="h-4 w-4" aria-hidden="true" />
    </button>
  </div>
</template>
