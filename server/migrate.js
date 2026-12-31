import { transaction, restoreRows } from './store.js'
import { catalog, checkHistory } from './migration-files.js'

const files = catalog()
export const migrations = files.map((file) => file.name)

async function history(c) {
  const {
    rows: [{ installed }],
  } = await c.query("SELECT to_regclass('you.schema_migrations') AS installed")
  if (!installed) return null
  const { rows } = await c.query('SELECT name,checksum FROM you.schema_migrations ORDER BY name')
  return rows
}

// Normal application starts verify history in a read-only transaction.
export function verifySchema(pool, { restricted = false } = {}) {
  return transaction(
    pool,
    async (c) => {
      const pending = checkHistory((await history(c)) ?? [], files)
      if (pending.length)
        throw Error(
          'Pending migration ' + pending[0].name + '. Run npm run db:migrate before starting YOU.',
        )
      await checkDefaults(c)
      if (restricted) await checkRuntimeRole(c)
    },
    true,
  )
}
async function checkDefaults(c) {
  const {
    rows: [state],
  } = await c.query(`SELECT
      (SELECT count(*) FROM you.settings WHERE singleton)=1 AS settings,
      (SELECT array_agg(question ORDER BY question) FROM you.review_questions) AS questions`)
  if (!state.settings || state.questions?.join(',') !== '0,1,2,3,4,5')
    throw Error('Database defaults are incomplete. Check migrations or restore a verified backup.')
}

async function checkRuntimeRole(c) {
  const {
    rows: [row],
  } = await c.query(`SELECT
      rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls
      OR has_schema_privilege('you','CREATE')
      OR has_table_privilege('you.schema_migrations','INSERT, UPDATE, DELETE, TRUNCATE')
      OR has_table_privilege('you.review_questions','INSERT, UPDATE, DELETE, TRUNCATE')
      OR EXISTS(SELECT 1 FROM pg_class WHERE relnamespace='you'::regnamespace
          AND (pg_has_role(relowner,'MEMBER') OR (relkind='r' AND has_table_privilege(oid,'TRUNCATE'))))
      AS unsafe FROM pg_roles WHERE rolname=current_user`)
  if (row?.unsafe !== false) throw Error('The app needs a separate restricted runtime login.')
}

// The ledger is the only schema bootstrap. All application DDL and seeds live in SQL files.
export function migrate(pool, { runtimeRole = '' } = {}) {
  return transaction(pool, async (c) => {
    await c.query("SET LOCAL lock_timeout='8s'")
    await c.query('SELECT pg_advisory_xact_lock(821351,1)')
    const rows = await history(c)
    const pending = checkHistory(rows ?? [], files)
    if (!pending.length) return []
    if (!rows) {
      const {
        rows: [schema],
      } = await c.query("SELECT to_regnamespace('you') AS present")
      if (!schema.present) await c.query('CREATE SCHEMA you')
      await c.query('REVOKE ALL ON SCHEMA you FROM PUBLIC')
      await c.query(`CREATE TABLE you.schema_migrations(
        name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz DEFAULT now() NOT NULL)`)
    }
    await c.query('SET LOCAL search_path=you,pg_catalog')
    await c.query("SELECT set_config('you.runtime_role',$1,true)", [runtimeRole])
    for (const { name, sql, hash } of pending) {
      await c.query(sql)
      if (name === '001_relational.sql') await adoptPreviousTracker(c)
      await c.query('INSERT INTO you.schema_migrations(name,checksum) VALUES($1,$2)', [name, hash])
    }
    await checkDefaults(c)
    return pending.map((file) => file.name)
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
