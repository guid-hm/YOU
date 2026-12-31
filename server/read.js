import { reviewScope } from '../src/model.js'

// Fetch the complete display model in a single round trip. Superseded definitions
// without a reference from a completed review stay in PostgreSQL.
const select = {
  settings: 'SELECT * FROM settings',
  questions: 'SELECT question,prompt FROM review_questions ORDER BY question',
  changes: 'SELECT effective_on AS day,weekday FROM review_schedule ORDER BY effective_on',
  categories:
    'SELECT c.id,s.name,s.color FROM categories c JOIN category_styles s ON c.style_id=s.id ORDER BY c.position',
  goals: 'SELECT * FROM goals ORDER BY position',
  versions: 'SELECT * FROM visible_versions',
  fields:
    'SELECT f.* FROM field_versions f JOIN visible_versions USING(goal_id,version_id) ORDER BY position',
  rules: 'SELECT r.* FROM rules r JOIN visible_versions USING(goal_id,version_id) ORDER BY position',
  charts:
    'SELECT c.* FROM charts c JOIN goals g ON g.id=c.goal_id AND g.active_version=c.version_id ORDER BY c.position',
  entries: 'SELECT * FROM entries ORDER BY recorded_on',
  checks: 'SELECT * FROM daily_checkins',
  lines: 'SELECT * FROM journal',
  letters: 'SELECT * FROM letters ORDER BY position',
  reviews: 'SELECT * FROM reviews ORDER BY end_on,kind',
  members:
    'SELECT m.*,s.name,s.color FROM review_goals m LEFT JOIN category_styles s ON s.id=m.category_style ORDER BY m.position',
  checked: 'SELECT * FROM review_checkins',
  answers: 'SELECT * FROM review_answers ORDER BY question',
  drafts: 'SELECT * FROM drafts',
  inputs: 'SELECT * FROM draft_values',
  draftAnswers: 'SELECT * FROM draft_answers ORDER BY question',
}
const query = Object.values(select).join(';\n')
const id = (row) => row.kind + '-' + row.end_on
const sample = (r) => (r.sample ? { sample: true } : {})
const key = (row) => row.goal_id + '/' + row.version_id

export async function readTracker(client) {
  const result = await client.query(query)
  const rows = Object.fromEntries(Object.keys(select).map((name, i) => [name, result[i].rows]))
  const [s] = rows.settings
  if (!s.revision) return { revision: 0 }
  const configs = new Map()
  for (const v of rows.versions)
    configs.set(key(v), {
      id: v.goal_id,
      name: v.name,
      icon: v.icon,
      color: v.color,
      start: v.start_on,
      end: v.deadline,
      prorateSubgoals: v.prorate,
      fields: [],
      subs: [],
      charts: [],
    })
  for (const f of rows.fields)
    configs.get(key(f)).fields.push({
      id: f.field_id,
      name: f.name,
      type: f.value_type,
      cadence: f.frequency,
      unit: f.unit,
    })
  for (const r of rows.rules) {
    const rule = {
      id: r.id,
      field: r.field_id,
      kind: r.kind,
      op: r.operation,
      compare: r.comparison,
      target: Number(r.target),
      high: r.upper_target == null ? '' : Number(r.upper_target),
      paceType: r.pace,
    }
    const cfg = configs.get(key(r))
    if (r.kind === 'goal') cfg.main = rule
    else cfg.subs.push({ ...rule, title: r.name })
  }
  for (const c of rows.charts)
    configs.get(key(c)).charts.push({
      id: c.id,
      field: c.field_id,
      op: c.operation,
      group: c.grouping,
      style: c.style,
    })
  const db = {
    name: s.display_name,
    weekday: rows.changes.at(-1)?.weekday ?? s.original_weekday,
    originalDay: s.original_weekday,
    changes: rows.changes,
    planningDate: [s.planning_month, s.planning_day].map((n) => String(n).padStart(2, '0')).join('-'),
    ...(s.dismissed_year && { dismissedPlanning: s.dismissed_year }),
    sample: s.has_examples,
    categories: rows.categories,
    goals: rows.goals.map((g) => ({
      ...configs.get(g.id + '/' + g.active_version),
      categoryId: g.category_id ?? '',
      archived: g.archived,
      ...sample(g),
    })),
    entries: {},
    checks: {},
    lines: {},
    letters: [],
    reviews: {},
    drafts: {},
  }
  for (const e of rows.entries) {
    const value = e.integer_value ?? e.decimal_value
    ;(db.entries[e.field_id] ??= {})[e.recorded_on] =
      value != null ? Number(value) : (e.boolean_value ?? e.text_value)
  }
  for (const c of rows.checks) db.checks[c.day] = c.sample ? 'sample' : true
  for (const j of rows.lines) db.lines[j.day] = { text: j.line, star: j.starred, ...sample(j) }
  db.letters = rows.letters.map((l) => ({
    id: l.id,
    title: l.subject,
    body: l.body,
    sent: l.sent_on,
    due: l.deliver_on,
    read: l.opened,
    ...sample(l),
  }))
  for (const r of rows.reviews)
    db.reviews[id(r)] = {
      id: id(r),
      kind: r.kind,
      start: r.start_on,
      end: r.end_on,
      complete: r.complete,
      ...sample(r),
      checkedFields: [],
      answers: {},
      ...(r.complete && { scope: [] }),
      ...(r.original_reflection != null && { reflection: r.original_reflection }),
    }
  for (const m of rows.members) {
    const cfg = configs.get(key(m))
    const g = m.category_style ? { ...cfg, category: m.name, color: m.color } : cfg
    db.reviews[id(m)].scope.push(reviewScope([g])[0])
  }
  for (const f of rows.checked) db.reviews[id(f)].checkedFields.push(f.field_id)
  for (const a of rows.answers) db.reviews[id(a)].answers[a.question] = a.answer
  for (const d of rows.drafts)
    db.drafts[id(d)] =
      d.kind === 'daily'
        ? { line: d.line ?? '', star: !!d.starred, values: {} }
        : { stage: d.stage, answers: {}, ...(d.stage === 'checkin' && { values: {} }) }
  for (const x of rows.inputs) db.drafts[id(x)].values[x.field_id] = x.input_boolean ?? x.input_text
  for (const a of rows.draftAnswers) db.drafts[id(a)].answers[a.question] = a.answer
  return {
    revision: s.revision,
    theme: s.theme,
    questions: rows.questions,
    saved_at: s.saved_at,
    tracker: db,
  }
}
