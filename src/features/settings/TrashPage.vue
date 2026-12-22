<script setup>
import { computed, onMounted, reactive, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, ArchiveRestore, Trash2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import Tabs from '../../components/ui/Tabs.vue'
import AgreementStatusBadge from '../agreements/AgreementStatusBadge.vue'
import { formatIsoDate } from '../payments/paymentModel'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { formatCents } from '../../lib/money'
import { formatRelativeTime } from '../../lib/time'

// Trash (plan §5.7, owner): deleted agreements and receipts. Restore puts one back exactly as it
// was; "Delete forever" needs the number typed, because it can't be undone.

const { t, locale } = useI18n()

const state = shallowRef('loading')
const tab = shallowRef('agreements')
const items = reactive({ agreements: [], receipts: [] })
const busyId = shallowRef(null)
const forever = reactive({ open: false, kind: '', item: null, busy: false })

const tabs = computed(() => [
  { value: 'agreements', label: t('trash.agreements'), count: items.agreements.length },
  { value: 'receipts', label: t('trash.receipts'), count: items.receipts.length },
])
const rows = computed(() => items[tab.value])

const loadApis = () => import('../../api/endpoints')

async function load() {
  state.value = 'loading'
  try {
    const { trashApi } = await loadApis()
    const data = await trashApi.list()
    items.agreements = data.agreements
    items.receipts = data.receipts
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
}

function label(kind, item) {
  return kind === 'agreements' ? item.number : item.receipt_number
}

async function restore(kind, item) {
  busyId.value = item.id
  try {
    const { agreementsApi, receiptsApi } = await loadApis()
    await (kind === 'agreements' ? agreementsApi.restore(item.id) : receiptsApi.restore(item.id))
    items[kind] = items[kind].filter((row) => row.id !== item.id)
    showToast({ type: 'success', title: t('trash.restored', { number: label(kind, item) }) })
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    busyId.value = null
  }
}

function askForever(kind, item) {
  Object.assign(forever, { open: true, kind, item, busy: false })
}

async function deleteForever() {
  const { kind, item } = forever
  forever.busy = true
  try {
    const { trashApi } = await loadApis()
    await (kind === 'agreements' ? trashApi.destroyAgreement(item.id) : trashApi.destroyReceipt(item.id))
    items[kind] = items[kind].filter((row) => row.id !== item.id)
    forever.open = false
    showToast({ type: 'success', title: t('trash.deletedForever', { number: label(kind, item) }) })
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    forever.busy = false
  }
}

const foreverDescription = computed(() => {
  const { kind, item } = forever
  if (!item) return ''
  return kind === 'agreements'
    ? t('trash.foreverAgreement', { number: item.number, count: item.payment_count }, item.payment_count)
    : t('trash.foreverReceipt', { number: item.receipt_number })
})

onMounted(load)
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-10 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto max-w-4xl">
      <h1 class="text-2xl font-bold">{{ t('trash.title') }}</h1>
      <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('trash.description') }}</p>

      <Card class="mt-6 overflow-hidden">
        <Tabs v-model="tab" :tabs="tabs" :label="t('trash.title')" class="[&>[role=tablist]]:px-2 sm:[&>[role=tablist]]:px-4">
          <div v-if="state === 'loading'" class="space-y-3 p-4 sm:p-6">
            <Skeleton v-for="n in 3" :key="n" class="h-12 w-full" />
          </div>
          <div v-else-if="state === 'error'" class="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert">
            <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
            <p class="font-semibold">{{ t('trash.loadFailed') }}</p>
            <Button variant="outline" @click="load">{{ t('team.retry') }}</Button>
          </div>
          <EmptyState v-else-if="!rows.length" :icon="Trash2" :title="t('trash.emptyTitle')" :description="t('trash.emptyDescription')" />
          <ul v-else class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]">
            <li v-for="item in rows" :key="item.id" class="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-2">
                  <span class="font-semibold">{{ label(tab, item) }}</span>
                  <AgreementStatusBadge v-if="tab === 'agreements'" :status="item.status" />
                </p>
                <p class="mt-0.5 truncate text-sm text-[#6b5a50] dark:text-[#b09080]">
                  <template v-if="tab === 'agreements'">
                    {{ [item.model, item.buyer_name].filter(Boolean).join(' · ') || '—' }} ·
                    {{ t('trash.paidOf', { paid: formatCents(item.total_paid_cents), total: formatCents(item.total_price_cents ?? 0) }) }}
                  </template>
                  <template v-else>
                    {{ [item.customer_name, item.phone].filter(Boolean).join(' · ') || '—' }} · {{ formatCents(item.final_total_cents ?? 0) }} · {{ formatIsoDate(item.issued_on) }}
                  </template>
                </p>
                <p class="mt-0.5 text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('trash.deletedAgo', { time: formatRelativeTime(item.deleted_at, locale) }) }}</p>
              </div>
              <div class="flex shrink-0 gap-2">
                <Button variant="outline" size="sm" class="h-11 sm:h-9" :disabled="busyId === item.id" @click="restore(tab, item)">
                  <ArchiveRestore class="h-4 w-4" aria-hidden="true" />
                  {{ t('trash.restore') }}
                </Button>
                <Button variant="ghost" size="sm" class="h-11 text-rose-700 dark:text-rose-300 sm:h-9" :disabled="busyId === item.id" @click="askForever(tab, item)">
                  <Trash2 class="h-4 w-4" aria-hidden="true" />
                  {{ t('trash.deleteForever') }}
                </Button>
              </div>
            </li>
          </ul>
        </Tabs>
      </Card>
    </div>

    <ConfirmDialog
      v-model:open="forever.open"
      :title="t('trash.foreverTitle')"
      :description="foreverDescription"
      :confirm-label="t('trash.deleteForever')"
      :confirm-text="forever.item ? label(forever.kind, forever.item) : ''"
      destructive
      :loading="forever.busy"
      @confirm="deleteForever"
    />
  </main>
</template>
