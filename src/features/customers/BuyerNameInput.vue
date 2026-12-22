<script setup>
import { useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { UserRound } from 'lucide-vue-next'
import Input from '../../components/ui/Input.vue'
import { useSuggestions } from '../../composables/useSuggestions'

// Buyer name with suggestions from past agreements and receipts (plan §5.3). Picking one fills
// the name and the phone. Arrow keys move, Enter picks, Esc closes; typing on just types.

const name = defineModel({ type: String, default: '' })

const props = defineProps({
  id: { type: String, required: true },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['pick', 'focus', 'blur'])

const { t } = useI18n()
const listId = useId()

const { suggestions, highlighted, visible, onFocus: openList, onBlur: closeList, onInput, onKeydown, choose } = useSuggestions({
  query: name,
  disabled: () => props.disabled,
  fetch: async (query) => {
    const { customersApi } = await import('../../api/endpoints')
    const rows = await customersApi.suggestions(query)
    return rows.filter((row) => row.name || row.phone)
  },
})

function pick(row) {
  choose(row.name)
  name.value = row.name
  emit('pick', row)
}

function onFocus() {
  openList()
  emit('focus')
}

function onBlur() {
  closeList()
  emit('blur')
}
</script>

<template>
  <div class="relative">
    <Input
      :id="id"
      v-model="name"
      :disabled="disabled"
      maxlength="120"
      autocomplete="off"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="visible"
      :aria-controls="listId"
      :aria-activedescendant="highlighted >= 0 ? `${listId}-${highlighted}` : undefined"
      @input="onInput"
      @keydown="onKeydown($event, pick)"
      @focus="onFocus"
      @blur="onBlur"
    />
    <ul
      v-show="visible"
      :id="listId"
      role="listbox"
      :aria-label="t('customers.suggestions')"
      class="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-lg border border-[#eadfce] bg-white py-1 shadow-lg dark:border-[#3d2e28] dark:bg-[#252320]"
    >
      <li
        v-for="(row, index) in suggestions"
        :id="`${listId}-${index}`"
        :key="row.phone_key"
        role="option"
        :aria-selected="index === highlighted"
        class="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm"
        :class="index === highlighted ? 'bg-[#fff1d8] dark:bg-[#3a2a10]' : 'hover:bg-[#fff8ed] dark:hover:bg-[#2d2420]'"
        @mousedown.prevent="pick(row)"
      >
        <UserRound class="h-4 w-4 shrink-0 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate font-medium text-black dark:text-[#f7f7f7]">{{ row.name || t('customers.noName') }}</span>
        <span class="shrink-0 tabular-nums text-[#6b5a50] dark:text-[#b09080]">{{ row.phone }}</span>
      </li>
    </ul>
  </div>
</template>
