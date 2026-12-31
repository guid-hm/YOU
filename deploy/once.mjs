// Temporary, time-limited preflight transfer. No public route or filesystem staging.
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { trustedRequest } from '../server/api.js'
import { transaction, validSnapshot, tables } from '../server/store.js'

const allowed = 'a31cae45430ed3b55c3f3b1b99e913be0f9b6c8f5feb77ecd425ef1ec331357d'
const expires = Date.parse('2026-12-31T07:03:04.479Z')
const sha = (data) => createHash('sha256').update(data).digest('hex')
async function snapshot(client) {
  const { rows } = await client.query(`SELECT
    (SELECT jsonb_agg(jsonb_build_object('revision',revision,'theme',theme,'tracker',tracker,
      'saved_at', to_char(saved_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      ORDER BY revision) FROM you_data.revisions) AS revisions,
    (SELECT jsonb_agg(jsonb_build_object('id',id,'origin',origin,'theme',theme,'tracker',tracker,
      'imported_at', to_char(imported_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      ORDER BY id) FROM you_data.browser_imports) AS imports`)
  return { format: 'you-postgres-1', revisions: rows[0].revisions || [], imports: rows[0].imports || [] }
}
function check(data) {
  if (
    data.format !== 'you-postgres-1' ||
    !Array.isArray(data.revisions) ||
    !data.revisions.length ||
    !Array.isArray(data.imports) ||
    ![...data.revisions, ...data.imports].every(validSnapshot)
  )
    throw Error('Invalid or empty YOU database backup.')
  for (const r of data.revisions) r.saved_at = new Date(r.saved_at).toISOString()
  for (const i of data.imports) i.imported_at = new Date(i.imported_at).toISOString()
}

function compare(a, b) {
  // Never print private data via assertion diffs.
  try {
    assert.deepStrictEqual(a, b)
  } catch {
    throw Error('Backup and database differ.')
  }
}

async function restore(pool, data) {
  await transaction(pool, async (client) => {
    const { rows } = await client.query("SELECT to_regnamespace('you_data') IS NOT NULL AS present")
    if (!rows[0].present) await client.query('CREATE SCHEMA you_data')
    await client.query(tables)
    await client.query(
      'LOCK TABLE you_data.revisions, you_data.browser_imports IN ACCESS EXCLUSIVE MODE',
    )
    const before = await snapshot(client)
    if (before.revisions.length || before.imports.length)
      throw Error('Destination must be empty. No records changed.')
    for (const r of data.revisions)
      await client.query(
        'INSERT INTO you_data.revisions(revision,saved_at,theme,tracker) VALUES ($1,$2,$3,$4)',
        [r.revision, r.saved_at, r.theme, JSON.stringify(r.tracker)],
      )
    for (const i of data.imports)
      await client.query(
        'INSERT INTO you_data.browser_imports(id,origin,imported_at,theme,tracker) VALUES ($1,$2,$3,$4,$5)',
        [i.id, i.origin, i.imported_at, i.theme, JSON.stringify(i.tracker)],
      )
    compare(await snapshot(client), data)
  })
  compare(await snapshot(pool), data)
}

export async function migrate(req, res, site, pool) {
  const reply = (status, obj) =>
    res
      .writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(obj))
  if (!site || !trustedRequest(req, site)) return reply(403, { error: 'denied' })
  if (Date.now() > expires) return reply(410, { error: 'expired' })
  if (req.method === 'GET') return reply(200, { ready: true })
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/octet-stream')
    return reply(405, { error: 'invalid request' })
  const size = Number(req.headers['content-length'])
  if (!Number.isSafeInteger(size) || size <= 0 || size > 1024 * 1024)
    return reply(413, { error: 'invalid size' })
  try {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const bytes = Buffer.concat(chunks)
    if (sha(bytes) !== allowed) return reply(403, { error: 'unrecognized backup' })
    const data = JSON.parse(bytes)
    check(data)
    compare(data, JSON.parse(bytes))
    let state = 'imported'
    try {
      await restore(pool, data)
    } catch (e) {
      if (e.message !== 'Destination must be empty. No records changed.') throw e
      state = 'already present'
    }
    const readback = await snapshot(pool)
    try {
      compare(readback, data)
    } catch {
      return reply(409, { error: 'destination differs' })
    }
    return reply(200, {
      state,
      verified: true,
      revisions: readback.revisions.length,
      imports: readback.imports.length,
      active: readback.revisions.at(-1).revision,
      readback: sha(JSON.stringify(readback)),
    })
  } catch (e) {
    console.error('Migration failed', e.code || e.name)
    return reply(500, { error: 'migration failed', code: e.code || e.name })
  }
}
