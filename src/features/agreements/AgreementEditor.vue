<script setup>
import { computed, onBeforeUnmount, onMounted, provide, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { AlertCircle, ArrowLeft, CheckCircle2, CloudOff, Eye, FileText, Loader2, Lock, ShieldCheck } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import Dialog from '../../components/ui/Dialog.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import AgreementForm from './AgreementForm.vue'
import AgreementDocument from './AgreementDocument.vue'
import AgreementStatusBadge from './AgreementStatusBadge.vue'
import ApproveAgreementDialog from './ApproveAgreementDialog.vue'
import CompletenessMeter from './CompletenessMeter.vue'
import DocumentShareActions from './DocumentShareActions.vue'
import ScaledDocument from './ScaledDocument.vue'
import { AgreementEditorKey } from './editorContext'
import { useAgreementEditor } from './useAgreementEditor'
import { useDocumentShop } from './useDocumentShop'
import { latestTemplateVersion, loadTemplates } from './template'
import { useAgreementsStore } from '../../stores/agreementsStore'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { formatDateElderly } from '../../lib/utils'
import { parseIsoDate } from '../../lib/receiptNumber'
import { formatRelativeTime } from '../../lib/time'

// Create or edit an agreement (plan §5.3). Desktop: form left, live A4 preview right.
// Phones: one column, preview in a sheet, sticky Preview / Approve bar.

const props = defineProps({
  id: { type: String, default: null },
})

const emit = defineEmits(['created'])

const { t, locale } = useI18n()
const router = useRouter()
const shop = useDocumentShop()
// A new agreement started from a customer's page arrives with the buyer in the URL.
const route = useRoute()
const editor = useAgreementEditor({
  id: props.id,
  onCreated: (agreement) => emit('created', agreement),
  prefill: props.id ? null : { buyerName: route.query.buyer_name, buyerPhone: route.query.buyer_phone },
})
provide(AgreementEditorKey, editor)
const agreementsStore = useAgreementsStore()

const isApproveOpen = shallowRef(false)
const isPreviewOpen = shallowRef(false)
const approving = shallowRef(false)

const agreement = editor.agreement
const title = computed(() => agreement.value?.number ?? t('agreements.editor.newTitle'))
const filename = computed(() => agreement.value?.number || t('agreements.editor.filenameDraft'))
const approvedText = computed(() =>
  agreement.value?.approvedOn ? formatDateElderly(parseIsoDate(agreement.value.approvedOn)) : '',
)

const saveLabel = computed(() => {
  switch (editor.saveState.value) {
    case 'pending':
    case 'saving':
      return t('agreements.editor.saving')
    case 'saved':
      return editor.lastSavedAt.value
        ? t('agreements.editor.savedAgo', { time: formatRelativeTime(editor.lastSavedAt.value.toISOString(), locale.value) })
        : t('agreements.editor.saved')
    case 'error':
      return t('agreements.editor.saveFailed')
    case 'conflict':
      return t('agreements.editor.conflictShort')
    default:
      return t('agreements.editor.autosaveHint')
  }
})

const backTarget = computed(() =>
  agreement.value ? { name: 'agreement', params: { id: agreement.value.id } } : { name: 'agreements' },
)

async function startApprove() {
  approving.value = true
  try {
    const saved = await editor.flush()
    if (!saved || !editor.agreement.value) {
      showToast({ type: 'error', title: t('agreements.editor.saveFirst') })
      return
    }
    if (editor.missing.value.length) {
      showToast({ type: 'error', title: t('agreements.completeness.notReady') })
      return
    }
    isApproveOpen.value = true
  } finally {
    approving.value = false
  }
}

function onApproved({ agreement: approved, firstPaymentId }) {
  editor.applyServerUpdate(approved)
  // With a first payment, the detail page opens its confirmation to send (clause 1).
  if (firstPaymentId) {
    router.push({ name: 'agreement', params: { id: approved.id }, query: { confirm: firstPaymentId } })
    return
  }
  showToast({ type: 'success', title: t('agreements.approve.doneTitle', { number: approved.number }), description: t('agreements.approve.doneDescription') })
  router.push({ name: 'agreement', params: { id: approved.id } })
}

// Save before leaving; warn on closing the tab with unsaved changes. A router-wide guard (not
// onBeforeRouteLeave) because this editor stays mounted when a new draft's URL switches to its id.
const removeLeaveGuard = router.beforeEach(async (to) => {
  if (to.name === 'agreement-edit' && to.params.id === editor.agreement.value?.id) return true
  await editor.flush()
  return true
})

function onBeforeUnload(event) {
  if (editor.hasUnsavedChanges()) {
    event.preventDefault()
    event.returnValue = ''
  }
}

// Newer wording than this draft's (Phase 6).
const upgrading = shallowRef(false)
const newerWording = computed(() => {
  const current = editor.agreement.value
  return Boolean(current) && current.status === 'draft' && (current.templateVersion ?? 1) < latestTemplateVersion.value
})

async function upgradeWording() {
  upgrading.value = true
  try {
    await editor.flush()
    const updated = await agreementsStore.transition(editor.agreement.value.id, 'upgrade-wording')
    editor.applyServerUpdate(updated)
    showToast({ type: 'success', title: t('wording.upgraded', { version: updated.templateVersion }) })
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    upgrading.value = false
  }
}

onMounted(() => {
  loadTemplates()
  editor.load()
  window.addEventListener('beforeunload', onBeforeUnload)
})
onBeforeUnmount(() => {
  removeLeaveGuard()
  window.removeEventListener('beforeunload', onBeforeUnload)
})
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-28 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8 lg:pb-10">
    <div class="mx-auto max-w-7xl">
      <RouterLink
        :to="backTarget"
        class="inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-medium text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
      >
        <ArrowLeft class="h-4 w-4" aria-hidden="true" />
        {{ agreement ? t('agreements.editor.backToAgreement') : t('agreements.list.title') }}
      </RouterLink>

      <div v-if="editor.loadState.value === 'loading'" class="mt-4 space-y-3">
        <Skeleton class="h-8 w-48" />
        <Skeleton class="h-96 w-full" />
      </div>

      <div v-else-if="editor.loadState.value !== 'ready'" class="mt-10 flex flex-col items-center gap-3 text-center" role="alert">
        <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
        <p class="font-semibold">{{ editor.loadState.value === 'notfound' ? t('agreements.detail.notFound') : t('agreements.detail.loadFailed') }}</p>
        <Button variant="outline" @click="router.push({ name: 'agreements' })">{{ t('agreements.list.title') }}</Button>
      </div>

      <template v-else>
        <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 class="text-2xl font-bold">{{ title }}</h1>
          <AgreementStatusBadge v-if="agreement" :status="agreement.status" />
          <span
            class="ml-auto inline-flex items-center gap-1.5 text-sm"
            :class="editor.saveState.value === 'error' || editor.saveState.value === 'conflict' ? 'text-rose-600' : 'text-[#6b5a50] dark:text-[#b09080]'"
            role="status"
            aria-live="polite"
          >
            <Loader2 v-if="['pending', 'saving'].includes(editor.saveState.value)" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <CheckCircle2 v-else-if="editor.saveState.value === 'saved'" class="h-4 w-4 text-emerald-600" aria-hidden="true" />
            <CloudOff v-else-if="editor.saveState.value === 'error'" class="h-4 w-4" aria-hidden="true" />
            {{ saveLabel }}
            <button
              v-if="editor.saveState.value === 'error'"
              type="button"
              class="font-semibold underline underline-offset-2"
              @click="editor.save()"
            >
              {{ t('team.retry') }}
            </button>
          </span>
        </div>
        <p v-if="editor.saveState.value === 'error' && editor.saveError.value" class="mt-1 text-sm text-rose-600">{{ editor.saveError.value }}</p>

        <div
          v-if="!editor.isDraft.value"
          class="mt-4 flex items-start gap-2 rounded-lg border border-[#eadfce] bg-white p-3 text-sm text-[#6b5a50] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#b09080]"
        >
          <Lock class="mt-0.5 h-4 w-4 shrink-0 text-[#854836]" aria-hidden="true" />
          <!-- Active agreements can still change their (team-only) payment schedule; paid ones can't. -->
          {{ t(editor.isLocked('paymentSchedule') ? 'agreements.editor.lockedBanner' : 'agreements.editor.lockedBannerSchedule', { date: approvedText }) }}
        </div>

        <!-- A draft made before newer wording was published can switch to it (Phase 6). -->
        <div
          v-if="newerWording"
          class="mt-4 flex flex-col gap-3 rounded-lg border border-[#FFB22C]/60 bg-[#fff8ed] p-3 text-sm text-black dark:bg-[#2a1f15] dark:text-[#f7f7f7] sm:flex-row sm:items-center sm:justify-between"
          role="status"
        >
          <span class="flex items-start gap-2">
            <FileText class="mt-0.5 h-4 w-4 shrink-0 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
            {{ t('wording.editorNotice', { current: agreement.templateVersion, latest: latestTemplateVersion }) }}
          </span>
          <Button size="sm" variant="outline" class="h-10 shrink-0" :disabled="upgrading" @click="upgradeWording">
            <Loader2 v-if="upgrading" class="h-4 w-4 animate-spin" aria-hidden="true" />
            {{ t('wording.useLatest', { version: latestTemplateVersion }) }}
          </Button>
        </div>

        <div class="mt-6 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <Card class="p-5 sm:p-6">
            <AgreementForm />

            <div v-if="editor.isDraft.value" class="mt-6 space-y-4">
              <CompletenessMeter :missing="editor.missing.value" />
              <Button class="hidden h-11 w-full lg:inline-flex" :disabled="editor.missing.value.length > 0 || approving" @click="startApprove">
                <Loader2 v-if="approving" class="h-4 w-4 animate-spin" aria-hidden="true" />
                <ShieldCheck v-else class="h-4 w-4" aria-hidden="true" />
                {{ t('agreements.editor.approve') }}
              </Button>
            </div>
          </Card>

          <aside class="hidden lg:block">
            <div class="sticky top-6 space-y-3">
              <ScaledDocument>
                <AgreementDocument :agreement="editor.preview.value" :shop="shop" :highlight="editor.focusedField.value" />
              </ScaledDocument>
              <DocumentShareActions :agreement="editor.preview.value" :shop="shop" :filename="filename" size="sm" :before-export="editor.flush" />
            </div>
          </aside>
        </div>
      </template>
    </div>

    <!-- Phones: preview and approve always in reach. -->
    <div
      v-if="editor.loadState.value === 'ready'"
      class="fixed inset-x-0 bottom-0 z-30 flex gap-3 border-t border-[#eadfce] bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-[#3d2e28] dark:bg-[#252320]/95 lg:hidden"
    >
      <Button variant="outline" class="h-11 flex-1" @click="isPreviewOpen = true">
        <Eye class="h-4 w-4" aria-hidden="true" />
        {{ t('agreements.editor.preview') }}
      </Button>
      <Button v-if="editor.isDraft.value" class="h-11 flex-1" :disabled="editor.missing.value.length > 0 || approving" @click="startApprove">
        <ShieldCheck class="h-4 w-4" aria-hidden="true" />
        {{ t('agreements.editor.approve') }}
      </Button>
    </div>

    <Dialog v-model:open="isPreviewOpen" :title="t('agreements.editor.preview')" size="lg" sheet-on-mobile>
      <ScaledDocument>
        <AgreementDocument :agreement="editor.preview.value" :shop="shop" />
      </ScaledDocument>
      <template #footer>
        <DocumentShareActions :agreement="editor.preview.value" :shop="shop" :filename="filename" :before-export="editor.flush" />
      </template>
    </Dialog>

    <ApproveAgreementDialog v-model:open="isApproveOpen" :agreement="agreement" @approved="onApproved" />

    <Dialog :open="Boolean(editor.conflict.value)" :title="t('agreements.conflict.title')" size="sm" :dismissible="false">
      <p class="text-sm text-black dark:text-[#f7f7f7]">
        {{
          t('agreements.conflict.description', {
            name: editor.conflict.value?.updatedBy || t('agreements.conflict.someone'),
            time: formatRelativeTime(editor.conflict.value?.updatedAt, locale),
          })
        }}
      </p>
      <p class="mt-2 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('agreements.conflict.note') }}</p>
      <template #footer>
        <Button data-autofocus @click="editor.reloadFromServer()">{{ t('agreements.conflict.reload') }}</Button>
      </template>
    </Dialog>
  </main>
</template>
