<script setup>
import { computed, nextTick, onMounted, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, ArrowDown, ArrowUp, History, Loader2, Plus, Trash2, Upload } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import Dialog from '../../components/ui/Dialog.vue'
import Input from '../../components/ui/Input.vue'
import Textarea from '../../components/ui/Textarea.vue'
import AgreementDocument from '../agreements/AgreementDocument.vue'
import ScaledDocument from '../agreements/ScaledDocument.vue'
import { useDocumentShop } from '../agreements/useDocumentShop'
import { BUILT_IN_VERSION, getTemplate, latestTemplateVersion, loadTemplates, registerTemplate } from '../agreements/template'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { formatRelativeTime } from '../../lib/time'

// Agreement wording editor (Phase 6, owner). Edit the headings and clauses with a live A4
// preview, then publish as a new version for new agreements. Agreements already made keep their
// wording. Publishing is blocked while the text doesn't fit on one A4 page.

const { t, locale } = useI18n()
const shop = useDocumentShop()
const measureRoot = useTemplateRef('measureRoot')

const state = shallowRef('loading')
const versions = shallowRef([])
const baseVersion = shallowRef(BUILT_IN_VERSION)
const form = reactive({ title: '', productHeading: '', modelLabel: '', priceLabel: '', priceNote: '', buyerLabel: '', sellerLabel: '', clauses: [], footer: {} })
const overflowing = shallowRef(false)
const publish = reactive({ open: false, note: '', busy: false })
const showVersion = shallowRef(null)

const LABELS = ['title', 'productHeading', 'modelLabel', 'priceLabel', 'priceNote', 'buyerLabel', 'sellerLabel']

// A filled-in sample, so the one-page check covers real names and numbers.
const sample = {
  number: 'AGR-0000',
  status: 'active',
  approvedOn: '2026-12-09',
  title: 'iPhone 17 Pro Max 256GB Cosmic Orange',
  model: 'iPhone 17 Pro Max 256GB Cosmic Orange',
  totalPriceCents: 155000,
  buyerName: 'សុខា លឹម',
  buyerPhone: '098 765 432',
  sellerName: 'ChiOuy Shop',
  sellerPhone: '017 685 141',
  deliveryDays: 14,
}

function contentFrom(template) {
  return {
    ...Object.fromEntries(LABELS.map((key) => [key, template?.[key] ?? ''])),
    clauses: (template?.clauses ?? []).map((clause) => ('before' in clause || 'after' in clause ? { heading: clause.heading, before: clause.before ?? '', after: clause.after ?? '' } : { heading: clause.heading, text: clause.text ?? '' })),
    footer: { ...(template?.footer ?? {}) },
  }
}

function startFrom(version) {
  const content = contentFrom(getTemplate(version))
  Object.assign(form, content)
  baseVersion.value = version
}

const current = computed(() => JSON.stringify(contentFrom(form)))
const changed = computed(() => current.value !== JSON.stringify(contentFrom(getTemplate(latestTemplateVersion.value))))
const problems = computed(() => {
  const list = []
  if (LABELS.filter((key) => key !== 'priceNote').some((key) => !form[key].trim())) list.push(t('wording.problems.labels'))
  if (form.clauses.some((clause) => !clause.heading.trim())) list.push(t('wording.problems.headings'))
  if (form.clauses.some((clause) => 'text' in clause && !clause.text.trim())) list.push(t('wording.problems.text'))
  if (form.clauses.length > 12) list.push(t('wording.problems.tooMany'))
  if (overflowing.value) list.push(t('wording.problems.overflow'))
  return list
})
const preview = computed(() => ({ ...contentFrom(form), version: latestTemplateVersion.value + 1 }))
const shownTemplate = computed(() => (showVersion.value ? getTemplate(showVersion.value) : preview.value))

function addClause() {
  const next = form.clauses.length + 1
  form.clauses.push({ heading: `${toKhmerNumber(next)}. `, text: '' })
}

function toKhmerNumber(value) {
  return String(value).replace(/\d/g, (digit) => '០១២៣៤៥៦៧៨៩'[digit])
}

function moveClause(index, delta) {
  const target = index + delta
  if (target < 0 || target >= form.clauses.length) return
  const clauses = [...form.clauses]
  ;[clauses[index], clauses[target]] = [clauses[target], clauses[index]]
  form.clauses = clauses
}

function removeClause(index) {
  form.clauses = form.clauses.filter((_, i) => i !== index)
}

// The document is a fixed A4 page; if the text no longer fits, its content overflows.
async function measure() {
  await nextTick()
  const page = measureRoot.value?.querySelector('.agr-doc')
  overflowing.value = Boolean(page) && page.scrollHeight > page.clientHeight + 1
}

watch(current, measure)

async function load() {
  state.value = 'loading'
  try {
    const { templatesApi } = await import('../../api/endpoints')
    const data = await templatesApi.list()
    data.versions.forEach((item) => registerTemplate(item.version, item.content))
    latestTemplateVersion.value = data.latestVersion
    versions.value = [...data.versions].reverse()
    startFrom(data.latestVersion)
    state.value = 'ready'
    measure()
  } catch {
    state.value = 'error'
  }
}

async function confirmPublish() {
  publish.busy = true
  try {
    const { templatesApi } = await import('../../api/endpoints')
    const published = await templatesApi.publish(contentFrom(form), publish.note.trim() || null)
    registerTemplate(published.version, published.content)
    latestTemplateVersion.value = published.version
    versions.value = [published, ...versions.value]
    baseVersion.value = published.version
    publish.open = false
    showToast({ type: 'success', title: t('wording.published', { version: published.version }), description: t('wording.publishedHint') })
  } catch (error) {
    const fields = error.response?.data?.errors
    showToast({ type: 'error', title: fields ? Object.values(fields).flat()[0] : errorMessage(error, t) })
  } finally {
    publish.busy = false
  }
}

onMounted(() => {
  loadTemplates()
  load()
})
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-10 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto max-w-7xl">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold">{{ t('wording.title') }}</h1>
          <p class="mt-1 max-w-2xl text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('wording.description', { version: latestTemplateVersion }) }}</p>
        </div>
        <Button :disabled="state !== 'ready' || !changed || problems.length > 0" @click="publish.open = true">
          <Upload class="h-4 w-4" aria-hidden="true" />
          {{ t('wording.publish', { version: latestTemplateVersion + 1 }) }}
        </Button>
      </div>

      <div v-if="state === 'loading'" class="mt-10 flex justify-center"><Loader2 class="h-6 w-6 animate-spin text-[#854836]" aria-hidden="true" /></div>
      <p v-else-if="state === 'error'" class="mt-10 text-center text-sm text-rose-600" role="alert">{{ t('wording.loadFailed') }}</p>

      <div v-else class="mt-6 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div class="space-y-5">
          <Card class="space-y-4 p-5 sm:p-6">
            <h2 class="text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]">{{ t('wording.headings') }}</h2>
            <div v-for="key in LABELS" :key="key">
              <label :for="`wording-${key}`" class="mb-1 block text-sm font-medium text-[#854836]">{{ t(`wording.fields.${key}`) }}</label>
              <Input :id="`wording-${key}`" v-model="form[key]" lang="km" :maxlength="key === 'priceNote' ? 300 : 200" @focus="showVersion = null" />
            </div>
          </Card>

          <Card class="space-y-4 p-5 sm:p-6">
            <h2 class="text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]">{{ t('wording.clauses') }}</h2>
            <div v-for="(clause, index) in form.clauses" :key="index" class="space-y-2 rounded-lg border border-[#eadfce] p-3 dark:border-[#3d2e28]" data-clause>
              <div class="flex items-center gap-2">
                <Input v-model="clause.heading" lang="km" maxlength="150" :aria-label="t('wording.clauseHeading', { number: index + 1 })" class="font-semibold" @focus="showVersion = null" />
                <button type="button" class="grid h-10 w-10 shrink-0 place-items-center rounded-md hover:bg-[#fff1d8] disabled:opacity-40 dark:hover:bg-[#2d2420]" :disabled="index === 0" :aria-label="t('wording.moveUp')" @click="moveClause(index, -1)">
                  <ArrowUp class="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" class="grid h-10 w-10 shrink-0 place-items-center rounded-md hover:bg-[#fff1d8] disabled:opacity-40 dark:hover:bg-[#2d2420]" :disabled="index === form.clauses.length - 1" :aria-label="t('wording.moveDown')" @click="moveClause(index, 1)">
                  <ArrowDown class="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  v-if="'text' in clause"
                  type="button"
                  class="grid h-10 w-10 shrink-0 place-items-center rounded-md text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-900/20"
                  :aria-label="t('wording.removeClause', { number: index + 1 })"
                  @click="removeClause(index)"
                >
                  <Trash2 class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <Textarea v-if="'text' in clause" v-model="clause.text" lang="km" :rows="3" maxlength="2000" :aria-label="t('wording.clauseText', { number: index + 1 })" @focus="showVersion = null" />
              <template v-else>
                <Textarea v-model="clause.before" lang="km" :rows="2" maxlength="1000" :aria-label="t('wording.beforeDays')" @focus="showVersion = null" />
                <p class="inline-flex rounded-full bg-[#fff1d8] px-3 py-1 text-xs font-semibold text-[#7a4a00] dark:bg-[#3a2a10] dark:text-[#ffd48a]">{{ t('wording.daysBlank') }}</p>
                <Textarea v-model="clause.after" lang="km" :rows="2" maxlength="1000" :aria-label="t('wording.afterDays')" @focus="showVersion = null" />
              </template>
            </div>
            <Button variant="outline" size="sm" class="h-10" :disabled="form.clauses.length >= 12" @click="addClause">
              <Plus class="h-4 w-4" aria-hidden="true" />
              {{ t('wording.addClause') }}
            </Button>
          </Card>

          <Card class="p-5 sm:p-6">
            <h2 class="flex items-center gap-1.5 text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]">
              <History class="h-4 w-4" aria-hidden="true" />
              {{ t('wording.history') }}
            </h2>
            <ul class="mt-3 divide-y divide-[#eadfce] text-sm dark:divide-[#3d2e28]">
              <li v-for="item in versions" :key="item.version" class="flex flex-wrap items-center gap-2 py-2.5">
                <span class="min-w-0 flex-1">
                  <span class="font-semibold">{{ t('wording.version', { version: item.version }) }}</span>
                  <span v-if="item.version === latestTemplateVersion" class="ml-1 text-xs text-emerald-700 dark:text-emerald-300">· {{ t('wording.inUse') }}</span>
                  <span class="block text-xs text-[#6b5a50] dark:text-[#b09080]">
                    {{ formatRelativeTime(item.created_at, locale) }}<template v-if="item.created_by"> · {{ item.created_by.name }}</template><template v-if="item.note"> · {{ item.note }}</template>
                  </span>
                </span>
                <Button variant="ghost" size="sm" @click="showVersion = item.version">{{ t('wording.show') }}</Button>
                <Button variant="ghost" size="sm" @click="startFrom(item.version)">{{ t('wording.startFrom') }}</Button>
              </li>
              <li class="flex flex-wrap items-center gap-2 py-2.5">
                <span class="min-w-0 flex-1">
                  <span class="font-semibold">{{ t('wording.version', { version: 1 }) }}</span>
                  <span v-if="latestTemplateVersion === 1" class="ml-1 text-xs text-emerald-700 dark:text-emerald-300">· {{ t('wording.inUse') }}</span>
                  <span class="block text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('wording.builtIn') }}</span>
                </span>
                <Button variant="ghost" size="sm" @click="showVersion = 1">{{ t('wording.show') }}</Button>
                <Button variant="ghost" size="sm" @click="startFrom(1)">{{ t('wording.startFrom') }}</Button>
              </li>
            </ul>
          </Card>
        </div>

        <div class="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <p class="text-sm font-medium text-[#6b5a50] dark:text-[#b09080]">
            {{ showVersion ? t('wording.previewOf', { version: showVersion }) : t('wording.previewNew', { version: latestTemplateVersion + 1 }) }}
            <button v-if="showVersion" type="button" class="ml-2 font-semibold text-[#854836] underline dark:text-[#FFB22C]" @click="showVersion = null">{{ t('wording.backToEdit') }}</button>
          </p>
          <ul v-if="problems.length && !showVersion" class="space-y-1 rounded-lg bg-orange-50 p-3 text-sm text-orange-800 dark:bg-orange-900/20 dark:text-orange-200" role="status">
            <li v-for="problem in problems" :key="problem" class="flex items-start gap-2">
              <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {{ problem }}
            </li>
          </ul>
          <ScaledDocument>
            <AgreementDocument :agreement="null" :shop="shop" :template-override="shownTemplate" />
          </ScaledDocument>
        </div>
      </div>
    </div>

    <!-- Full size, off screen: the one-page check measures this filled-in copy. -->
    <div ref="measureRoot" class="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
      <AgreementDocument v-if="state === 'ready'" :agreement="sample" :shop="shop" :template-override="preview" />
    </div>

    <Dialog v-model:open="publish.open" :title="t('wording.publishTitle', { version: latestTemplateVersion + 1 })" :description="t('wording.publishDescription')" :dismissible="!publish.busy">
      <label for="wording-note" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('wording.note') }}</label>
      <Input id="wording-note" v-model="publish.note" maxlength="500" :placeholder="t('wording.notePlaceholder')" data-autofocus />
      <template #footer>
        <Button variant="outline" :disabled="publish.busy" @click="publish.open = false">{{ t('ui.cancel') }}</Button>
        <Button :disabled="publish.busy" @click="confirmPublish">
          <Loader2 v-if="publish.busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
          {{ t('wording.publish', { version: latestTemplateVersion + 1 }) }}
        </Button>
      </template>
    </Dialog>
  </main>
</template>
