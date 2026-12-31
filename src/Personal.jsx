import React, { useState, useRef } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  MailOpen,
  Mail,
  PenLine,
  Send,
  Check,
  Download,
  Upload,
  Sun,
  Moon,
} from 'lucide-react'
import { StarChart } from './Atlas'
import Install from './Install'
import { useApp, Link, Header, Tabs, StarButton, Modal, Empty, useUnsaved } from './ui'
import {
  fmt,
  full,
  month,
  add,
  iso,
  date,
  weekdays,
  upgradeReviews,
  planningDay,
  serializeTracker,
  uid,
  withoutSamples,
  inbox,
  withWeekday,
} from './model'

export function Journal() {
  const { db, today, save } = useApp()
  const [selected, setSelected] = useState(month(today))
  const [filter, setFilter] = useState('All entries')
  function shift(n) {
    const d = date(selected + '-01')
    d.setMonth(d.getMonth() + n)
    setSelected(month(iso(d)))
  }
  const lines = Object.entries(db.lines)
    .filter(([k, line]) => month(k) === selected && (filter === 'All entries' || line.star))
    .sort(([a], [b]) => b.localeCompare(a))
  return (
    <>
      <Header title="Line a Day">
        <Link className="primary" to="today">
          <PenLine size={16} />
          Today’s check-in
        </Link>
      </Header>
      <div className="row tools">
        <div className="arrows">
          <button aria-label="Previous month" onClick={() => shift(-1)}>
            <ChevronLeft />
          </button>
          <b>{fmt(selected + '-01', { month: 'long', year: 'numeric' })}</b>
          <button aria-label="Next month" disabled={selected >= month(today)} onClick={() => shift(1)}>
            <ChevronRight />
          </button>
        </div>
        <Tabs options={['All entries', 'Starred']} choose={setFilter} selected={filter} />
      </div>
      <section className="card panel journal">
        {lines.map(([d, l]) => (
          <div key={d} className="row journal-line">
            <Link className="date" to={'today/' + d}>
              <b>{+d.slice(-2)}</b>
              <small>{fmt(d, { weekday: 'short' })}</small>
            </Link>
            <Link className="grow" to={'today/' + d}>
              {l.text}
            </Link>
            <StarButton
              value={l.star}
              onChange={(star) => save({ ...db, lines: { ...db.lines, [d]: { ...l, star } } })}
            />
          </div>
        ))}
        {!lines.length && <Empty>No {filter === 'Starred' ? 'starred ' : ''}entries this month.</Empty>}
      </section>
    </>
  )
}

export function Letters() {
  const { db, today, save, guard } = useApp()
  const [writing, setWriting] = useState(false)
  useUnsaved(writing)
  const [compose, setCompose] = useState(false)
  const [opened, setOpened] = useState(null)
  const available = inbox(db, today)
  async function send(e) {
    e.preventDefault()
    const data = new FormData(e.target)
    const letter = {
      id: uid(),
      title: data.get('title').trim(),
      body: data.get('body').trim(),
      due: data.get('due'),
      sent: today,
      read: false,
    }
    if (!letter.title || !letter.body) return alert('Enter a subject and message.')
    if (await save({ ...db, letters: [letter, ...db.letters] }, 'Letter sent')) {
      setWriting(false)
      setCompose(false)
    }
  }
  function open(letter) {
    setOpened(letter)
    if (!letter.read)
      save({ ...db, letters: db.letters.map((x) => (x.id === letter.id ? { ...x, read: true } : x)) })
  }
  return (
    <>
      <Header title="Letters" subtitle="A mailbox for letters from your past self.">
        <button className="primary" onClick={() => setCompose(true)}>
          <PenLine size={17} />
          Write a letter
        </button>
      </Header>
      <div className="card panel">
        <h2>Inbox</h2>
        {!available.length && (
          <Empty>
            <MailOpen />
            <p>Your inbox is empty.</p>
          </Empty>
        )}
        {available.map((l) => (
          <button key={l.id} className={'row letter ' + (l.read ? '' : 'new')} onClick={() => open(l)}>
            {l.read ? <MailOpen /> : <Mail />}
            <span className="grow">{l.title}</span>
            {!l.read && <span className="badge good">Unread</span>}
            <small>{full(l.due)}</small>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      {compose && (
        <Modal
          title="Write to your future self"
          close={() =>
            guard(() => {
              setWriting(false)
              setCompose(false)
            })
          }
        >
          <form className="stack" onSubmit={send} onChange={() => setWriting(true)}>
            <label>
              Subject
              <input name="title" required maxLength={120} placeholder="A note for the future" />
            </label>
            <label>
              Delivery date
              <input name="due" required type="date" min={add(today, 1)} />
            </label>
            <label>
              Your letter
              <textarea name="body" rows="8" required placeholder="Dear future me…" />
            </label>
            <small>Once sent, this letter will stay hidden until its delivery date.</small>
            <button className="primary">
              <Send size={17} />
              Send letter
            </button>
          </form>
        </Modal>
      )}
      {opened && (
        <Modal title={opened.title} close={() => setOpened(null)}>
          <small>
            Written {full(opened.sent)} · Received {full(opened.due)}
          </small>
          <p className="message">{opened.body}</p>
        </Modal>
      )}
    </>
  )
}
export function Preferences() {
  const { db, today, save, navigate, theme, chooseTheme, guard } = useApp()
  const [name, setName] = useState(db.name)
  const [day, setDay] = useState(db.weekday)
  const [planning, setPlanning] = useState(planningDay(db, today))
  const markSaved = useUnsaved({ name, day, planning })
  const archived = db.goals.filter((g) => g.archived)
  const [confirm, setConfirm] = useState(false)
  const [restore, setRestore] = useState(null)
  const input = useRef()
  function resetSettings() {
    const initial = { name: db.name, day: db.weekday, planning: planningDay(db, today) }
    setName(initial.name)
    setDay(initial.day)
    setPlanning(initial.planning)
    markSaved(initial)
  }
  async function submit(e) {
    e.preventDefault()
    const settings = { ...db, name: name.trim(), planningDate: planning.slice(5) }
    if (planning !== planningDay(db, today)) delete settings.dismissedPlanning
    if (await save(withWeekday(settings, today, day), 'Settings saved')) markSaved()
  }
  function download() {
    const url = URL.createObjectURL(new Blob([serializeTracker(db)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'YOU-' + today + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
  async function importData(e) {
    const file = e.target.files[0]
    if (!file) return
    e.target.value = ''
    try {
      const data = JSON.parse(await file.text())
      if (
        !Array.isArray(data.goals) ||
        !data.goals.every((g) => g.fields?.length && g.main && g.subs && g.charts) ||
        !Array.isArray(data.letters) ||
        !data.entries ||
        !data.checks ||
        !data.lines ||
        !data.reviews ||
        !weekdays[data.weekday] ||
        typeof data.name !== 'string'
      )
        throw Error()
      guard(() => {
        resetSettings()
        setRestore(upgradeReviews(data))
      })
    } catch {
      alert('Please choose a valid YOU backup file.')
    }
  }
  return (
    <>
      <Header title="Settings" />
      <div className="stack">
        <section className="card panel">
          <h2 id="appearance">Appearance</h2>
          <div role="group" className="appearance" aria-labelledby="appearance">
            {['light', 'dark'].map((mode) => {
              const Icon = mode === 'light' ? Sun : Moon
              const selected = theme === mode
              return (
                <button
                  type="button"
                  key={mode}
                  aria-pressed={selected}
                  onClick={() => chooseTheme(mode)}
                >
                  <StarChart mode={mode} />
                  <span>
                    <Icon size={17} aria-hidden="true" />
                    {mode === 'light' ? 'Light' : 'Dark'}
                    {selected && <Check size={17} aria-hidden="true" />}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
        <form className="card panel" onSubmit={submit}>
          <h2>Profile & schedule</h2>
          <div className="form-grid">
            <label>
              Your name
              <input
                maxLength={45}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </label>
            <label>
              Weekly review day
              <select value={day} onChange={(e) => setDay(+e.target.value)}>
                {weekdays.map((w, i) => (
                  <option key={w} value={i}>
                    {w}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p>
            Weeks run from {weekdays[(day + 1) % 7]} through {weekdays[day]}. Changes apply from today.
            Reviews unlock after the daily check-in. If both fall on the last day of the month, finish
            the weekly review first.
          </p>
          <div className="form-grid">
            <label>
              Annual planning reminder
              <input
                type="date"
                required
                min={today.slice(0, 4) + '-01-01'}
                max={today.slice(0, 4) + '-12-31'}
                value={planning}
                onChange={(e) => setPlanning(e.target.value)}
              />
            </label>
            <small className="pace-hint">
              Each year on this month and day, Today will prompt you to set next year’s goals.
            </small>
          </div>
          <button className="primary">
            <Check size={17} />
            Save settings
          </button>
        </form>
        {archived.length > 0 && (
          <section className="card panel">
            <h2>Archived goals</h2>
            {archived.map((g) => (
              <div className="row" key={g.id}>
                <strong className="grow">{g.name}</strong>
                <button
                  className="secondary-btn"
                  onClick={() =>
                    save(
                      {
                        ...db,
                        goals: db.goals.map((item) =>
                          g.id === item.id ? { ...item, archived: false } : item,
                        ),
                      },
                      'Goal restored',
                    )
                  }
                >
                  Restore goal
                </button>
              </div>
            ))}
          </section>
        )}
        {import.meta.env.PROD && <Install />}
        <section className="card panel">
          <h2>Backups</h2>
          <p>
            Your tracker is stored in PostgreSQL. Clearing browser data keeps your progress intact.
            Export a separate copy of your current tracker and keep it somewhere safe. The file includes
            private letters in plain text.
          </p>
          <div className="actions">
            <button className="secondary-btn" onClick={download}>
              <Download size={16} />
              Export backup
            </button>
            <button className="secondary-btn" onClick={() => input.current.click()}>
              <Upload size={16} />
              Restore backup
            </button>
            <input type="file" accept=".json" ref={input} hidden onChange={importData} />
          </div>
        </section>
        {db.sample && (
          <section className="card panel">
            <h2>Sample data</h2>
            <p>
              YOU started with example goals, check-ins, reviews and a letter so you can explore the app.
            </p>
            <button
              className="secondary-btn remove"
              onClick={() =>
                guard(() => {
                  resetSettings()
                  setConfirm(true)
                })
              }
            >
              Remove sample data
            </button>
          </section>
        )}
      </div>
      {(confirm || restore) && (
        <Modal
          title={restore ? 'Restore backup?' : 'Remove sample data?'}
          close={() => {
            setConfirm(false)
            setRestore(null)
          }}
        >
          <p>
            {restore
              ? 'This replaces the current PostgreSQL tracker for every browser using this app.'
              : 'This removes the example goals and all their entries, including changes you made to them. Goals, check-ins, reviews and letters you created yourself are kept.'}
          </p>
          <div className="actions end">
            <button
              className="secondary-btn"
              onClick={() => {
                setConfirm(false)
                setRestore(null)
              }}
            >
              Cancel
            </button>
            <button
              className="danger"
              onClick={async () => {
                if (
                  await save(
                    restore || withoutSamples(db),
                    restore ? 'Backup restored' : 'Sample data removed',
                    theme,
                    !!restore,
                  )
                )
                  navigate('today')
              }}
            >
              {restore ? 'Restore' : 'Remove samples'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
