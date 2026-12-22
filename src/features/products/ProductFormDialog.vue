<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, EyeOff, Info, Loader2, RotateCcw } from 'lucide-vue-next'
import Dialog from '../../components/ui/Dialog.vue'
import Button from '../../components/ui/Button.vue'
import Input from '../../components/ui/Input.vue'
import MoneyInput from '../../components/ui/MoneyInput.vue'
import AutocompleteInput from '../../components/ui/AutocompleteInput.vue'
import WarrantyField from '../../components/receipt/WarrantyField.vue'
import ProductPhotoField from './ProductPhotoField.vue'
import { PRODUCT_CATEGORY_MAX, PRODUCT_NAME_MAX, findDuplicate, findSimilar, productSaveError, tidyText, validateProductDraft } from '../../lib/products'
import { shrinkImage } from '../../lib/images'
import { useProductsStore } from '../../stores/productsStore'

// Add or edit one product: photo, name, price, category and default warranty.
// - A new product needs a photo. An imported one without a photo can be saved without one, and
//   keeps "Needs photo" until it gets one.
// - While the name is typed, a product with the same name (a clash) or a close one is pointed out,
//   with a way to open it instead, so the list doesn't end up with two spellings.
// - "Save and add another" keeps the category and warranty for the next product.
// The page shows the toasts: `saved`, and `hide` / `restore` for the footer buttons.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  // The product to edit, or null to add one.
  product: { type: Object, default: null },
  // A new product's starting name and price ({ name, priceCents }), e.g. from a receipt line.
  initial: { type: Object, default: null },
  // Whether Hide / Restore are offered (API mode: the owner only).
  canHide: { type: Boolean, default: true },
  // Opened from "Add photo": the photo comes first.
  focusPhoto: { type: Boolean, default: false },
})

const emit = defineEmits(['saved', 'hide', 'restore', 'open-product'])

const MAX_PHOTO_MB = 20
const PHOTO_OPTIONS = { maxSide: 800, maxBytes: 300 * 1024, name: 'product.jpg' }

const { t } = useI18n()
const store = useProductsStore()

const nameInput = useTemplateRef('nameInput')
const priceInput = useTemplateRef('priceInput')
const categoryInput = useTemplateRef('categoryInput')
const formElement = useTemplateRef('formElement')

const form = reactive({ name: '', priceCents: null, category: '', warranty: null })
// A newly picked photo: { blob, url }.
const photo = shallowRef(null)
const photoBusy = shallowRef(false)
const photoError = shallowRef('')
const errors = shallowRef({})
const submitted = shallowRef(false)
const saving = shallowRef(false)
const saveError = shallowRef('')

const isEdit = computed(() => Boolean(props.product))
const editingId = computed(() => props.product?.id ?? null)
const previewUrl = computed(() => photo.value?.url || props.product?.photoUrl || '')
const photoMissing = computed(() => !isEdit.value && !photo.value)

const title = computed(() => (isEdit.value ? t('productForm.editTitle') : t('productForm.addTitle')))
const description = computed(() => {
  if (!isEdit.value) return t('productForm.addDescription')
  return props.product.hasPhoto ? t('productForm.editDescription') : t('productForm.needsPhotoDescription')
})

function discardPhoto() {
  if (photo.value) URL.revokeObjectURL(photo.value.url)
  photo.value = null
}

function reset({ keepGroup = false } = {}) {
  const product = props.product
  form.name = product?.name ?? props.initial?.name ?? ''
  form.priceCents = product ? product.priceCents : (props.initial?.priceCents ?? null)
  if (!keepGroup) {
    form.category = product?.category ?? ''
    form.warranty = product?.warranty ? { ...product.warranty } : null
  }
  discardPhoto()
  photoError.value = ''
  errors.value = {}
  submitted.value = false
  saveError.value = ''
}

watch(open, (isOpen) => (isOpen ? reset() : discardPhoto()), { immediate: true })
// "Edit it instead" switches the open form to another product.
watch(() => props.product, () => open.value && reset())
onBeforeUnmount(discardPhoto)

function check() {
  return validateProductDraft(t, form, { products: store.items, editingId: editingId.value, photoMissing: photoMissing.value })
}

// After a first Save, messages follow the fields as they're fixed.
watch([form, photo], () => {
  if (submitted.value) errors.value = check()
  saveError.value = ''
})

// ── Photo ───────────────────────────────────────────────────────────────────

function looksLikeImage(file) {
  return (file.type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.test(file.name || '')
}

async function selectPhoto(file) {
  photoError.value = ''
  if (!looksLikeImage(file)) {
    photoError.value = t('productForm.errors.photoNotImage')
    return
  }
  if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
    photoError.value = t('productForm.errors.photoTooLarge', { size: MAX_PHOTO_MB })
    return
  }
  photoBusy.value = true
  try {
    // A file the browser can't draw (e.g. HEIC in Chrome) would be kept as is and never show.
    if (typeof createImageBitmap === 'function') (await createImageBitmap(file)).close?.()
    const blob = await shrinkImage(file, PHOTO_OPTIONS)
    discardPhoto()
    photo.value = { blob, url: URL.createObjectURL(blob) }
  } catch {
    photoError.value = t('productForm.errors.photoUnreadable')
  } finally {
    photoBusy.value = false
  }
}

// An image pasted anywhere in the form becomes the photo; pasted text is left alone.
function onPaste(event) {
  const file = [...(event.clipboardData?.files ?? [])].find((item) => (item.type || '').startsWith('image/'))
  if (!file) return
  event.preventDefault()
  selectPhoto(file)
}

const shownPhotoError = computed(() => photoError.value || errors.value.photo || '')

// ── Name: a clash or a close one ────────────────────────────────────────────

const duplicate = computed(() => findDuplicate(store.items, form.name, editingId.value))
const similar = computed(() => (duplicate.value ? null : findSimilar(store.items, form.name, editingId.value)))

// What to say under the name: the error after Save, else a clash (a warning while typing), else a
// close name (a hint). Each clash or close name can be opened (or restored) instead.
const nameNotice = computed(() => {
  const clash = duplicate.value
  if (errors.value.name) return { tone: 'error', text: errors.value.name, product: clash }
  if (clash) {
    return { tone: 'warning', text: t(clash.hidden ? 'productForm.duplicateHidden' : 'productForm.duplicate', { name: clash.name }), product: clash }
  }
  if (similar.value) return { tone: 'hint', text: t('productForm.similar', { name: similar.value.name }), product: similar.value }
  return null
})

const NOTICE_TONES = {
  error: 'text-rose-600',
  warning: 'text-amber-800 dark:text-amber-300',
  hint: 'text-[#6b5a50] dark:text-[#b09080]',
}

function openInstead(product) {
  if (product.hidden) emit('restore', product, { fromForm: true })
  else emit('open-product', product)
}

// ── Save ────────────────────────────────────────────────────────────────────

const FIELD_ORDER = ['photo', 'name', 'price', 'category', 'warranty']

async function focusFirstError(found) {
  await nextTick()
  const first = FIELD_ORDER.find((field) => found[field])
  const root = formElement.value
  if (first === 'photo') root?.querySelector('[data-photo-input]')?.focus()
  else if (first === 'name') nameInput.value?.focus()
  else if (first === 'price') priceInput.value?.focus()
  else if (first === 'category') categoryInput.value?.focus()
  else if (first === 'warranty') root?.querySelector('[data-warranty-field] input[inputmode="numeric"]')?.focus()
}

async function submit({ another = false } = {}) {
  if (saving.value || photoBusy.value) return
  submitted.value = true
  const found = check()
  errors.value = found
  if (Object.keys(found).length) {
    focusFirstError(found)
    return
  }

  saving.value = true
  saveError.value = ''
  try {
    const saved = isEdit.value
      ? await store.update(editingId.value, form, photo.value?.blob ?? null)
      : await store.create(form, photo.value.blob)
    emit('saved', saved, { created: !isEdit.value })
    if (another && !isEdit.value) {
      reset({ keepGroup: true })
      await nextTick()
      nameInput.value?.focus()
    } else {
      open.value = false
    }
  } catch (error) {
    if (error?.code === 'duplicate-name') {
      // Someone else (another device) has just used the name: show theirs, with "Edit it instead".
      if (error.product) store.replace(error.product)
      const clash = error.product ?? findDuplicate(store.items, form.name, editingId.value)
      errors.value = {
        name: t(clash?.hidden ? 'productForm.duplicateHidden' : 'productForm.duplicate', { name: clash?.name ?? tidyText(form.name) }),
      }
      focusFirstError(errors.value)
    } else if (error?.code === 'invalid' && Object.keys(error.fields ?? {}).length) {
      errors.value = serverErrors(error.fields)
      focusFirstError(errors.value)
    } else {
      saveError.value = productSaveError(t, error)
    }
  } finally {
    saving.value = false
  }
}

// The server's field names → the form's.
const SERVER_FIELDS = { name: 'name', price_cents: 'price', category: 'category', warranty_value: 'warranty', warranty_unit: 'warranty', photo: 'photo' }

function serverErrors(fields) {
  const found = {}
  for (const [field, message] of Object.entries(fields)) {
    const own = SERVER_FIELDS[field]
    if (own && !found[own]) found[own] = message
  }
  return Object.keys(found).length ? found : { name: Object.values(fields)[0] }
}

const fieldLabel = 'mb-1.5 block text-sm font-semibold text-black dark:text-[#f7f7f7]'
const fieldHint = 'mt-1.5 text-xs text-[#6b5a50] dark:text-[#b09080]'
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="description" size="lg" sheet-on-mobile :dismissible="!saving" data-product-form>
    <form ref="formElement" class="flex flex-col gap-6" novalidate @submit.prevent="submit()" @paste="onPaste">
      <ProductPhotoField
        :preview-url="previewUrl"
        :alt="form.name.trim() ? t('productForm.photoAlt', { name: form.name.trim() }) : ''"
        :required="!isEdit || product.hasPhoto"
        :autofocus="focusPhoto && isEdit"
        :busy="photoBusy"
        :error="shownPhotoError"
        @select="selectPhoto"
      />

      <div>
        <label for="product-form-name" :class="fieldLabel">
          {{ t('productForm.name') }} <span class="text-rose-600" aria-hidden="true">*</span>
        </label>
        <Input
          id="product-form-name"
          ref="nameInput"
          v-model="form.name"
          :data-autofocus="focusPhoto && isEdit ? undefined : ''"
          autocomplete="off"
          :maxlength="PRODUCT_NAME_MAX"
          :invalid="Boolean(errors.name)"
          :aria-required="true"
          :aria-describedby="nameNotice ? 'product-form-name-notice' : undefined"
          class="h-11 text-base sm:h-10 sm:text-sm"
        />
        <p
          v-if="nameNotice"
          id="product-form-name-notice"
          class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
          :class="NOTICE_TONES[nameNotice.tone]"
          :role="nameNotice.tone === 'error' ? 'alert' : 'status'"
          data-name-notice
          :data-tone="nameNotice.tone"
        >
          <AlertTriangle v-if="nameNotice.tone !== 'hint'" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <Info v-else class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{{ nameNotice.text }}</span>
          <button
            v-if="nameNotice.product && (!nameNotice.product.hidden || canHide)"
            type="button"
            class="rounded font-semibold text-[#854836] underline decoration-[#ffb22c] decoration-2 underline-offset-4 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#f0c27a] dark:hover:text-white"
            data-open-instead
            @click="openInstead(nameNotice.product)"
          >
            {{ nameNotice.product.hidden ? t('productForm.restoreInstead') : t('productForm.openInstead') }}
          </button>
        </p>
      </div>

      <div class="grid gap-6 sm:grid-cols-2">
        <div>
          <label for="product-form-price" :class="fieldLabel">
            {{ t('productForm.price') }} <span class="text-rose-600" aria-hidden="true">*</span>
          </label>
          <MoneyInput
            id="product-form-price"
            ref="priceInput"
            v-model="form.priceCents"
            :invalid="Boolean(errors.price)"
            :aria-required="true"
            :aria-describedby="errors.price ? 'product-form-price-error' : 'product-form-price-hint'"
            class="h-11 text-base sm:h-10 sm:text-sm"
          />
          <p v-if="errors.price" id="product-form-price-error" class="mt-1.5 text-xs text-rose-600" role="alert">{{ errors.price }}</p>
          <p v-else id="product-form-price-hint" :class="fieldHint">{{ t('productForm.priceHint') }}</p>
        </div>

        <div>
          <label for="product-form-category" :class="fieldLabel">{{ t('productForm.category') }}</label>
          <AutocompleteInput
            id="product-form-category"
            ref="categoryInput"
            v-model="form.category"
            :suggestions="store.categoryNames"
            :invalid="Boolean(errors.category)"
          />
          <p v-if="errors.category" class="mt-1.5 text-xs text-rose-600" role="alert">{{ errors.category }}</p>
          <p v-else :class="fieldHint">{{ t('productForm.categoryHint', { max: PRODUCT_CATEGORY_MAX }) }}</p>
        </div>
      </div>

      <div class="rounded-xl border border-[#eadfce] bg-[#faf9f7] p-4 dark:border-[#3d2e28] dark:bg-[#1e1b18]">
        <WarrantyField
          id="product-form"
          v-model="form.warranty"
          :product-name="form.name"
          :label="t('productForm.warrantyLabel')"
          :remember="false"
          :error="errors.warranty ?? ''"
        />
        <p :class="[fieldHint, 'pl-6']">{{ t('productForm.warrantyHint') }}</p>
      </div>

      <!-- Enter in a field saves, as the Save button does. -->
      <button type="submit" class="sr-only" tabindex="-1" aria-hidden="true" />
    </form>

    <template #footer="{ close }">
      <p v-if="saveError" class="text-sm text-rose-600 sm:mr-auto" role="alert">{{ saveError }}</p>
      <template v-else-if="isEdit && canHide">
        <Button v-if="product.hidden" variant="ghost" class="sm:mr-auto" :disabled="saving" data-restore-product @click="emit('restore', product)">
          <RotateCcw class="h-4 w-4" aria-hidden="true" />
          {{ t('productForm.restore') }}
        </Button>
        <Button v-else variant="ghost" class="sm:mr-auto" :disabled="saving" data-hide-product @click="emit('hide', product)">
          <EyeOff class="h-4 w-4" aria-hidden="true" />
          {{ t('productForm.hide') }}
        </Button>
      </template>
      <Button variant="outline" :disabled="saving" @click="close">{{ t('ui.cancel') }}</Button>
      <Button v-if="!isEdit" variant="outline" :disabled="saving || photoBusy" data-save-another @click="submit({ another: true })">
        {{ t('productForm.saveAndAdd') }}
      </Button>
      <Button :disabled="saving || photoBusy" data-save-product @click="submit()">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ isEdit ? t('productForm.saveChanges') : t('productForm.save') }}
      </Button>
    </template>
  </Dialog>
</template>
