import React, { useState } from 'react'
import { Check, ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react'
import {
  useApp,
  Header,
  Link,
  Progress,
  ReviewLink,
  initialValues,
  FieldRows,
  Tabs,
  useUnsaved,
} from './ui'
import {
  measure,
  cumulative,
  discrete,
  completeReview,
  saveReviewCheckIn,
  reviewNeedsCheckIn,
  withDraft,
  canReview,
  year,
  month,
  monthEnd,
  period,
  full,
  fmt,
  schedule,
  reviewState,
  decimal,
  num,
  periodPace,
  targetLabel,
  reviewGoals,
  reviewFields,
  checkInComplete,
} from './model'

function PaceLine({ label, pace, goal }) {
  const { onPace, delta, hasData, limit, expected, adaptive, consistent, adaptiveOnly } = pace
  const nothingDue = pace.nothingDue
  const status = nothingDue ? 'neutral' : !onPace ? 'off' : adaptiveOnly ? 'adjusted' : 'on'
  const verdict = nothingDue
    ? 'Nothing due'
    : adaptiveOnly
      ? 'On adaptive pace only'
      : onPace
        ? 'On pace'
        : 'Off pace'
  const rule = goal.main
  const field = goal.fields.find((f) => f.id === rule.field)
  const unit = ['count', 'yes', 'no'].includes(rule.op) ? '' : field.unit
  const suffix = unit ? ' ' + unit : ''
  const amount =
    delta == null
      ? ''
      : (Math.abs(delta) < 0.05 && delta !== 0 ? '<0.1' : decimal(Math.abs(delta))) + suffix
  let detail
  if (!hasData && (delta == null || delta >= 0 || limit)) detail = 'No entries'
  else if (rule.compare === 'range' && onPace) detail = amount + ' above minimum'
  else if (delta === 0) detail = onPace ? 'Exactly on target' : 'At the excluded boundary'
  else if (limit) detail = amount + (delta > 0 ? ' over limit' : ' under limit')
  else if (['eq', 'range'].includes(rule.compare))
    detail = amount + (delta > 0 ? ' above target' : ' below target')
  else detail = amount + (delta > 0 ? ' ahead' : ' behind')
  return (
    <li className={'pace-line ' + status}>
      <span>
        <strong>{label}</strong> · {verdict}
        {!nothingDue && ' · ' + detail}
      </span>
      {adaptive ? (
        <small className="pace-targets">
          <span>
            Actual <b>{hasData || discrete(rule) ? num(pace.value) + suffix : '—'}</b>
          </span>
          <span>
            Adaptive{' '}
            <b>
              {targetLabel(adaptive, 1, decimal)}
              {suffix}
            </b>
          </span>
          <span>
            Consistent{' '}
            <b>
              {targetLabel(consistent, 1, decimal)}
              {suffix}
            </b>
          </span>
        </small>
      ) : (
        <small>
          Expected {targetLabel(expected, 1, decimal)}
          {suffix}
        </small>
      )}
    </li>
  )
}

function Results({ r, goals }) {
  const { db } = useApp()
  const weekly = r.kind === 'weekly'
  const items = (kind) =>
    goals.flatMap((g) =>
      (kind === 'goal' ? [g.main] : g.subs.filter((x) => x.kind === kind)).map((rule) => ({
        g,
        rule,
        ...measure(db, g, rule, r.end, kind === r.kind ? r : undefined),
      })),
    )
  const subs = items(r.kind)
  const overall = items('goal')
  const future = weekly ? items('monthly').filter((x) => month(x.end) === month(r.end)) : overall
  const due = subs.filter((x) => !x.nothingDue)
  const met = due.filter((x) => x.met)
  const behind = due.filter((x) => !x.met)
  const names = (xs) => xs.map((x) => x.rule.title).join(', ')
  const periodName = weekly ? 'week' : 'month'
  function assessment(item) {
    const { g } = item
    return (
      <li key={g.id}>
        <strong>{g.name}</strong>
        {discrete(g.main) && <small> · Discrete pace</small>}
        <ul>
          <PaceLine label={'Pace this ' + periodName} goal={g} pace={periodPace(db, g, r)} />
          <PaceLine label="Overall pace" goal={g} pace={item} />
        </ul>
      </li>
    )
  }
  function list(title, items, pace) {
    return (
      <section className="card panel">
        <h2>{title}</h2>
        {!items.length && <p>No matching targets for this period.</p>}
        {items.map(({ g, rule }) => (
          <div className="sub" key={rule.id}>
            <Link className="text-link" to={'goals/' + g.id}>
              {rule.kind === 'goal' ? g.name : rule.title}
            </Link>
            <Progress g={g} r={rule} day={r.end} window={pace ? undefined : r} pace={pace} />
          </div>
        ))}
      </section>
    )
  }
  return (
    <>
      <section className="card panel summary">
        <h2>{weekly ? 'Weekly' : 'Monthly'} summary</h2>
        {!goals.length ? (
          <p>No active goals during this {periodName}.</p>
        ) : (
          <>
            {due.length > 0 && (
              <p>
                You met{' '}
                <b>
                  {met.length} of {due.length}
                </b>{' '}
                {r.kind} subgoals.
                {met.length > 0 && (
                  <span className="sub-summary">
                    <b>Met</b> · {names(met)}
                  </span>
                )}
                {behind.length > 0 && (
                  <span className="sub-summary">
                    <b>Not met</b> · {names(behind)}
                  </span>
                )}
              </p>
            )}
            {overall.some(({ rule }) => cumulative(rule)) && (
              <small>
                Adaptive pace accounts for your progress at the start of the {periodName}. Consistent
                pace follows the original schedule.
              </small>
            )}
            <ul className="pace-list">{overall.map(assessment)}</ul>
          </>
        )}
      </section>
      {list(weekly ? 'Weekly subgoals' : 'Monthly subgoals', subs, false)}
      {list(weekly ? fmt(r.end, { month: 'long' }) + ' subgoal pace' : 'Goal progress', future, true)}
    </>
  )
}
const questions = [
  'What went well?',
  'What could be improved?',
  'What prevented me from succeeding, if anything?',
  'What should I continue doing?',
  'What should I stop doing, if anything?',
  'What will I change next period, if anything?',
]
function Review({ r }) {
  const { db, save, notify } = useApp()
  const saved = db.reviews[r.id]
  const draft = db.drafts?.[r.id]
  const goals = reviewGoals(db, r)
  const fields = reviewFields(db, r, goals)
  const committed = initialValues(db, fields, r.end)
  const [values, setValues] = useState(() => ({ ...committed, ...draft?.values }))
  const [answers, setAnswers] = useState(() => draft?.answers ?? saved?.answers ?? {})
  const [editing, setEditing] = useState(() => reviewNeedsCheckIn(db, r, fields, committed))
  const markSaved = useUnsaved({ values, answers })
  const valid = checkInComplete(fields, values)
  const weekly = r.kind === 'weekly'
  const title = weekly ? 'Weekly review' : 'Monthly review'
  const paired = weekly && monthEnd(r.end) === r.end && period('monthly', r.end, db.weekday)
  async function storeDraft() {
    const content = editing ? { stage: 'checkin', values, answers } : { stage: 'reflection', answers }
    if (await save(withDraft(db, r.id, content), 'Review draft saved')) markSaved()
  }
  async function enter(e) {
    e.preventDefault()
    if (!editing || !valid) return
    const next = saveReviewCheckIn(db, r, values, answers)
    if (next && (await save(next, 'Review check-in saved'))) {
      markSaved()
      setEditing(false)
      window.scrollTo(0, 0)
    }
  }
  async function finish(e) {
    e.preventDefault()
    if (!Object.values(answers).some((a) => a.trim()) && !saved?.reflection?.trim())
      return notify('Answer at least one reflection question.')
    const next = completeReview(db, r, answers)
    if (!next) {
      setEditing(true)
      return notify('Save your check-in first.')
    }
    if (await save(next, saved?.complete ? 'Reflection updated' : 'Review completed')) {
      markSaved()
      window.scrollTo(0, 0)
    }
  }
  return (
    <>
      <Header
        title={title}
        back="Reviews"
        to="reviews"
        subtitle={
          weekly ? full(r.start) + ' – ' + full(r.end) : fmt(r.end, { month: 'long', year: 'numeric' })
        }
      >
        {saved?.complete && (
          <span className="badge good">
            <Check size={15} />
            Completed
          </span>
        )}
        {draft && <span className="badge">Draft</span>}
        {saved?.complete &&
          paired &&
          !db.reviews[paired.id]?.complete &&
          reviewState(db, paired, r.end) !== 'Check-in due' && (
            <Link className="secondary-btn" to={'reviews/' + paired.id}>
              Monthly review <ArrowRight size={16} />
            </Link>
          )}
      </Header>
      <div className="stack review-detail">
        <form className="card panel" onSubmit={enter}>
          <div className="row">
            <h2>{weekly ? 'Weekly' : 'Monthly'} check-in</h2>
            {!editing && (
              <button type="button" className="text-link" onClick={() => setEditing(true)}>
                Edit check-in
              </button>
            )}
          </div>
          <fieldset disabled={!editing}>
            <FieldRows required fields={fields} values={values} setValues={setValues} />
          </fieldset>
          {!fields.length && <p>No fields scheduled for this {weekly ? 'week' : 'month'}.</p>}
          {editing && (
            <>
              <small aria-live="polite">
                {valid
                  ? 'Save your check-in to see your results.'
                  : 'Complete every field, then save your check-in to see results.'}
              </small>
              <div className="actions end">
                <button className="secondary-btn" type="button" onClick={storeDraft}>
                  Save draft
                </button>
                <button className="primary" type="submit" disabled={!valid}>
                  Save check-in <ArrowRight size={17} />
                </button>
              </div>
            </>
          )}
        </form>
        {!editing && (
          <>
            <Results r={r} goals={goals} />
            <form className="card panel" onSubmit={finish}>
              <h2>Reflection</h2>
              {saved?.reflection && (
                <div className="legacy-note">
                  <strong>Original reflection</strong>
                  <p className="message">{saved.reflection}</p>
                </div>
              )}
              <small>Answer the questions that apply. One response is enough to finish.</small>
              <div className="form-grid reflections">
                {questions.map((question, i) => (
                  <label key={question}>
                    {question}
                    <textarea
                      rows="3"
                      value={answers[i] ?? ''}
                      onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <div className="actions end">
                <button className="secondary-btn" type="button" onClick={storeDraft}>
                  Save draft
                </button>
                <button type="submit" className="primary">
                  <Check size={17} />
                  {saved?.complete ? 'Update reflection' : 'Complete review'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </>
  )
}
export default function Reviews({ id }) {
  const { db, today } = useApp()
  const [y, setYear] = useState(
    /^(weekly|monthly)-\d{4}-\d{2}-\d{2}$/.test(id) ? +year(id.slice(-10)) : +year(today),
  )
  const [filter, choose] = useState('All')
  const all = schedule(y, db)
  const r = all.find((item) => item.id === id)
  if (r && reviewState(db, r, today) === 'Weekly first')
    return (
      <>
        <Header title="Monthly review" back="Reviews" to="reviews" />
        <section className="card panel">
          <h2>Complete the weekly review first</h2>
          <p>Both reviews end on {full(r.end)}.</p>
          <Link className="primary" to={'reviews/weekly-' + r.end}>
            Open weekly review <ArrowRight size={16} />
          </Link>
        </section>
      </>
    )
  if (r && canReview(reviewState(db, r, today))) return <Review r={r} />
  const months = Array.from({ length: 12 }, (_, i) => y + '-' + String(i + 1).padStart(2, '0'))
  const current = months.find((m) => m === month(today))
  return (
    <>
      <Header title="Reviews">
        <Tabs options={['All', 'Weekly', 'Monthly']} selected={filter} choose={choose} />
      </Header>
      <div className="row tools">
        <div className="arrows">
          <button aria-label="Previous year" onClick={() => setYear(y - 1)}>
            <ChevronLeft />
          </button>
          <b>{y}</b>
          <button aria-label="Next year" onClick={() => setYear(y + 1)}>
            <ChevronRight />
          </button>
        </div>
        {current && (
          <button
            className="text-link"
            onClick={() => document.getElementById(current).scrollIntoView({ behavior: 'smooth' })}
          >
            Jump to this month <ArrowRight size={16} />
          </button>
        )}
      </div>
      <div className="stack">
        {months.map((m) => (
          <section key={m} id={m} className="card panel schedule">
            <h3>{fmt(m + '-01', { month: 'long' })}</h3>
            {all
              .filter((r) => month(r.end) === m && (filter === 'All' || filter.toLowerCase() === r.kind))
              .map((r) => (
                <ReviewLink key={r.id} r={r} state={reviewState(db, r, today)} />
              ))}
          </section>
        ))}
      </div>
    </>
  )
}
