<script setup>
import { shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AgreementEditor from './AgreementEditor.vue'

// Route wrapper for #/agreements/new and #/agreements/:id/edit. When a new draft is first saved
// the URL switches to its id without remounting the editor (focus and typing continue);
// opening a different agreement or a fresh "new" mounts a new editor.

const route = useRoute()
const router = useRouter()

let session = 0
const nextNewKey = () => `new-${++session}`

const createdId = shallowRef(null)
const editorKey = shallowRef(route.params.id ?? nextNewKey())
const initialId = shallowRef(route.params.id ?? null)

watch(
  () => route.fullPath,
  () => {
    if (route.name === 'agreement-new') {
      createdId.value = null
      initialId.value = null
      editorKey.value = nextNewKey()
    } else if (route.name === 'agreement-edit' && route.params.id !== createdId.value && route.params.id !== initialId.value) {
      initialId.value = route.params.id
      editorKey.value = route.params.id
    }
  },
)

function onCreated(agreement) {
  createdId.value = agreement.id
  router.replace({ name: 'agreement-edit', params: { id: agreement.id } })
}
</script>

<template>
  <AgreementEditor :id="initialId" :key="editorKey" @created="onCreated" />
</template>
