import { isDeepStrictEqual } from 'node:util'
import { transaction } from './store.js'
import { migrations } from './migrate.js'

// Parent-first order. The reference to a goal's active version is deferred.
// JSON is only the file encoding for an export. Every row has scalar columns.
const tables = [
  'settings',
  'review_schedule',
  'category_styles',
  'categories',
  'goals',
  'goal_versions',
  'fields',
  'field_versions',
  'rules',
  'charts',
  'entries',
  'daily_checkins',
  'journal',
  'letters',
  'reviews',
  'review_goals',
  'review_checkins',
  'review_answers',
  'drafts',
  'draft_values',
  'draft_answers',
]
const version = migrations.at(-1)
const format = 'you-relational-1'
async function snapshot(c) {
  const {
    rows: [schema],
  } = await c.query('SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1')
  if (schema?.name !== version) throw Error('Use the release matching the installed database schema.')
  const { rows: actual } =
    await c.query(`SELECT relname FROM pg_class WHERE relnamespace='you'::regnamespace
    AND relkind IN ('r','p') AND relname NOT IN ('schema_migrations','review_questions') AND NOT relispartition`)
  if (!isDeepStrictEqual(actual.map((r) => r.relname).sort(), [...tables].sort()))
    throw Error('Database tables differ from the backup table list.')
  const result = await c.query(tables.map((name) => 'SELECT * FROM ' + name + ' t ORDER BY t').join(';'))
  const rows = {}
  for (const [i, name] of tables.entries()) {
    rows[name] = result[i].rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
      ),
    )
  }
  return { format, version, rows }
}

function compare(actual, expected) {
  if (!isDeepStrictEqual(actual, expected)) throw Error('Export differs from the database.')
}
export function exportRows(pool) {
  return transaction(pool, snapshot, true)
}
export async function verifyBackup(pool, file) {
  compare(await exportRows(pool), file)
}
export async function importRows(pool, data) {
  if (data?.format !== format || data.version !== version || !data.rows?.settings?.[0]?.revision)
    throw Error('Expected a nonempty relational backup from the same schema version.')
  await transaction(pool, async (c) => {
    await c.query('LOCK TABLE settings IN ACCESS EXCLUSIVE MODE')
    const before = await snapshot(c)
    if (before.rows.settings[0].revision || tables.slice(1).some((name) => before.rows[name].length))
      throw Error('Destination must be empty. No records changed.')
    await c.query('DELETE FROM settings')
    for (const name of tables) {
      const { fields } = await c.query('SELECT * FROM ' + name + ' LIMIT 0')
      const cols = fields.map((f) => f.name)
      const rows = data.rows[name]
      if (!Array.isArray(rows)) throw Error('Invalid backup table.')
      for (let i = 0; i < rows.length; i += 300) {
        const args = []
        const sql = rows
          .slice(i, i + 300)
          .map((row) => '(' + cols.map((k) => '$' + args.push(row[k])).join(',') + ')')
        await c.query('INSERT INTO ' + name + ' (' + cols.join(',') + ') VALUES ' + sql.join(','), args)
      }
    }
    compare(await snapshot(c), data)
  })
  await verifyBackup(pool, data)
}
