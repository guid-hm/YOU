import { types } from 'pg'
import { upgradeReviews, serializeTracker } from '../src/model.js'
import { changesFor } from '../src/changes.js'
import { readTracker } from './read.js'
import { applyChanges, requireValid } from './write.js'

// Calendar dates never pass through JS Date or a server time zone.
types.setTypeParser(types.builtins.DATE, (value) => value)

export async function transaction(pool, work, readOnly = false) {
  const c = await pool.connect()
  try {
    await c.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN')
    await c.query('SET LOCAL search_path=pg_catalog,you')
    const result = await work(c)
    await c.query('COMMIT')
    return result
  } catch (error) {
    await c.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    c.release()
  }
}

export async function current(pool) {
  const state = await transaction(pool, readTracker, true)
  if (state.tracker) state.tracker = JSON.parse(serializeTracker(state.tracker))
  return state
}
export async function getRevision(pool) {
  const { rows } = await pool.query('SELECT revision FROM you.settings WHERE singleton')
  return rows[0]
}
export async function restoreRows(c, tracker) {
  requireValid(
    tracker &&
      Array.isArray(tracker.goals) &&
      Array.isArray(tracker.letters) &&
      tracker.entries &&
      tracker.reviews &&
      tracker.lines &&
      tracker.checks &&
      tracker.goals.every((g) => g.fields?.length && g.main && g.charts && g.subs),
  )
  const db = upgradeReviews(tracker)
  await applyChanges(c, changesFor(null, db), db)
}

export async function saveChanges(pool, { revision, theme, changes, restore }) {
  requireValid(Number.isSafeInteger(revision) && revision >= 0 && ['dark', 'light'].includes(theme))
  requireValid(restore ? !changes : !!changes)
  return transaction(pool, async (c) => {
    // The row lock serializes devices. A concurrent stale write changes nothing.
    const result = await c.query(
      `UPDATE settings SET revision=revision+1,saved_at=now(),theme=$2
      WHERE singleton AND revision=$1 RETURNING revision,saved_at`,
      [revision, theme],
    )
    if (!result.rowCount) return null
    if (restore) {
      // Only an explicit Settings restore is allowed to replace the active tracker.
      for (const table of [
        'drafts',
        'reviews',
        'entries',
        'goals',
        'categories',
        'category_styles',
        'letters',
        'daily_checkins',
        'journal',
        'review_schedule',
      ])
        await c.query('DELETE FROM ' + table)
      await restoreRows(c, restore)
    } else {
      requireValid(revision > 0 || changes.settings)
      await applyChanges(c, changes)
    }
    return result.rows[0]
  })
}
