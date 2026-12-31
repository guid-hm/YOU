import { serializeTracker, upgradeReviews } from './model.js'
import { changesFor } from './changes.js'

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

export function saveTracker(db, theme, revision, before, restore = false) {
  return request('', {
    format: 'rows-v1',
    theme,
    revision,
    ...(restore ? { restore: JSON.parse(serializeTracker(db)) } : { changes: changesFor(before, db) }),
  })
}
export function unpack({ tracker, revision, theme, questions }) {
  if (!Number.isInteger(revision) || revision <= 0 || !tracker) throw Error('Invalid tracker')
  return { db: upgradeReviews(tracker), theme, revision, questions }
}

export async function loadTracker() {
  const saved = await request()
  return saved.revision === 0 ? null : unpack(saved)
}
