<script setup>
import { computed, shallowRef } from 'vue'
import { ImagePlus } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Button from './Button.vue'

// Pick or drop one file (e.g. a transfer-slip photo). On phones the picker offers both camera
// and gallery, since most slips are screenshots from a banking app.
// Shows `previewUrl` with a Remove button once a file is chosen; the parent owns the file.
// With `multiple`, several files can be picked or dropped at once: `select` then sends an array
// of the files that pass the checks (a message says if any didn't).

const props = defineProps({
  accept: { type: String, default: 'image/*' },
  maxSizeMb: { type: Number, default: 5 },
  previewUrl: { type: String, default: '' },
  label: { type: String, default: '' },
  multiple: { type: Boolean, default: false },
})

const emit = defineEmits(['select', 'clear'])

const { t } = useI18n()
const isDragging = shallowRef(false)
const error = shallowRef('')

const acceptedTypes = computed(() =>
  props.accept
    .split(',')
    .map((type) => type.trim().toLowerCase())
    .filter(Boolean),
)

function matchesAccept(file) {
  if (acceptedTypes.value.length === 0) return true
  const name = file.name.toLowerCase()
  const type = (file.type || '').toLowerCase()
  return acceptedTypes.value.some((accepted) => {
    if (accepted.startsWith('.')) return name.endsWith(accepted)
    if (accepted.endsWith('/*')) return type.startsWith(accepted.slice(0, -1))
    return type === accepted
  })
}

// The reason a file can't be used, or ''.
function problemWith(file) {
  if (!matchesAccept(file)) return t('ui.fileTypeNotSupported')
  if (file.size > props.maxSizeMb * 1024 * 1024) return t('ui.fileTooLarge', { size: props.maxSizeMb })
  return ''
}

function handleFiles(fileList) {
  const files = [...(fileList ?? [])]
  if (files.length === 0) return
  if (!props.multiple) {
    const problem = problemWith(files[0])
    error.value = problem
    if (!problem) emit('select', files[0])
    return
  }
  const problems = files.map(problemWith)
  const usable = files.filter((file, index) => !problems[index])
  error.value = problems.find(Boolean) ?? ''
  if (usable.length) emit('select', usable)
}

function onChange(event) {
  handleFiles(event.target.files)
  // Reset so choosing the same file again still fires `change`.
  event.target.value = ''
}

function onDrop(event) {
  isDragging.value = false
  handleFiles(event.dataTransfer?.files)
}

function clear() {
  error.value = ''
  emit('clear')
}
</script>

<template>
  <div>
    <div
      v-if="previewUrl"
      class="flex items-center gap-3 rounded-lg border border-[#eadfce] p-2 dark:border-[#3d2e28]"
    >
      <img :src="previewUrl" alt="" class="h-16 w-16 rounded-md object-cover" />
      <Button variant="ghost" size="sm" class="ml-auto" @click="clear">{{ t('ui.removeFile') }}</Button>
    </div>

    <label
      v-else
      class="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-5 text-center text-sm transition-colors focus-within:ring-2 focus-within:ring-[#FFB22C]"
      :class="
        isDragging
          ? 'border-[#FFB22C] bg-[#fff8ed] dark:bg-[#2d2420]'
          : 'border-[#eadfce] hover:border-[#FFB22C] dark:border-[#3d2e28]'
      "
      @dragover.prevent="isDragging = true"
      @dragleave="isDragging = false"
      @drop.prevent="onDrop"
    >
      <ImagePlus class="h-6 w-6 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
      <span class="font-semibold text-[#854836] dark:text-[#FFB22C]">{{ label || t('ui.chooseImage') }}</span>
      <span class="hidden text-[#6b5a50] dark:text-[#b09080] sm:inline">{{ t(multiple ? 'ui.dropHintMany' : 'ui.dropHint') }}</span>
      <input type="file" class="sr-only" :accept="accept" :multiple="multiple" @change="onChange" />
    </label>

    <p v-if="error" role="alert" class="mt-1 text-sm text-rose-600">{{ error }}</p>
  </div>
</template>
