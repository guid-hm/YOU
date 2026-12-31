import React, { useState } from 'react'
import { Check, Plus, Trash2, X } from 'lucide-react'
import { useApp, Header, Link, icons, colors, GoalIcon, useUnsaved } from './ui'
import {
  createField,
  newGoal,
  uid,
  aggregates,
  comparisons,
  paceTypes,
  cumulative,
  optionsFor,
  ruleFor,
  last,
  later,
} from './model'

function Select({ label, value, options, change, disabled }) {
  return (
    <label>
      {label}
      <select value={value} disabled={disabled} onChange={(e) => change(e.target.value)}>
        {Object.entries(options).map(([id, name]) => (
          <option value={id} key={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
function Rule({ item, g, update, remove, chart = false }) {
  const field = g.fields.find((f) => f.id === item.field)
  const choices = optionsFor(field.type)
  return (
    <div className="rule">
      <div className="row">
        {chart ? (
          <Select
            label="Chart type"
            value={item.style}
            change={(style) => update({ style })}
            options={{ line: 'Line chart', bar: 'Bar chart', area: 'Area chart' }}
          />
        ) : item.kind !== 'goal' ? (
          <>
            <label>
              Subgoal title
              <input
                value={item.title ?? ''}
                required
                maxLength={120}
                placeholder="Run three days a week"
                onChange={(e) => update({ title: e.target.value })}
              />
            </label>
            <Select
              label="Reset"
              value={item.kind}
              change={(kind) => update({ kind })}
              options={{ weekly: 'Weekly', monthly: 'Monthly' }}
            />
          </>
        ) : null}
        {chart && (
          <Select
            label="Group by"
            value={item.group}
            change={(group) => update({ group })}
            options={{ daily: 'Day', weekly: 'Week', monthly: 'Month' }}
          />
        )}
        {remove && (
          <button
            className="icon remove"
            type="button"
            aria-label={chart ? 'Remove chart' : 'Remove subgoal'}
            onClick={remove}
          >
            <Trash2 size={18} />
          </button>
        )}
      </div>
      <div className="form-grid">
        <Select
          label="Field"
          value={item.field}
          options={Object.fromEntries(g.fields.map((f, i) => [f.id, f.name || 'Field ' + (i + 1)]))}
          change={(field) =>
            update({ field, op: optionsFor(g.fields.find((f) => f.id === field).type)[0] })
          }
        />
        <Select
          label="Calculation"
          value={item.op}
          options={Object.fromEntries(choices.map((k) => [k, aggregates[k]]))}
          change={(op) => update({ op })}
        />
        {!chart && (
          <>
            <Select
              label="Condition"
              value={item.compare}
              options={comparisons}
              change={(compare) => update({ compare })}
            />
            <div className="row">
              <label>
                {item.compare === 'range' ? 'Minimum' : 'Target'}
                <input
                  required
                  type="number"
                  step="any"
                  placeholder="Enter value"
                  value={item.target}
                  onChange={(e) => update({ target: e.target.value })}
                />
              </label>
              {item.compare === 'range' && (
                <label>
                  Maximum
                  <input
                    required
                    type="number"
                    step="any"
                    min={item.target}
                    value={item.high}
                    onChange={(e) => update({ high: e.target.value })}
                  />
                </label>
              )}
            </div>
            <Select
              label="Pace type"
              value={item.paceType ?? 'continuous'}
              options={paceTypes}
              change={(paceType) => update({ paceType })}
            />
            <small className="pace-hint">
              {!cumulative(item)
                ? 'This calculation uses a fixed target. Pace types apply to sums and counts.'
                : item.paceType === 'discrete'
                  ? 'Progress is due in whole units. You stay on pace until the next unit is due.'
                  : 'Expected progress increases gradually, including fractions of a unit.'}
            </small>
          </>
        )}
      </div>
    </div>
  )
}

export default function Builder({ goal, start }) {
  const { db, today, save, navigate } = useApp()
  const [g, set] = useState(() => goal || newGoal(start || today))
  const [categoryName, setCategoryName] = useState('')
  const category = db.categories?.find((c) => c.id === g.categoryId)
  const adding = g.categoryId === 'new'
  const selectedColor = category?.color ?? g.color
  const [autoDeadline, setAutoDeadline] = useState(!goal)
  const end = autoDeadline ? last(later(today, g.start)) : g.end
  const markSaved = useUnsaved({ g, end, categoryName })
  const datesChanged = goal && (g.start !== goal.start || end !== goal.end)
  const prorate = g.prorateSubgoals || datesChanged
  const [error, setError] = useState('')
  const patch = (part) => {
    set({ ...g, ...part })
    setError('')
  }
  const modify = (list, id, part) => list.map((x) => (x.id === id ? { ...x, ...part } : x))
  function changeFields(fields) {
    function fix(rule) {
      const f = fields.find((f) => f.id === rule.field)
      if (!f) return { ...rule, field: fields[0].id, op: optionsFor(fields[0].type)[0] }
      const ops = optionsFor(f.type)
      return ops.includes(rule.op) ? rule : { ...rule, op: ops[0] }
    }
    patch({ fields, main: fix(g.main), subs: g.subs.map(fix), charts: g.charts.map(fix) })
  }
  async function submit(e) {
    e.preventDefault()
    if (!g.start || !end || g.start > end)
      return setError('Choose a target date on or after the start date.')
    if (!g.name.trim() || g.fields.some((f) => !f.name.trim()))
      return setError('Give your goal and each field a name.')
    if (g.subs.some((s) => !s.title?.trim())) return setError('Give each subgoal a title.')
    if (new Set(g.fields.map((f) => f.name.toLowerCase().trim())).size < g.fields.length)
      return setError('Use a different name for each field.')
    const categories = db.categories || []
    if (
      adding &&
      (!categoryName.trim() ||
        categories.some((c) => c.name.toLowerCase() === categoryName.trim().toLowerCase()))
    )
      return setError('Enter a unique category name or select an existing category.')
    const created = adding ? { id: uid(), name: categoryName.trim(), color: g.color } : null
    const clean = {
      ...g,
      categoryId: created?.id ?? category?.id ?? '',
      end,
      ...(prorate && { prorateSubgoals: true }),
      name: g.name.trim(),
      subs: g.subs.map((s) => ({ ...s, title: s.title.trim() })),
      fields: g.fields.map((f) => ({
        ...f,
        name: f.name.trim(),
        unit: ['boolean', 'text'].includes(f.type) ? '' : f.unit.trim(),
      })),
    }
    const goals = goal ? modify(db.goals, g.id, clean) : [clean, ...db.goals]
    if (
      await save(
        { ...db, goals, categories: created ? [...categories, created] : categories },
        goal ? 'Goal updated' : 'Goal created',
      )
    ) {
      markSaved()
      navigate('goals/' + g.id)
    }
  }
  const back = goal ? 'goals/' + goal.id : 'goals'
  function section(key, title, button) {
    const chart = key === 'charts'
    return (
      <section className="card panel">
        <div className="row">
          <h2>{title}</h2>
          <button
            className="text-link"
            type="button"
            onClick={() =>
              patch({
                [key]: [
                  ...g[key],
                  chart
                    ? {
                        id: uid(),
                        field: g.fields[0].id,
                        op: optionsFor(g.fields[0].type)[0],
                        group: 'monthly',
                        style: 'line',
                      }
                    : ruleFor(g.fields[0], 'weekly'),
                ],
              })
            }
          >
            <Plus size={16} />
            {button}
          </button>
        </div>
        {!g[key].length && (
          <p>
            {chart
              ? 'Choose which field to plot and how to group its entries.'
              : 'Set smaller targets that reset each week or month.'}
          </p>
        )}
        {g[key].map((item) => (
          <Rule
            key={item.id}
            item={item}
            g={g}
            chart={chart}
            update={(x) => patch({ [key]: modify(g[key], item.id, x) })}
            remove={() => patch({ [key]: g[key].filter((x) => x.id !== item.id) })}
          />
        ))}
      </section>
    )
  }
  return (
    <form onSubmit={submit} className="builder">
      <Header
        back={goal ? 'Back to goal' : 'Goals'}
        to={back}
        title={goal ? 'Edit goal' : 'Create a goal'}
      />
      <div className="stack">
        <section className="card panel">
          <h2>Goal details</h2>
          <div className="form-grid goal-dates">
            <label>
              Goal name
              <input
                required
                maxLength={85}
                placeholder="Run 1,000 miles"
                value={g.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              Start date
              <input
                required
                type="date"
                max="9999-12-31"
                value={g.start}
                onChange={(e) => patch({ start: e.target.value })}
              />
            </label>
            <label>
              Target date
              <input
                required
                type="date"
                min={g.start}
                max="9999-12-31"
                value={end}
                onChange={(e) => {
                  setAutoDeadline(false)
                  patch({ end: e.target.value })
                }}
              />
            </label>
          </div>
          {g.start && end && g.start > end ? (
            <small className="error" role="alert">
              Choose a target date on or after the start date.
            </small>
          ) : (
            <small>
              {prorate && 'Partial weeks and months count only active days for pace, sums and counts. '}
              {datesChanged
                ? 'Completed reviews keep their original dates. Entries outside the new dates stay saved but are excluded from goal progress.'
                : 'Check-ins begin on the start date.'}
            </small>
          )}
          <div className="form-grid">
            <Select
              label="Category"
              value={g.categoryId || ''}
              options={{
                '': 'Uncategorized',
                ...Object.fromEntries((db.categories || []).map((c) => [c.id, c.name])),
                new: '+ New category',
              }}
              change={(categoryId) => patch({ categoryId })}
            />
            {adding && (
              <label>
                Category name
                <input
                  required
                  maxLength={55}
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                />
              </label>
            )}
            {category && (
              <small className="pace-hint">
                This goal uses the category color. Manage colors in Goals.
              </small>
            )}
          </div>
          <div className="icons">
            {Object.keys(icons).map((icon) => (
              <button
                key={icon}
                type="button"
                aria-label={icon}
                aria-pressed={g.icon === icon}
                onClick={() => patch({ icon })}
              >
                <GoalIcon g={{ ...g, icon, color: selectedColor }} size={19} />
              </button>
            ))}
          </div>
          {!category && (
            <div className="colors">
              <small>{adding ? 'Category color' : 'Goal color'}</small>
              {colors.map((color, i) => (
                <button
                  key={color}
                  type="button"
                  aria-label={['Orange', 'Blue', 'Purple', 'Green', 'Gold', 'Pink'][i]}
                  style={{ background: color }}
                  onClick={() => patch({ color: i })}
                >
                  {i === g.color && <Check size={16} />}
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="card panel">
          <div className="row">
            <h2>Check-in fields</h2>
            <button
              type="button"
              className="text-link"
              onClick={() => changeFields([...g.fields, createField()])}
            >
              <Plus size={16} />
              Add field
            </button>
          </div>
          {g.fields.map((f, i) => {
            const update = (part) => changeFields(modify(g.fields, f.id, part))
            const locked = !!Object.keys(db.entries[f.id] || {}).length
            return (
              <div key={f.id} className="field-config">
                <label>
                  Field name
                  <input
                    required
                    maxLength={70}
                    value={f.name}
                    placeholder={'Field ' + (i + 1)}
                    onChange={(e) => update({ name: e.target.value })}
                  />
                </label>
                <Select
                  label="Type"
                  value={f.type}
                  disabled={locked}
                  options={{ integer: 'Integer', decimal: 'Decimal', text: 'Text', boolean: 'Boolean' }}
                  change={(type) => update({ type })}
                />
                <Select
                  label="Follow up"
                  value={f.cadence}
                  disabled={locked}
                  options={{ daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' }}
                  change={(cadence) => update({ cadence })}
                />
                {['integer', 'decimal'].includes(f.type) && (
                  <label>
                    Unit
                    <input
                      value={f.unit}
                      placeholder="e.g. mi"
                      maxLength={12}
                      onChange={(e) => update({ unit: e.target.value })}
                    />
                  </label>
                )}
                {g.fields.length > 1 && !locked && (
                  <button
                    type="button"
                    className="icon remove"
                    aria-label="Remove field"
                    onClick={() => changeFields(g.fields.filter((x) => x !== f))}
                  >
                    <X size={17} />
                  </button>
                )}
              </div>
            )
          })}
          {goal && <small>Fields with saved entries keep their type and frequency.</small>}
        </section>
        <section className="card panel">
          <h2>How will you meet this goal?</h2>
          <Rule g={g} item={g.main} update={(x) => patch({ main: { ...g.main, ...x } })} />
        </section>
        {section('subs', 'Subgoals', 'Add subgoal')}
        {section('charts', 'Visualizations', 'Add chart')}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions end">
          <Link className="secondary-btn" to={back}>
            Cancel
          </Link>
          <button className="primary">
            <Check size={18} />
            {goal ? 'Save changes' : 'Create goal'}
          </button>
        </div>
      </div>
    </form>
  )
}
