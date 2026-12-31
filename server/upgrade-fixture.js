// Used only in temporary test databases. This fixture speaks the published 001 schema.
import assert from 'node:assert/strict'
import { catalog } from './migration-files.js'
import { current, transaction } from './store.js'
import { migrate, verifySchema } from './migrate.js'

export async function upgradeFromFirst(pool) {
  const [first, ...next] = catalog()
  await transaction(pool, async (c) => {
    await c.query(`CREATE SCHEMA you;
      SET LOCAL search_path=you,pg_catalog;
      CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,
        applied_at timestamptz DEFAULT now() NOT NULL)`)
    await c.query(first.sql)
    await c.query('INSERT INTO schema_migrations(name,checksum) VALUES ($1,$2)', [
      first.name,
      first.hash,
    ])
    await c.query(`UPDATE settings SET revision=10,display_name='Before',theme='light',saved_at=now();
      INSERT INTO journal VALUES ('2026-01-04','Still here',true,false);
      INSERT INTO reviews(kind,start_on,end_on,complete,sample)
        VALUES ('weekly','2025-12-29','2026-01-04',true,false);
      INSERT INTO review_answers VALUES ('weekly','2026-01-04',0,'Steady');
      INSERT INTO drafts(kind,end_on,stage) VALUES ('monthly','2026-01-31','reflection');
      INSERT INTO draft_answers VALUES ('monthly','2026-01-31',5,'Rest');`)
  })
  await assert.rejects(verifySchema(pool), /Pending migration/)
  assert.equal((await pool.query('SELECT * FROM you.schema_migrations')).rowCount, 1)
  assert.deepEqual(
    await migrate(pool),
    next.map((f) => f.name),
  )
  await verifySchema(pool)
  const result = await current(pool)
  assert.equal(result.revision, 10)
  assert.equal(result.theme, 'light')
  assert.equal(result.tracker.name, 'Before')
  assert.equal(result.tracker.lines['2026-01-04'].text, 'Still here')
  assert.equal(result.tracker.reviews['weekly-2026-01-04'].answers[0], 'Steady')
  assert.equal(result.tracker.drafts['monthly-2026-01-31'].answers[5], 'Rest')
  assert.equal(result.questions[0].prompt, 'What went well?')
  assert.deepEqual(await migrate(pool), [])
  assert.deepEqual(await current(pool), result)
}

export async function fresh(owner, app, role) {
  await assert.rejects(verifySchema(owner), /Pending migration/)
  const applied = await Promise.all([
    migrate(owner, { runtimeRole: role }),
    migrate(owner, { runtimeRole: role }),
  ])
  assert.deepEqual(
    applied.flat(),
    catalog().map((f) => f.name),
  )
  await assert.rejects(verifySchema(owner, { restricted: true }), /restricted runtime/)
  await verifySchema(app, { restricted: true })
  const {
    rows: [state],
  } = await app.query('SELECT * FROM you.settings')
  assert.equal(state.revision, 0)
  assert.equal(state.has_examples, false)
  assert.equal(state.planning_month, 12)
  assert.equal(state.planning_day, 20)
  assert.equal(state.original_weekday, 0)
  assert.equal((await app.query('SELECT * FROM you.goals')).rowCount, 0)
  assert.equal((await app.query('SELECT * FROM you.review_questions')).rowCount, 6)
  for (const sql of [
    'ALTER TABLE you.goals ADD COLUMN should_fail int',
    'CREATE TABLE you.should_fail(id int)',
    'UPDATE you.schema_migrations SET checksum=checksum',
    'DELETE FROM you.review_questions WHERE false',
    'TRUNCATE you.journal',
  ])
    await assert.rejects(app.query(sql), { code: '42501' })
  console.log('Fresh schema, defaults and runtime permission checks passed.')
}
