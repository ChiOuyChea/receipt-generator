<script setup>
import { useId, useTemplateRef } from 'vue'

// Tab list plus the active panel, with ARIA tab semantics and arrow-key navigation.
// Render the active tab's content in the default slot: <Tabs v-model="tab" :tabs="…" v-slot="{ active }">.

const active = defineModel({ type: [String, Number], required: true })

const props = defineProps({
  // [{ value, label, count? }]
  tabs: { type: Array, required: true },
  label: { type: String, required: true },
})

const id = useId()
const tablist = useTemplateRef('tablist')

function tabId(value) {
  return `${id}-tab-${value}`
}

function panelId(value) {
  return `${id}-panel-${value}`
}

function select(value) {
  active.value = value
}

function onKeydown(event) {
  const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End']
  if (!keys.includes(event.key)) return

  event.preventDefault()
  const count = props.tabs.length
  const current = props.tabs.findIndex((tab) => tab.value === active.value)
  const nextIndex = {
    ArrowRight: (current + 1) % count,
    ArrowLeft: (current - 1 + count) % count,
    Home: 0,
    End: count - 1,
  }[event.key]

  select(props.tabs[nextIndex].value)
  tablist.value?.querySelectorAll('[role="tab"]')[nextIndex]?.focus()
}
</script>

<template>
  <div>
    <div
      ref="tablist"
      role="tablist"
      :aria-label="label"
      class="flex gap-1 overflow-x-auto border-b border-[#eadfce] dark:border-[#3d2e28]"
      @keydown="onKeydown"
    >
      <button
        v-for="tab in tabs"
        :id="tabId(tab.value)"
        :key="tab.value"
        type="button"
        role="tab"
        :aria-selected="tab.value === active"
        :aria-controls="tab.value === active ? panelId(tab.value) : undefined"
        :tabindex="tab.value === active ? 0 : -1"
        class="-mb-px inline-flex h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFB22C]"
        :class="
          tab.value === active
            ? 'border-[#FFB22C] text-black dark:text-[#f7f7f7]'
            : 'border-transparent text-[#6b5a50] hover:text-black dark:text-[#b09080] dark:hover:text-[#f7f7f7]'
        "
        @click="select(tab.value)"
      >
        {{ tab.label }}
        <span
          v-if="tab.count !== undefined && tab.count !== null"
          class="rounded-full bg-[#f3eee8] px-2 py-0.5 text-xs font-semibold text-[#5c4a40] dark:bg-[#2d2723] dark:text-[#d9c9bd]"
        >
          {{ tab.count }}
        </span>
      </button>
    </div>

    <div :id="panelId(active)" role="tabpanel" :aria-labelledby="tabId(active)" tabindex="0" class="focus-visible:outline-none">
      <slot :active="active" />
    </div>
  </div>
</template>
