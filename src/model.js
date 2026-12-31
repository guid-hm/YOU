export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const date = (str) => new Date(str + 'T12:00:00')
export const iso = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
export const todayKey = () => iso(new Date())
export function add(str, n) {
  const d = date(str)
  d.setDate(d.getDate() + n)
  return iso(d)
}
export const days = (a, b) => Math.round((date(b) - date(a)) / 86400000) + 1
export const year = (str) => str.slice(0, 4)
export const month = (str) => str.slice(0, 7)
export const first = (str) => year(str) + '-01-01'
export const last = (str) => year(str) + '-12-31'
export const monthEnd = (str) => iso(new Date(+year(str), +str.slice(5, 7), 0))
export function calendarMonth(day, offset, weekEnd) {
  const start = iso(new Date(+year(day), +day.slice(5, 7) - 1 + offset, 1))
  const leading = (date(start).getDay() + 6 - weekEnd) % 7
  const dates = Array.from({ length: days(start, monthEnd(start)) }, (_, i) => add(start, i))
  const headings = Array.from({ length: 7 }, (_, i) => weekdays[(weekEnd + 1 + i) % 7].slice(0, 3))
  return { start, leading, dates, headings }
}
export const fmt = (str, options = { month: 'short', day: 'numeric' }) =>
  date(str).toLocaleDateString('en-US', options)
export const full = (str) => fmt(str, { month: 'long', day: 'numeric', year: 'numeric' })
export const num = (n) => (n == null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 3 }))
export const decimal = (n) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
export const uid = () => crypto.randomUUID()
export const clamp = (n) => Math.max(0, Math.min(1, n))
export const provided = (x) => x != null && String(x).trim() !== ''
export const active = (g, d) => !g.archived && d >= g.start && d <= g.end
export function visibleGoals(db) {
  return db.goals
    .filter((g) => !g.archived)
    .map((g) => {
      const category = db.categories?.find((c) => c.id === g.categoryId)
      return category ? { ...g, category: category.name, color: category.color } : g
    })
}
export function groupByCategory(items, goal = (item) => item) {
  const groups = new Map()
  for (const item of items) {
    const g = goal(item)
    const name = g.category || ''
    if (!groups.has(name)) groups.set(name, { name, color: g.color, items: [] })
    groups.get(name).items.push(item)
  }
  return [...groups.values()].sort((a, b) => Number(!a.name) - Number(!b.name))
}
export function previousYears(db, today) {
  const years = new Map()
  for (const g of visibleGoals(db)) {
    const y = year(g.end)
    if (y >= year(today)) continue
    if (!years.has(y)) years.set(y, [])
    years.get(y).push(g)
  }
  return [...years].sort(([a], [b]) => b.localeCompare(a))
}
export function planningDay(db, today) {
  const y = year(today)
  const [m, d] = (db.planningDate || '12-20').split('-')
  const start = y + '-' + m + '-01'
  return earlier(y + '-' + m + '-' + d, monthEnd(start))
}
export function withDraft(db, key, draft) {
  const drafts = { ...db.drafts }
  if (draft) drafts[key] = draft
  else delete drafts[key]
  return { ...db, drafts }
}
export const earlier = (a, b) => (a < b ? a : b)
export const later = (a, b) => (a > b ? a : b)
export const inbox = (db, day) =>
  db.letters.filter((l) => l.due <= day).sort((a, b) => b.due.localeCompare(a.due))
export function period(kind, day, weekday) {
  const end = kind === 'weekly' ? add(day, (weekday - date(day).getDay() + 7) % 7) : monthEnd(day)
  return {
    kind,
    start: kind === 'weekly' ? add(end, -6) : month(day) + '-01',
    end,
    id: kind + '-' + end,
  }
}
export function withWeekday(db, day, weekday) {
  if (weekday === db.weekday) return db
  const changes = (db.changes || []).filter((x) => x.day < day)
  const originalDay = db.originalDay ?? db.weekday
  if ((changes.at(-1)?.weekday ?? originalDay) !== weekday) changes.push({ day, weekday })
  return { ...db, weekday, originalDay, changes }
}
export function weekdayAt(db, day) {
  return db.changes?.findLast((x) => x.day <= day)?.weekday ?? db.originalDay ?? db.weekday
}
export function schedule(y, db) {
  const result = []
  for (let d = y + '-01-01'; d <= y + '-12-31'; d = add(d, 1)) {
    for (const kind of ['weekly', 'monthly']) {
      const r = period(kind, d, weekdayAt(db, d))
      if (r.end === d) result.push(r)
    }
  }
  for (const x of Object.values(db.reviews)) {
    if (year(x.end) === String(y) && !result.some((r) => r.id === x.id)) result.push(x)
  }
  // A weekday change can move today's scheduled review after a draft was saved.
  for (const id of Object.keys(db.drafts || {})) {
    if (!id.startsWith('weekly-' + y + '-') || result.some((r) => r.id === id)) continue
    const end = id.slice(7)
    result.push(period('weekly', end, date(end).getDay()))
  }
  return result.sort((a, b) => a.end.localeCompare(b.end) || b.kind.localeCompare(a.kind))
}
export const aggregates = {
  sum: 'Sum',
  average: 'Average',
  count: 'Count entries',
  yes: 'Count true',
  no: 'Count false',
  min: 'Minimum',
  max: 'Maximum',
  latest: 'Latest value',
}
export const comparisons = {
  gte: 'At least',
  gt: 'Above',
  eq: 'Exactly',
  lte: 'At most',
  lt: 'Below',
  range: 'Within range',
}
export const operators = { gte: '≥', gt: '>', eq: '=', lte: '≤', lt: '<', range: '' }
export const paceTypes = { continuous: 'Continuous', discrete: 'Discrete' }
export const optionsFor = (type) =>
  type === 'boolean'
    ? ['yes', 'no', 'count']
    : type === 'text'
      ? ['count']
      : ['sum', 'average', 'count', 'min', 'max', 'latest']
export function ruleFor(field, kind = 'goal') {
  return {
    id: uid(),
    ...(kind !== 'goal' && { title: '' }),
    field: field.id,
    op: optionsFor(field.type)[0],
    paceType: 'continuous',
    compare: 'gte',
    target: '',
    high: '',
    kind,
  }
}
export function describe(g, r) {
  return aggregates[r.op] + ' · ' + g.fields.find((f) => f.id === r.field).name
}
export function targetLabel(r, scale = 1, format = num) {
  return (
    operators[r.compare] +
    (operators[r.compare] ? ' ' : '') +
    format(+r.target * scale) +
    (r.compare === 'range' ? ' – ' + format(+r.high * scale) : '')
  )
}
export function records(db, field, start, end) {
  return Object.entries(db.entries[field] || {})
    .filter(([d, v]) => d >= start && d <= end && provided(v))
    .sort(([a], [b]) => a.localeCompare(b))
}
export function aggregate(rows, op) {
  const values = rows.map((row) => row[1])
  if (op === 'count') return rows.length
  if (op === 'yes' || op === 'no') return values.filter((v) => v === (op === 'yes')).length
  if (!values.length) return op === 'sum' ? 0 : null
  if (op === 'min') return Math.min(...values)
  if (op === 'max') return Math.max(...values)
  if (op === 'latest') return +values.at(-1)
  const sum = values.reduce((s, x) => s + Number(x), 0)
  return Number((op === 'average' ? sum / rows.length : sum).toPrecision(12))
}
export function matches(value, r, scale = 1) {
  if (value == null) return false
  const t = +r.target * scale
  return {
    gte: value >= t,
    gt: value > t,
    eq: value === t,
    lt: value < t,
    lte: value <= t,
    range: value >= t && value <= +r.high * scale,
  }[r.compare]
}
export const cumulative = (r) => ['sum', 'count', 'yes', 'no'].includes(r.op)
export const discrete = (r) => r.paceType === 'discrete' && cumulative(r)

// Each full calendar month gets equal weight, so the second of 12 yearly
// installments falls at the end of February even in a short month.
function elapsedShare(rule, start, end, day) {
  if (day < start) return 0
  if (day >= end) return 1
  if (discrete(rule) && start.endsWith('-01') && end === monthEnd(end)) {
    const months = (d) => (+year(d) - +year(start)) * 12 + +d.slice(5, 7) - +start.slice(5, 7)
    return (months(day) + +day.slice(8) / +monthEnd(day).slice(8)) / (months(end) + 1)
  }
  return days(start, day) / days(start, end)
}

// Convert strict thresholds to the equivalent whole-unit milestone.
function wholeRule(r) {
  if (r.compare === 'gt') return { ...r, compare: 'gte', target: Math.floor(+r.target) + 1 }
  if (r.compare === 'lt') return { ...r, compare: 'lte', target: Math.ceil(+r.target) - 1 }
  return r
}
const whole = (n) => Math.trunc(Number(n.toPrecision(12))) || 0
function mapTargets(r, transform) {
  const result = { ...r, target: transform(+r.target) }
  if (r.compare === 'range') result.high = transform(+r.high)
  return result
}
function expectedRule(r, scale) {
  if (!discrete(r)) return mapTargets(r, (n) => n * scale)
  return mapTargets(wholeRule(r), (n) => (scale === 1 ? n : whole(n * scale)))
}

// Keep the comparison at full precision even when the displayed target is rounded.
export function paceComparison(r, value, scale, hasData) {
  const expected = expectedRule(r, scale)
  const low = expected.target
  const high = r.compare === 'range' ? expected.high : low
  const limit = ['lte', 'lt'].includes(r.compare)
  const onPace = (hasData || discrete(r)) && matches(value, expected)
  const boundary = r.compare === 'range' && value > high ? high : low
  const delta = value == null ? null : Number((value - boundary).toPrecision(12))
  const nothingDue = discrete(r) && !limit && low === 0 && value === 0 && onPace
  return { value, scale, expected, hasData, onPace, limit, delta, nothingDue }
}

export function periodPace(db, g, review) {
  const start = later(review.start, g.start),
    end = earlier(review.end, g.end)
  const rule = g.main
  const rows = records(db, rule.field, start, end)
  const value = aggregate(rows, rule.op)
  if (!cumulative(rule)) return paceComparison(rule, value, 1, rows.length > 0)

  // Freeze the starting balance at the previous day. Only the actual value
  // should change as entries are added within this review.
  const previous = add(start, -1)
  const prior = aggregate(records(db, rule.field, g.start, previous), rule.op)
  const duration = days(start, end)
  const before = elapsedShare(rule, g.start, g.end, previous)
  const through = elapsedShare(rule, g.start, g.end, end)
  function allocation(balance, availableDays) {
    const share = (target) => {
      if (!discrete(rule))
        return Number((((target - (balance ?? 0)) * duration) / availableDays).toPrecision(12))
      const dueBefore = whole(target * before)
      if (balance == null) return whole(target * through) - dueBefore
      // Carry fractional progress between reviews so small weekly quotas
      // eventually produce a whole milestone.
      const carry = target * before - dueBefore
      const remainingShare = (through - before) / (1 - before)
      return whole(carry + (target - balance - carry) * remainingShare)
    }
    const result = mapTargets(discrete(rule) ? wholeRule(rule) : rule, share)
    // An already exceeded minimum requires no further work.
    if (['gte', 'gt'].includes(rule.compare) && +rule.target >= 0 && result.target < 0) {
      result.target = 0
      result.compare = 'gte'
    }
    return result
  }
  const adaptive = allocation(prior, days(start, g.end))
  const consistent = allocation(null, days(g.start, g.end))
  const pace = paceComparison(adaptive, value, 1, rows.length > 0)
  return {
    ...pace,
    adaptive,
    consistent,
    adaptiveOnly: pace.onPace && !matches(value, consistent),
  }
}

// Actual and expected share a domain, even for values that exceed a target.
export function paceBar(r, value, scale, expected = expectedRule(r, scale)) {
  const targets = r.compare === 'range' ? [+r.target, +r.high] : [+r.target]
  const markers = r.compare === 'range' ? [expected.target, expected.high] : [expected.target]
  const low = Math.min(0, ...targets, ...markers, value ?? 0)
  const high = Math.max(0, ...targets, ...markers, value ?? 0)
  const position = (n) => (high === low ? 0 : (100 * (n - low)) / (high - low))
  return {
    actual: value == null ? 0 : position(value),
    markers: markers.map(position),
  }
}
export function measure(db, g, r, day, window) {
  // Preview the first active period for scheduled goals, without reading ahead.
  const asOf = later(g.start, earlier(day, g.end))
  const p = window || (r.kind === 'goal' ? g : period(r.kind, asOf, weekdayAt(db, asOf)))
  const start = later(p.start, g.start),
    end = earlier(p.end, g.end)
  const rows = records(db, r.field, start, earlier(end, day))
  const value = aggregate(rows, r.op)
  const total = cumulative(r)
  const duration = days(start, end)
  const periodDays = days(p.start, p.end)
  const scale = total ? elapsedShare(r, start, end, day) : 1
  const prorated = !!g.prorateSubgoals && total && r.kind !== 'goal' && duration < periodDays
  let effective = r
  if (prorated) {
    const portion = (n) => Number(((+n * duration) / periodDays).toPrecision(12))
    effective = mapTargets(discrete(r) ? wholeRule(r) : r, portion)
    if (discrete(r)) effective = mapTargets(effective, whole)
  }
  const met = (rows.length > 0 || (prorated && discrete(r) && day >= end)) && matches(value, effective)
  const fraction =
    +effective.target > 0 && value != null ? clamp(value / +effective.target) : Number(met)
  return {
    ...paceComparison(effective, value, scale, rows.length > 0),
    effective,
    prorated,
    met,
    percent: Math.round(100 * fraction),
    start,
    end,
  }
}
export function withEntries(db, fields, day, values) {
  const entries = { ...db.entries }
  for (const f of fields) {
    const key = f.entryDate || day
    const data = { ...entries[f.id] }
    if (provided(values[f.id]))
      data[key] = f.type === 'integer' || f.type === 'decimal' ? Number(values[f.id]) : values[f.id]
    else delete data[key]
    entries[f.id] = data
  }
  return { ...db, entries }
}
export function streak(db, day) {
  let count = 0
  for (let d = db.checks[day] ? day : add(day, -1); db.checks[d]; d = add(d, -1)) count++
  return count
}
export function reviewState(db, r, today) {
  if (db.reviews[r.id]?.complete) return 'Completed'
  if (r.end > today) return 'Scheduled'
  if (!db.checks[r.end]) return 'Check-in due'
  if (r.kind === 'monthly') {
    const id = 'weekly-' + r.end
    const weekly = db.reviews[id]
    if (
      (weekly || db.drafts?.[id] || date(r.end).getDay() === weekdayAt(db, r.end)) &&
      !weekly?.complete
    )
      return 'Weekly first'
  }
  return db.drafts?.[r.id] || db.reviews[r.id] ? 'Draft' : 'Ready'
}
export const canReview = (state) => ['Ready', 'Draft', 'Completed'].includes(state)
export function fieldsFor(db, day, kind, start = day) {
  // A final short period is recorded on the deadline, even if reviewed later.
  return visibleGoals(db)
    .filter((g) => g.start <= day && g.end >= start)
    .flatMap((g) =>
      g.fields
        .filter((f) => f.cadence === kind)
        .map((f) => ({ ...f, goal: g, entryDate: earlier(day, g.end), partial: g.end < day })),
    )
}
export const checkInComplete = (fields, values) =>
  fields.every((f) => {
    const v = values[f.id]
    if (f.type === 'boolean') return typeof v === 'boolean'
    if (!provided(v)) return false
    if (f.type === 'integer') return Number.isInteger(Number(v))
    return f.type !== 'decimal' || Number.isFinite(Number(v))
  })

export function saveDaily(db, day, values, line, star) {
  const fields = fieldsFor(db, day, 'daily')
  if (!checkInComplete(fields, values)) return null
  const next = withEntries(withDraft(db, 'daily-' + day, null), fields, day, values)
  next.checks = { ...db.checks, [day]: true }
  next.lines = { ...db.lines }
  if (line.trim()) next.lines[day] = { text: line.trim(), star }
  else delete next.lines[day]
  return next
}
export function saveReviewCheckIn(db, r, values, answers) {
  if (!canReview(reviewState(db, r, r.end))) return null
  const fields = reviewFields(db, r)
  if (!checkInComplete(fields, values)) return null
  const next = withEntries(withDraft(db, r.id, null), fields, r.end, values)
  const saved = db.reviews[r.id]
  const record = {
    ...r,
    complete: false,
    ...saved,
    checkedFields: fields.map((f) => f.id),
    sample: false,
  }
  next.reviews = { ...db.reviews, [r.id]: record }
  if (saved?.complete && JSON.stringify(saved.answers ?? {}) === JSON.stringify(answers)) return next
  return withDraft(next, r.id, { stage: 'reflection', answers })
}
export function reviewNeedsCheckIn(db, r, fields, values) {
  const saved = db.reviews[r.id]
  if (db.drafts?.[r.id]?.stage === 'checkin' || !saved) return true
  // A completed review already passed its original check-in requirements.
  if (saved.complete) return false
  return (
    fields.some((f) => saved.checkedFields && !saved.checkedFields.includes(f.id)) ||
    !checkInComplete(fields, values)
  )
}
export function completeReview(db, r, answers) {
  const saved = db.reviews[r.id]
  const fields = reviewFields(db, r)
  const committed = Object.fromEntries(fields.map((f) => [f.id, db.entries[f.id]?.[f.entryDate]]))
  if (!canReview(reviewState(db, r, r.end)) || reviewNeedsCheckIn(db, r, fields, committed)) return null
  const record = {
    ...saved,
    answers,
    complete: true,
    sample: false,
    scope: saved.scope ?? reviewScope(reviewGoals(db, r)),
  }
  return { ...withDraft(db, r.id, null), reviews: { ...db.reviews, [r.id]: record } }
}

// Snapshots contain configuration only. Field IDs still refer to the live entry store.
function configuration(g) {
  const { id, name, icon, color, category, main, subs, fields } = g
  return structuredClone({ id, name, icon, color, category, main, subs, fields })
}
// Responses and portable exports share one copy of repeated review configurations.
export function serializeTracker(db) {
  const versions = []
  const seen = new Map()
  const reviews = Object.fromEntries(
    Object.entries(db.reviews).map(([id, r]) => {
      if (!r.scope) return [id, r]
      const scope = r.scope.map(({ config, ...m }) => {
        if (!config) return m
        const key = JSON.stringify(config)
        if (!seen.has(key)) {
          seen.set(key, versions.length)
          versions.push(config)
        }
        return { ...m, version: seen.get(key) }
      })
      return [id, { ...r, scope }]
    }),
  )
  return JSON.stringify({ ...db, reviews, versions })
}
function timeline(g) {
  return { start: g.start, end: g.end, prorateSubgoals: !!g.prorateSubgoals }
}
export function reviewScope(goals) {
  return goals.map((g) => ({
    id: g.id,
    ...timeline(g),
    config: configuration(g),
    paceTypes: Object.fromEntries(
      [g.main, ...g.subs].map((rule) => [rule.id, rule.paceType ?? 'continuous']),
    ),
    subs: g.subs.map((s) => s.id),
    fields: g.fields.map((f) => f.id),
  }))
}
export function reviewGoals(db, review) {
  const saved = db.reviews[review.id]
  const overlaps = (g) => g.start <= review.end && g.end >= review.start
  const goals = visibleGoals(db)
  if (!saved?.scope) return goals.filter(overlaps)
  return goals.flatMap((g) => {
    const member = saved.scope.find((m) => m.id === g.id)
    if (!member) return []
    const dates = timeline(member.start && member.end ? member : g)
    if (!overlaps(dates)) return []
    const version = member.config || g
    // Older scopes are continuous regardless of the current selection.
    const atCompletion = (rule) => ({ ...rule, paceType: member.paceTypes?.[rule.id] ?? 'continuous' })
    return [
      {
        ...version,
        ...dates,
        // Keep rule metadata even when a legacy scope predates the referenced
        // field. reviewFields limits which inputs can appear in the check-in.
        fields: version.fields,
        main: atCompletion(version.main),
        subs: version.subs.filter((s) => member.subs.includes(s.id)).map(atCompletion),
      },
    ]
  })
}
export function reviewFields(db, review, goals = reviewGoals(db, review)) {
  const scope = db.reviews[review.id]?.scope
  const fields = fieldsFor({ goals }, review.end, review.kind, review.start)
  return scope
    ? fields.filter((f) => scope.some((m) => m.id === f.goal.id && m.fields.includes(f.id)))
    : fields
}

// Capture missing membership or dates once, before any edits to older goals.
export function upgradeReviews(db) {
  const goals = db.goals.map((g) => ({
    ...g,
    subs: g.subs.map((s) => {
      if (s.title?.trim()) return s
      const field = g.fields.find((f) => f.id === s.field)
      const sampleName = g.sample && sampleTitles[field.name + '-' + s.target]
      const title =
        sampleName ||
        (s.kind === 'weekly' ? 'Weekly' : 'Monthly') + ' · ' + field.name + ' ' + targetLabel(s)
      return { ...s, title }
    }),
  }))
  const reviews = { ...db.reviews }
  for (const review of Object.values(reviews)) {
    if (!review.complete) continue
    if (review.scope) {
      const scope = review.scope.map(({ version, ...m }) => {
        const goal = goals.find((g) => g.id === m.id)
        const config = m.config ?? db.versions?.[version] ?? (goal && configuration(goal))
        return { ...(!m.start && goal ? timeline(goal) : {}), ...m, config }
      })
      reviews[review.id] = { ...review, scope }
      continue
    }
    let members = reviewGoals({ ...db, goals }, review)
    // Original demo reviews only contained the first field and subgoal of each sample.
    if (review.sample)
      members = members
        .filter((g) => g.sample)
        .map((g) => ({ ...g, subs: g.subs.slice(0, 1), fields: g.fields.slice(0, 1) }))
    reviews[review.id] = { ...review, scope: reviewScope(members) }
  }
  const { versions, ...tracker } = db
  return { ...tracker, goals, reviews }
}
export function createField(type = 'integer') {
  return { id: uid(), type, cadence: 'daily', name: '', unit: '' }
}
export function newGoal(day) {
  const f = createField()
  return {
    id: uid(),
    name: '',
    start: day,
    end: last(day),
    prorateSubgoals: true,
    icon: 'target',
    color: 0,
    fields: [f],
    main: ruleFor(f),
    subs: [],
    charts: [],
  }
}
const sampleTitles = {
  'Miles run-18': 'Run 18 miles this week',
  'Pages read-900': 'Read 900 pages this month',
  'Did you meditate?-5': 'Meditate five days this week',
  'Guitar practice-120': 'Practice guitar for two hours',
}
export function exampleData(day) {
  const db = {
    name: 'Alex Morgan',
    weekday: 0,
    checks: {},
    entries: {},
    lines: {},
    goals: [],
    reviews: {},
    letters: [],
    sample: true,
  }
  const sample = [
    ['Run 1,000 miles', 'Miles run', 'decimal', 'mi', 'shoe', 0, 1000, 0.84, 18],
    ['Read 12,000 pages', 'Pages read', 'integer', 'pages', 'book', 1, 12000, 0.73, 900],
    ['Meditate 250 days', 'Did you meditate?', 'boolean', '', 'lotus', 2, 250, 0.92, 5],
    ['Play guitar for 100 hours', 'Guitar practice', 'integer', 'min', 'guitar', 3, 6000, 0.62, 120],
  ]
  const elapsed = days(first(day), day) - 1
  sample.forEach(([name, label, type, unit, icon, color, target, ratio, sub], i) => {
    const f = { ...createField(type), name: label, unit }
    const main = { ...ruleFor(f), target }
    const g = {
      ...newGoal(first(day)),
      prorateSubgoals: false,
      sample: true,
      name,
      icon,
      color,
      fields: [f],
      main,
      subs: [
        {
          ...ruleFor(f, i === 1 ? 'monthly' : 'weekly'),
          target: sub,
          title: sampleTitles[label + '-' + sub],
        },
      ],
      charts: [{ id: uid(), field: f.id, op: main.op, group: 'monthly', style: 'bar' }],
    }
    db.goals.push(g)
    db.entries[f.id] = {}
    for (let j = 1; j <= elapsed; j++) {
      const d = add(first(day), j - 1)
      const amount = (n) => Math.round((n * ratio * target) / 356)
      const v = amount(j) - amount(j - 1)
      db.entries[f.id][d] = type === 'boolean' ? v > 0 : v
    }
  })
  const lines = [
    'The long way home was worth it for the sunset.',
    'Finished a chapter over coffee before the house woke up.',
    'I finally played that tricky chord change cleanly.',
    'Fresh air and a slow morning run.',
    'Called an old friend and lost track of time.',
    'Made pasta from scratch for the first time.',
    'Ten minutes of quiet made the whole day easier.',
    'A rainy afternoon and a very good book.',
    'Took a new trail through the park today.',
    'Started learning a new song.',
    'Lunch outside in the sunshine.',
    'Showed up for myself even when I felt tired.',
  ]
  lines.forEach((text, i) => {
    const d = add(day, -1 - i)
    db.checks[d] = 'sample'
    db.lines[d] = { text, star: i === 1 || i === 6, sample: true }
  })
  for (const r of schedule(year(day), db)) {
    if (r.end >= day) continue
    db.reviews[r.id] = {
      ...r,
      complete: true,
      scope: reviewScope(db.goals),
      sample: true,
      reflection:
        r.kind === 'weekly'
          ? 'Morning practice helped me stay consistent. Next week I’ll make more room for reading.'
          : 'I enjoyed building a routine. Next month I’ll set aside a little more time for guitar.',
    }
  }
  db.letters = [
    {
      id: uid(),
      title: 'A little reminder',
      body: 'Dear Alex,\n\nRemember how hard it was to start? I hope you take a minute today to notice how far you’ve come.\n\nKeep showing up, one day at a time.',
      sent: add(day, -41),
      due: add(day, -2),
      sample: true,
    },
  ]
  return db
}
export function withoutSamples(db) {
  const keep = (obj) =>
    Object.fromEntries(Object.entries(obj).filter(([, x]) => !x.sample && x !== 'sample'))
  const entries = { ...db.entries }
  for (const g of db.goals.filter((g) => g.sample)) for (const f of g.fields) delete entries[f.id]
  return {
    ...db,
    sample: false,
    name: db.name === 'Alex Morgan' ? '' : db.name,
    entries,
    goals: db.goals.filter((g) => !g.sample),
    letters: db.letters.filter((l) => !l.sample),
    checks: keep(db.checks),
    lines: keep(db.lines),
    reviews: keep(db.reviews),
  }
}
