import React, { createContext, useContext, useRef, useEffect, useLayoutEffect } from 'react'
import {
  Target,
  BookOpen,
  Flower2,
  Guitar,
  Heart,
  Wallet,
  Footprints,
  BriefcaseBusiness,
  Dumbbell,
  GraduationCap,
  Bike,
  Palette,
  Leaf,
  Star,
  X,
  Plus,
  ArrowLeft,
  Check,
  ChevronRight,
  CalendarDays,
  CheckCheck,
  MoonStar,
  Orbit,
  Rocket,
  Telescope,
} from 'lucide-react'
import {
  num,
  measure,
  describe,
  targetLabel,
  fmt,
  decimal,
  paceBar,
  discrete,
  groupByCategory,
  canReview,
} from './model'

export const Context = createContext(null)
export const useApp = () => useContext(Context)
export function useUnsaved(value) {
  const { dirty } = useApp()
  const current = JSON.stringify(value)
  const baseline = useRef(current)
  useLayoutEffect(() => {
    const forms = dirty.current
    if (current !== baseline.current) forms.add(baseline)
    return () => {
      forms.delete(baseline)
    }
  }, [current, dirty])
  return (...args) => {
    baseline.current = args.length ? JSON.stringify(args[0]) : current
    dirty.current.delete(baseline)
  }
}
function Shoe({ size = 22, ...props }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="m3 12 4-7 3.5 2.5c-1 3 2.5 4.5 5 3l2 4 3.5 1.7c1.3.6 1 3.8-.5 3.8H13L3 14c-.8-.4-.5-1.3 0-2Z" />
      <path d="m4 10 10 7h7M17 13l-2 1M1 6h2M1 18h4" />
    </svg>
  )
}
export const icons = {
  shoe: Shoe,
  book: BookOpen,
  lotus: Flower2,
  guitar: Guitar,
  target: Target,
  heart: Heart,
  wallet: Wallet,
  work: BriefcaseBusiness,
  fitness: Dumbbell,
  study: GraduationCap,
  bike: Bike,
  art: Palette,
  nature: Leaf,
  steps: Footprints,
  moon: MoonStar,
  orbit: Orbit,
  rocket: Rocket,
  telescope: Telescope,
}
export const colors = ['orange', 'blue', 'purple', 'green', 'gold', 'pink'].map(
  (name) => 'var(--goal-' + name + ')',
)
export const accent = (g) => ({ '--accent': colors[g.color] })
export function GoalIcon({ g, size = 22 }) {
  const Icon = icons[g.icon] || Target
  return (
    <span className="goal-icon" style={accent(g)}>
      <Icon size={size} />
    </span>
  )
}
export function Link({ to, children, className = '', ...props }) {
  return (
    <a className={className} href={'#/' + to} {...props}>
      {children}
    </a>
  )
}
export function Header({ title, back, to, children, subtitle }) {
  return (
    <>
      <div>
        {back && (
          <Link className="back" to={to}>
            <ArrowLeft size={16} />
            {back}
          </Link>
        )}
      </div>
      <div className="header">
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="actions">{children}</div>
      </div>
    </>
  )
}
export const Create = () => (
  <Link to="goals/new" className="primary">
    <Plus size={18} />
    New goal
  </Link>
)
export function Modal({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current.showModal()
    return () => ref.current?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="dialog-content">
        <div className="row">
          <h2>{title}</h2>
          <button type="button" aria-label="Close" className="icon" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function StarButton({ value, onChange }) {
  return (
    <button
      className={'icon star ' + (value ? 'starred' : '')}
      type="button"
      aria-label={value ? 'Unstar entry' : 'Star entry'}
      aria-pressed={!!value}
      onClick={() => onChange(!value)}
    >
      <Star size={20} fill={value ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Tabs({ options, selected, choose }) {
  return (
    <div className="tabs">
      {options.map((x) => (
        <button
          key={x}
          type="button"
          aria-pressed={selected === x}
          className={selected === x ? 'selected' : ''}
          onClick={() => choose(x)}
        >
          {x}
        </button>
      ))}
    </div>
  )
}
export function Meter({ value, markers = [] }) {
  return (
    <div className={markers.length ? 'meter pace-meter' : 'meter'} aria-hidden="true">
      <div style={{ width: value + '%' }} />
      {markers.map((pos, i) => (
        <i key={i} style={{ left: pos + '%' }} />
      ))}
    </div>
  )
}
export function Progress({ g, r = g.main, day, window, pace = false, compact = false }) {
  const { db, today } = useApp()
  const {
    met,
    scale,
    percent,
    value,
    onPace,
    limit,
    hasData,
    end,
    effective,
    prorated,
    expected,
    nothingDue,
  } = measure(db, g, r, day || today, window)
  const field = g.fields.find((f) => f.id === r.field)
  const unit = ['count', 'yes', 'no'].includes(r.op) ? '' : field.unit
  const scheduled = (day || today) < g.start
  const showPace = pace || (discrete(r) && !scheduled && !compact && !window && today < end && !met)
  const bar = showPace ? paceBar(effective, value, scale, expected) : null
  let status = met ? 'Met' : (day || today) >= end ? 'Not met' : 'In progress'
  if (showPace) status = onPace ? 'On track' : 'Off track'
  if (!hasData && !discrete(r)) status = 'No entries'
  if (nothingDue) status = 'Nothing due'
  if (scheduled) status = 'Scheduled'
  return (
    <div className="metric" style={accent(g)}>
      <div className="row">
        <strong>{compact ? g.name : describe(g, r)}</strong>
        {compact ? (
          <b>{limit ? percent + '% of limit' : percent === 100 && !met ? 'Not met' : percent + '%'}</b>
        ) : (
          <span
            className={'badge ' + (!scheduled && !nothingDue && (showPace ? onPace : met) ? 'good' : '')}
          >
            {status}
          </span>
        )}
      </div>
      <Meter value={bar?.actual ?? percent} markers={bar?.markers} />
      {!compact && (
        <div className="row secondary">
          <span>
            {num(value)} {unit} · {prorated ? 'Prorated target' : 'Target'}{' '}
            {targetLabel(effective, 1, prorated ? decimal : num)} {unit}
            {discrete(r) && ' · Discrete'}
          </span>
          {showPace ? (
            <span className="expected">
              Expected {targetLabel(expected, 1, decimal)} {unit}
            </span>
          ) : (
            <span>
              {limit ? 'Limit used · ' : ''}
              {percent}%
            </span>
          )}
        </div>
      )}
    </div>
  )
}
export function Grouped({ items, goal, children }) {
  const groups = groupByCategory(items, goal)
  if (!groups.some((g) => g.name)) return children(items)
  return groups.map((group) => (
    <section className="category-group" key={group.name}>
      <h3
        className="category-label"
        style={{ '--category': group.name ? colors[group.color] : 'var(--muted)' }}
      >
        {group.name || 'Uncategorized'}
      </h3>
      {children(group.items)}
    </section>
  ))
}
export function FieldRows({ fields, values, setValues, required = false }) {
  return (
    <Grouped items={fields} goal={(f) => f.goal}>
      {(rows) =>
        rows.map((f) => {
          const v = values[f.id],
            update = (next) => setValues((old) => ({ ...old, [f.id]: next }))
          return (
            <div key={f.id} className="field-row row">
              <GoalIcon g={f.goal} />
              <div className="grow">
                <label htmlFor={f.id}>{f.name}</label>
                <Link to={'goals/' + f.goal.id}>
                  {f.goal.name}
                  {f.partial ? ' · Through ' + fmt(f.entryDate) : ''}
                </Link>
              </div>
              {f.type === 'boolean' ? (
                <div role="group" aria-label={f.name} className="yesno">
                  {[true, false].map((x) => (
                    <button
                      type="button"
                      key={String(x)}
                      aria-pressed={x === v}
                      onClick={() => update(v === x ? '' : x)}
                    >
                      {x ? 'Yes' : 'No'}
                    </button>
                  ))}
                </div>
              ) : (
                <div className={'input-wrap ' + (f.type === 'text' ? 'wide' : '')}>
                  <input
                    id={f.id}
                    required={required}
                    type={f.type === 'text' ? 'text' : 'number'}
                    step={f.type === 'integer' ? 1 : 'any'}
                    value={v ?? ''}
                    onChange={(e) => update(e.target.value)}
                    placeholder={f.type === 'decimal' ? '0.0' : f.type === 'text' ? 'Write here…' : '0'}
                  />
                  {f.unit && <span>{f.unit}</span>}
                </div>
              )}
            </div>
          )
        })
      }
    </Grouped>
  )
}
export const initialValues = (db, fields, d) =>
  Object.fromEntries(fields.map((f) => [f.id, db.entries[f.id]?.[f.entryDate || d] ?? '']))
export function ReviewLink({ r, state }) {
  const open = canReview(state),
    due = state === 'Check-in due'
  const content = (
    <>
      <span className="review-icon">{state === 'Completed' ? <CheckCheck /> : <CalendarDays />}</span>
      <div className="grow">
        <strong>{r.kind === 'weekly' ? 'Weekly' : 'Monthly'} review</strong>
        <small>
          {r.kind === 'weekly'
            ? fmt(r.start) + ' – ' + fmt(r.end)
            : fmt(r.end, { month: 'long', year: 'numeric' })}
        </small>
      </div>
      <span className="badge">{state}</span>
      {(open || due) && <ChevronRight size={17} />}
    </>
  )
  const cls =
    'row review-link ' +
    (open ? (state === 'Draft' ? 'ready' : state.toLowerCase()) : due ? 'due' : 'locked')
  return open || due ? (
    <Link className={cls} to={open ? 'reviews/' + r.id : 'today/' + r.end}>
      {content}
    </Link>
  ) : (
    <div className={cls}>{content}</div>
  )
}
export function Empty({ children }) {
  return <div className="empty">{children}</div>
}
