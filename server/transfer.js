import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { home, poolFor } from './config.js'
import { transaction, validSnapshot, tables } from './store.js'

const [action, file] = process.argv.slice(2)
const pool = poolFor()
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
function describe({ tracker: t, origin, revision }) {
  return {
    source: origin || 'Active',
    revision,
    goals: t.goals.length,
    customGoals: t.goals.filter((g) => !g.sample).length,
    categories: t.categories?.length || 0,
    values: Object.values(t.entries).reduce((n, v) => n + Object.keys(v).length, 0),
    days: Object.keys(t.checks).length,
    lines: Object.keys(t.lines).length,
    reviews: Object.keys(t.reviews).length,
    drafts: Object.keys(t.drafts || {}).length,
    versions: t.versions?.length || 0,
    letters: t.letters.length,
  }
}
function compare(a, b) {
  // Never print private data via assertion diffs.
  try {
    assert.deepStrictEqual(a, b)
  } catch {
    throw Error('Backup and database differ.')
  }
}
async function run() {
  if (action === 'import' || action === 'verify') {
    if (!file) throw Error('Supply the path to the .you-backup file.')
    const data = JSON.parse(readFileSync(file, 'utf8'))
    check(data)
    if (action === 'import')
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
    console.log(
      'Verified all records:',
      data.revisions.length,
      'revisions and',
      data.imports.length,
      'browser imports.',
    )
    return
  }
  const data = await snapshot(pool)
  if (action === 'status') {
    const latest = data.revisions.at(-1)
    console.table([...(latest ? [latest] : []), ...data.imports].map(describe))
    if (latest && data.imports.length) {
      const matches = data.imports.filter(
        (i) => JSON.stringify(i.tracker) === JSON.stringify(latest.tracker) && i.theme === latest.theme,
      )
      console.log(
        'Current record matches browser copies:',
        matches.map((i) => i.origin).join(', ') || 'none',
      )
    }
    return
  }
  if (action !== 'export') throw Error('Use export, import, verify or status.')
  check(data)
  const dir = process.env.YOU_BACKUP_DIR || join(home, 'backups')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const out = file
    ? resolve(file)
    : join(dir, 'YOU-' + new Date().toISOString().replaceAll(':', '-') + '.you-backup')
  writeFileSync(out, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
  compare(JSON.parse(readFileSync(out, 'utf8')), data)
  console.log('Verified backup:', out)
}
try {
  await run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await pool.end()
}
