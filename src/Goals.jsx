import React, { useState } from 'react'
import {
  ChevronRight,
  ChartNoAxesCombined,
  Pencil,
  Trash2,
  CalendarDays,
  Plus,
  Archive,
  Check,
  Tags,
} from 'lucide-react'
import {
  useApp,
  Header,
  Link,
  Progress,
  GoalIcon,
  Tabs,
  Create,
  Empty,
  Modal,
  accent,
  Grouped,
  colors,
  useUnsaved,
} from './ui'
import {
  fmt,
  uid,
  visibleGoals,
  previousYears,
  year,
  full,
  weekdayAt,
  records,
  aggregate,
  period,
  earlier,
  num,
  describe,
  measure,
  provided,
} from './model'
import Builder from './Builder'

function Chart({ g, c }) {
  const { db, today } = useApp()
  const data = records(db, c.field, g.start, earlier(g.end, today))
  const grouped = {}
  for (const row of data) {
    const k = c.group === 'daily' ? row[0] : period(c.group, row[0], weekdayAt(db, row[0])).end
    ;(grouped[k] ??= []).push(row)
  }
  const points = Object.entries(grouped).map(([key, rows]) => ({
    label: c.group === 'monthly' ? fmt(key, { month: 'short', year: '2-digit' }) : fmt(key),
    value: aggregate(rows, c.op),
  }))
  const [hover, setHover] = useState(null)
  const selected = points[hover] || points.at(-1)
  const max = Math.max(1, ...points.map((p) => p.value))
  const min = Math.min(0, ...points.map((p) => p.value))
  const step = 600 / points.length
  const y = (n) => 160 - ((n - min) / (max - min)) * 146
  const x = (i) => (i + 0.5) * step
  const path = points.map((p, i) => x(i) + ',' + y(p.value)).join(' ')
  const bars = c.style === 'bar'
  return (
    <div className="chart" style={accent(g)}>
      <div className="row">
        <strong>{describe(g, c)}</strong>
        <span className="badge">{c.group}</span>
      </div>
      {!points.length ? (
        <Empty>Save your first entry to see this chart.</Empty>
      ) : (
        <>
          <small>
            {selected.label} · {num(selected.value)}
          </small>
          <svg
            role="img"
            aria-label={describe(g, c)}
            viewBox="0 0 600 190"
            onMouseLeave={() => setHover(null)}
          >
            {[max, (max + min) / 2, min, 0].map((n, i) => (
              <path key={i} d={'M0 ' + y(n) + 'h600'} stroke="var(--line)" />
            ))}
            {c.style === 'area' && (
              <polygon
                points={x(0) + ',' + y(0) + ' ' + path + ' ' + x(points.length - 1) + ',' + y(0)}
                fill="currentColor"
                opacity=".18"
              />
            )}
            {!bars && (
              <polyline
                points={path}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
            )}
            {points.map(({ label, value }, i) => (
              <g key={i}>
                {bars ? (
                  <rect
                    x={x(i) - Math.min(22, step * 0.36)}
                    y={Math.min(y(value), y(0))}
                    width={Math.min(44, step * 0.72)}
                    height={Math.max(1, Math.abs(y(0) - y(value)))}
                    rx={Math.min(step * 0.15, 4)}
                    fill="currentColor"
                    opacity={i === hover ? 1 : 0.79}
                  />
                ) : (
                  <circle
                    cx={x(i)}
                    cy={y(value)}
                    r={hover === i ? 5 : Math.min(3, step * 0.35)}
                    fill="currentColor"
                  />
                )}
                {i % Math.ceil(points.length / 8) === 0 && (
                  <text
                    x={Math.max(25, x(i))}
                    y="183"
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="12"
                  >
                    {label}
                  </text>
                )}
                <rect
                  x={step * i}
                  y="0"
                  width={step}
                  height="163"
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onClick={() => setHover(i)}
                >
                  <title>
                    {label} · {num(value)}
                  </title>
                </rect>
              </g>
            ))}
          </svg>
        </>
      )}
    </div>
  )
}
function Entries({ g }) {
  const { db } = useApp()
  const [count, setCount] = useState(12)
  const dates = [...new Set(g.fields.flatMap((f) => records(db, f.id, g.start, g.end).map(([d]) => d)))]
    .sort()
    .reverse()
  return (
    <section className="card panel">
      <h2>Entries</h2>
      {!dates.length ? (
        <Empty>No entries yet.</Empty>
      ) : (
        <div className="overflow">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                {g.fields.map((f) => (
                  <th key={f.id}>
                    {f.name}
                    {f.unit ? ' (' + f.unit + ')' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dates.slice(0, count).map((d) => (
                <tr key={d}>
                  <td>
                    <Link className="text-link" to={'today/' + d}>
                      {full(d)}
                    </Link>
                  </td>
                  {g.fields.map((f) => {
                    const v = db.entries[f.id]?.[d]
                    return (
                      <td key={f.id}>
                        {!provided(v) ? '—' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dates.length > count && (
        <button className="text-link" onClick={() => setCount(count + 30)}>
          Show more
        </button>
      )}
    </section>
  )
}
function Detail({ g }) {
  const { db, save, navigate } = useApp()
  const [confirm, setConfirm] = useState(false)
  async function archive() {
    if (
      await save(
        {
          ...db,
          goals: db.goals.map((item) => (item.id === g.id ? { ...item, archived: true } : item)),
        },
        'Goal archived',
      )
    )
      navigate('goals')
  }
  async function remove() {
    const entries = { ...db.entries }
    g.fields.forEach((f) => delete entries[f.id])
    if (await save({ ...db, goals: db.goals.filter((x) => g.id !== x.id), entries }, 'Goal deleted'))
      navigate('goals')
  }
  return (
    <>
      <Header title={g.name} back="Goals" to="goals" subtitle={full(g.start) + ' – ' + full(g.end)}>
        <Link className="secondary-btn" to={'goals/' + g.id + '/edit'}>
          <Pencil size={16} />
          Edit goal
        </Link>
        <button className="secondary-btn" onClick={() => setConfirm('archive')}>
          <Archive size={16} />
          Archive goal
        </button>
        <button className="icon remove" aria-label="Delete goal" onClick={() => setConfirm('delete')}>
          <Trash2 size={18} />
        </button>
      </Header>
      <div className="stack">
        <section className="card panel">
          <div className="row">
            <GoalIcon g={g} />
            <h2 className="grow">Goal progress</h2>
          </div>
          <Progress g={g} />
        </section>
        {!!g.subs.length && (
          <section className="card panel">
            <h2>Subgoals</h2>
            {g.subs.map((r) => (
              <Sub key={r.id} g={g} r={r} />
            ))}
          </section>
        )}
        <section className="card panel">
          <div className="row">
            <h2>Visualizations</h2>
            <Link to={'goals/' + g.id + '/edit'} className="text-link">
              <Plus size={16} />
              Add chart
            </Link>
          </div>
          {g.charts.map((c) => (
            <Chart key={c.id} c={c} g={g} />
          ))}
          {!g.charts.length && (
            <p>Add a line, area or bar chart to see how your entries change over time.</p>
          )}
        </section>
        <Entries g={g} />
      </div>
      {confirm === 'archive' && (
        <Modal title="Archive goal?" close={() => setConfirm(false)}>
          <p>
            This hides the goal from check-ins, progress, and reviews. You can restore it in Settings
            with all entries intact.
          </p>
          <div className="actions end">
            <button className="secondary-btn" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button className="primary" onClick={archive}>
              Archive goal
            </button>
          </div>
        </Modal>
      )}
      {confirm === 'delete' && (
        <Modal title="Delete goal?" close={() => setConfirm(false)}>
          <p>This permanently removes {g.name} and its entries.</p>
          <div className="actions end">
            <button className="secondary-btn" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button className="danger" onClick={remove}>
              Delete goal
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
function Sub({ g, r }) {
  const { db, today } = useApp()
  const { start, end } = measure(db, g, r, today)
  return (
    <div className="sub">
      <h3>{r.title}</h3>
      <small>
        {r.kind === 'weekly' ? 'Weekly' : 'Monthly'} · {fmt(start)} – {fmt(end)}
      </small>
      <Progress g={g} r={r} />
    </div>
  )
}
export default function Goals({ id, action }) {
  const { db, today } = useApp()
  const [filter, setFilter] = useState('Both')
  const goals = visibleGoals(db)
  const goal = goals.find((g) => g.id === id)
  if (id === 'categories') return <Categories action={action} />
  if (id === 'new')
    return <Builder start={action === String(+year(today) + 1) ? action + '-01-01' : undefined} />
  if (goal && action === 'edit') return <Builder goal={db.goals.find((g) => g.id === id)} />
  if (goal) return <Detail g={goal} />
  if (id === 'progress')
    return (
      <>
        <Header title="All goal progress" back="Goals" to="goals">
          <Tabs options={['Goals', 'Subgoals', 'Both']} selected={filter} choose={setFilter} />
        </Header>
        <div className="stack">
          <Grouped items={goals.filter((g) => filter !== 'Subgoals' || g.subs.length)}>
            {(items) => (
              <div className="stack">
                {items.map((g) => (
                  <section className="card panel" key={g.id}>
                    <Link className="row" to={'goals/' + g.id}>
                      <GoalIcon g={g} />
                      <h3 className="grow">{g.name}</h3>
                      <ChevronRight size={18} />
                    </Link>
                    {filter !== 'Subgoals' && <Progress g={g} />}
                    {filter !== 'Goals' && g.subs.map((r) => <Sub key={r.id} g={g} r={r} />)}
                  </section>
                ))}
              </div>
            )}
          </Grouped>
          {!goals.some((g) => filter !== 'Subgoals' || g.subs.length) && (
            <Empty>No {filter === 'Subgoals' ? 'subgoals' : 'goals'} yet.</Empty>
          )}
        </div>
      </>
    )
  return (
    <>
      <Header title="Goals">
        <Link className="secondary-btn" to="goals/categories">
          <Tags size={16} />
          Categories
        </Link>
        <Link className="secondary-btn" to="goals/progress">
          <ChartNoAxesCombined size={17} />
          View All Goal Progress
        </Link>
        <Create />
      </Header>
      <div className="stack">
        <Grouped items={goals}>
          {(items) => (
            <div className="goal-grid">
              {items.map((g) => (
                <Link className="card panel goal-card" key={g.id} to={'goals/' + g.id}>
                  <div className="row">
                    <GoalIcon g={g} />
                    <h3 className="grow">{g.name}</h3>
                    <ChevronRight size={18} />
                  </div>
                  <Progress g={g} />
                  <div className="row meta">
                    <CalendarDays size={15} />
                    <span className="grow">
                      {today < g.start
                        ? 'Starts ' + full(g.start)
                        : (today > g.end ? 'Ended ' : 'Due ') + full(g.end)}
                    </span>
                    <span>
                      {g.subs.length} subgoal{g.subs.length === 1 ? '' : 's'}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Grouped>
      </div>
      {!goals.length && (
        <section className="card empty">
          <h3>What would you like to achieve?</h3>
          <p>Add a goal to start tracking it in your check-ins.</p>
          <Create />
        </section>
      )}
    </>
  )
}
export function PreviousYears() {
  const { db, today } = useApp()
  const years = previousYears(db, today)
  return (
    <>
      <Header title="Previous Years" subtitle="Goals grouped by the year they ended." />
      <div className="stack">
        {!years.length && <section className="card empty">No goals ended in previous years.</section>}
        {years.map(([y, goals]) => {
          const done = goals.filter((g) => measure(db, g, g.main, g.end).met).length
          return (
            <section className="card panel" key={y}>
              <div className="row tools year-summary">
                <div>
                  <h2>{y}</h2>
                  <small>
                    {done} of {goals.length} goals met
                  </small>
                </div>
                <button className="secondary-btn" disabled title="Coming soon">
                  View this year in full
                </button>
              </div>
              <Grouped items={goals}>
                {(items) =>
                  items.map((g) => (
                    <Link className="past-goal" to={'goals/' + g.id} key={g.id}>
                      <div className="row">
                        <GoalIcon g={g} />
                        <strong className="grow">{g.name}</strong>
                        <small>{full(g.end)}</small>
                        <ChevronRight size={16} />
                      </div>
                      <Progress g={g} day={g.end} />
                    </Link>
                  ))
                }
              </Grouped>
            </section>
          )
        })}
      </div>
    </>
  )
}

function Categories({ action }) {
  const { db, save, navigate } = useApp()
  const list = db.categories || []
  const current = list.find((c) => c.id === action)
  const [name, setName] = useState(current?.name || '')
  const [color, setColor] = useState(current?.color ?? 0)
  const [error, setError] = useState('')
  const [remove, setRemove] = useState(false)
  const markSaved = useUnsaved({ name, color })
  async function update(next, goals = db.goals) {
    if (await save({ ...db, categories: next, goals }, 'Categories updated')) {
      markSaved()
      navigate('goals/categories')
    }
  }
  if (current || action === 'new')
    return (
      <>
        <Header
          title={current ? 'Edit category' : 'New category'}
          back="Categories"
          to="goals/categories"
        />
        <form
          className="card panel"
          onSubmit={(e) => {
            e.preventDefault()
            if (
              !name.trim() ||
              list.some(
                (c) => c.id !== current?.id && c.name.toLowerCase() === name.trim().toLowerCase(),
              )
            )
              return setError('Use a unique category name.')
            const item = { name: name.trim(), id: current?.id || uid(), color }
            update(current ? list.map((c) => (c.id === current.id ? item : c)) : [...list, item])
          }}
        >
          <label>
            Category name
            <input required maxLength={55} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="colors">
            <small>Category color</small>
            {colors.map((c, i) => (
              <button
                type="button"
                key={c}
                style={{ background: c }}
                aria-pressed={i === color}
                aria-label={['Orange', 'Blue', 'Purple', 'Green', 'Gold', 'Pink'][i]}
                onClick={() => setColor(i)}
              >
                {i === color && <Check size={16} />}
              </button>
            ))}
          </div>
          <small>All goals in this category use the same color.</small>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions end">
            {current && (
              <button type="button" className="text-link remove" onClick={() => setRemove(true)}>
                Remove category
              </button>
            )}
            <Link className="secondary-btn" to="goals/categories">
              Cancel
            </Link>
            <button className="primary">Save category</button>
          </div>
        </form>
        {remove && (
          <Modal title="Remove category?" close={() => setRemove(false)}>
            <p>
              Goals in this category will become uncategorized and use their individual colors. Your
              entries stay saved.
            </p>
            <div className="actions end">
              <button className="secondary-btn" onClick={() => setRemove(false)}>
                Cancel
              </button>
              <button
                className="danger"
                onClick={() =>
                  update(
                    list.filter((c) => c.id !== current.id),
                    db.goals.map((g) => (g.categoryId === current.id ? { ...g, categoryId: '' } : g)),
                  )
                }
              >
                Remove category
              </button>
            </div>
          </Modal>
        )}
      </>
    )
  return (
    <>
      <Header title="Categories" back="Goals" to="goals">
        <Link className="primary" to="goals/categories/new">
          <Plus size={16} />
          New category
        </Link>
      </Header>
      <section className="card panel">
        {!list.length && <Empty>Group related goals and check-ins with a shared color.</Empty>}
        {list.map((c) => (
          <Link className="row category-row" key={c.id} to={'goals/categories/' + c.id}>
            <span style={{ background: colors[c.color] }} />
            <strong className="grow">{c.name}</strong>
            <Pencil size={16} />
          </Link>
        ))}
      </section>
    </>
  )
}
