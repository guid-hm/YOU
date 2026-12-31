import { connection, poolFor } from '../server/config.js'

// Limit the internal certificate exception to the configured Render worker and host.
export function renderConnection(uri, env = process.env) {
  if (
    env.RENDER !== 'true' ||
    env.RENDER_SERVICE_TYPE !== 'worker' ||
    !uri ||
    env.YOU_DB_CA ||
    env.YOU_DB_CONFIG
  )
    throw Error('Expected the configured Render worker')
  const url = new URL(uri)
  if (
    url.hostname !== env.YOU_RENDER_DB_HOST ||
    !/^dpg-[a-z0-9-]+$/.test(url.hostname) ||
    (url.port && url.port !== '5432') ||
    !url.username ||
    !url.password ||
    url.pathname.length < 2
  )
    throw Error('Expected the exact internal Render database hostname and credentials')
  const config = connection(null, uri)
  return { ...config, ssl: { rejectUnauthorized: false } }
}

export function deploymentConnections(env = process.env) {
  const runtime = renderConnection(env.YOU_DATABASE_URL, env)
  const owner = renderConnection(env.YOU_MIGRATION_URL, env)
  const app = new URL(runtime.connectionString)
  const admin = new URL(owner.connectionString)
  if (
    app.pathname !== admin.pathname ||
    decodeURIComponent(app.username) === decodeURIComponent(admin.username)
  )
    throw Error('Use different runtime and migration logins for the same database.')
  return { runtime, owner, runtimeRole: decodeURIComponent(app.username) }
}

export async function connectRender(config) {
  const pool = poolFor(config)
  try {
    const { rows } = await pool.query('SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()')
    if (rows[0]?.ssl !== true) throw Error('Database TLS check failed')
    return pool
  } catch (error) {
    await pool.end()
    throw error
  }
}
