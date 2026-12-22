<script setup>
import { computed, nextTick, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import { Loader2, RotateCcw, Upload, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Button from '../ui/Button.vue'
import Input from '../ui/Input.vue'
import KbdBadge from '../ui/KbdBadge.vue'
import Separator from '../ui/Separator.vue'
import Textarea from '../ui/Textarea.vue'
import { API_ENABLED } from '../../config'
import { errorMessage } from '../../api/errors'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'
import { useSessionStore } from '../../stores/sessionStore'
import { WARRANTY_TERMS_MAX } from '../../lib/warranty'

const open = defineModel('open', {
  type: Boolean,
  default: false,
})

// 'warrantyTerms' puts the cursor in the warranty conditions box when the dialog opens (the
// receipt page's "Add" link).
const props = defineProps({
  focus: { type: String, default: '' },
})

const { t } = useI18n()
const store = useBusinessInfoStore()

// With the API on, only the owner edits shop info; staff see it read-only (plan §4.6).
const session = API_ENABLED ? useSessionStore() : null
const canEdit = computed(() => !API_ENABLED || session.can('shop.update'))
const saving = shallowRef(false)
const saveError = shallowRef('')

async function runSave(action) {
  saving.value = true
  saveError.value = ''
  try {
    await action()
    return true
  } catch (error) {
    saveError.value = errorMessage(error, t)
    return false
  } finally {
    saving.value = false
  }
}

const form = reactive({
  shopName: store.shopName,
  shopAddress: store.shopAddress,
  shopPhone: store.shopPhone,
  warrantyTerms: store.warrantyTerms,
})

// Characters, as the server counts them (Khmer and emoji included).
const termsLength = computed(() => Array.from(form.warrantyTerms ?? '').length)
const termsField = useTemplateRef('termsField')

watch(open, async (value) => {
  if (value) {
    saveError.value = ''
    form.shopName = store.shopName
    form.shopAddress = store.shopAddress
    form.shopPhone = store.shopPhone
    form.warrantyTerms = store.warrantyTerms
    if (props.focus === 'warrantyTerms' && canEdit.value) {
      await nextTick()
      termsField.value?.focus()
    }
  }
})

function clearForm() {
  form.shopName = ''
  form.shopAddress = ''
  form.shopPhone = ''
  form.warrantyTerms = ''
}

function save() {
  const payload = {
    shopName: form.shopName,
    shopAddress: form.shopAddress,
    shopPhone: form.shopPhone,
    warrantyTerms: form.warrantyTerms.trim(),
  }

  if (!API_ENABLED) {
    store.updateInfo(payload)
    open.value = false
    return
  }

  if (!canEdit.value) {
    open.value = false
    return
  }

  runSave(() => store.updateInfo(payload)).then((saved) => {
    if (saved) open.value = false
  })
}

async function handleLogoUpload(event) {
  const file = event.target.files?.[0]
  if (!file) return

  if (!API_ENABLED) {
    await store.uploadLogo(file)
    return
  }

  await runSave(() => store.uploadLogo(file))
  event.target.value = ''
}

function resetDefaults() {
  if (!API_ENABLED) {
    store.resetToDefaults()
    clearForm()
    return
  }

  runSave(() => store.resetToDefaults()).then((saved) => {
    if (saved) clearForm()
  })
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-40 grid place-items-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="business-info-title"
    >
      <form
        class="flex max-h-[90svh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#252320]"
        @submit.prevent="save"
      >
        <div class="flex items-start justify-between gap-4 p-6">
          <div>
            <h2 id="business-info-title" class="text-lg font-semibold text-black dark:text-[#f7f7f7]">
              {{ t('businessInfo.title') }}
            </h2>
            <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">
              {{ t('businessInfo.description') }}
            </p>
          </div>
          <div class="flex items-center gap-2">
            <KbdBadge keys="Esc" />
            <Button variant="ghost" size="icon" :aria-label="t('dialog.close')" @click="open = false">
              <X class="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <Separator />

        <div class="space-y-5 overflow-y-auto p-6">
          <p
            v-if="!canEdit"
            class="rounded-md border border-[#eadfce] bg-[#fff8ed] px-3 py-2 text-sm text-[#6b5a50] dark:border-[#3d2e28] dark:bg-[#2d2420] dark:text-[#b09080]"
          >
            {{ t('businessInfo.readOnly') }}
          </p>

          <!-- Logo -->
          <div>
            <p class="mb-2 text-sm font-medium text-[#854836]">{{ t('businessInfo.logo') }}</p>
            <div class="flex items-center gap-4">
              <img
                :src="store.effectiveLogoUrl"
                alt="Shop logo"
                class="h-16 w-16 rounded-lg border border-[#eadfce] object-cover dark:border-[#3d2e28]"
              />
              <label
                v-if="canEdit"
                class="flex cursor-pointer items-center gap-2 rounded-md border border-[#eadfce] px-3 py-2 text-sm font-medium text-[#6b5a50] transition hover:border-[#ffb22c] dark:border-[#3d2e28] dark:text-[#b09080]"
              >
                <Upload class="h-4 w-4" aria-hidden="true" />
                {{ t('businessInfo.uploadLogo') }}
                <input type="file" accept="image/*" class="hidden" @change="handleLogoUpload" />
              </label>
            </div>
          </div>

          <!-- Shop Name -->
          <div>
            <label class="mb-1 block text-sm font-medium text-[#854836]" for="biz-shop-name">
              {{ t('businessInfo.shopName') }}
            </label>
            <Input id="biz-shop-name" v-model="form.shopName" :placeholder="t('pdf.shopName')" :disabled="!canEdit || saving" />
          </div>

          <!-- Shop Address -->
          <div>
            <label class="mb-1 block text-sm font-medium text-[#854836]" for="biz-shop-address">
              {{ t('businessInfo.shopAddress') }}
            </label>
            <Input id="biz-shop-address" v-model="form.shopAddress" :placeholder="t('pdf.shopAddress')" :disabled="!canEdit || saving" />
          </div>

          <!-- Shop Phone -->
          <div>
            <label class="mb-1 block text-sm font-medium text-[#854836]" for="biz-shop-phone">
              {{ t('businessInfo.shopPhone') }}
            </label>
            <Input id="biz-shop-phone" v-model="form.shopPhone" :placeholder="t('pdf.shopPhone')" :disabled="!canEdit || saving" />
          </div>

          <!-- Warranty conditions: printed on receipts that include a warranty. -->
          <div>
            <div class="mb-1 flex items-baseline justify-between gap-3">
              <label class="block text-sm font-medium text-[#854836]" for="biz-warranty-terms">
                {{ t('businessInfo.warrantyTerms') }}
              </label>
              <span v-if="canEdit" class="text-xs tabular-nums text-[#6b5a50] dark:text-[#b09080]" aria-hidden="true">
                {{ t('businessInfo.characterCount', { count: termsLength, max: WARRANTY_TERMS_MAX }) }}
              </span>
            </div>
            <Textarea
              id="biz-warranty-terms"
              ref="termsField"
              v-model="form.warrantyTerms"
              :rows="4"
              :maxlength="WARRANTY_TERMS_MAX"
              :placeholder="t('businessInfo.warrantyTermsPlaceholder')"
              :disabled="!canEdit || saving"
              aria-describedby="biz-warranty-terms-hint"
            />
            <p id="biz-warranty-terms-hint" class="mt-1 text-xs text-[#6b5a50] dark:text-[#b09080]">
              {{ t('businessInfo.warrantyTermsHint') }}
            </p>
          </div>

          <p v-if="saveError" role="alert" class="text-sm text-rose-600">{{ saveError }}</p>
        </div>

        <Separator />

        <div class="flex items-center justify-between gap-3 p-6">
          <Button v-if="canEdit" type="button" variant="outline" :disabled="saving" @click="resetDefaults">
            <RotateCcw class="h-4 w-4" aria-hidden="true" />
            {{ t('businessInfo.resetDefaults') }}
          </Button>
          <Button v-if="canEdit" type="submit" :disabled="saving">
            <Loader2 v-if="saving" class="h-4 w-4 animate-spin" aria-hidden="true" />
            {{ t('businessInfo.save') }}
          </Button>
          <Button v-else type="button" variant="outline" class="ml-auto" @click="open = false">
            {{ t('ui.close') }}
          </Button>
        </div>
      </form>
    </div>
  </Teleport>
</template>
