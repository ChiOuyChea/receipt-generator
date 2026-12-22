<script setup>
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { Copy, ExternalLink, Link2, Link2Off, Loader2, Share2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import { copyText } from './lifecycle/reminderMessage'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { useAgreementsStore } from '../../stores/agreementsStore'

// Buyer link (Phase 6): a private page the buyer can open any time to see the terms, what's paid
// and what's left. Off until turned on; turning it off kills the link for good.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  agreement: { type: Object, default: null },
})

const emit = defineEmits(['changed'])

const { t } = useI18n()
const store = useAgreementsStore()
const busy = shallowRef(false)

const link = computed(() => {
  const token = props.agreement?.shareToken
  if (!token || typeof window === 'undefined') return ''
  return `${window.location.origin}${window.location.pathname}#/s/${token}`
})
const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

async function toggle(on) {
  busy.value = true
  try {
    await store.transition(props.agreement.id, on ? 'share' : 'unshare')
    emit('changed')
    showToast({ type: 'success', title: on ? t('buyerLink.turnedOn') : t('buyerLink.turnedOff') })
  } catch (error) {
    const fields = error.response?.data?.errors
    showToast({ type: 'error', title: fields ? Object.values(fields).flat()[0] : errorMessage(error, t) })
  } finally {
    busy.value = false
  }
}

async function copyLink() {
  const copied = await copyText(link.value)
  showToast(copied ? { type: 'success', title: t('buyerLink.copied') } : { type: 'error', title: t('lifecycle.toast.copyFailed') })
}

async function shareLink() {
  try {
    await navigator.share({ title: props.agreement.number, url: link.value })
  } catch {
    // Closed the share sheet.
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="t('buyerLink.title', { number: agreement?.number ?? '' })" :description="t('buyerLink.description')" sheet-on-mobile :dismissible="!busy">
    <div v-if="agreement" class="space-y-4">
      <ul class="space-y-1.5 rounded-lg bg-[#fff8ed] p-3 text-sm text-black dark:bg-[#2a1f15] dark:text-[#f7f7f7]">
        <li>✓ {{ t('buyerLink.shows') }}</li>
        <li>✗ {{ t('buyerLink.hides') }}</li>
      </ul>

      <template v-if="link">
        <div>
          <label for="buyer-link" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('buyerLink.label') }}</label>
          <div class="flex gap-2">
            <input
              id="buyer-link"
              :value="link"
              readonly
              class="h-10 min-w-0 flex-1 rounded-md border border-[#eadfce] bg-white px-3 text-sm text-black outline-none focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7]"
              @focus="$event.target.select()"
            />
            <Button @click="copyLink">
              <Copy class="h-4 w-4" aria-hidden="true" />
              {{ t('buyerLink.copy') }}
            </Button>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button v-if="canShare" variant="outline" size="sm" class="h-10" @click="shareLink">
            <Share2 class="h-4 w-4" aria-hidden="true" />
            {{ t('agreements.share.share') }}
          </Button>
          <a
            :href="link"
            target="_blank"
            rel="noopener"
            class="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#eadfce] px-3 text-sm font-medium text-black hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:border-[#3d2e28] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
          >
            <ExternalLink class="h-4 w-4" aria-hidden="true" />
            {{ t('buyerLink.open') }}
          </a>
          <Button variant="ghost" size="sm" class="ml-auto h-10 text-rose-700 dark:text-rose-300" :disabled="busy" @click="toggle(false)">
            <Loader2 v-if="busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <Link2Off v-else class="h-4 w-4" aria-hidden="true" />
            {{ t('buyerLink.turnOff') }}
          </Button>
        </div>
        <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('buyerLink.offHint') }}</p>
      </template>

      <div v-else class="flex flex-col items-start gap-3">
        <p class="text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('buyerLink.offState') }}</p>
        <Button :disabled="busy" @click="toggle(true)">
          <Loader2 v-if="busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
          <Link2 v-else class="h-4 w-4" aria-hidden="true" />
          {{ t('buyerLink.turnOn') }}
        </Button>
      </div>
    </div>
  </Dialog>
</template>
