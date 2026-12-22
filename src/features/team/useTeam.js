import { computed, readonly, shallowRef } from 'vue'
import { usersApi } from '../../api/endpoints'

// Team list state for the Team screen. Every change updates the list from the server's reply,
// so the screen never shows stale data after a save.
export function useTeam() {
  const users = shallowRef([])
  const status = shallowRef('idle') // idle | loading | ready | error

  const isLoading = computed(() => status.value === 'loading')

  async function load() {
    status.value = 'loading'
    try {
      users.value = await usersApi.list()
      status.value = 'ready'
    } catch (error) {
      status.value = 'error'
      throw error
    }
  }

  function replace(updated) {
    users.value = users.value.map((user) => (user.id === updated.id ? updated : user))
    return updated
  }

  async function create(payload) {
    const user = await usersApi.create(payload)
    users.value = [...users.value, user]
    return user
  }

  const update = (id, payload) => usersApi.update(id, payload).then(replace)
  const resetPassword = (id, password) => usersApi.resetPassword(id, password).then(replace)

  return { users: readonly(users), status: readonly(status), isLoading, load, create, update, resetPassword }
}
