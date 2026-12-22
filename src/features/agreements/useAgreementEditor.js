import { computed, reactive, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { errorMessage } from '../../api/errors'
import { useAgreementsStore } from '../../stores/agreementsStore'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'
import { useShopDefaults } from './useShopDefaults'
import {
  emptyForm,
  fieldFromApi,
  formFromAgreement,
  fromApiAgreement,
  hasMeaningfulInput,
  missingFields,
  toApiContent,
} from './agreementModel'

const AUTOSAVE_DELAY_MS = 800

/**
 * The agreement editor's state (plan §5.3):
 * - Autosaves shortly after typing stops. A new agreement is created on the first meaningful
 *   input, with an id generated here, so a retried save never makes two drafts.
 * - Optimistic locking: if someone else saved first (409), autosave stops and the server's
 *   version is offered.
 * - The title follows the model until the person edits it.
 */
// `prefill` (new agreements only): { buyerName, buyerPhone }, e.g. from a customer's page.
export function useAgreementEditor({ id = null, onCreated, prefill = null } = {}) {
  const { t } = useI18n()
  const store = useAgreementsStore()
  const businessInfo = useBusinessInfoStore()
  const shopDefaults = useShopDefaults()

  const form = reactive(
    emptyForm({
      sellerName: businessInfo.shopName,
      sellerPhone: businessInfo.shopPhone,
      deliveryDays: shopDefaults.deliveryDays.value,
      paymentEvery: shopDefaults.paymentSchedule.value.every,
      paymentUnit: shopDefaults.paymentSchedule.value.unit,
    }),
  )
  if (!id && prefill) {
    if (typeof prefill.buyerName === 'string') form.buyerName = prefill.buyerName.slice(0, 120)
    if (typeof prefill.buyerPhone === 'string') form.buyerPhone = prefill.buyerPhone.slice(0, 30)
  }
  const agreement = shallowRef(null)
  const loadState = shallowRef(id ? 'loading' : 'ready') // loading | ready | notfound | error
  const saveState = shallowRef('idle') // idle | pending | saving | saved | error | conflict
  const saveError = shallowRef('')
  const fieldErrors = reactive({})
  const conflict = shallowRef(null)
  const lastSavedAt = shallowRef(null)
  const focusedField = shallowRef('')

  const draftId = id ?? crypto.randomUUID()
  let savedSnapshot = JSON.stringify(toApiContent(form))
  let timer = null
  let inFlight = null
  let changedDuringSave = false

  const snapshot = () => JSON.stringify(toApiContent(form))
  const isDirty = () => snapshot() !== savedSnapshot

  const missing = computed(() => missingFields(form))
  const isDraft = computed(() => !agreement.value || agreement.value.status === 'draft')
  const isLocked = (field) => Boolean(agreement.value) && !agreement.value.editableFields.includes(field)

  // What the preview shows: the saved agreement's number and status with the live form values.
  const preview = computed(() => ({
    number: agreement.value?.number ?? '',
    status: agreement.value?.status ?? 'draft',
    approvedOn: agreement.value?.approvedOn ?? null,
    templateVersion: agreement.value?.templateVersion,
    ...form,
    title: form.titleIsCustom ? form.title : form.model,
  }))

  function fill(source) {
    Object.assign(form, formFromAgreement(source))
    savedSnapshot = snapshot()
  }

  function clearFieldErrors() {
    for (const key of Object.keys(fieldErrors)) delete fieldErrors[key]
  }

  async function load() {
    if (!id) return
    try {
      agreement.value = store.byId[id] ?? (await store.fetch(id))
      fill(agreement.value)
      loadState.value = 'ready'
      saveState.value = 'saved'
      // Refresh in the background in case the cached copy is old.
      store.fetch(id).then((fresh) => {
        if (fresh.lockVersion !== agreement.value?.lockVersion && !isDirty()) {
          agreement.value = fresh
          fill(fresh)
        }
      }).catch(() => {})
    } catch (error) {
      loadState.value = error.response?.status === 404 ? 'notfound' : 'error'
    }
  }

  function schedule(delay = AUTOSAVE_DELAY_MS) {
    clearTimeout(timer)
    saveState.value = 'pending'
    timer = setTimeout(() => save(), delay)
  }

  async function save() {
    clearTimeout(timer)
    if (conflict.value || loadState.value !== 'ready') return
    if (inFlight) {
      changedDuringSave = true
      return inFlight
    }
    if (!agreement.value && !hasMeaningfulInput(form)) {
      saveState.value = 'idle'
      return
    }
    if (agreement.value && !isDirty()) {
      saveState.value = 'saved'
      return
    }

    const sent = snapshot()
    saveState.value = 'saving'

    inFlight = (async () => {
      try {
        const created = !agreement.value
        const result = created
          ? await store.create(draftId, form)
          : await store.update(agreement.value.id, form, agreement.value.lockVersion)
        agreement.value = result
        savedSnapshot = sent
        lastSavedAt.value = new Date()
        saveError.value = ''
        clearFieldErrors()
        saveState.value = 'saved'
        if (created) onCreated?.(result)
      } catch (error) {
        const status = error.response?.status
        if (status === 409) {
          conflict.value = fromApiAgreement(error.response.data.data)
          saveState.value = 'conflict'
        } else if (status === 422) {
          clearFieldErrors()
          for (const [field, messages] of Object.entries(error.response.data.errors ?? {})) {
            fieldErrors[fieldFromApi(field)] = messages[0]
          }
          saveError.value = error.response.data.message
          saveState.value = 'error'
        } else {
          saveError.value = errorMessage(error, t)
          saveState.value = 'error'
        }
      } finally {
        inFlight = null
        if (changedDuringSave) {
          changedDuringSave = false
          if (isDirty() && saveState.value === 'saved') schedule(300)
        }
      }
    })()

    return inFlight
  }

  // Save now and wait (before approving, exporting or leaving). Resolves true when all is saved.
  async function flush() {
    clearTimeout(timer)
    await save()
    if (inFlight) await inFlight
    return !conflict.value && saveState.value !== 'error' && (!agreement.value ? !hasMeaningfulInput(form) : !isDirty())
  }

  // After a conflict: take the server's version and continue from there.
  function reloadFromServer() {
    if (!conflict.value) return
    agreement.value = conflict.value
    store.byId[conflict.value.id] = conflict.value
    fill(conflict.value)
    conflict.value = null
    clearFieldErrors()
    saveState.value = 'saved'
  }

  function applyServerUpdate(updated) {
    agreement.value = updated
    fill(updated)
    saveState.value = 'saved'
  }

  // Title follows the model until edited; ↺ links it again.
  function setTitle(value) {
    form.title = value
    form.titleIsCustom = true
  }

  function linkTitleToModel() {
    form.titleIsCustom = false
    form.title = form.model
  }

  function resetSellerToShop() {
    form.sellerName = businessInfo.shopName
    form.sellerPhone = businessInfo.shopPhone
  }

  watch(
    () => ({ ...form }),
    () => {
      if (!form.titleIsCustom && form.title !== form.model) form.title = form.model
      if (loadState.value === 'ready' && !conflict.value && isDirty()) schedule()
    },
    { deep: true },
  )

  // A new agreement starts with the shop's default delivery days and payment schedule once
  // they're known.
  if (!id) {
    shopDefaults.load().then(() => {
      if (!agreement.value && !hasMeaningfulInput(form)) {
        form.deliveryDays = shopDefaults.deliveryDays.value
        form.paymentEvery = shopDefaults.paymentSchedule.value.every
        form.paymentUnit = shopDefaults.paymentSchedule.value.unit
        savedSnapshot = snapshot()
      }
    })
  }

  return {
    form,
    agreement,
    preview,
    loadState,
    saveState,
    saveError,
    fieldErrors,
    conflict,
    lastSavedAt,
    focusedField,
    missing,
    isDraft,
    isLocked,
    hasUnsavedChanges: () => isDirty() || Boolean(inFlight),
    load,
    save,
    flush,
    reloadFromServer,
    applyServerUpdate,
    setTitle,
    linkTitleToModel,
    resetSellerToShop,
  }
}
