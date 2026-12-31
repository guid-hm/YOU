import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { readFileSync } from 'node:fs'
import { upgradeReviews } from '../src/model.js'

export const tables = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')

export function validSnapshot(data) {
  const map = (obj) => !!obj && typeof obj === 'object' && !Array.isArray(obj)
  const t = data?.tracker
  if (
    !['light', 'dark'].includes(data?.theme) ||
    !map(t) ||
    typeof t.name !== 'string' ||
    !Number.isInteger(t.weekday) ||
    t.weekday < 0 ||
    t.weekday > 6 ||
    !Array.isArray(t.goals) ||
    !Array.isArray(t.letters) ||
    ![t.checks, t.entries, t.lines, t.reviews].every(map) ||
    !t.goals.every(
      (g) => g?.fields?.length && g.main && Array.isArray(g.subs) && Array.isArray(g.charts),
    ) ||
    (t.categories && !Array.isArray(t.categories)) ||
    (t.drafts && !map(t.drafts))
  )
    return false
  try {
    upgradeReviews(t)
    return true
  } catch {
    return false
  }
}

export async function transaction(pool, work) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function current(client) {
  const { rows } = await client.query('SELECT * FROM you_data.revisions ORDER BY revision DESC LIMIT 1')
  return rows[0] || { revision: 0 }
}

export function verifyRow(row, data) {
  if (!row || row.theme !== data.theme || !isDeepStrictEqual(row.tracker, data.tracker))
    throw Error('Database verification failed')
}

// Insert only if the caller edited the current revision. The primary key also
// prevents two simultaneous writers from committing the same next revision.
async function append(client, data, expected) {
  const { rows } = await client.query(
    `INSERT INTO you_data.revisions(revision,theme,tracker)
    SELECT $1::integer + 1,$2,$3::jsonb
    WHERE $1 = COALESCE((SELECT max(revision) FROM you_data.revisions),0)
    ON CONFLICT DO NOTHING RETURNING *`,
    [expected, data.theme, JSON.stringify(data.tracker)],
  )
  if (!rows.length) return null
  verifyRow(rows[0], data)
  await client.query('DELETE FROM you_data.revisions WHERE revision <= $1', [rows[0].revision - 30])
  return { revision: rows[0].revision, saved_at: rows[0].saved_at }
}

export function saveSnapshot(pool, data) {
  return transaction(pool, (client) => append(client, data, data.revision))
}

export function captureLegacy(pool, data, origin) {
  const raw = JSON.stringify(data.tracker)
  const id = createHash('sha256')
    .update(JSON.stringify([origin, data.theme, raw]))
    .digest('hex')
  return transaction(pool, async (client) => {
    await client.query(
      `INSERT INTO you_data.browser_imports(id,origin,theme,tracker)
      VALUES($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING`,
      [id, origin, data.theme, raw],
    )
    const { rows } = await client.query('SELECT * FROM you_data.browser_imports WHERE id=$1', [id])
    verifyRow(rows[0], data)
    // A secondary browser or address must never displace the original tracker.
    if (origin === 'http://127.0.0.1:5173') await append(client, data, 0)
    return { id }
  })
}
