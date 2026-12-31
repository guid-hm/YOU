import test from 'node:test'
import assert from 'node:assert/strict'
import {
  period,
  monthEnd,
  reviewState,
  schedule,
  year,
  newGoal,
  measure,
  withEntries,
  fieldsFor,
  aggregate,
  matches,
  inbox,
  exampleData,
  withoutSamples,
  withWeekday,
  streak,
  days,
  calendarMonth,
  reviewScope,
  reviewFields,
  reviewGoals,
  upgradeReviews,
  checkInComplete,
  periodPace,
  paceBar,
  paceComparison,
  targetLabel,
  decimal,
  ruleFor,
  withDraft,
  saveDaily,
  saveReviewCheckIn,
  reviewNeedsCheckIn,
  completeReview,
  visibleGoals,
  groupByCategory,
  previousYears,
  planningDay,
  serializeTracker,
} from './model.js'

const day = '2026-12-23'
const base = { weekday: 0, entries: {}, checks: {}, reviews: {} }
const goal = newGoal('2026-01-01')
const f = goal.fields[0]
const db = { ...base, goals: [goal] }
test('a new goal starts on its creation date and ends December 31', () => {
  const created = newGoal(day)
  assert.equal(created.start, day)
  assert.equal(created.end, '2026-12-31')
  assert.equal(days(created.start, created.end), 9)
  assert.equal(exampleData(day).goals[0].start, '2026-01-01')
  assert.equal(monthEnd('2028-02-12'), '2028-02-29')
})
test('a future goal previews its first period and only appears on active dates', () => {
  const g = newGoal('2027-01-07')
  const data = { ...base, goals: [g] }
  const sub = { ...ruleFor(g.fields[0], 'weekly'), target: 7 }
  const preview = measure(data, g, sub, day)
  assert.deepEqual([preview.start, preview.end], ['2027-01-07', '2027-01-10'])
  assert.equal(preview.effective.target, 4)
  assert.equal(preview.scale, 0)
  assert.equal(fieldsFor(data, '2027-01-06', 'daily').length, 0)
  assert.equal(fieldsFor(data, g.start, 'daily').length, 1)
  assert.equal(reviewGoals(data, period('weekly', '2027-01-03', 0)).length, 0)
  assert.equal(reviewGoals(data, period('weekly', g.start, 0)).length, 1)
})
test('midyear pace excludes earlier entries and uses active days for both targets', () => {
  const g = { ...goal, start: '2026-07-01', main: { ...goal.main, target: 184 } }
  const data = { ...db, entries: { [f.id]: { '2026-06-30': 999, '2026-07-01': 1, '2026-07-05': 4 } } }
  const first = measure(data, g, g.main, g.start)
  assert.equal(first.value, 1)
  assert.equal(first.scale, 1 / 184)
  assert.equal(first.percent, 1)
  for (const [kind, n] of [
    ['weekly', 5],
    ['monthly', 31],
  ]) {
    const pace = periodPace(data, g, period(kind, g.start, 0))
    assert.equal(pace.adaptive.target, n)
    assert.equal(pace.consistent.target, n)
  }
})
test('subgoals prorate partial periods, including both ends of ranges, and reset fully', () => {
  const g = { ...goal, start: '2026-04-16', end: '2026-05-06' }
  const data = {
    ...db,
    entries: { [f.id]: { '2026-04-15': 99, '2026-04-16': 4, '2026-04-30': 11, '2026-05-06': 6 } },
  }
  const weekly = { ...ruleFor(f, 'weekly'), target: 7, compare: 'range', high: 14 }
  const firstWeek = measure(data, g, weekly, '2026-04-19')
  assert.equal(targetLabel(firstWeek.effective), '4 – 8')
  assert.ok(firstWeek.met)
  assert.equal(firstWeek.percent, 100)
  assert.equal(measure(data, g, weekly, '2026-04-26').effective.target, 7)
  const lastWeek = measure(data, g, weekly, '2026-05-10', period('weekly', g.end, 0))
  assert.equal(targetLabel(lastWeek.effective), '3 – 6')
  assert.ok(lastWeek.met)
  const monthly = { ...ruleFor(f, 'monthly'), target: 30 }
  const mid = measure(data, g, monthly, '2026-04-19')
  assert.equal(mid.effective.target, 15)
  assert.equal(mid.scale, 4 / 15)
  assert.ok(mid.onPace)
  assert.equal(mid.percent, 27)
  assert.ok(measure(data, g, monthly, '2026-04-30').met)
  assert.equal(decimal(measure(data, g, monthly, '2026-05-31').effective.target), '5.8')
  for (const op of ['average', 'min', 'max', 'latest']) {
    assert.equal(measure(data, g, { ...monthly, op }, g.start).effective.target, 30)
  }
})
test('one-day goal on leap day prorates the February count without shrinking the main goal', () => {
  const leap = '2028-02-29'
  const g = { ...goal, start: leap, end: leap, main: { ...goal.main, target: 5 } }
  const data = { ...db, entries: { [f.id]: { [leap]: 5 } } }
  const rule = { ...ruleFor(f, 'monthly'), op: 'count', target: 29 }
  const result = measure(data, g, rule, leap)
  assert.equal(result.effective.target, 1)
  assert.ok(result.met)
  assert.equal(periodPace(data, g, period('monthly', leap, 0)).adaptive.target, 5)
})
test('older dates and partial targets stay intact in completed reviews after rescheduling', () => {
  const r = period('weekly', '2026-01-04', 0)
  const sub = { ...ruleFor(f, 'weekly'), title: 'Weekly total', target: 7 }
  const g = { ...goal, subs: [sub] }
  delete g.prorateSubgoals
  const oldScope = [{ id: g.id, fields: [f.id], subs: [sub.id] }]
  const saved = { ...r, complete: true, scope: oldScope }
  const upgraded = upgradeReviews({ ...db, goals: [g], reviews: { [r.id]: saved } })
  assert.deepEqual(upgraded.goals[0], g)
  const edited = { ...g, start: '2026-06-01', end: '2026-06-30', prorateSubgoals: true }
  const changed = upgradeReviews({ ...upgraded, goals: [edited, newGoal('2026-01-02')] })
  const members = reviewGoals(changed, r)
  assert.equal(members.length, 1)
  assert.equal(members[0].start, g.start)
  assert.equal(members[0].end, g.end)
  assert.equal(measure(changed, members[0], sub, r.end, r).effective.target, 7)
  const corrected = withEntries(changed, [f], r.end, { [f.id]: 7 })
  assert.ok(measure(corrected, members[0], sub, r.end, r).met)
})
test('weeks reset on Monday by default, including over the year boundary', () => {
  assert.equal(period('weekly', day, 0).start, '2026-12-21')
  assert.equal(period('weekly', day, 0).end, '2026-12-27')
  assert.equal(period('weekly', '2026-12-28', 0).end, '2027-01-03')
  assert.equal(period('weekly', day, 3).start, '2026-12-17')
})
test('changing the review weekday creates no new reviews in the past', () => {
  const old = schedule(year(day), db)
  const updated = schedule(year(day), withWeekday(db, day, 3))
  const before = (r) => r.end < day
  assert.deepEqual(old.filter(before), updated.filter(before))
  assert.equal(updated.find((r) => r.end >= day).end, day)
  assert.equal(updated.filter((r) => r.kind === 'monthly').length, 12)
})
test('month end waits for the weekly review, including drafts on a shared date', () => {
  const end = '2026-05-31'
  const pair = schedule(2026, db).filter((r) => r.end === end)
  assert.equal(pair.length, 2)
  for (const r of pair) {
    assert.equal(reviewState(db, r, '2026-05-30'), 'Scheduled')
    assert.equal(reviewState(db, r, end), 'Check-in due')
    assert.equal(
      reviewState({ ...db, checks: { [end]: true } }, r, end),
      r.kind === 'weekly' ? 'Ready' : 'Weekly first',
    )
    assert.equal(reviewState({ ...db, reviews: { [r.id]: { complete: true } } }, r, end), 'Completed')
  }
  const [week, month] = pair
  const checked = { ...db, checks: { [end]: true } }
  assert.equal(saveReviewCheckIn(checked, month, {}, {}), null)
  const started = saveReviewCheckIn(checked, week, {}, {})
  assert.equal(reviewState(started, week, end), 'Draft')
  assert.equal(reviewState(started, month, end), 'Weekly first')
  const done = completeReview(started, week, { 0: 'Done' })
  assert.equal(reviewState(done, week, end), 'Completed')
  assert.equal(reviewState(done, month, end), 'Ready')
})
test('moving a review day preserves an unsubmitted weekly draft and its monthly prerequisite', () => {
  const end = '2026-05-31'
  const week = period('weekly', end, 0)
  const draft = withDraft({ ...db, checks: { [end]: true } }, week.id, { stage: 'checkin', values: {} })
  const changed = withWeekday(draft, end, 3)
  const pair = schedule(2026, changed).filter((r) => r.end === end)
  assert.deepEqual(
    pair.map((r) => r.kind),
    ['weekly', 'monthly'],
  )
  assert.deepEqual(
    pair.map((r) => reviewState(changed, r, end)),
    ['Draft', 'Weekly first'],
  )
  const done = completeReview(saveReviewCheckIn(changed, week, {}, {}), week, { 0: 'Finished' })
  assert.equal(reviewState(done, pair[1], end), 'Ready')
})
test('integer, decimal, boolean, and text aggregate correctly', () => {
  const rows = [
    ['a', 0.1],
    ['b', 0.2],
  ]
  assert.equal(aggregate(rows, 'sum'), 0.3)
  assert.equal(aggregate(rows, 'average'), 0.15)
  assert.equal(
    aggregate(
      [
        ['a', false],
        ['b', true],
        ['c', true],
      ],
      'yes',
    ),
    2,
  )
  assert.equal(aggregate([['a', false]], 'no'), 1)
  assert.equal(aggregate([['a', 'words']], 'count'), 1)
  assert.equal(aggregate([], 'average'), null)
})
test('comparisons distinguish inclusive and strict boundaries', () => {
  for (const compare of ['eq', 'gte', 'lte', 'range'])
    assert.ok(matches(3, { compare, target: 3, high: 4 }))
  for (const compare of ['lt', 'gt']) assert.equal(matches(3, { compare, target: 3 }), false)
  assert.equal(matches(5, { compare: 'range', target: 3, high: 4 }), false)
})
test('updates replace the existing day, and false and zero are retained', () => {
  const fields = [f, { id: 'b', type: 'boolean' }]
  const one = withEntries(db, fields, day, { [f.id]: 12, b: true })
  const two = withEntries(one, fields, day, { [f.id]: '0', b: false })
  assert.deepEqual(two.entries[f.id], { [day]: 0 })
  assert.equal(two.entries.b[day], false)
  assert.equal(one.entries.b[day], true)
})
test('periods exclude prior and future entries and show linear pace', () => {
  const data = {
    ...db,
    entries: { [f.id]: { '2026-03-31': 25, '2026-04-12': 40, '2026-04-15': 10, '2026-04-16': 22 } },
  }
  const r = { ...goal.main, target: 100, kind: 'monthly' }
  const result = measure(data, goal, r, '2026-04-15')
  assert.equal(result.value, 50)
  assert.equal(result.scale, 0.5)
  assert.ok(result.onPace)
  assert.equal(result.met, false)
  assert.equal(measure(data, goal, { ...r, kind: 'weekly' }, '2026-04-15').value, 10)
  assert.equal(measure(data, goal, { ...r, op: 'average' }, '2026-04-15').scale, 1)
  assert.equal(measure(data, goal, { ...r, kind: 'goal' }, '2026-04-15').value, 75)
})
test('weekly fields respect custom deadlines within the review week', () => {
  const short = { ...goal, end: day, fields: [{ ...f, cadence: 'weekly' }] }
  const data = { ...db, goals: [short] }
  assert.equal(fieldsFor(data, day, 'daily').length, 0)
  const fields = fieldsFor(data, '2026-12-27', 'weekly', '2026-12-21')
  const saved = withEntries(data, fields, '2026-12-27', { [f.id]: '5' })
  assert.deepEqual(saved.entries[f.id], { [day]: 5 })
  assert.equal(measure(saved, short, { ...short.main, target: 5 }, '2026-12-27').met, true)
  assert.equal(fieldsFor(data, '2027-01-03', 'weekly', '2026-12-28').length, 0)
})
test('letters stay hidden until delivery and arrive newest first', () => {
  const letters = [{ due: '2026-12-21', read: true }, { due: '2026-12-24' }, { due: day }]
  assert.deepEqual(inbox({ letters }, day), [letters[2], letters[0]])
  assert.equal(inbox({ letters }, '2026-12-24')[0], letters[1])
})
test('removing samples preserves user-created data', () => {
  const data = exampleData(day)
  assert.equal(streak(data, day), 12)
  data.goals.push(goal)
  data.lines[day] = { text: 'My day' }
  data.checks[day] = true
  const clean = withoutSamples(data)
  assert.deepEqual(clean.goals, [goal])
  assert.deepEqual(clean.lines, { [day]: { text: 'My day' } })
  assert.deepEqual(clean.checks, { [day]: true })
  assert.deepEqual(clean.entries, {})
  assert.deepEqual(clean.letters, [])
})

test('calendar aligns leap days and crosses the year boundary', () => {
  const feb = calendarMonth('2028-03-31', -1, 0)
  assert.equal(feb.headings[0], 'Mon')
  assert.equal(feb.leading, 1)
  assert.equal(feb.dates.length, 29)
  assert.equal(feb.dates.at(-1), '2028-02-29')
  const jan = calendarMonth('2026-12-31', 1, 3)
  assert.equal(jan.start, '2027-01-01')
  assert.equal(jan.headings[0], 'Thu')
  assert.equal(jan.leading, 1)
})
test('review validation requires all fields and accepts explicit No and zero', () => {
  const fields = [
    { id: 'a', type: 'boolean' },
    { id: 'b', type: 'integer' },
    { id: 'c', type: 'text' },
  ]
  assert.ok(!checkInComplete(fields, { b: 0, c: 'good' }))
  assert.ok(!checkInComplete(fields, { a: false, b: 0, c: '  ' }))
  assert.ok(!checkInComplete(fields, { a: true, b: '', c: 'good' }))
  assert.ok(checkInComplete(fields, { a: false, b: 0, c: 'good' }))
  assert.ok(checkInComplete([], {}))
})
for (const kind of ['weekly', 'monthly'])
  test(kind + ' history excludes new items but reads revised entries', () => {
    const review = period(kind, '2026-01-07', 0)
    const g = {
      ...goal,
      fields: [{ ...f, cadence: kind }],
      subs: [{ ...ruleFor(f, kind), title: 'First', target: 10 }],
    }
    const saved = { ...review, complete: true, scope: reviewScope([g]) }
    const changed = {
      ...g,
      fields: [...g.fields, { ...f, id: 'extra', cadence: kind }],
      subs: [...g.subs, ruleFor(f, kind)],
    }
    const data = { ...db, goals: [newGoal(day), changed], reviews: { [review.id]: saved } }
    const members = reviewGoals(data, review)
    assert.equal(members.length, 1)
    assert.deepEqual(members[0].subs, g.subs)
    const fields = reviewFields(data, review)
    assert.deepEqual(
      fields.map((x) => x.id),
      [f.id],
    )
    const before = withEntries(data, fields, review.end, { [f.id]: 5 })
    const after = withEntries(before, fields, review.end, { [f.id]: 11 })
    assert.equal(measure(before, g, g.subs[0], review.end, review).met, false)
    assert.equal(measure(after, g, g.subs[0], review.end, review).met, true)
    assert.equal(reviewGoals(after, review).length, 1)
  })
test('legacy reviews gain stable membership and existing subgoals get editable names', () => {
  const r = period('monthly', '2026-01-03', 0)
  const old = {
    ...db,
    goals: [{ ...goal, subs: [{ ...ruleFor(f, 'monthly'), title: undefined, target: '3' }] }],
    reviews: { [r.id]: { ...r, complete: true } },
  }
  const upgraded = upgradeReviews(old)
  assert.ok(upgraded.goals[0].subs[0].title)
  const restored = upgradeReviews({ ...upgraded, goals: [...upgraded.goals, newGoal(day)] })
  assert.equal(reviewGoals(restored, r).length, 1)
})
test('period pace and cumulative pace can differ in either direction', () => {
  const g = { ...goal, main: { ...goal.main, target: 365 } }
  const r = period('weekly', '2026-01-11', 0)
  const data = { ...db, entries: { [f.id]: { '2026-01-01': 20, '2026-01-06': 4 } } }
  const weekly = periodPace(data, g, r)
  const overall = measure(data, g, g.main, r.end)
  assert.equal(weekly.onPace, false)
  assert.equal(weekly.consistent.target, 7)
  assert.equal(decimal(weekly.adaptive.target), '6.7')
  assert.equal(decimal(weekly.delta), '-2.7')
  assert.equal(overall.onPace, true)
  assert.equal(overall.delta, 13)
  assert.equal(paceComparison({ ...g.main, compare: 'lte', target: 20 }, 8, 0.5, true).onPace, true)
})
for (const kind of ['weekly', 'monthly']) {
  test(kind + ' uses opening progress and shows both, adaptive-only and missed pace', () => {
    // Three equal periods with a consistent target of 20 per period.
    const dates =
      kind === 'weekly'
        ? ['2026-01-05', '2026-01-12', '2026-01-18', '2026-01-25']
        : ['2026-03-02', '2026-04-01', '2026-04-30', '2026-05-30']
    const [start, from, through, end] = dates
    const g = { ...goal, start, end, main: { ...goal.main, target: 60 } }
    const review = period(kind, through, 0)
    const result = (prior, actual) =>
      periodPace(
        {
          entries: {
            [f.id]: { '2025-12-31': 200, [start]: prior, [from]: actual, [through]: 2, [end]: 100 },
          },
        },
        g,
        review,
      )
    const yellow = result(30, 13)
    assert.equal(yellow.adaptive.target, 15)
    assert.equal(yellow.consistent.target, 20)
    assert.equal(yellow.delta, 0)
    assert.ok(yellow.onPace && yellow.adaptiveOnly)
    const green = result(30, 18)
    assert.equal(green.adaptive.target, 15)
    assert.ok(green.onPace && !green.adaptiveOnly)
    const red = result(10, 18)
    assert.equal(red.adaptive.target, 25)
    assert.equal(red.consistent.target, 20)
    assert.equal(red.delta, -5)
    assert.ok(!red.onPace && !red.adaptiveOnly)
    assert.ok(result(10, 23).onPace)
    assert.equal(result(62, 0).adaptive.target, 0)
  })
}
test('final short week uses the entire remaining count and clips dates at the deadline', () => {
  const g = {
    ...goal,
    start: '2026-01-05',
    end: '2026-01-14',
    main: { ...goal.main, op: 'yes', target: 5 },
  }
  const review = period('weekly', '2026-01-14', 0)
  const entries = {
    [f.id]: {
      '2026-01-05': true,
      '2026-01-06': false,
      '2026-01-11': true,
      '2026-01-12': true,
      '2026-01-14': true,
      '2026-01-15': true,
    },
  }
  const pace = periodPace({ entries }, g, review)
  assert.equal(pace.value, 2)
  assert.equal(pace.adaptive.target, 3)
  assert.equal(pace.consistent.target, 1.5)
  assert.equal(pace.delta, -1)
  assert.ok(!pace.onPace)
})
test('adaptive limits and ranges use their own boundaries, averages stay fixed', () => {
  const g = { ...goal, start: '2026-01-05', end: '2026-01-18' }
  const review = period('weekly', g.end, 0)
  const entries = { [f.id]: { '2026-01-11': 3, '2026-01-12': 6 } }
  const evaluate = (compare, op = 'sum') =>
    periodPace({ entries }, { ...g, main: { ...g.main, op, compare, target: 10, high: 14 } }, review)
  assert.ok(evaluate('lte').adaptiveOnly)
  assert.equal(targetLabel(evaluate('range').adaptive, 1, decimal), '7.0 – 11.0')
  assert.equal(evaluate('range').delta, -1)
  assert.equal(evaluate('gte', 'average').adaptive, undefined)
  assert.equal(evaluate('gte', 'average').delta, -4)
})
test('expected positions show progress ahead and behind, with one decimal in labels', () => {
  const r = { ...goal.main, target: 100 }
  assert.deepEqual(paceBar(r, 40, 0.5), { actual: 40, markers: [50] })
  assert.deepEqual(paceBar(r, 65, 0.5), { actual: 65, markers: [50] })
  assert.deepEqual(paceBar(r, 125, 1), { actual: 100, markers: [80] })
  assert.equal(targetLabel(r, 1 / 3, decimal), '≥ 33.3')
  const range = { ...r, target: 50, high: 100, compare: 'range' }
  assert.equal(targetLabel(range, 0.5, decimal), '25.0 – 50.0')
  assert.deepEqual(paceBar(range, 30, 0.5).markers, [25, 50])
})

test('pace selection defaults to continuous without migrating entries or existing goals', () => {
  assert.equal(goal.main.paceType, 'continuous')
  assert.equal(ruleFor(f, 'weekly').paceType, 'continuous')
  const legacy = { ...goal.main, target: 12 }
  delete legacy.paceType
  const data = { ...db, goals: [{ ...goal, main: legacy }], entries: { [f.id]: { '2026-01-01': 0 } } }
  const snapshot = structuredClone(data)
  const loaded = upgradeReviews(data)
  assert.deepEqual(loaded, snapshot)
  const result = measure(loaded, goal, legacy, '2026-01-07')
  assert.equal(result.onPace, false)
  assert.equal(result.expected.target, 12 * (7 / 365))
  assert.deepEqual(data, snapshot)
})
test('discrete milestones are due at month end and carry across weekly boundaries', () => {
  const g = { ...goal, main: { ...goal.main, target: 12, paceType: 'discrete' } }
  const check = (d) => measure(db, g, g.main, d)
  assert.equal(check('2026-01-07').onPace, true)
  assert.equal(check('2026-01-30').expected.target, 0)
  assert.equal(check('2026-01-31').expected.target, 1)
  assert.equal(check('2026-01-31').onPace, false)
  assert.equal(check('2026-02-28').expected.target, 2)
  assert.equal(check(g.end).expected.target, 12)
  const first = periodPace(db, g, period('weekly', '2026-01-07', 0))
  assert.ok(first.onPace)
  assert.equal(first.consistent.target, 0)
  const due = periodPace(db, g, period('weekly', '2026-01-31', 0))
  assert.equal(due.consistent.target, 1)
  assert.equal(due.adaptive.target, 1)
  assert.equal(due.delta, -1)
  assert.ok(!due.onPace)
  const monthly = periodPace(db, g, period('monthly', '2026-01-31', 0))
  assert.equal(monthly.adaptive.target, 1)
  assert.ok(!monthly.onPace)
  const ahead = periodPace(
    { ...db, entries: { [f.id]: { '2026-01-01': 1 } } },
    g,
    period('monthly', '2026-02-01', 0),
  )
  assert.equal(ahead.adaptive.target, 1)
  assert.equal(ahead.consistent.target, 1)
})
test('short discrete goals carry milestones between periods and adapt to earlier progress', () => {
  const g = {
    ...goal,
    start: '2026-01-05',
    end: '2026-01-25',
    main: { ...goal.main, target: 6, paceType: 'discrete' },
  }
  const second = period('weekly', '2026-01-18', 0)
  const run = (prior) =>
    periodPace({ entries: { [f.id]: { '2026-01-11': prior, '2026-01-18': 1 } } }, g, second)
  const ahead = run(4)
  assert.equal(ahead.consistent.target, 2)
  assert.equal(ahead.adaptive.target, 1)
  assert.ok(ahead.adaptiveOnly)
  assert.equal(run(0).adaptive.target, 3)
  assert.equal(run(0).onPace, false)
  const final = periodPace({ entries: { [f.id]: { '2026-01-18': 2 } } }, g, period('weekly', g.end, 0))
  assert.equal(final.adaptive.target, 4)
  assert.equal(final.consistent.target, 2)
})
test('subgoal pace is independent and resets, with whole expected markers for ranges and counts', () => {
  const sub = { ...ruleFor(f, 'monthly'), op: 'yes', target: 3, paceType: 'discrete' }
  const data = { ...db, entries: { [f.id]: { '2026-04-08': false, '2026-04-10': true } } }
  const check = (date) => measure(data, goal, sub, date)
  assert.equal(check('2026-04-09').expected.target, 0)
  assert.equal(check('2026-04-10').expected.target, 1)
  assert.equal(check('2026-04-10').onPace, true)
  assert.equal(check('2026-04-20').onPace, false)
  assert.equal(check('2026-05-01').expected.target, 0)
  const weekly = { ...sub, kind: 'weekly', op: 'count', target: 2 }
  assert.equal(measure(db, goal, weekly, '2026-04-08').expected.target, 0)
  assert.equal(measure(db, goal, weekly, '2026-04-09').expected.target, 1)
  const range = { ...sub, compare: 'range', high: 4 }
  assert.deepEqual(paceBar(range, 1, 0.5).markers, [25, 50])
  assert.equal(paceComparison({ ...sub, op: 'average' }, 1, 1, true).expected.target, 3)
})
for (const kind of ['weekly', 'monthly']) {
  test(kind + ' review preserves pace choices independently and still reads corrected entries', () => {
    const r = period(kind, '2026-01-07', 0)
    const sub = { ...ruleFor(f, kind), target: 2, title: 'Milestones' }
    const g = { ...goal, main: { ...goal.main, target: 12, paceType: 'discrete' }, subs: [sub] }
    const changed = {
      ...g,
      main: { ...g.main, paceType: 'continuous' },
      subs: [{ ...sub, paceType: 'discrete' }],
    }
    const scope = reviewScope([g])
    const data = { ...db, goals: [changed], reviews: { [r.id]: { ...r, scope, complete: true } } }
    const saved = reviewGoals(data, r)[0]
    assert.equal(saved.main.paceType, 'discrete')
    assert.equal(saved.subs[0].paceType, 'continuous')
    const corrected = withEntries(data, [f], r.end, { [f.id]: 1 })
    assert.equal(measure(corrected, saved, saved.main, r.end).value, 1)
    const next = reviewGoals(data, period(kind, '2026-02-07', 0))[0]
    assert.equal(next.main.paceType, 'continuous')
    assert.equal(next.subs[0].paceType, 'discrete')
    const old = structuredClone(data)
    delete old.reviews[r.id].scope[0].paceTypes
    old.goals = [{ ...g, subs: changed.subs }]
    const legacy = reviewGoals(upgradeReviews(old), r)[0]
    assert.equal(legacy.main.paceType, 'continuous')
    assert.equal(legacy.subs[0].paceType, 'continuous')
  })
}
test('partial daily drafts persist separately and cannot complete a day', () => {
  const fields = [
    f,
    { id: 'second', type: 'boolean', cadence: 'daily' },
    { id: 'notes', type: 'text', cadence: 'daily' },
  ]
  const data = { ...db, lines: {}, goals: [{ ...goal, fields }] }
  const values = { [f.id]: 0, second: false, notes: '   ' }
  const draft = withDraft(data, 'daily-' + day, { values, line: 'not submitted', star: true })
  assert.equal(saveDaily(draft, day, values, '', false), null)
  const restored = upgradeReviews(JSON.parse(serializeTracker(draft)))
  assert.equal(restored.checks[day], undefined)
  assert.deepEqual(restored.entries, {})
  assert.deepEqual(restored.lines, {})
  assert.deepEqual(restored.drafts['daily-' + day].values, values)
  const saved = saveDaily(restored, day, { ...values, notes: 'Completed' }, 'A line', true)
  assert.equal(saved.checks[day], true)
  assert.equal(saved.entries[f.id][day], 0)
  assert.equal(saved.entries.second[day], false)
  assert.equal(saved.lines[day].star, true)
  assert.deepEqual(saved.drafts, {})
})
for (const kind of ['weekly', 'monthly'])
  test(kind + ' saves check-ins explicitly and reuses versioned rules with corrected values', () => {
    const r = period(kind, '2026-04-10', 0)
    const field = { ...f, name: 'Original field', cadence: kind }
    const sub = { ...ruleFor(f, kind), title: 'Original name', target: 100 }
    const g = {
      ...goal,
      name: 'Old goal',
      fields: [field],
      main: { ...goal.main, target: 150 },
      subs: [sub],
    }
    const data = { ...base, goals: [g], checks: { [r.end]: true } }
    const fields = reviewFields(data, r)
    const values = { [f.id]: '100' }
    const draft = withDraft(data, r.id, { stage: 'checkin', values, answers: {} })
    assert.ok(reviewNeedsCheckIn(draft, r, fields, values))
    assert.equal(completeReview(draft, r, { 0: 'Hello' }), null)
    assert.equal(draft.entries[f.id], undefined)
    const submitted = saveReviewCheckIn(draft, r, values, {})
    assert.ok(!reviewNeedsCheckIn(submitted, r, fields, values))
    assert.equal(measure(submitted, g, sub, r.end, r).met, true)
    const notes = { 0: 'Went well', 3: 'Continue' }
    const partial = withDraft(submitted, r.id, { stage: 'reflection', answers: notes })
    const saved = completeReview(partial, r, notes)
    assert.equal(saved.drafts[r.id], undefined)
    const changed = {
      ...g,
      name: 'New goal',
      main: { ...g.main, op: 'average', target: 1 },
      fields: [{ ...field, name: 'New field' }],
      subs: [],
    }
    const restored = upgradeReviews(JSON.parse(serializeTracker({ ...saved, goals: [changed] })))
    assert.deepEqual(restored.reviews[r.id].answers, notes)
    const historical = reviewGoals(restored, r)[0]
    assert.equal(historical.main.target, 150)
    assert.equal(historical.name, 'Old goal')
    assert.equal(historical.fields[0].name, 'Original field')
    assert.equal(historical.subs[0].title, 'Original name')
    assert.equal(reviewGoals(restored, period(kind, '2026-07-07', 0))[0].name, 'New goal')
    const correction = withEntries(restored, reviewFields(restored, r), r.end, { [f.id]: 99 })
    assert.equal(measure(correction, historical, historical.subs[0], r.end, r).met, false)
    assert.equal(measure(correction, historical, historical.main, r.end).value, 99)
    const edit = withDraft(restored, r.id, { stage: 'checkin', values: { [f.id]: '1' }, answers: notes })
    assert.equal(reviewNeedsCheckIn(edit, r, fields, values), true)
    assert.equal(edit.entries[f.id][r.end], 100)
  })
test('a legacy review can display a changed rule without requesting new fields', () => {
  const r = period('weekly', '2026-06-08', 0)
  const added = { ...f, id: 'added', name: 'New metric', cadence: 'weekly' }
  const g = { ...goal, fields: [{ ...f, cadence: 'weekly' }, added], main: ruleFor(added) }
  const scope = [{ id: g.id, fields: [f.id], subs: [] }]
  const data = upgradeReviews({
    ...db,
    goals: [g],
    reviews: { [r.id]: { ...r, complete: true, scope } },
  })
  const original = reviewGoals(data, r)[0]
  assert.equal(original.fields.find((field) => field.id === original.main.field).name, 'New metric')
  const fields = reviewFields(data, r)
  assert.deepEqual(
    fields.map((field) => field.id),
    [f.id],
  )
  assert.equal(reviewNeedsCheckIn(data, r, fields, {}), false)
})
test('historical migration and storage share configs without updating completed goals', () => {
  const r = period('weekly', '2026-06-08', 0)
  const r2 = period('weekly', '2026-06-17', 0)
  const old = { id: goal.id, subs: [], fields: [f.id] }
  const data = upgradeReviews({
    ...db,
    reviews: Object.fromEntries([r, r2].map((x) => [x.id, { ...x, complete: true, scope: [old] }])),
  })
  const serialized = JSON.parse(serializeTracker({ ...data, goals: [{ ...goal, name: 'Edited' }] }))
  assert.equal(serialized.versions.length, 1)
  assert.equal(reviewGoals(upgradeReviews(serialized), r)[0].name, goal.name)
})
test('archiving suppresses previously visible goals, with original categories on restoration', () => {
  const g = { ...goal, categoryId: 'cat', color: 1 }
  const category = { id: 'cat', name: 'Training', color: 4 }
  const data = { ...db, goals: [g], categories: [category] }
  const r = period('weekly', '2026-03-11', 0)
  const scope = reviewScope(visibleGoals(data))
  const hidden = {
    ...data,
    reviews: { [r.id]: { ...r, complete: true, scope } },
    goals: [{ ...g, archived: true }],
  }
  assert.deepEqual(visibleGoals(hidden), [])
  assert.deepEqual(fieldsFor(hidden, day, 'daily'), [])
  assert.deepEqual(reviewGoals(hidden, r), [])
  assert.deepEqual(previousYears(hidden, '2027-01-01'), [])
  const shown = { ...hidden, goals: [g], categories: [{ ...category, color: 2 }] }
  assert.equal(reviewGoals(shown, r)[0].color, 4)
  const groups = groupByCategory(fieldsFor(shown, day, 'daily'), (field) => field.goal)
  assert.equal(groups[0].name, 'Training')
  assert.equal(groups[0].color, 2)
})
test('year summaries use the deadline year and planning reminders repeat annually', () => {
  assert.equal(planningDay(db, day), '2026-12-20')
  assert.equal(planningDay({ planningDate: '02-29' }, day), '2026-02-28')
  assert.equal(planningDay({ planningDate: '09-03' }, '2027-06-01'), '2027-09-03')
  const long = { ...goal, start: '2023-01-01', end: '2025-02-10' }
  assert.deepEqual(previousYears({ ...db, goals: [goal, long] }, day), [['2025', [long]]])
})
test('neutral status only applies when a discrete milestone has nothing due', () => {
  const main = { ...goal.main, target: 12, paceType: 'discrete' }
  const g = { ...goal, main }
  assert.ok(measure(db, g, main, '2026-01-07').nothingDue)
  assert.ok(periodPace(db, g, period('weekly', '2026-01-07', 0)).nothingDue)
  assert.ok(!measure(db, g, main, '2026-01-31').nothingDue)
  assert.ok(
    !measure({ ...db, entries: { [f.id]: { '2026-01-01': 1 } } }, g, main, '2026-01-07').nothingDue,
  )
})
