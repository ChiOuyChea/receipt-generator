<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, CalendarClock, CalendarPlus, Plus } from 'lucide-vue-next'
import AgreementRowMenu from './AgreementRowMenu.vue'
import AgreementStatusBadge from './AgreementStatusBadge.vue'
import CopyPhoneButton from './CopyPhoneButton.vue'
import Badge from '../../components/ui/Badge.vue'
import Progress from '../../components/ui/Progress.vue'
import { listGridClass } from './listColumns'
import { dueStatus, hasSchedule, scheduleLabel } from './schedule'
import { formatIsoDate } from '../payments/paymentModel'
import { formatCents } from '../../lib/money'
import { formatRelativeDay, formatRelativeTime } from '../../lib/time'

// One agreement in the list (plan §5.2). Approved ones show how far the payments have got, and
// active ones get an inline "+ Payment", the fastest way to record one. Lists that ask for it
// (`menuColumn`) also get "⋯" with Buyer cancels on rows that allow it.
// Every row and the list header share one column layout (./listColumns), so columns line up. The
// agreement number is the link, stretched over the whole row; "+ Payment" and "Set" (schedule)
// sit above it. The payment schedule and next payment date are team only (Phase 7).

const props = defineProps({
  agreement: { type: Object, required: true },
  // Keep room for "+ Payment" on every row when any row in the list has it, so columns line up.
  actionColumn: { type: Boolean, default: false },
  // Show the buyer's phone as a "copy" button (the agreements list). The customer page leaves it
  // off: every row there has the same number, with its own copy button in the header.
  copyPhone: { type: Boolean, default: false },
  // Offer "⋯" (Buyer cancels) on rows that allow it, and keep room for it on every row. Off unless
  // the page handles `buyer-cancel` (the agreements list and the customer page).
  menuColumn: { type: Boolean, default: false },
})

const emit = defineEmits(['record-payment', 'set-schedule', 'buyer-cancel'])

const { t, locale } = useI18n()

const name = computed(() => props.agreement.buyerName?.trim() ?? '')
const phone = computed(() => props.agreement.buyerPhone?.trim() ?? '')
const buyer = computed(() => [props.agreement.buyerName, props.agreement.buyerPhone].filter(Boolean).join(' · '))
const price = computed(() => (props.agreement.totalPriceCents > 0 ? formatCents(props.agreement.totalPriceCents) : '—'))
const updated = computed(() => t('agreements.list.updated', { time: formatRelativeTime(props.agreement.updatedAt, locale.value) }))
const showsBalance = computed(() => ['active', 'paid'].includes(props.agreement.status) && props.agreement.totalPriceCents > 0)
const isPaid = computed(() => props.agreement.status === 'paid')
const balanceLine = computed(() =>
  isPaid.value
    ? t('payments.list.allPaid', { total: price.value })
    : t('payments.list.balance', {
        paid: formatCents(props.agreement.totalPaidCents),
        total: price.value,
        remaining: formatCents(props.agreement.remainingCents),
      }),
)
// Active: what is still owed is what matters. Otherwise: the price.
const amount = computed(() => (showsBalance.value && !isPaid.value ? formatCents(props.agreement.remainingCents) : price.value))
// The most pressing thing to do, as text + colour (plan §5.2 rows, §5.8). Clause 4 is binding,
// so it outranks the payment schedule, which is only the team's reminder (Phase 7 plan, §3.3).
const BADGE_ORDER = ['termination_eligible', 'delivery_overdue', 'reminder_due', 'awaiting_reply', 'payment_late', 'delivery_due_soon', 'payment_due_soon']
const attentionBadge = computed(() => {
  const a = props.agreement
  const flag = BADGE_ORDER.find((f) => a.attention?.includes(f))
  if (!flag) return null
  const tone = ['termination_eligible', 'delivery_overdue', 'payment_late'].includes(flag) ? 'rose' : 'orange'
  const days = a.nextPaymentDays ?? 0
  if (flag === 'payment_late') return { tone, label: t('schedule.badgeLate', { count: -days }, -days) }
  if (flag === 'payment_due_soon') return { tone, label: t('schedule.badgeDue', { count: days }, days) }
  return { tone, label: t(`lifecycle.badges.${flag}`, { date: formatIsoDate(flag === 'awaiting_reply' ? a.replyBy : a.deliveryDueOn) }) }
})

// Payment schedule (team only). Active agreements show their next payment date; drafts with a
// schedule start counting at approval; active ones without a schedule get "Set".
const scheduled = computed(() => hasSchedule(props.agreement.paymentEvery, props.agreement.paymentUnit))
const scheduleText = computed(() => scheduleLabel(t, props.agreement.paymentEvery, props.agreement.paymentUnit))
const canSetSchedule = computed(
  () => props.agreement.status === 'active' && !scheduled.value && Boolean(props.agreement.can?.update) && Boolean(props.agreement.editableFields?.includes('paymentSchedule')),
)
const next = computed(() => {
  const a = props.agreement
  if (a.status === 'active' && a.nextPaymentOn) return { date: formatIsoDate(a.nextPaymentOn), ...dueStatus(t, a.nextPaymentDays) }
  if (a.status === 'draft' && scheduled.value) return { date: '', text: t('schedule.startsAtApproval'), tone: 'later' }
  return null
})
const toneClass = (tone) =>
  tone === 'late' ? 'font-medium text-rose-700 dark:text-rose-300' : tone === 'soon' ? 'font-medium text-orange-700 dark:text-orange-300' : 'text-[#a0856e] dark:text-[#7a6050]'
const setButtonClass =
  'relative z-[2] inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-[#FFB22C] px-2.5 text-[#854836] transition-colors hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#3a2a10]'

const canPay = computed(() => Boolean(props.agreement.can?.record_payment))
const hasMenu = computed(() => props.menuColumn && Boolean(props.agreement.can?.buyer_cancel))
const hasActions = computed(() => canPay.value || hasMenu.value)
// A row with "+ Payment" always needs the column, even if the list forgot to ask for it.
const gridClass = computed(() => listGridClass(props.actionColumn || hasActions.value, props.menuColumn))
// The amount is what's left to pay on active agreements, otherwise the price (for screen readers).
const amountLabel = computed(() => (showsBalance.value && !isPaid.value ? t('payments.balance.remaining') : t('agreements.fields.totalPrice')))

const lastPaid = computed(() => {
  const last = props.agreement.lastPaymentOn
  if (!last) return t('payments.list.noPayments')
  return t('payments.list.lastPaid', { time: formatRelativeDay(last, locale.value) })
})
</script>

<template>
  <li
    class="relative isolate grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-4 transition-colors hover:bg-[#fff8ed] has-[a:focus-visible]:bg-[#fff8ed] dark:hover:bg-[#2d2420] dark:has-[a:focus-visible]:bg-[#2d2420] md:px-6"
    :class="gridClass"
  >
    <!-- Phones: number and amount share the first line, the model goes under them and "+ Payment"
         under the amount. Positions are explicit because grid items with only a row are placed
         before the others. From md up, the cells simply fill the columns in order. -->
    <div class="col-start-1 row-start-1 min-w-0 md:col-start-auto md:row-start-auto">
      <p class="flex flex-wrap items-center gap-2">
        <RouterLink
          :to="{ name: 'agreement', params: { id: agreement.id } }"
          class="rounded-sm font-semibold text-black after:absolute after:inset-0 after:z-[1] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[#FFB22C] dark:text-[#f7f7f7]"
        >
          {{ agreement.number }}
        </RouterLink>
        <AgreementStatusBadge :status="agreement.status" :handed-over="Boolean(agreement.handedOverOn)" />
        <Badge v-if="attentionBadge" :tone="attentionBadge.tone">{{ attentionBadge.label }}</Badge>
      </p>
      <!-- On the agreements list the phone number is a copy button; the name shrinks first. -->
      <p v-if="copyPhone && phone" class="mt-0.5 flex min-w-0 items-center text-sm text-[#6b5a50] dark:text-[#b09080]">
        <template v-if="name">
          <span class="min-w-0 truncate">{{ name }}</span>
          <span class="shrink-0 whitespace-pre" aria-hidden="true"> · </span>
        </template>
        <CopyPhoneButton :phone="phone" />
      </p>
      <p v-else class="mt-0.5 truncate text-sm" :class="buyer ? 'text-[#6b5a50] dark:text-[#b09080]' : 'italic text-[#a0856e]'">
        {{ buyer || t('agreements.list.noBuyer') }}
      </p>
    </div>
    <div class="col-start-1 row-start-2 min-w-0 md:col-span-1 md:col-start-auto md:row-start-auto" :class="hasActions ? '' : 'col-span-2'">
      <p class="truncate text-sm text-black dark:text-[#f7f7f7]">{{ agreement.model || t('agreements.list.noModel') }}</p>
      <template v-if="showsBalance">
        <Progress
          class="mt-1.5 max-w-64"
          :value="agreement.totalPaidCents"
          :max="agreement.totalPriceCents"
          :tone="agreement.status === 'paid' ? 'green' : 'amber'"
          :label="t('payments.balance.progressLabel')"
          :value-text="balanceLine"
        />
        <p class="mt-1 text-xs tabular-nums text-[#6b5a50] dark:text-[#b09080]">{{ balanceLine }}</p>
      </template>
    </div>
    <!-- Schedule: its own column from xl; below that it sits under the next payment date. -->
    <div class="hidden min-w-0 text-sm xl:block">
      <span class="sr-only">{{ t('schedule.label') }}: </span>
      <span v-if="scheduled" class="text-black dark:text-[#f7f7f7]">{{ scheduleText }}</span>
      <button v-else-if="canSetSchedule" type="button" :class="setButtonClass" :aria-label="t('schedule.setFor', { number: agreement.number })" @click="emit('set-schedule', agreement)">
        <CalendarPlus class="h-3.5 w-3.5" aria-hidden="true" />
        <span class="text-xs font-semibold">{{ t('schedule.set') }}</span>
      </button>
      <template v-else><span aria-hidden="true" class="text-[#a0856e]">—</span><span class="sr-only">{{ t('schedule.none') }}</span></template>
    </div>
    <div class="hidden min-w-0 text-sm md:block">
      <span class="sr-only">{{ t('schedule.next') }}: </span>
      <template v-if="next">
        <p v-if="next.date" class="font-medium tabular-nums text-black dark:text-[#f7f7f7]">{{ next.date }}</p>
        <p class="flex items-center gap-1 text-xs" :class="toneClass(next.tone)">
          <AlertTriangle v-if="next.tone === 'late'" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {{ next.text }}
        </p>
      </template>
      <template v-else>
        <span aria-hidden="true" class="text-[#a0856e]" :class="canSetSchedule ? 'hidden xl:inline' : ''">—</span><span class="sr-only">{{ t('schedule.none') }}</span>
      </template>
      <div v-if="scheduled || canSetSchedule" class="xl:hidden" :class="next ? 'mt-1' : ''">
        <p v-if="scheduled" class="text-xs text-[#6b5a50] dark:text-[#b09080]">
          <span class="sr-only">{{ t('schedule.label') }}: </span>{{ scheduleText }}
        </p>
        <button v-else-if="canSetSchedule" type="button" :class="setButtonClass" :aria-label="t('schedule.setFor', { number: agreement.number })" @click="emit('set-schedule', agreement)">
          <CalendarPlus class="h-3.5 w-3.5" aria-hidden="true" />
          <span class="text-xs font-semibold">{{ t('schedule.set') }}</span>
        </button>
      </div>
    </div>
    <div class="col-start-2 row-start-1 min-w-0 text-right md:col-start-auto md:row-start-auto">
      <p class="font-semibold tabular-nums text-black dark:text-[#f7f7f7]">
        <span class="sr-only">{{ amountLabel }} </span>{{ amount }}
      </p>
      <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ showsBalance ? lastPaid : updated }}</p>
    </div>
    <div v-if="hasActions" class="relative z-[2] col-start-2 row-start-2 flex justify-end gap-2 md:col-start-auto md:row-start-auto">
      <button
        v-if="canPay"
        type="button"
        class="inline-flex h-11 items-center gap-1 rounded-full border border-[#FFB22C] bg-[#fff8ed] px-3 text-sm font-semibold text-black transition-colors hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-2 dark:bg-[#2a1f15] dark:text-[#f7f7f7] md:h-9"
        :aria-label="t('payments.list.recordFor', { number: agreement.number })"
        :title="t('payments.list.recordFor', { number: agreement.number })"
        @click="emit('record-payment', agreement)"
      >
        <Plus class="h-4 w-4" aria-hidden="true" />
        <span class="hidden xl:inline">{{ t('payments.list.payment') }}</span>
      </button>
      <AgreementRowMenu v-if="hasMenu" :agreement="agreement" @buyer-cancel="emit('buyer-cancel', $event)" />
      <!-- Where other rows have "⋯": keeps "+ Payment" lined up down the list (from md, where it's a table). -->
      <span v-else-if="menuColumn" class="hidden h-9 w-9 shrink-0 md:block" aria-hidden="true" data-row-menu-spacer />
    </div>
    <!-- Phones: the next payment on its own line under the card. -->
    <div v-if="next || canSetSchedule" class="col-span-2 col-start-1 row-start-3 flex items-center gap-1.5 text-xs md:hidden">
      <CalendarClock class="h-3.5 w-3.5 shrink-0 text-[#854836] dark:text-[#FFB22C]" :class="next ? 'mt-px self-start' : ''" aria-hidden="true" />
      <!-- One run of text (kept on one line) so it reads and copies with its spaces. -->
      <p v-if="next" class="min-w-0 flex-1 text-[#6b5a50] dark:text-[#b09080]">
        <span v-if="next.date" class="text-black dark:text-[#f7f7f7]">{{ t('schedule.phoneNext', { date: next.date }) }}</span><template v-else>{{ scheduleText }}</template> · <span :class="toneClass(next.tone)">{{ next.text }}</span><template v-if="next.date"> · {{ scheduleText }}</template>
      </p>
      <button v-else type="button" :class="setButtonClass" :aria-label="t('schedule.setFor', { number: agreement.number })" @click="emit('set-schedule', agreement)">
        <span class="text-xs font-semibold">{{ t('schedule.setLong') }}</span>
      </button>
    </div>
  </li>
</template>
