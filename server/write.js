import { randomUUID } from 'node:crypto'
import { optionsFor, reviewGoals } from '../src/model.js'

export class InvalidChange extends Error {}
export function requireValid(ok) {
  if (!ok) throw new InvalidChange('Invalid tracker change')
}
const entries = (obj) => Object.entries(obj ?? {})
const dayKey = (key) => {
  const [, kind, end] = /^(daily|weekly|monthly)-(\d{4}-\d\d-\d\d)$/.exec(key) ?? []
  requireValid(kind)
  return [kind, end]
}
const numeric = (value) => {
  requireValid(
    (typeof value === 'number' || (typeof value === 'string' && value.trim())) &&
      Number.isFinite(Number(value)),
  )
  return Number(value)
}

// Identifiers are internal constants. Every user value is bound separately.
async function insertMany(c, table, columns, rows, conflict = '') {
  const width = columns.split(',').length
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500)
    const tuples = chunk.map((row, j) => {
      requireValid(row.length === width)
      return '(' + row.map((_, k) => '$' + (j * width + k + 1)).join(',') + ')'
    })
    await c.query(
      'INSERT INTO ' + table + ' (' + columns + ') VALUES ' + tuples.join(',') + ' ' + conflict,
      chunk.flat(),
    )
  }
}

async function style(c, name, color) {
  const { rows } = await c.query(
    `INSERT INTO category_styles(name,color) VALUES ($1,$2)
    ON CONFLICT (name,color) DO UPDATE SET color=excluded.color RETURNING id`,
    [name, color],
  )
  return rows[0].id
}

async function definition(c, g, version) {
  const fk = [g.id, version]
  requireValid(g.fields?.length && g.main?.kind === 'goal' && Array.isArray(g.subs))
  const fields = new Map(g.fields.map((f) => [f.id, f]))
  function checkOp(r) {
    requireValid(fields.has(r.field) && optionsFor(fields.get(r.field).type).includes(r.op))
  }
  await c.query(
    `INSERT INTO goal_versions(goal_id,version_id,name,icon,color,start_on,deadline,prorate)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [...fk, g.name, g.icon, g.color, g.start, g.end, !!g.prorateSubgoals],
  )
  await insertMany(
    c,
    'fields',
    'id,goal_id',
    g.fields.map((f) => [f.id, g.id]),
    'ON CONFLICT (id) DO NOTHING',
  )
  await insertMany(
    c,
    'field_versions',
    'goal_id,version_id,field_id,position,name,value_type,frequency,unit',
    g.fields.map((f, i) => [...fk, f.id, i, f.name, f.type, f.cadence, f.unit ?? '']),
  )
  await insertMany(
    c,
    'rules',
    'goal_id,version_id,id,field_id,position,kind,name,operation,comparison,target,upper_target,pace',
    [g.main, ...g.subs].map((r, i) => {
      checkOp(r)
      return [
        ...fk,
        r.id,
        r.field,
        i,
        r.kind,
        i ? r.title : null,
        r.op,
        r.compare,
        numeric(r.target),
        r.compare === 'range' ? numeric(r.high) : null,
        r.paceType ?? 'continuous',
      ]
    }),
  )
  await insertMany(
    c,
    'charts',
    'goal_id,version_id,id,field_id,position,operation,grouping,style',
    (g.charts ?? []).map((chart, i) => {
      checkOp(chart)
      return [...fk, chart.id, chart.field, i, chart.op, chart.group, chart.style]
    }),
  )
}

async function updateGoal(c, g) {
  const version = randomUUID()
  const { rows } = await c.query(
    `SELECT f.field_id, f.frequency, f.value_type
    FROM goals g JOIN field_versions f ON (g.id,g.active_version)=(f.goal_id,f.version_id)
    WHERE g.id=$1 AND EXISTS(SELECT 1 FROM entries e WHERE e.field_id=f.field_id)`,
    [g.id],
  )
  for (const old of rows) {
    const field = g.fields.find((f) => f.id === old.field_id)
    requireValid(field && field.type === old.value_type && field.cadence === old.frequency)
  }
  await c.query(
    `INSERT INTO goals(id,category_id,active_version,position,archived,sample)
    VALUES($1,$2,$3,0,$4,$5) ON CONFLICT (id) DO UPDATE SET
    category_id=excluded.category_id, active_version=excluded.active_version, archived=excluded.archived, sample=excluded.sample`,
    [g.id, g.categoryId || null, version, !!g.archived, !!g.sample],
  )
  await definition(c, g, version)
  return version
}

async function measurements(c, updates) {
  if (!updates.length) return
  const put = updates.filter(([, , v]) => v !== null)
  for (const [id, day, v] of updates)
    if (v === null) await c.query('DELETE FROM entries WHERE field_id=$1 AND recorded_on=$2', [id, day])
  if (!put.length) return
  const ids = [...new Set(put.map(([id]) => id))]
  const { rows } = await c.query(
    `SELECT field_id,value_type FROM field_versions f JOIN goals g
      ON (f.goal_id,f.version_id)=(g.id,g.active_version) WHERE field_id=ANY($1::uuid[])`,
    [ids],
  )
  const fields = new Map(rows.map((r) => [r.field_id, r.value_type]))
  const values = put.map(([id, day, value]) => {
    const type = fields.get(id)
    const types = ['integer', 'decimal', 'text', 'boolean']
    requireValid(types.includes(type))
    requireValid(
      type === 'integer'
        ? Number.isSafeInteger(value)
        : type === 'decimal'
          ? Number.isFinite(value)
          : type === 'text'
            ? typeof value === 'string'
            : typeof value === 'boolean',
    )
    return [id, day, ...types.map((t) => (t === type ? value : null))]
  })
  await insertMany(
    c,
    'entries',
    'field_id,recorded_on,integer_value,decimal_value,text_value,boolean_value',
    values,
    `ON CONFLICT (field_id,recorded_on) DO UPDATE SET integer_value=excluded.integer_value,
       decimal_value=excluded.decimal_value,text_value=excluded.text_value,boolean_value=excluded.boolean_value`,
  )
}

async function answers(c, table, pair, values) {
  await insertMany(
    c,
    table,
    'kind,end_on,question,answer',
    entries(values).map(([index, value]) => {
      requireValid(typeof value === 'string')
      return [...pair, index, value]
    }),
  )
}

async function writeDraft(c, key, d) {
  const pair = dayKey(key),
    daily = pair[0] === 'daily'
  await c.query('DELETE FROM drafts WHERE kind=$1 AND end_on=$2', pair)
  if (d === null) return
  await c.query('INSERT INTO drafts(kind,end_on,stage,line,starred) VALUES($1,$2,$3,$4,$5)', [
    ...pair,
    daily ? 'checkin' : d.stage,
    daily ? d.line : null,
    daily ? d.star : null,
  ])
  requireValid(daily || d.stage === 'checkin' || !entries(d.values).length)
  // A saved draft can still reference a goal deleted in another view.
  const fields = await c.query('SELECT id FROM fields WHERE id=ANY($1::uuid[])', [
    Object.keys(d.values ?? {}),
  ])
  await insertMany(
    c,
    'draft_values',
    'kind,end_on,field_id,input_text,input_boolean',
    fields.rows.map(({ id: field }) => {
      const v = d.values[field]
      const bool = typeof v === 'boolean'
      requireValid(bool || typeof v === 'string' || Number.isFinite(v))
      return [...pair, field, bool ? null : String(v), bool ? v : null]
    }),
  )
  if (!daily) await answers(c, 'draft_answers', pair, d.answers)
}

// Compare only the data a review uses. Category labels have their own history.
// An unchanged portable export can reuse the active definition for every review.
function reviewKey(g) {
  const rules = [g.main, ...g.subs].map((r) => [
    r.id,
    r.kind,
    r.field,
    r.title,
    r.op,
    r.compare,
    numeric(r.target),
    r.compare === 'range' ? numeric(r.high) : null,
    r.paceType ?? 'continuous',
  ])
  const fields = g.fields.map((f) => [f.id, f.name, f.type, f.cadence, f.unit ?? ''])
  return JSON.stringify([
    g.id,
    g.name,
    g.icon,
    g.color,
    g.start,
    g.end,
    !!g.prorateSubgoals,
    fields,
    rules,
  ])
}

async function writeReview(c, key, r, history) {
  const pair = dayKey(key)
  if (r === null) {
    await c.query('DELETE FROM reviews WHERE kind=$1 AND end_on=$2', pair)
    return
  }
  requireValid(
    r.id === key && r.kind === pair[0] && r.end === pair[1] && typeof r.complete === 'boolean',
  )
  const { rows } = await c.query(
    'SELECT complete,start_on FROM reviews WHERE kind=$1 AND end_on=$2',
    pair,
  )
  if (rows[0]?.complete) requireValid(r.complete && rows[0].start_on === r.start)
  await c.query(
    `INSERT INTO reviews(kind,end_on,start_on,complete,sample,original_reflection) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(kind,end_on) DO UPDATE SET complete=excluded.complete,sample=excluded.sample`,
    [...pair, r.start, r.complete, !!r.sample, r.reflection ?? null],
  )
  await c.query('DELETE FROM review_checkins WHERE kind=$1 AND end_on=$2', pair)
  await c.query(
    `INSERT INTO review_checkins(kind,end_on,field_id)
    SELECT $1,$2,id FROM fields WHERE id=ANY($3::uuid[])`,
    [...pair, r.checkedFields ?? []],
  )
  await c.query('DELETE FROM review_answers WHERE kind=$1 AND end_on=$2', pair)
  await answers(c, 'review_answers', pair, r.answers)
  if (!r.complete || rows[0]?.complete) return
  if (history) {
    // A portable restore can contain versions older than the new database.
    let i = 0
    for (const g of reviewGoals(history.db, r)) {
      const signature = reviewKey(g)
      let version = history.configs.get(signature)
      if (!version) {
        version = randomUUID()
        await definition(c, g, version)
        history.configs.set(signature, version)
      }
      const label = g.category ? await style(c, g.category, g.color) : null
      await c.query(
        'INSERT INTO review_goals(kind,end_on,goal_id,version_id,category_style,position) VALUES ($1,$2,$3,$4,$5,$6)',
        [...pair, g.id, version, label, i++],
      )
    }
  } else {
    // Freeze the committed version at completion; later reflection edits cannot move it.
    await c.query(
      `INSERT INTO review_goals(kind,end_on,goal_id,version_id,category_style,position)
      SELECT $1,$2,g.id,g.active_version,c.style_id,g.position FROM goals g
        JOIN goal_versions v ON (g.id,g.active_version)=(v.goal_id,v.version_id)
        LEFT JOIN categories c ON g.category_id=c.id
        WHERE NOT g.archived AND v.start_on<=$2::date AND v.deadline>=$3`,
      [...pair, r.start],
    )
  }
}

export async function applyChanges(c, patch, restoring) {
  const accepted = [
    'settings',
    'schedule',
    'goals',
    'categories',
    'letters',
    'entries',
    'checks',
    'lines',
    'drafts',
    'reviews',
    'archives',
    'goalsOrder',
    'categoriesOrder',
    'lettersOrder',
  ]
  requireValid(patch && typeof patch === 'object' && !Array.isArray(patch))
  for (const [name, v] of entries(patch))
    requireValid(accepted.includes(name) && (name === 'settings' || Array.isArray(v)))
  if (patch.settings) {
    const s = patch.settings
    const [m, d] = (s.planningDate ?? '12-20').split('-')
    requireValid(
      typeof s.name === 'string' && Number.isInteger(s.weekday) && s.weekday >= 0 && s.weekday <= 6,
    )
    await c.query(
      `UPDATE settings SET display_name=$1,original_weekday=$2,planning_month=$3,planning_day=$4,
      dismissed_year=$5,has_examples=$6`,
      [s.name, s.originalDay ?? s.weekday, m, d, s.dismissedPlanning ?? null, !!s.sample],
    )
  }
  for (const [day, weekday] of patch.schedule ?? []) {
    if (weekday === null) await c.query('DELETE FROM review_schedule WHERE effective_on=$1', [day])
    else
      await c.query(
        `INSERT INTO review_schedule VALUES ($1,$2) ON CONFLICT (effective_on)
      DO UPDATE SET weekday=excluded.weekday`,
        [day, weekday],
      )
  }
  for (const [id, category] of patch.categories ?? []) {
    if (category === null) await c.query('DELETE FROM categories WHERE id=$1', [id])
    else {
      requireValid(id === category.id)
      const label = await style(c, category.name, category.color)
      await c.query(
        `INSERT INTO categories(id,style_id,position) VALUES ($1,$2,0)
        ON CONFLICT (id) DO UPDATE SET style_id=excluded.style_id`,
        [id, label],
      )
    }
  }
  const history = restoring
    ? {
        db: { ...restoring, goals: restoring.goals.map((g) => ({ ...g, archived: false })) },
        configs: new Map(),
      }
    : null
  for (const [id, g] of patch.goals ?? []) {
    if (g === null) await c.query('DELETE FROM goals WHERE id=$1', [id])
    else {
      requireValid(id === g.id)
      const version = await updateGoal(c, g)
      if (history) history.configs.set(reviewKey(g), version)
    }
  }
  for (const [id, archived] of patch.archives ?? []) {
    requireValid(typeof archived === 'boolean')
    const result = await c.query('UPDATE goals SET archived=$2 WHERE id=$1', [id, archived])
    requireValid(result.rowCount === 1)
  }
  for (const [id, l] of patch.letters ?? []) {
    if (l === null) await c.query('DELETE FROM letters WHERE id=$1', [id])
    else {
      requireValid(id === l.id)
      await c.query(
        `INSERT INTO letters(id,position,subject,body,sent_on,deliver_on,opened,sample)
        VALUES ($1,0,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET opened=excluded.opened`,
        [l.id, l.title, l.body, l.sent, l.due, !!l.read, !!l.sample],
      )
    }
  }
  for (const table of ['goals', 'categories', 'letters']) {
    const order = patch[table + 'Order']
    if (order)
      await c.query(
        `UPDATE ${table} x SET position=p.n FROM unnest($1::uuid[]) WITH ORDINALITY p(id,n)
      WHERE x.id=p.id AND x.position<>p.n`,
        [order],
      )
  }
  await measurements(c, patch.entries ?? [])
  for (const [day, v] of patch.checks ?? []) {
    if (v === null) await c.query('DELETE FROM daily_checkins WHERE day=$1', [day])
    else {
      requireValid(v === true || v === 'sample')
      await c.query(
        'INSERT INTO daily_checkins VALUES($1,$2) ON CONFLICT(day) DO UPDATE SET sample=excluded.sample',
        [day, v === 'sample'],
      )
    }
  }
  for (const [day, v] of patch.lines ?? []) {
    if (v === null) await c.query('DELETE FROM journal WHERE day=$1', [day])
    else
      await c.query(
        `INSERT INTO journal VALUES($1,$2,$3,$4) ON CONFLICT(day)
      DO UPDATE SET line=excluded.line,starred=excluded.starred,sample=excluded.sample`,
        [day, v.text, !!v.star, !!v.sample],
      )
  }
  for (const [key, r] of patch.reviews ?? []) await writeReview(c, key, r, history)
  for (const [key, d] of patch.drafts ?? []) await writeDraft(c, key, d)
}
