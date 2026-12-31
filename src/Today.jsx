import React, { useState } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Check,
  Activity,
  Orbit,
  CalendarDays,
  SquarePen,
  ArrowUpRight,
} from 'lucide-react'
import {
  fieldsFor,
  days,
  first,
  last,
  saveDaily,
  withDraft,
  visibleGoals,
  planningDay,
  checkInComplete,
  streak,
  fmt,
  full,
  calendarMonth,
  month,
  year,
  schedule,
  reviewState,
  active,
} from './model'
import {
  useApp,
  useUnsaved,
  Link,
  StarButton,
  FieldRows,
  initialValues,
  Progress,
  Empty,
  Create,
  ReviewLink,
} from './ui'

import { Atlas } from './Atlas'

function Calendar({ day }) {
  const { db, today, navigate } = useApp()
  const [offset, setOffset] = useState(0)
  const { start, leading, dates, headings } = calendarMonth(day, offset, db.weekday)
  return (
    <section className="calendar card" aria-label="Check-in calendar">
      <div className="row">
        <h3 aria-live="polite">{fmt(start, { month: 'long', year: 'numeric' })}</h3>
        <div className="arrows">
          <button aria-label="Previous month" type="button" onClick={() => setOffset(offset - 1)}>
            <ChevronLeft />
          </button>
          <button
            aria-label="Next month"
            type="button"
            disabled={month(start) >= month(today)}
            onClick={() => setOffset(offset + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="month-days">
        {headings.map((label) => (
          <small key={label}>{label}</small>
        ))}
        {dates.map((d, i) => {
          return (
            <button
              key={d}
              style={i === 0 ? { gridColumnStart: leading + 1 } : undefined}
              className={db.drafts?.['daily-' + d] ? 'draft-day' : db.checks[d] ? 'checked' : ''}
              aria-current={d === today ? 'date' : undefined}
              disabled={d > today}
              aria-label={
                full(d) + (db.drafts?.['daily-' + d] ? ', draft' : db.checks[d] ? ', checked in' : '')
              }
              aria-pressed={d === day}
              onClick={() => {
                if (d !== day) navigate(d === today ? 'today' : 'today/' + d)
              }}
            >
              {i + 1}
              {db.checks[d] && (
                <span className="mini-check">
                  <Check size={9} strokeWidth={3.2} />
                </span>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}
export default function Today({ id }) {
  const { db, today, save } = useApp()
  const day = id && /^\d{4}-\d{2}-\d{2}$/.test(id) && id <= today ? id : today
  const current = day === today
  const fields = fieldsFor(db, day, 'daily')
  const key = 'daily-' + day
  const draft = db.drafts?.[key]
  const [values, setValues] = useState(() => ({ ...initialValues(db, fields, day), ...draft?.values }))
  const [line, setLine] = useState(draft?.line ?? db.lines[day]?.text ?? '')
  const [star, setStar] = useState(draft?.star ?? db.lines[day]?.star ?? false)
  const completed = fields.filter((f) => checkInComplete([f], values)).length
  const valid = completed === fields.length
  const [editing, setEditing] = useState(!!draft || !db.checks[day] || !valid)
  const content = { values, line, star }
  const markSaved = useUnsaved(content)
  async function storeDraft() {
    if (await save(withDraft(db, key, content), 'Daily draft saved')) markSaved()
  }
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const allReviews = schedule(year(day), db)
  const ready = allReviews
    .filter((r) => ['Ready', 'Draft'].includes(reviewState(db, r, today)) && (current || r.end === day))
    .reverse()
  const upcoming = ['weekly', 'monthly']
    .map((k) =>
      allReviews.find((r) => r.kind === k && r.end >= day && !db.reviews[r.id] && !ready.includes(r)),
    )
    .filter(Boolean)
  const goals = visibleGoals(db).filter((g) => active(g, day))
  const nextYear = +year(today) + 1
  async function submit(e) {
    e.preventDefault()
    const next = saveDaily(db, day, values, line, star)
    if (next && (await save(next))) {
      markSaved()
      setEditing(false)
    }
  }
  return (
    <>
      <header className="hero">
        <div className="hero-copy">
          <div className="hero-date">
            <span aria-hidden="true" />
            {fmt(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          </div>
          <h1>
            {current ? greeting + (db.name ? ', ' + db.name.split(' ')[0] : '') : 'Daily check-in'}
          </h1>
          <div className="readouts">
            <div className="ordinal">
              <Orbit size={17} />
              Day {days(first(day), day)} / {days(first(day), last(day))}
            </div>
            {current ? (
              <div className="streak">
                <Activity size={18} aria-hidden="true" />
                {streak(db, today)}-day streak
              </div>
            ) : (
              <Link className="streak" to="today">
                Back to today <ArrowRight size={15} />
              </Link>
            )}
          </div>
        </div>
        <Atlas />
      </header>
      {current && today >= planningDay(db, today) && db.dismissedPlanning !== nextYear && (
        <section className="card row planning">
          <CalendarDays size={23} />
          <div className="grow">
            <h3>Plan your {nextYear} goals</h3>
            <small>Start with January 1 or choose a different date.</small>
          </div>
          <div className="actions">
            <button className="text-link" onClick={() => save({ ...db, dismissedPlanning: nextYear })}>
              Dismiss
            </button>
            <Link className="secondary-btn" to={'goals/new/' + nextYear}>
              Create a {nextYear} goal <ArrowRight size={16} />
            </Link>
          </div>
        </section>
      )}
      <div className="dashboard">
        <div className="stack">
          <section className="card daily">
            <div className="row daily-head">
              <h2>Daily check-in</h2>
              {(fields.length > 0 || !editing) && (
                <span className="counter">
                  <span className="counter-scale" aria-hidden="true">
                    {fields.slice(0, 12).map((field, i) => (
                      <i
                        key={field.id}
                        className={
                          i < Math.round((completed * Math.min(12, fields.length)) / fields.length)
                            ? 'filled'
                            : ''
                        }
                      />
                    ))}
                  </span>
                  {completed} / {fields.length} complete
                </span>
              )}
            </div>
            {editing ? (
              <form onSubmit={submit}>
                {!fields.length && (
                  <Empty>
                    <p>No daily fields for this date.</p>
                    <Create />
                  </Empty>
                )}
                <fieldset>
                  <FieldRows required fields={fields} values={values} setValues={setValues} />
                </fieldset>
                <div className="line-entry">
                  <div className="row">
                    <label htmlFor="day-line">
                      <SquarePen size={19} />
                      One line a day <small>Optional</small>
                    </label>
                    <StarButton value={star} onChange={setStar} />
                  </div>
                  <div className="writing">
                    <textarea
                      id="day-line"
                      rows="2"
                      maxLength={280}
                      value={line}
                      onChange={(e) => setLine(e.target.value)}
                      placeholder="What’s one thing you want to remember about today?"
                    />
                    <small>{line.length}/280</small>
                  </div>
                </div>
                <div className="submit-area">
                  {(!valid || draft) && (
                    <small>
                      {draft ? 'Draft available. ' : ''}
                      {!valid ? 'Complete every goal field to save your check-in.' : ''}
                    </small>
                  )}
                  <div className="actions">
                    <button className="secondary-btn" type="button" onClick={storeDraft}>
                      Save draft
                    </button>
                    <button className="primary grow" type="submit" disabled={!valid}>
                      <Check size={18} />
                      Save check-in
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="row daily-complete">
                <strong role="status">See you tomorrow</strong>
                <button
                  type="button"
                  className="icon"
                  title="Edit check-in"
                  aria-label="Edit check-in"
                  onClick={() => setEditing(true)}
                >
                  <SquarePen size={18} />
                </button>
              </div>
            )}
          </section>
          {ready.length > 0 && (
            <section className="card ready-reviews">
              <h3>Ready to review</h3>
              {ready.map((r) => (
                <ReviewLink key={r.id} r={r} state={reviewState(db, r, today)} />
              ))}
            </section>
          )}
        </div>
        <div className="stack right">
          <Calendar day={day} />
          <section className="card snapshot">
            <div className="row">
              <h3>Goal progress</h3>
              <Link to="goals/progress" className="text-link">
                View all <ArrowRight size={15} />
              </Link>
            </div>
            {goals.slice(0, 5).map((g) => (
              <Link to={'goals/' + g.id} key={g.id}>
                <Progress g={g} day={day} compact />
              </Link>
            ))}
            {!goals.length && (
              <Empty>
                <p>Start tracking your first goal.</p>
                <Create />
              </Empty>
            )}
          </section>
          {upcoming.length > 0 && (
            <section className="card soon">
              <div className="row">
                <h3>Upcoming reviews</h3>
                <Link className="icon" aria-label="All reviews" to="reviews">
                  <ArrowUpRight size={18} />
                </Link>
              </div>
              {upcoming.map((r) => (
                <div className="row" key={r.id}>
                  <CalendarDays size={17} />
                  <strong className="grow">{r.kind === 'weekly' ? 'Weekly' : 'Monthly'} review</strong>
                  <span>{fmt(r.end)}</span>
                </div>
              ))}
              {upcoming.some((r) => r.end === day) && !db.checks[day] && (
                <small>Save this day’s check-in to unlock your review.</small>
              )}
              {upcoming.some((r) => reviewState(db, r, today) === 'Weekly first') && (
                <small>Complete the weekly review to unlock the monthly review.</small>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  )
}
