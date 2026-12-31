import test from 'node:test'
import assert from 'node:assert/strict'
import { trustedRequest } from './api.js'
import { validSnapshot, verifyRow } from './store.js'
import { exampleData, serializeTracker } from '../src/model.js'
import { loadTracker } from '../src/storage.js'

const tracker = JSON.parse(serializeTracker(exampleData('2026-06-15')))
const data = { tracker, theme: 'light', revision: 1 }
test('only requests from a local tracker page are accepted', () => {
  const host = '127.0.0.1:5173'
  const req = {
    method: 'POST',
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host, origin: 'http://' + host, 'x-you-tracker': '1' },
  }
  assert.ok(trustedRequest(req))
  assert.ok(!trustedRequest({ ...req, headers: { ...req.headers, origin: 'http://localhost:9999' } }))
  assert.ok(!trustedRequest({ ...req, headers: { host } }))
  assert.ok(!trustedRequest({ ...req, socket: { remoteAddress: '192.0.2.1' } }))
})
test('reject incomplete snapshots and catch mismatches even inside a saved letter', () => {
  assert.ok(validSnapshot(data))
  assert.ok(!validSnapshot({ ...data, tracker: { ...tracker, reviews: null } }))
  assert.ok(!validSnapshot({ ...data, theme: 'missing' }))
  const copy = structuredClone(data)
  verifyRow(copy, data)
  copy.tracker.letters[0].read = true
  assert.throws(() => verifyRow(copy, data))
})
test('populated PostgreSQL loads without reading any browser storage', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(data))
  const saved = await loadTracker()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(saved.theme, 'light')
  assert.deepEqual(JSON.parse(serializeTracker(saved.db)), tracker)
})
test('a database outage never starts a sample tracker or submits browser data', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  await assert.rejects(loadTracker(), { status: 503 })
  assert.equal(fetch.mock.callCount(), 1)
})
test('only the original address can seed an empty database and the old tracker is preserved', async (t) => {
  let saved = { revision: 0 }
  const raw = JSON.stringify(tracker)
  const map = new Map([
    ['you-yearly-v1', raw],
    ['you-theme', 'light'],
  ])
  globalThis.localStorage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) }
  globalThis.location = { origin: 'http://localhost:5173' }
  t.after(() => {
    delete globalThis.location
    delete globalThis.localStorage
  })
  const fetch = t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/tracker/legacy') {
      saved = { ...JSON.parse(options.body), revision: 1 }
      return Response.json({ id: 'archived' })
    }
    return Response.json(saved)
  })
  assert.equal(await loadTracker(), null)
  assert.equal(fetch.mock.callCount(), 1)
  location.origin = 'http://127.0.0.1:5173'
  assert.equal((await loadTracker()).revision, 1)
  assert.deepEqual(saved, data)
  assert.equal(map.get('you-yearly-v1'), raw)
  assert.equal(map.get('you-postgres-import-v1'), 'archived')
})
