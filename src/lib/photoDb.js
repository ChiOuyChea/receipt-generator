// Product photos in browser-only mode, kept in IndexedDB: localStorage holds about 5 MB in all,
// too little for photos. Where IndexedDB can't be opened (some private windows, tests), photos are
// kept in memory instead and last until the page is closed; `photosArePersistent()` says which.

const DB_NAME = 'receipt-pdf-creation'
const DB_VERSION = 1
const STORE = 'product-photos'

let dbPromise = null
let memory = new Map()

function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    let request
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
  return dbPromise
}

// Runs one request in its own transaction; resolves with its result once the transaction is done.
function run(mode, makeRequest) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE, mode)
        const request = makeRequest(transaction.objectStore(STORE))
        transaction.oncomplete = () => resolve(request.result)
        transaction.onabort = () => reject(transaction.error ?? new Error('photo-storage-failed'))
        transaction.onerror = () => reject(transaction.error ?? new Error('photo-storage-failed'))
      }),
  )
}

export async function photosArePersistent() {
  return (await openDb()) !== null
}

export async function putPhoto(id, blob) {
  if (!(await openDb())) {
    memory.set(id, blob)
    return
  }
  await run('readwrite', (store) => store.put(blob, id))
}

// The photo, or null when there's none (or it was lost with a private window).
export async function getPhoto(id) {
  if (!(await openDb())) return memory.get(id) ?? null
  return (await run('readonly', (store) => store.get(id))) ?? null
}

export async function deletePhoto(id) {
  if (!(await openDb())) {
    memory.delete(id)
    return
  }
  await run('readwrite', (store) => store.delete(id))
}

// Tests: start again with nothing stored.
export function resetPhotoDbForTests() {
  dbPromise = null
  memory = new Map()
}
