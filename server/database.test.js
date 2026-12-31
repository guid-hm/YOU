import test from 'node:test'
import assert from 'node:assert/strict'
import { trustedRequest } from './api.js'
import { changesFor } from '../src/changes.js'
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
test('only changed field/date pairs travel with a daily edit', () => {
  const next = {
    ...tracker,
    entries: { ...tracker.entries, field: { '2026-06-08': false, '2026-06-09': 0 } },
  }
  assert.deepEqual(changesFor(tracker, next), {
    entries: [
      ['field', '2026-06-08', false],
      ['field', '2026-06-09', 0],
    ],
  })
  assert.deepEqual(changesFor(next, next), {})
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
test('empty relational stores never auto-import an unrelated browser', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ revision: 0 }))
  assert.equal(await loadTracker(), null)
  assert.equal(fetch.mock.callCount(), 1)
})

test('a review save leaves version selection to the database', () => {
  const [id, review] = Object.entries(tracker.reviews)[0]
  const next = {
    ...tracker,
    reviews: { ...tracker.reviews, [id]: { ...review, answers: { 0: 'edited' } } },
  }
  const patch = changesFor(tracker, next)
  assert.deepEqual(Object.keys(patch), ['reviews'])
  assert.equal(patch.reviews[0][1].scope, undefined)
  assert.equal(patch.reviews[0][1].answers[0], 'edited')
})
test('removing values is explicit and leaves unrelated dates alone', () => {
  const before = {
    entries: { one: { '2026-01-01': 0, '2026-01-02': 2 } },
    lines: { '2026-01-01': { text: 'A' } },
  }
  const after = { entries: { one: { '2026-01-02': 2 } }, lines: {} }
  assert.deepEqual(changesFor(before, after), {
    entries: [['one', '2026-01-01', null]],
    lines: [['2026-01-01', null]],
  })
})
