<script setup>
import { computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, BadgeCheck, Clock3, FileSpreadsheet, ImageIcon, ImagePlus, Lock, Pencil, Plus, Send, Trash2, Undo2, Wallet } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import Button from '../../components/ui/Button.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import PaymentConfirmChip from './PaymentConfirmChip.vue'
import { formatIsoDate, paymentsToConfirm } from './paymentModel'
import { formatCents } from '../../lib/money'
import { formatRiel } from '../../lib/riel'
import { usePaymentsStore } from '../../stores/paymentsStore'
import { useSessionStore } from '../../stores/sessionStore'

// Payments tab (plan §5.4): date · amount · method · note · slip · balance after · recorded by,
// with Share confirmation · Edit · Delete on each row. The page owns the dialogs.
// Phase 8: each row says "Received ✓" or "To confirm"; the owner confirms there (or reviews them
// all), and staff see a lock on payments the owner confirmed, with "Add slip" still open.

const props = defineProps({
  agreement: { type: Object, required: true },
})

const emit = defineEmits(['record', 'edit', 'delete', 'confirmation', 'statement', 'slip', 'confirm', 'unconfirm', 'review', 'add-slips'])

const { t } = useI18n()
const store = usePaymentsStore()
const session = useSessionStore()

const items = computed(() => store.itemsFor(props.agreement.id))
const status = computed(() => store.statusFor(props.agreement.id))
const canRecord = computed(() => Boolean(props.agreement.can?.record_payment))
const isOwner = computed(() => session.can('payments.confirm'))
const toConfirm = computed(() => paymentsToConfirm(items.value))
const toConfirmCents = computed(() => toConfirm.value.reduce((sum, payment) => sum + payment.amountCents, 0))
// Locked by the owner's check (not by the agreement being closed or handed over).
const lockedByConfirmation = (payment) => Boolean(payment.confirmedAt) && !payment.can.update && Boolean(props.agreement.can?.change_payments)
const canOnlyAddSlips = (payment) => payment.can.add_slip && !payment.can.update

function load() {
  store.fetch(props.agreement.id).catch(() => {})
}

function methodLabel(payment) {
  if (!payment.method) return ''
  if (payment.method === 'other') return payment.methodOther || t('payments.methods.other')
  return t(`payments.methods.${payment.method}`)
}

onMounted(load)
watch(() => props.agreement.id, load)

// A change made elsewhere (e.g. approve + first payment) shows up without a reload.
watch(
  () => props.agreement.paymentCount,
  (count) => {
    if (status.value === 'ready' && count !== items.value.length) load()
  },
)
</script>

<template>
  <div class="space-y-4 p-4 sm:p-6">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p class="text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.panel.hint') }}</p>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" :disabled="!items.length" @click="emit('statement')">
          <FileSpreadsheet class="h-4 w-4" aria-hidden="true" />
          {{ t('payments.panel.statement') }}
        </Button>
        <Button v-if="canRecord" size="sm" @click="emit('record')">
          <Plus class="h-4 w-4" aria-hidden="true" />
          {{ t('payments.panel.record') }}
        </Button>
      </div>
    </div>

    <div v-if="status === 'loading'" class="space-y-2" :aria-label="t('ui.loading')">
      <Skeleton v-for="n in 3" :key="n" class="h-12 w-full" />
    </div>

    <div v-else-if="status === 'error'" class="flex flex-col items-center gap-3 py-8 text-center" role="alert">
      <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
      <p class="font-semibold">{{ t('payments.panel.loadFailed') }}</p>
      <Button variant="outline" @click="load">{{ t('team.retry') }}</Button>
    </div>

    <EmptyState v-else-if="!items.length" :icon="Wallet" :title="t('payments.panel.emptyTitle')" :description="t('payments.panel.emptyDescription')">
      <Button v-if="canRecord" @click="emit('record')">
        <Plus class="h-4 w-4" aria-hidden="true" />
        {{ t('payments.panel.recordFirst') }}
      </Button>
    </EmptyState>

    <template v-else>
      <!-- Owner: what's left to check on this agreement. -->
      <div
        v-if="isOwner && toConfirm.length"
        class="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between"
        role="status"
        data-to-confirm-banner
      >
        <p class="flex items-start gap-2">
          <Clock3 class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {{ t('payments.confirm.banner', { count: toConfirm.length, amount: formatCents(toConfirmCents) }, toConfirm.length) }}
        </p>
        <Button size="sm" class="h-11 shrink-0 bg-emerald-700 text-white hover:bg-emerald-800 sm:h-9" @click="emit('review')">
          <BadgeCheck class="h-4 w-4" aria-hidden="true" />
          {{ t('payments.confirm.review', { count: toConfirm.length }, toConfirm.length) }}
        </Button>
      </div>

      <!-- Wide screens: a table. -->
      <div class="hidden overflow-x-auto rounded-lg border border-[#eadfce] dark:border-[#3d2e28] md:block">
        <table class="w-full text-sm">
          <caption class="sr-only">{{ t('payments.panel.caption', { number: agreement.number }) }}</caption>
          <thead class="bg-[#fff8ed] text-left text-xs font-semibold text-[#6b5a50] dark:bg-[#2a1f15] dark:text-[#b09080]">
            <tr>
              <th scope="col" class="px-3 py-2">#</th>
              <th scope="col" class="px-3 py-2">{{ t('payments.panel.date') }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('payments.panel.amount') }}</th>
              <th scope="col" class="px-3 py-2">{{ t('payments.confirm.column') }}</th>
              <th scope="col" class="px-3 py-2">{{ t('payments.panel.method') }}</th>
              <th scope="col" class="px-3 py-2">{{ t('payments.panel.note') }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('payments.panel.balanceAfter') }}</th>
              <th scope="col" class="px-3 py-2">{{ t('payments.panel.by') }}</th>
              <th scope="col" class="px-3 py-2 text-right"><span class="sr-only">{{ t('payments.panel.actions') }}</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]">
            <tr v-for="payment in items" :key="payment.id" class="align-middle" :data-payment-id="payment.id">
              <td class="px-3 py-2.5 font-semibold tabular-nums text-[#6b5a50] dark:text-[#b09080]">{{ payment.number }}</td>
              <td class="whitespace-nowrap px-3 py-2.5 tabular-nums">{{ formatIsoDate(payment.paidOn) }}</td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                {{ formatCents(payment.amountCents) }}
                <span v-if="payment.currency === 'KHR'" class="block text-xs font-normal text-[#6b5a50] dark:text-[#b09080]">{{ formatRiel(payment.amountKhr) }}</span>
              </td>
              <td class="whitespace-nowrap px-3 py-2.5">
                <span class="flex flex-col items-start gap-1">
                  <PaymentConfirmChip :payment="payment" />
                  <button
                    v-if="payment.can.confirm"
                    type="button"
                    class="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-600 px-2 text-xs! font-semibold! text-emerald-800 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:border-emerald-500 dark:text-emerald-200 dark:hover:bg-emerald-900/30"
                    :aria-label="t('payments.confirm.actionFor', { number: payment.number })"
                    data-confirm-payment
                    @click="emit('confirm', payment)"
                  >
                    <BadgeCheck class="h-3.5 w-3.5" aria-hidden="true" />
                    {{ t('payments.confirm.actionShort') }}
                  </button>
                </span>
              </td>
              <td class="px-3 py-2.5"><Badge v-if="payment.method" tone="neutral">{{ methodLabel(payment) }}</Badge></td>
              <td class="max-w-56 px-3 py-2.5">
                <span class="flex items-center gap-2">
                  <button
                    v-if="payment.hasSlip"
                    type="button"
                    class="inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-md bg-[#eef3fb] px-1.5 text-xs font-semibold tabular-nums text-[#2c4a75] hover:ring-2 hover:ring-[#FFB22C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:bg-[#1e2a3b] dark:text-[#9bb8e0]"
                    :aria-label="t('payments.panel.viewSlip', { number: payment.number, count: payment.slips.length }, payment.slips.length)"
                    @click="emit('slip', payment)"
                  >
                    <ImageIcon class="h-4 w-4" aria-hidden="true" />
                    <span v-if="payment.slips.length > 1" aria-hidden="true">{{ payment.slips.length }}</span>
                  </button>
                  <span class="truncate text-[#6b5a50] dark:text-[#b09080]" :title="payment.note">{{ payment.note }}</span>
                </span>
              </td>
              <td class="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{{ formatCents(payment.remainingAfterCents) }}</td>
              <td class="whitespace-nowrap px-3 py-2.5 text-[#6b5a50] dark:text-[#b09080]">{{ payment.createdBy }}</td>
              <td class="whitespace-nowrap px-2 py-1.5 text-right">
                <button
                  type="button"
                  class="inline-grid h-9 w-9 place-items-center rounded-md text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
                  :aria-label="t('payments.panel.shareConfirmation', { number: payment.number })"
                  :title="t('payments.panel.shareConfirmation', { number: payment.number })"
                  @click="emit('confirmation', payment)"
                >
                  <Send class="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  v-if="canOnlyAddSlips(payment)"
                  type="button"
                  class="inline-grid h-9 w-9 place-items-center rounded-md text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
                  :aria-label="t('payments.addSlips.actionFor', { number: payment.number })"
                  :title="t('payments.addSlips.actionFor', { number: payment.number })"
                  data-add-slips
                  @click="emit('add-slips', payment)"
                >
                  <ImagePlus class="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  v-if="payment.can.unconfirm"
                  type="button"
                  class="inline-grid h-9 w-9 place-items-center rounded-md text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
                  :aria-label="t('payments.unconfirm.actionFor', { number: payment.number })"
                  :title="t('payments.unconfirm.actionFor', { number: payment.number })"
                  data-unconfirm-payment
                  @click="emit('unconfirm', payment)"
                >
                  <Undo2 class="h-4 w-4" aria-hidden="true" />
                </button>
                <span
                  v-if="lockedByConfirmation(payment)"
                  class="inline-grid h-9 w-9 place-items-center text-emerald-700 dark:text-emerald-300"
                  :title="t('payments.confirm.lockedHint')"
                  data-confirm-lock
                >
                  <Lock class="h-4 w-4" aria-hidden="true" />
                  <span class="sr-only">{{ t('payments.confirm.lockedHint') }}</span>
                </span>
                <button
                  v-if="payment.can.update"
                  type="button"
                  class="inline-grid h-9 w-9 place-items-center rounded-md text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
                  :aria-label="t('payments.panel.edit', { number: payment.number })"
                  :title="t('payments.panel.edit', { number: payment.number })"
                  @click="emit('edit', payment)"
                >
                  <Pencil class="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  v-if="payment.can.delete"
                  type="button"
                  class="inline-grid h-9 w-9 place-items-center rounded-md text-rose-700 hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-rose-300 dark:hover:bg-rose-900/20"
                  :aria-label="t('payments.panel.delete', { number: payment.number })"
                  :title="t('payments.panel.delete', { number: payment.number })"
                  @click="emit('delete', payment)"
                >
                  <Trash2 class="h-4 w-4" aria-hidden="true" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Phones: one card per payment. -->
      <ul class="space-y-3 md:hidden">
        <li v-for="payment in items" :key="payment.id" class="rounded-lg border border-[#eadfce] p-3 dark:border-[#3d2e28]" :data-payment-id="payment.id">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">#{{ payment.number }} · {{ formatIsoDate(payment.paidOn) }}<template v-if="payment.createdBy"> · {{ payment.createdBy }}</template></p>
              <p class="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                {{ formatCents(payment.amountCents) }}
                <span v-if="payment.currency === 'KHR'" class="text-sm font-normal text-[#6b5a50] dark:text-[#b09080]">· {{ formatRiel(payment.amountKhr) }}</span>
              </p>
            </div>
            <div class="flex flex-col items-end gap-1">
              <Badge v-if="payment.method" tone="neutral">{{ methodLabel(payment) }}</Badge>
              <PaymentConfirmChip :payment="payment" />
            </div>
          </div>
          <p v-if="payment.note" class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ payment.note }}</p>
          <p class="mt-1 text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.panel.balanceAfterLine', { amount: formatCents(payment.remainingAfterCents) }) }}</p>
          <p v-if="lockedByConfirmation(payment)" class="mt-1 flex items-center gap-1 text-xs text-emerald-800 dark:text-emerald-200" data-confirm-lock>
            <Lock class="h-3.5 w-3.5" aria-hidden="true" />
            {{ t('payments.confirm.lockedHint') }}
          </p>
          <div class="mt-2 flex flex-wrap gap-2">
            <Button
              v-if="payment.can.confirm"
              size="sm"
              class="h-11 bg-emerald-700 text-white hover:bg-emerald-800"
              :aria-label="t('payments.confirm.actionFor', { number: payment.number })"
              data-confirm-payment
              @click="emit('confirm', payment)"
            >
              <BadgeCheck class="h-4 w-4" aria-hidden="true" />
              {{ t('payments.confirm.action') }}
            </Button>
            <Button variant="outline" size="sm" class="h-11" @click="emit('confirmation', payment)">
              <Send class="h-4 w-4" aria-hidden="true" />
              {{ t('payments.panel.confirmationShort') }}
            </Button>
            <Button
              v-if="payment.hasSlip"
              variant="outline"
              size="sm"
              class="h-11"
              :aria-label="t('payments.panel.viewSlip', { number: payment.number, count: payment.slips.length }, payment.slips.length)"
              @click="emit('slip', payment)"
            >
              <ImageIcon class="h-4 w-4" aria-hidden="true" />
              {{ t('payments.panel.slipShort', { count: payment.slips.length }, payment.slips.length) }}
            </Button>
            <Button v-if="canOnlyAddSlips(payment)" variant="outline" size="sm" class="h-11" data-add-slips @click="emit('add-slips', payment)">
              <ImagePlus class="h-4 w-4" aria-hidden="true" />
              {{ t('payments.addSlips.short') }}
            </Button>
            <Button
              v-if="payment.can.unconfirm"
              variant="ghost"
              size="sm"
              class="h-11"
              :aria-label="t('payments.unconfirm.actionFor', { number: payment.number })"
              data-unconfirm-payment
              @click="emit('unconfirm', payment)"
            >
              <Undo2 class="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button v-if="payment.can.update" variant="ghost" size="sm" class="h-11" :aria-label="t('payments.panel.edit', { number: payment.number })" @click="emit('edit', payment)">
              <Pencil class="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button v-if="payment.can.delete" variant="ghost" size="sm" class="h-11 text-rose-700 dark:text-rose-300" :aria-label="t('payments.panel.delete', { number: payment.number })" @click="emit('delete', payment)">
              <Trash2 class="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </li>
      </ul>

      <p v-if="!agreement.can?.change_payments" class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.panel.locked') }}</p>
    </template>
  </div>
</template>
