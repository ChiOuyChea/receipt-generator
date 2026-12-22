<script setup>
import { computed, shallowRef, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { Camera, ImagePlus, Loader2, Upload } from 'lucide-vue-next'

// A product's photo on its form: the photo (or a drop zone), with Choose photo and, on phones and
// tablets, Take photo. Dropping a file on the box works too, and the form passes on pasted images.
// The form owns the photo: this only reports the file picked (`select`).

const props = defineProps({
  previewUrl: { type: String, default: '' },
  alt: { type: String, default: '' },
  required: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  // The dialog opens on "Choose photo" (a product that still needs one, from "Add photo").
  autofocus: { type: Boolean, default: false },
})

const emit = defineEmits(['select'])

const { t } = useI18n()
const id = useId()
const isDragging = shallowRef(false)
// A camera button only where a camera is the usual way in (touch screens).
const canTakePhoto = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

const describedBy = computed(() => [`${id}-hint`, props.error ? `${id}-error` : ''].filter(Boolean).join(' '))

function onChange(event) {
  const file = event.target.files?.[0]
  // Reset so choosing the same file again still fires `change`.
  event.target.value = ''
  if (file) emit('select', file)
}

function onDrop(event) {
  isDragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) emit('select', file)
}

const buttonClass =
  'relative inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-[#eadfce] bg-white px-4 text-sm font-semibold text-black shadow-sm transition-colors focus-within:ring-2 focus-within:ring-[#FFB22C] hover:bg-[#fff8ed] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420] sm:h-10'
</script>

<template>
  <div role="group" :aria-labelledby="`${id}-label`" :aria-describedby="describedBy" data-photo-field>
    <p :id="`${id}-label`" class="text-sm font-semibold text-black dark:text-[#f7f7f7]">
      {{ t('productForm.photo') }}
      <template v-if="required">
        <span class="text-rose-600" aria-hidden="true">*</span>
        <span class="sr-only">({{ t('productForm.required') }})</span>
      </template>
    </p>

    <div class="mt-2 flex flex-col gap-4 sm:flex-row sm:items-center">
      <div
        class="relative grid h-40 w-40 shrink-0 place-items-center overflow-hidden rounded-xl border-2 transition-colors"
        :class="[
          previewUrl ? 'border-solid border-[#eadfce] dark:border-[#3d2e28]' : 'border-dashed',
          !previewUrl && (isDragging ? 'border-[#FFB22C] bg-[#fff8ed] dark:bg-[#2d2420]' : error ? 'border-rose-400 bg-rose-50/60 dark:bg-rose-900/20' : 'border-[#d9c3a5] bg-[#fffcf6] dark:border-[#5a4436] dark:bg-[#1e1b18]'),
          isDragging && previewUrl ? 'ring-4 ring-[#FFB22C]' : '',
        ]"
        @dragover.prevent="isDragging = true"
        @dragleave="isDragging = false"
        @drop.prevent="onDrop"
      >
        <img v-if="previewUrl" :src="previewUrl" :alt="alt" class="h-full w-full object-cover" data-photo-preview />
        <div v-else class="flex flex-col items-center gap-2 px-3 text-center text-[#854836] dark:text-[#FFB22C]">
          <ImagePlus class="h-8 w-8" aria-hidden="true" />
          <span class="text-xs font-semibold">{{ t('productForm.dropHere') }}</span>
        </div>
        <div v-if="busy" class="absolute inset-0 grid place-items-center bg-white/70 dark:bg-black/50" role="status">
          <Loader2 class="h-6 w-6 animate-spin text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
          <span class="sr-only">{{ t('productForm.photoProcessing') }}</span>
        </div>
      </div>

      <div class="flex flex-col gap-3">
        <p :id="`${id}-hint`" class="text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('productForm.photoHint') }}</p>
        <div class="flex flex-wrap gap-2">
          <label :class="buttonClass">
            <Upload class="h-4 w-4" aria-hidden="true" />
            {{ previewUrl ? t('productForm.replacePhoto') : t('productForm.choosePhoto') }}
            <input type="file" accept="image/*" class="sr-only" :disabled="busy" :data-autofocus="autofocus || undefined" data-photo-input @change="onChange" />
          </label>
          <label v-if="canTakePhoto" :class="buttonClass">
            <Camera class="h-4 w-4" aria-hidden="true" />
            {{ t('productForm.takePhoto') }}
            <input type="file" accept="image/*" capture="environment" class="sr-only" :disabled="busy" @change="onChange" />
          </label>
        </div>
      </div>
    </div>

    <p v-if="error" :id="`${id}-error`" class="mt-2 text-sm text-rose-600" role="alert">{{ error }}</p>
  </div>
</template>
