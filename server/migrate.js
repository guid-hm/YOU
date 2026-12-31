import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { transaction, restoreRows } from './store.js'

const dir = new URL('./migrations/', import.meta.url)
export const migrations = readdirSync(dir)
  .filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name))
  .sort()

// Published files are immutable. Never run a partial upgrade or downgrade.
export function migrate(pool) {
  return transaction(pool, async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(821351,1)')
    const {
      rows: [existing],
    } = await c.query("SELECT to_regclass('you.schema_migrations') AS installed")
    if (!existing.installed) {
      const {
        rows: [schema],
      } = await c.query("SELECT to_regnamespace('you') AS present")
      if (!schema.present) await c.query('CREATE SCHEMA you')
      await c.query('REVOKE ALL ON SCHEMA you FROM PUBLIC')
      await c.query(`CREATE TABLE you.schema_migrations(
        name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz DEFAULT now() NOT NULL)`)
    }
    await c.query('SET LOCAL search_path=you,pg_catalog')
    const { rows } = await c.query('SELECT name,checksum FROM schema_migrations ORDER BY name')
    if (rows.length > migrations.length) throw Error('Database is newer than this release')
    for (const [i, name] of migrations.entries()) {
      const sql = readFileSync(new URL(name, dir), 'utf8').replaceAll('\r\n', '\n')
      const hash = createHash('sha256').update(sql).digest('hex')
      if (rows[i]) {
        if (rows[i].name !== name || rows[i].checksum !== hash)
          throw Error('Applied migration changed: ' + name)
        continue
      }
      await c.query(sql)
      if (name === '001_relational.sql') await adoptPreviousTracker(c)
      await c.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [name, hash])
    }
  })
}

// Read a legacy installation once, without updating or deleting its fallback copy.
// New installations never create the former schema or any document columns.
async function adoptPreviousTracker(c) {
  const legacy = await c.query("SELECT to_regclass('you_data.revisions') AS present")
  if (!legacy.rows[0].present) return
  await c.query('LOCK TABLE you_data.revisions IN SHARE MODE')
  const {
    rows: [previous],
  } = await c.query('SELECT * FROM you_data.revisions ORDER BY revision DESC LIMIT 1')
  if (!previous) return
  await restoreRows(c, previous.tracker)
  await c.query('UPDATE settings SET revision=$1,theme=$2,saved_at=$3', [
    previous.revision + 1,
    previous.theme,
    previous.saved_at,
  ])
}
