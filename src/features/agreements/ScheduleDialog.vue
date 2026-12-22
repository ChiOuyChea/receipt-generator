<script setup>
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Loader2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import PaymentScheduleField from './PaymentScheduleField.vue'
import { scheduleFrom, scheduleKey } from './schedule'
import { useAgreementsStore } from '../../stores/agreementsStore'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'

// Set or change an agreement's payment schedule (Phase 7, team only), from "Set" in the list or
// "Change" on the detail page. It previews the next payment date with the server's rule, and
// saves only the schedule with the version it was opened on. If the agreement changed meanwhile
// but its schedule didn't (a payment, a phone number), it saves on the new version; if someone
// else changed the schedule, it says so and shows theirs instead of overwriting it.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  agreement: { type: Object, default: null },
})

const emit = defineEmits(['saved'])

const { t } = useI18n()
const store = useAgreementsStore()

const every = shallowRef(null)
const unit = shallowRef(null)
const saving = shallowRef(false)
const error = shallowRef('')
// The version and schedule the person is looking at (replaced by the server's after a conflict).
const lockVersion = shallowRef(null)
const openedWith = shallowRef('')
// Bumped to start the picker afresh (e.g. after a conflict brought in someone else's schedule).
const fieldKey = shallowRef(0)

function reset(agreement) {
  every.value = agreement?.paymentEvery ?? null
  unit.value = agreement?.paymentUnit ?? null
  lockVersion.value = agreement?.lockVersion ?? null
  openedWith.value = scheduleKey(agreement?.paymentEvery, agreement?.paymentUnit)
  error.value = ''
  fieldKey.value += 1
}

watch(open, (isOpen) => {
  if (isOpen) reset(props.agreement)
})

const from = computed(() => scheduleFrom(props.agreement))
const unchanged = computed(() => scheduleKey(every.value, unit.value) === scheduleKey(props.agreement?.paymentEvery, props.agreement?.paymentUnit))

async function save() {
  if (!props.agreement || saving.value) return
  saving.value = true
  error.value = ''
  const schedule = { every: every.value, unit: unit.value }
  try {
    let updated
    try {
      updated = await store.setSchedule(props.agreement.id, schedule, lockVersion.value)
    } catch (failure) {
      const current = failure.response?.status === 409 && failure.response.data?.data ? store.remember(failure.response.data.data) : null
      // Something else changed, not the schedule: nothing of anyone's is lost by saving now.
      if (!current || scheduleKey(current.paymentEvery, current.paymentUnit) !== openedWith.value) throw failure
      updated = await store.setSchedule(props.agreement.id, schedule, current.lockVersion)
    }
    showToast({ type: 'success', title: t('schedule.saved') })
    emit('saved', updated)
    open.value = false
  } catch (failure) {
    if (failure.response?.status === 409 && failure.response.data?.data) {
      // Someone else changed the schedule first: show theirs and let the person decide again.
      const current = store.remember(failure.response.data.data)
      reset(current)
      error.value = t('schedule.conflict', { number: current.number })
    } else {
      const fields = failure.response?.data?.errors
      error.value = fields ? Object.values(fields).flat()[0] : errorMessage(failure, t)
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="t('schedule.dialogTitle', { number: agreement?.number ?? '' })"
    :description="t('schedule.dialogDescription')"
    sheet-on-mobile
    :dismissible="!saving"
  >
    <form v-if="agreement" id="schedule-form" novalidate @submit.prevent="save">
      <PaymentScheduleField
        id="schedule-dialog"
        :key="fieldKey"
        v-model:every="every"
        v-model:unit="unit"
        :label="t('schedule.label')"
        :from="from"
        autofocus
      />
      <p v-if="error" class="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-900/20 dark:text-rose-200" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="outline" :disabled="saving" @click="open = false">{{ t('ui.cancel') }}</Button>
      <Button type="submit" form="schedule-form" :disabled="saving || unchanged">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ t('schedule.save') }}
      </Button>
    </template>
  </Dialog>
</template>
