// Rehearse against a unique temporary database on the native cluster.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { trackerApi } from './api.js'
import { poolFor } from './config.js'
import { localAdmin, startNative, nativeTestUrl } from './native.js'
import { exampleData, serializeTracker } from '../src/model.js'

const file = process.argv[2]
if (!file) throw Error('Provide the path to a .you-backup file')
await startNative()
const admin = await localAdmin()
const name = 'you_rehearsal_' + randomBytes(16).toString('hex')
let created = false
try {
  await admin.query('CREATE DATABASE ' + name + ' OWNER you_app')
  created = true
  const url = nativeTestUrl(name)
  const env = { ...process.env, YOU_DATABASE_URL: url, YOU_DB_CA: '', YOU_DB_CONFIG: '', PGTZ: 'UTC' }
  const transfer = (action) =>
    spawnSync(process.execPath, ['server/transfer.js', action, file], { env, encoding: 'utf8' })
  for (const action of ['import', 'verify']) {
    const run = transfer(action)
    if (run.status !== 0) throw Error('Rehearsal ' + action + ' failed. ' + run.stderr)
    console.log(run.stdout.trim())
  }
  const second = transfer('import')
  assert.ok(second.status !== 0 && second.stderr.includes('Destination must be empty'))
  const api = trackerApi(() => poolFor({ connectionString: url }))
  const server = createServer(api.middleware)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const origin = 'http://127.0.0.1:' + server.address().port
    const request = (path = '', body) =>
      fetch(origin + '/api/tracker' + path, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: { origin, 'X-YOU-Tracker': '1', 'Content-Type': 'application/json' },
      })
    const before = await (await request('/revision')).json()
    const sample = {
      revision: before.revision,
      tracker: JSON.parse(serializeTracker(exampleData('2026-04-17'))),
      theme: 'light',
    }
    assert.equal((await request('/legacy', sample)).status, 403)
    assert.equal((await (await request('/revision')).json()).revision, before.revision)
    const writes = await Promise.all([request('', sample), request('', sample)])
    assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409])
    const after = await (await request()).json()
    assert.equal(after.revision, before.revision + 1)
    assert.equal(after.theme, 'light')
    assert.deepEqual(after.tracker, sample.tracker)
    console.log(
      'Verified nonempty destination refusal, archive isolation, concurrent save protection and readback.',
    )
  } finally {
    server.close()
    await api.close()
  }
} finally {
  try {
    if (created) await admin.query('DROP DATABASE ' + name)
  } finally {
    await admin.end()
  }
}
