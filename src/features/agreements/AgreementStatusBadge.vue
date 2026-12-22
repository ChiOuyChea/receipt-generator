<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'

// Status as text + colour (never colour alone; plan §5.8). A paid agreement whose goods were
// handed over shows "Handed over" with a tick (plan §3.1: a badge on Paid).
const props = defineProps({
  status: { type: String, required: true },
  handedOver: { type: Boolean, default: false },
})

const { t } = useI18n()

const TONES = {
  draft: 'neutral',
  active: 'amber',
  paid: 'green',
  terminated: 'rose',
  refunded: 'slate',
  cancelled: 'neutral',
  swapped: 'slate',
}

const isHandedOver = computed(() => props.status === 'paid' && props.handedOver)
const tone = computed(() => TONES[props.status] ?? 'neutral')
</script>

<template>
  <Badge :tone="tone" :class="status === 'cancelled' ? 'line-through' : ''">
    <Check v-if="isHandedOver" class="h-3 w-3" aria-hidden="true" />
    {{ isHandedOver ? t('agreements.status.handedOver') : t(`agreements.status.${status}`) }}
  </Badge>
</template>
