import { serializeTracker, upgradeReviews } from './model.js'

const legacyKey = 'you-yearly-v1'
const migratedKey = 'you-postgres-import-v1'
export const offline =
  'Your tracker is unavailable. Check your connection and make sure the app server and PostgreSQL are running.'

export function connectionMessage() {
  if (location.protocol === 'https:')
    return 'Connect to Tailscale and check that the tracker server is online, then retry.'
  return offline
}

export async function request(path = '', body) {
  const response = await fetch('/api/tracker' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-YOU-Tracker': '1', ...(body && { 'Content-Type': 'application/json' }) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(25000),
  })
  if (!response.ok) throw Object.assign(Error('Tracker request failed'), { status: response.status })
  return response.json()
}

export function saveTracker(db, theme, revision) {
  return request('', { tracker: JSON.parse(serializeTracker(db)), theme, revision })
}
export function unpack({ tracker, revision, theme }) {
  if (!Number.isInteger(revision) || revision <= 0 || !tracker) throw Error('Invalid tracker')
  return { db: upgradeReviews(tracker), theme, revision }
}

export async function loadTracker() {
  let saved = await request()
  if (saved.revision > 0) return unpack(saved)
  let raw, imported, theme
  if (location.origin === 'http://127.0.0.1:5173') {
    try {
      raw = localStorage.getItem(legacyKey)
      imported = localStorage.getItem(migratedKey)
      theme = localStorage.getItem('you-theme') === 'light' ? 'light' : 'dark'
    } catch {
      /* PostgreSQL remains accessible with browser storage disabled. */
    }
  }
  if (raw && !imported) {
    const tracker = JSON.parse(raw)
    upgradeReviews(tracker)
    const result = await request('/legacy', { tracker, theme })
    saved = await request()
    if (saved.revision > 0 && result.id) {
      try {
        localStorage.setItem(migratedKey, result.id)
      } catch {
        /* Imports are idempotent. */
      }
    }
  }
  return saved.revision === 0 ? null : unpack(saved)
}
