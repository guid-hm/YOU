import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Moon,
  ScanLine,
  Sun,
  Target,
  NotebookPen,
  ChartNoAxesCombined,
  Mail,
  Settings,
  Menu,
  X,
  ChevronRight,
  Check,
  History,
} from 'lucide-react'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource-variable/space-grotesk/index.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import { YearDial } from './Atlas'
import { todayKey, days, first, last, year, inbox } from './model'
import { loadTracker, request, saveTracker, unpack, connectionMessage } from './storage'
import { Context, Link, Meter, Modal } from './ui'
import Today from './Today'
import Goals, { PreviousYears } from './Goals'
import Reviews from './Reviews'
import { Journal, Letters, Preferences } from './Personal'
import './styles.css'

const pages = {
  today: ['Today', ScanLine, Today],
  goals: ['Goals', Target, Goals],
  journal: ['Line a Day', NotebookPen, Journal],
  reviews: ['Reviews', ChartNoAxesCombined, Reviews],
  letters: ['Letters', Mail, Letters],
  years: ['Previous Years', History, PreviousYears],
  settings: ['Settings', Settings, Preferences],
}
const navigate = (path) => (location.hash = '/' + path)
function Startup() {
  const [loaded, setLoaded] = useState()
  const [error, setError] = useState('')
  async function load() {
    setError('')
    setLoaded(undefined)
    try {
      setLoaded(await loadTracker())
    } catch (error) {
      setError(
        error instanceof SyntaxError || error.status === 400
          ? 'The saved tracker could not be read. Your original data is still in place.'
          : error.status === 403
            ? 'Access denied. Check your Tailscale account and server settings.'
            : connectionMessage(),
      )
    }
  }
  useEffect(() => {
    load()
  }, [])
  async function create() {
    setLoaded(undefined)
    try {
      await saveTracker(
        {
          name: '',
          weekday: 0,
          goals: [],
          entries: {},
          checks: {},
          reviews: {},
          letters: [],
          lines: {},
        },
        'dark',
        0,
      )
      await load()
    } catch (error) {
      if (error.status === 409) await load()
      else setError(connectionMessage())
    }
  }
  if (loaded) return <App initial={loaded} />
  return (
    <section className="card panel startup" role="status">
      <h2>
        {error
          ? 'Unable to load tracker'
          : loaded === null
            ? 'No tracker in this database'
            : 'Loading your tracker…'}
      </h2>
      {error && (
        <>
          <p>{error}</p>
          <button className="primary" onClick={load}>
            Retry
          </button>
        </>
      )}
      {!error && loaded === null && (
        <>
          {location.protocol === 'https:' ? (
            <p>
              Check that your server is using the intended database. Restore your backup before starting
              a new tracker.
            </p>
          ) : (
            <p>
              For existing progress, open{' '}
              <a className="text-link" href="http://127.0.0.1:5173/">
                your original tracker
              </a>{' '}
              in the browser profile you used before. Check your database connection before starting
              over.
            </p>
          )}
          <div className="actions">
            <button className="primary" onClick={load}>
              Check again
            </button>
            <button className="secondary-btn" onClick={create}>
              Create empty tracker
            </button>
          </div>
        </>
      )}
    </section>
  )
}
function App({ initial }) {
  const [db, setDb] = useState(initial.db)
  const [theme, setTheme] = useState(initial.theme)
  const revision = useRef(initial.revision)
  const writing = useRef(false)
  const [saving, setSaving] = useState(false)
  const [disconnected, setDisconnected] = useState(false)
  const [refreshKey, remount] = useState(0)
  const [today, setToday] = useState(todayKey)
  const [route, setRoute] = useState(location.hash)
  const [menu, setMenu] = useState(false)
  const [toast, setToast] = useState('')
  const dirty = useRef(new Set())
  const [leaving, setLeaving] = useState(null)
  function guard(action) {
    if (dirty.current.size) setLeaving(() => action)
    else action()
  }
  const timer = useRef()
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.style.colorScheme = theme
    document.querySelector('meta[name="theme-color"]').content =
      theme === 'light' ? '#eef2f5' : '#0a1016'
  }, [theme])
  useEffect(() => {
    function change() {
      const next = location.hash
      if (next === route) return
      if (writing.current) {
        history.replaceState(null, '', route || location.pathname + location.search)
        return
      }
      if (dirty.current.size)
        history.replaceState(null, '', route || location.pathname + location.search)
      guard(() => {
        if (location.hash !== next)
          history.replaceState(null, '', next || location.pathname + location.search)
        setRoute(next)
        setMenu(false)
        window.scrollTo(0, 0)
      })
    }
    async function refresh() {
      if (writing.current || document.hidden) return
      if (!dirty.current.size) setToday(todayKey())
      const before = revision.current
      try {
        const latest = await request('/revision')
        setDisconnected(false)
        if (latest.revision <= before || dirty.current.size) return
        const data = unpack(await request())
        if (
          dirty.current.size ||
          writing.current ||
          revision.current !== before ||
          data.revision <= before
        )
          return
        revision.current = data.revision
        setDb(data.db)
        setTheme(data.theme)
        remount((k) => k + 1)
      } catch {
        setDisconnected(true)
      }
    }
    function beforeUnload(e) {
      if (!dirty.current.size && !writing.current) return
      e.preventDefault()
      e.returnValue = true
    }
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('you-saved') : null
    if (channel) channel.onmessage = refresh
    const tick = setInterval(refresh, 30000)
    function disconnected() {
      setDisconnected(true)
    }
    window.addEventListener('offline', disconnected)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('hashchange', change)
    window.addEventListener('beforeunload', beforeUnload)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(tick)
      window.removeEventListener('offline', disconnected)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('hashchange', change)
      window.removeEventListener('beforeunload', beforeUnload)
      window.removeEventListener('focus', refresh)
      channel?.close()
    }
  }, [route])
  function notify(msg) {
    setToast(msg)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(''), 2800)
  }
  function chooseTheme(next) {
    return save(db, '', next)
  }
  async function save(next, msg, mode = theme) {
    if (writing.current) return false
    writing.current = true
    setSaving(true)
    try {
      const result = await saveTracker(next, mode, revision.current)
      revision.current = result.revision
      setDisconnected(false)
    } catch (error) {
      if (!error.status || error.status === 503) setDisconnected(true)
      alert(
        error.status === 409
          ? 'Another tab or device saved changes. Your edit was not saved. Copy your edits before reloading to get the latest version.'
          : error.status === 400 || error.status === 413
            ? 'The database rejected this update. Your last saved version is intact.'
            : 'Could not confirm this save. Keep the app open, reconnect to the server and try again.',
      )
      return false
    } finally {
      writing.current = false
      setSaving(false)
    }
    setDb(next)
    setTheme(mode)
    if (typeof BroadcastChannel === 'function') {
      const channel = new BroadcastChannel('you-saved')
      channel.postMessage(revision.current)
      channel.close()
    }
    if (msg) notify(msg)
    return true
  }
  const [page, id, action] = route.replace(/^#\/?/, '').split('/')
  const active = Object.hasOwn(pages, page) ? page : 'today'
  const Page = pages[active][2]
  const unread = inbox(db, today).filter((l) => !l.read).length
  const fraction = days(first(today), today) / days(first(today), last(today))
  const percent = Math.floor(fraction * 100)
  const brand = (
    <Link to="today" className="brand">
      <img src="/transit.svg" alt="" />
      YOU
    </Link>
  )
  const nextTheme = theme === 'dark' ? 'light' : 'dark'
  const ModeIcon = theme === 'dark' ? Sun : Moon
  const themeToggle = (
    <button
      type="button"
      className="theme-toggle"
      title={'Switch to ' + nextTheme + ' mode'}
      aria-label={'Switch to ' + nextTheme + ' mode'}
      onClick={() => chooseTheme(nextTheme)}
    >
      <ModeIcon size={19} aria-hidden="true" />
    </button>
  )
  function nav(key) {
    const [label, Icon] = pages[key]
    return (
      <Link
        key={key}
        to={key}
        className={'nav-link ' + (active === key ? 'active' : '')}
        aria-current={active === key ? 'page' : undefined}
        onClick={() => setMenu(false)}
      >
        <Icon size={20} />
        {label}
        {key === 'letters' && unread > 0 && <span className="unread">{unread}</span>}
      </Link>
    )
  }
  return (
    <Context.Provider value={{ db, today, save, navigate, notify, theme, chooseTheme, dirty, guard }}>
      <div inert={saving} style={{ display: 'contents' }}>
        <div className="mobile-bar">
          {brand}
          {themeToggle}
          <button aria-label="Open menu" onClick={() => setMenu(true)}>
            <Menu />
          </button>
        </div>
        {menu && <button aria-label="Dismiss menu" className="shade" onClick={() => setMenu(false)} />}
        <aside className={menu ? 'open' : ''}>
          <div className="row">
            {brand}
            {themeToggle}
            <button aria-label="Close menu" className="mobile-close" onClick={() => setMenu(false)}>
              <X />
            </button>
          </div>
          <nav>
            {Object.keys(pages)
              .filter((k) => k !== 'settings')
              .map(nav)}
          </nav>

          <div className="side-end">
            <div className="year">
              <YearDial fraction={fraction} />
              <div className="row">
                <span>{year(today)} progress</span>
                <strong>{percent}%</strong>
              </div>
              <Meter value={percent} />
              <small>{days(today, last(today)) - 1} days remaining</small>
            </div>
            {nav('settings')}
            <Link to="settings" className="profile row">
              <span className="avatar">
                {db.name
                  ? db.name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((x) => x[0])
                      .join('')
                      .toUpperCase()
                  : 'Y'}
              </span>
              <strong className="grow">{db.name || 'Your profile'}</strong>
              <ChevronRight size={17} />
            </Link>
          </div>
        </aside>
        <main>
          <div className="container">
            {disconnected && (
              <div role="status" className="connection-warning">
                Tracker disconnected. Keep this window open and reconnect before saving changes.
              </div>
            )}
            <Page key={route + today + refreshKey} id={id} action={action} />
          </div>
        </main>
        {leaving && (
          <Modal title="Discard unsaved changes?" close={() => setLeaving(null)}>
            <p>
              Your changes won’t be saved if you leave. Any previously saved draft will stay available.
            </p>
            <div className="actions end">
              <button className="secondary-btn" onClick={() => setLeaving(null)}>
                Go back
              </button>
              <button
                className="danger"
                onClick={() => {
                  setLeaving(null)
                  leaving()
                }}
              >
                Discard data
              </button>
            </div>
          </Modal>
        )}
      </div>
      {saving && (
        <div className="toast" role="status">
          Saving…
        </div>
      )}
      {!saving && toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
        </div>
      )}
    </Context.Provider>
  )
}
createRoot(document.getElementById('root')).render(<Startup />)
