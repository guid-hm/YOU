// Use only newly created databases on a local PostgreSQL server.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import pg from 'pg'
import { trackerApi } from './api.js'
import { poolFor } from './config.js'
import { localAdmin, nativeTestUrl } from './native.js'
import { migrate } from './migrate.js'
import { fresh, upgradeFromFirst } from './upgrade-fixture.js'
import { current, saveChanges } from './store.js'
import { exportRows, importRows, verifyBackup } from './backup.js'
import { changesFor } from '../src/changes.js'
import {
  createField,
  newGoal,
  ruleFor,
  period,
  saveDaily,
  saveReviewCheckIn,
  completeReview,
  reviewGoals,
  withDraft,
  exampleData,
  serializeTracker,
  upgradeReviews,
  withWeekday,
} from '../src/model.js'

const local = process.env.YOU_TEST_ADMIN_URL && new URL(process.env.YOU_TEST_ADMIN_URL)
if (
  local &&
  (!['127.0.0.1', 'localhost'].includes(local.hostname) ||
    local.pathname !== '/postgres' ||
    local.search ||
    local.hash)
)
  throw Error('Test server must use a local /postgres database')
const admin = local ? new pg.Client({ connectionString: local.href }) : await localAdmin()
if (local) await admin.connect()

async function temporary(work, privileged = false) {
  const name = 'you_rehearsal_' + randomBytes(16).toString('hex')
  const connectionString = local ? new URL('/' + name, local).href : nativeTestUrl(name)
  await admin.query('CREATE DATABASE ' + name + (local || privileged ? '' : ' OWNER you_app'))
  const pool = poolFor(
    privileged
      ? {
          host: admin.host,
          port: admin.port,
          user: admin.user,
          password: admin.password,
          database: name,
        }
      : { connectionString },
  )
  let app
  try {
    if (!privileged) return await work(pool)
    const runtime = new URL(connectionString)
    if (local) {
      runtime.username = 'you_ci_app'
      runtime.password = process.env.YOU_TEST_RUNTIME_PASSWORD || ''
    }
    app = poolFor({ connectionString: runtime.href })
    await fresh(pool, app, runtime.username)
    return await work(app)
  } finally {
    await app?.end()
    await pool.end()
    await admin.query('DROP DATABASE ' + name)
  }
}

async function exercise(pool) {
  assert.deepEqual(await current(pool), { revision: 0 })
  const columns = await pool.query(
    "SELECT * FROM information_schema.columns WHERE table_schema='you' AND data_type IN ('json','jsonb','ARRAY')",
  )
  assert.equal(columns.rowCount, 0)
  const api = trackerApi(() => pool)
  const server = createServer(api.middleware).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const request = (body) =>
    fetch(origin + '/api/tracker', {
      method: body ? 'POST' : 'GET',
      headers: { origin, 'x-you-tracker': '1', 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    })
  const day = '2026-01-04',
    week = period('weekly', day, 0)
  const g = newGoal('2026-01-01')
  g.name = 'Distance'
  const count = g.fields[0]
  count.name = 'Sets'
  const miles = { ...createField('decimal'), name: 'Miles' }
  const done = { ...createField('boolean'), name: 'Ran' }
  const note = { ...createField('text'), name: 'Notes' }
  const total = { ...createField(), name: 'Reps', cadence: 'weekly' }
  g.fields.push(miles, done, note, total)
  g.main.target = 120
  g.subs.push({ ...ruleFor(total, 'weekly'), title: 'Weekly reps', target: 100 })
  const cat = { id: randomUUID(), name: 'Training', color: 2 }
  g.categoryId = cat.id
  let revision = 0,
    db = null
  const put = async (next) => {
    assert.ok(next)
    const changes = changesFor(db, next)
    const res = await request({ format: 'rows-v1', changes, theme: 'light', revision })
    assert.equal(res.status, 200, await res.clone().text())
    assert.equal((await res.json()).revision, ++revision)
    const state = await (await request()).json()
    assert.equal(state.questions.length, 6)
    assert.equal(state.revision, revision)
    db = upgradeReviews(state.tracker)
    return changes
  }
  try {
    await put({
      name: 'Test',
      categories: [cat],
      weekday: 0,
      goals: [g],
      letters: [],
      entries: {},
      lines: {},
      checks: {},
      reviews: {},
    })
    await put(
      withDraft(db, 'daily-' + day, {
        line: 'Draft',
        star: true,
        values: { [miles.id]: '0.', [done.id]: false },
      }),
    )
    assert.equal(db.drafts['daily-' + day].values[done.id], false)
    const values = { [count.id]: 0, [miles.id]: 2.75, [note.id]: 'calm', [done.id]: false }
    const patch = await put(saveDaily(db, day, values, 'A day', true))
    assert.equal(patch.goals, undefined)
    assert.deepEqual(db.drafts, {})
    for (const [id, value] of Object.entries(values)) assert.equal(db.entries[id][day], value)
    await put(saveReviewCheckIn(db, week, { [total.id]: '100' }, {}))
    await put(withDraft(db, week.id, { stage: 'reflection', answers: { 0: 'yes' } }))
    assert.equal(db.drafts[week.id].answers[0], 'yes')
    await put(completeReview(db, week, { 0: 'great', 5: 'rest' }))
    assert.equal(db.reviews[week.id].answers[5], 'rest')
    const edited = { ...db.goals[0], main: { ...g.main, target: 240, paceType: 'discrete' } }
    await put({ ...db, goals: [edited], categories: [{ ...cat, name: 'Fitness' }] })
    const historical = reviewGoals(db, week)[0]
    assert.equal(historical.main.target, 120)
    assert.equal(historical.main.paceType, 'continuous')
    assert.equal(historical.category, 'Training')
    assert.equal(db.goals[0].main.target, 240)
    const archive = await put({ ...db, goals: [{ ...db.goals[0], archived: true }] })
    assert.deepEqual(archive, { archives: [[g.id, true]] })
    assert.deepEqual(reviewGoals(db, week), [])
    await put({ ...db, goals: [{ ...db.goals[0], archived: false }] })
    assert.equal((await pool.query('SELECT * FROM you.goal_versions')).rowCount, 2)
    await put(saveReviewCheckIn(db, week, { [total.id]: '110' }, { 0: 'corrected' }))
    assert.equal(db.entries[historical.subs[0].field][day], 110)
    const rowStamp = async () =>
      (await pool.query('SELECT xmin::text FROM you.entries WHERE field_id=$1', [total.id])).rows[0].xmin
    const stamp = await rowStamp()
    const letter = {
      id: randomUUID(),
      title: 'Later',
      body: 'Hello',
      sent: day,
      due: '2026-02-01',
      read: false,
    }
    await put({ ...db, letters: [letter] })
    assert.deepEqual(db.letters, [letter])
    await put({ ...db, letters: [{ ...letter, read: true }] })
    assert.equal(db.letters[0].read, true)
    await put(withWeekday(db, '2026-01-15', 3))
    assert.equal(db.weekday, 3)
    assert.equal(await rowStamp(), stamp)
    assert.equal((await request({ tracker: db, revision, theme: 'dark' })).status, 409)
    const bad = {
      format: 'rows-v1',
      revision,
      theme: 'dark',
      changes: { entries: [[done.id, day, 42]] },
    }
    assert.equal((await request(bad)).status, 400)
    assert.equal((await current(pool)).revision, revision)
    await assert.rejects(
      pool.query('UPDATE you.entries SET boolean_value=NULL,integer_value=2 WHERE field_id=$1', [
        done.id,
      ]),
      { code: '23514' },
    )
    const edit = { revision, theme: 'light', changes: { lines: [[day, { text: 'Updated' }]] } }
    const race = await Promise.all([saveChanges(pool, edit), saveChanges(pool, edit)])
    assert.equal(race.filter(Boolean).length, 1)
    const copy = JSON.parse(JSON.stringify(await exportRows(pool)))
    await saveChanges(pool, {
      revision: revision + 1,
      theme: 'dark',
      restore: JSON.parse(serializeTracker(db)),
    })
    assert.equal(reviewGoals(upgradeReviews((await current(pool)).tracker), week)[0].main.target, 120)
    await saveChanges(pool, {
      revision: revision + 2,
      theme: 'dark',
      changes: { goals: [[g.id, null]] },
    })
    const afterDelete = await current(pool)
    assert.deepEqual(afterDelete.tracker.goals, [])
    assert.deepEqual(afterDelete.tracker.entries, {})
    assert.deepEqual(afterDelete.tracker.reviews[week.id].scope, [])
    assert.equal(afterDelete.tracker.letters.length, 1)
    return copy
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

async function previous(pool) {
  const db = exampleData('2026-03-15')
  await pool.query(
    'CREATE SCHEMA you_data; CREATE TABLE you_data.revisions(revision integer,theme text,saved_at timestamptz,tracker jsonb)',
  )
  await pool.query("INSERT INTO you_data.revisions VALUES (7,'light',now(),$1)", [serializeTracker(db)])
  await pool.query("INSERT INTO you_data.revisions VALUES (8,'dark',now(),'{}')")
  await assert.rejects(migrate(pool), /Invalid tracker change/)
  assert.equal((await pool.query("SELECT to_regclass('you.settings') AS present")).rows[0].present, null)
  await pool.query('DELETE FROM you_data.revisions WHERE revision=8')
  await migrate(pool)
  await migrate(pool)
  const result = await current(pool)
  assert.equal(result.revision, 8)
  const restored = upgradeReviews(result.tracker)
  assert.deepEqual(restored.entries, db.entries)
  assert.equal((await pool.query('SELECT * FROM you.goal_versions')).rowCount, db.goals.length)
  assert.equal(restored.letters.length, db.letters.length)
  assert.equal(restored.goals[0].charts[0].id, db.goals[0].charts[0].id)
  assert.equal(Object.keys(restored.reviews).length, Object.keys(db.reviews).length)
  assert.equal((await pool.query('SELECT revision FROM you_data.revisions')).rows[0].revision, 7)
  await pool.query("UPDATE you.schema_migrations SET checksum='simulated mismatch'")
  await assert.rejects(migrate(pool), /Applied migration changed/)
}

try {
  const file = process.argv[2]
  const backup = file ? JSON.parse(readFileSync(file, 'utf8')) : await temporary(exercise, true)
  if (!file) {
    await temporary(upgradeFromFirst)
    await temporary(previous)
  }
  await temporary(async (pool) => {
    if (file) await migrate(pool)
    if (!file) {
      const broken = structuredClone(backup)
      broken.rows.entries[0].field_id = randomUUID()
      await assert.rejects(importRows(pool, broken))
      assert.deepEqual(await current(pool), { revision: 0 })
    }
    await importRows(pool, backup)
    await assert.rejects(importRows(pool, backup), /must be empty/)
    await verifyBackup(pool, backup)
    assert.ok((await current(pool)).tracker)
  }, !file)
  console.log(
    file
      ? 'Backup rehearsal passed.'
      : 'Database migrations, API, history, typed entries, concurrency, rollback and backup rehearsal passed.',
  )
} finally {
  await admin.end()
}
