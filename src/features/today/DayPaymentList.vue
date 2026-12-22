<script setup>
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { BadgeCheck, ExternalLink, ImageIcon, ImagePlus, Lock, MoreHorizontal, Pencil, Send, Trash2, Undo2, Wallet } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import DropdownMenu from '../../components/ui/DropdownMenu.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import PaymentConfirmChip from '../payments/PaymentConfirmChip.vue'
import { filterPayments } from './dayModel'
import { formatIsoDate, paymentsToConfirm } from '../payments/paymentModel'
import { formatCents } from '../../lib/money'
import { formatRiel } from '../../lib/riel'
import { formatClock } from '../../lib/time'

// The day's payments (plan-phase8-today.md §4.2), newest first: amount, method, slips, which
// agreement, the ledger line, and whether the owner has confirmed it. Filters: status here, method
// from the chips above. The owner confirms a row, reviews them, or confirms them all at once.

const props = defineProps({
  payments: { type: Array, required: true },
  // The method chip chosen above ('' = all).
  method: { type: String, default: '' },
  canConfirm: { type: Boolean, default: false },
  offline: { type: Boolean, default: false },
  // More payments than listed (the server lists 500 a day).
  limited: { type: Boolean, default: false },
})

// action: 'open' | 'slips' | 'share' | 'edit' | 'delete' | 'unconfirm' | 'add-slips'
const emit = defineEmits(['confirm', 'confirm-all', 'action', 'clear-method'])

const { t } = useI18n()
const status = shallowRef('all')

const byMethod = computed(() => filterPayments(props.payments, { method: props.method }))
const shown = computed(() => filterPayments(byMethod.value, { status: status.value }))
const open = computed(() => paymentsToConfirm(byMethod.value).filter((payment) => payment.can.confirm))
const openCents = computed(() => open.value.reduce((sum, payment) => sum + payment.amountCents, 0))
const methodName = computed(() => (!props.method ? '' : props.method === 'none' ? t('today.totals.noMethod') : t(`payments.methods.${props.method}`)))
const filters = computed(() => [
  { value: 'all', label: t('today.payments.all'), count: byMethod.value.length },
  { value: 'open', label: t('today.payments.open'), count: byMethod.value.filter((payment) => !payment.confirmedAt).length },
  { value: 'received', label: t('today.payments.received'), count: byMethod.value.filter((payment) => payment.confirmedAt).length },
])
const confirmAllLabel = computed(() =>
  methodName.value
    ? t('today.payments.confirmAllMethod', { count: open.value.length, method: methodName.value, amount: formatCents(openCents.value) }, open.value.length)
    : t('today.payments.confirmAll', { count: open.value.length, amount: formatCents(openCents.value) }, open.value.length),
)

const time = formatClock
const methodLabel = (payment) => (!payment.method ? '' : payment.method === 'other' ? payment.methodOther || t('payments.methods.other') : t(`payments.methods.${payment.method}`))
const lockedForMe = (payment) => Boolean(payment.confirmedAt) && !payment.can.update && payment.can.add_slip
const agreementLine = (payment) => [payment.agreement?.number, payment.agreement?.buyerName, payment.agreement?.model].filter(Boolean).join(' · ')

function act(name, payment, close) {
  close?.()
  emit('action', name, payment)
}

const item = 'flex w-full min-w-52 items-center gap-2 px-3 py-2.5 text-sm hover:bg-[#fff8ed] dark:hover:bg-[#2d2420]'
</script>

<template>
  <section class="rounded-xl border border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]" :aria-label="t('today.payments.title')">
    <div class="flex flex-col gap-3 border-b border-[#eadfce] p-4 dark:border-[#3d2e28] sm:flex-row sm:items-center sm:justify-between">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <h2 class="text-base font-bold text-black dark:text-[#f7f7f7]">{{ t('today.payments.title') }}</h2>
        <button
          v-if="method"
          type="button"
          class="inline-flex h-8 items-center gap-1 rounded-full bg-[#854836] px-3 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
          :aria-label="t('today.payments.clearMethod', { method: methodName })"
          @click="emit('clear-method')"
        >
          <span class="text-xs font-semibold">{{ methodName }} ✕</span>
        </button>
        <div class="flex gap-1 text-xs font-semibold" role="group" :aria-label="t('today.payments.filter')">
          <button
            v-for="filter in filters"
            :key="filter.value"
            type="button"
            class="inline-flex h-8 items-center gap-1 rounded-full border px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
            :class="
              status === filter.value
                ? 'border-[#FFB22C] bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
                : 'border-[#eadfce] text-[#6b5a50] hover:bg-[#fff8ed] dark:border-[#3d2e28] dark:text-[#b09080] dark:hover:bg-[#2d2420]'
            "
            :aria-pressed="status === filter.value"
            :data-payment-filter="filter.value"
            @click="status = filter.value"
          >
            {{ filter.label }} <span class="tabular-nums opacity-70">{{ filter.count }}</span>
          </button>
        </div>
      </div>
      <button
        v-if="canConfirm && open.length > 1"
        type="button"
        class="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-md border border-emerald-600 px-3 text-emerald-800 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-50 dark:border-emerald-500 dark:text-emerald-200 dark:hover:bg-emerald-900/30"
        :disabled="offline"
        :title="offline ? t('today.offline.needsConnection') : undefined"
        data-confirm-all
        @click="emit('confirm-all', open)"
      >
        <BadgeCheck class="h-4 w-4" aria-hidden="true" />
        <span class="text-sm font-semibold">{{ confirmAllLabel }}</span>
      </button>
    </div>

    <EmptyState
      v-if="!shown.length"
      :icon="Wallet"
      :title="payments.length ? t('today.payments.noneFiltered') : t('today.payments.none')"
      :description="payments.length ? '' : t('today.payments.noneHint')"
    />

    <ul v-else class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]">
      <li v-for="payment in shown" :key="payment.id" class="flex flex-wrap gap-x-3 gap-y-2 p-4 sm:flex-nowrap" :data-day-payment="payment.id">
        <span class="w-12 shrink-0 pt-0.5 text-sm tabular-nums text-[#a0856e] dark:text-[#7a6050]">{{ time(payment.createdAt) }}</span>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
              <template v-if="payment.currency === 'KHR' && payment.amountKhr">{{ formatRiel(payment.amountKhr) }} <span class="text-xs font-normal text-[#6b5a50] dark:text-[#b09080]">= {{ formatCents(payment.amountCents) }}</span></template>
              <template v-else>{{ formatCents(payment.amountCents) }}</template>
            </span>
            <Badge v-if="payment.method" tone="neutral">{{ methodLabel(payment) }}</Badge>
            <button
              v-if="payment.hasSlip"
              type="button"
              class="inline-flex h-7 items-center gap-1 rounded-md bg-[#eef3fb] px-1.5 text-[#2c4a75] hover:ring-2 hover:ring-[#FFB22C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:bg-[#1e2a3b] dark:text-[#9bb8e0]"
              :aria-label="t('payments.panel.viewSlip', { number: payment.number, count: payment.slips.length }, payment.slips.length)"
              @click="act('slips', payment)"
            >
              <ImageIcon class="h-4 w-4" aria-hidden="true" />
              <span v-if="payment.slips.length > 1" class="text-xs font-semibold tabular-nums" aria-hidden="true">{{ payment.slips.length }}</span>
            </button>
          </div>
          <RouterLink
            v-if="payment.agreement"
            :to="{ name: 'agreement', params: { id: payment.agreement.id } }"
            class="mt-0.5 block truncate text-sm font-medium text-black hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#f7f7f7]"
          >
            {{ agreementLine(payment) }}
          </RouterLink>
          <p class="mt-0.5 text-xs text-[#6b5a50] dark:text-[#b09080]">
            {{ t('today.payments.ledger', { number: payment.number, left: formatCents(payment.remainingAfterCents ?? 0), name: payment.createdBy || t('agreements.activity.system') }) }}
            <template v-if="payment.backDated">
              · <span class="font-semibold text-orange-800 dark:text-orange-200" :title="t('today.payments.backDatedHint')">{{ t('today.payments.backDated', { date: formatIsoDate(payment.paidOn) }) }}</span>
            </template>
          </p>
          <p v-if="payment.note" class="mt-0.5 truncate text-xs italic text-[#6b5a50] dark:text-[#b09080]" :title="payment.note">“{{ payment.note }}”</p>
        </div>

        <div class="flex w-full items-center justify-between gap-2 pl-15 sm:w-auto sm:shrink-0 sm:flex-col sm:items-end sm:justify-start sm:pl-0">
          <PaymentConfirmChip :payment="payment" />
          <div class="flex items-center gap-1">
            <button
              v-if="payment.can.confirm"
              type="button"
              class="inline-flex h-10 items-center gap-1 rounded-md bg-emerald-700 px-3 text-white hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-50 sm:h-9"
              :disabled="offline"
              :title="offline ? t('today.offline.needsConnection') : undefined"
              :aria-label="t('payments.confirm.actionFor', { number: payment.number })"
              data-confirm-payment
              @click="emit('confirm', payment)"
            >
              <BadgeCheck class="h-4 w-4" aria-hidden="true" />
              <span class="text-xs font-semibold sm:text-sm">{{ t('payments.confirm.actionShort') }}</span>
            </button>
            <span v-else-if="lockedForMe(payment)" class="grid h-9 w-9 place-items-center text-emerald-700 dark:text-emerald-300" :title="t('payments.confirm.lockedHint')" data-confirm-lock>
              <Lock class="h-4 w-4" aria-hidden="true" />
              <span class="sr-only">{{ t('payments.confirm.lockedHint') }}</span>
            </span>
            <DropdownMenu>
              <template #trigger="{ open: menuOpen }">
                <button
                  type="button"
                  class="grid h-10 w-10 place-items-center rounded-md text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420] sm:h-9 sm:w-9"
                  :aria-label="t('today.payments.more', { number: payment.number })"
                  :aria-expanded="menuOpen"
                  data-payment-menu
                >
                  <MoreHorizontal class="h-4 w-4" aria-hidden="true" />
                </button>
              </template>
              <template #default="{ close }">
                <div class="text-sm">
                <button v-if="payment.agreement" type="button" :class="item" @click="act('open', payment, close)">
                  <ExternalLink class="h-4 w-4 text-[#854836]" aria-hidden="true" />
                  {{ t('today.payments.openAgreement') }}
                </button>
                <button type="button" :class="item" :disabled="offline" @click="act('share', payment, close)">
                  <Send class="h-4 w-4 text-[#854836]" aria-hidden="true" />
                  {{ t('today.payments.share') }}
                </button>
                <button v-if="lockedForMe(payment)" type="button" :class="item" :disabled="offline" data-menu-add-slips @click="act('add-slips', payment, close)">
                  <ImagePlus class="h-4 w-4 text-[#854836]" aria-hidden="true" />
                  {{ t('payments.addSlips.title') }}
                </button>
                <button v-if="payment.can.update" type="button" :class="item" :disabled="offline" data-menu-edit @click="act('edit', payment, close)">
                  <Pencil class="h-4 w-4 text-[#854836]" aria-hidden="true" />
                  {{ t('today.payments.edit') }}
                </button>
                <button v-if="payment.can.unconfirm" type="button" :class="item" :disabled="offline" data-menu-unconfirm @click="act('unconfirm', payment, close)">
                  <Undo2 class="h-4 w-4 text-[#854836]" aria-hidden="true" />
                  {{ t('payments.unconfirm.confirm') }}
                </button>
                <button v-if="payment.can.delete" type="button" :class="[item, 'text-rose-700 dark:text-rose-300']" :disabled="offline" data-menu-delete @click="act('delete', payment, close)">
                  <Trash2 class="h-4 w-4" aria-hidden="true" />
                  {{ t('today.payments.delete') }}
                </button>
                </div>
              </template>
            </DropdownMenu>
          </div>
        </div>
      </li>
    </ul>

    <p v-if="limited" class="border-t border-[#eadfce] p-3 text-xs text-[#a0856e] dark:border-[#3d2e28] dark:text-[#7a6050]">{{ t('today.payments.limited') }}</p>
  </section>
</template>
