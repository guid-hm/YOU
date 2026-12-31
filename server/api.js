import { poolFor } from './config.js'
import { current, validSnapshot, captureLegacy, saveSnapshot } from './store.js'

export function trustedHost(req, site) {
  const host = req.headers.host
  if (!['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return false
  if (site) {
    return (
      host === site.host &&
      req.headers['x-forwarded-host'] === site.host &&
      req.headers['x-forwarded-proto'] === 'https' &&
      req.headers['tailscale-user-login'] === site.login
    )
  }
  return (
    /^(localhost|127\.0\.0\.1):\d+$/.test(host) &&
    !req.headers['x-forwarded-host'] &&
    !req.headers['x-forwarded-proto']
  )
}

export function trustedRequest(req, site) {
  const origin = req.headers.origin
  return (
    trustedHost(req, site) &&
    req.headers['x-you-tracker'] === '1' &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin') &&
    (origin ? origin === (site?.origin ?? 'http://' + req.headers.host) : req.method === 'GET')
  )
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 32 * 1024 * 1024) throw new RangeError()
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function trackerApi(open = poolFor, site = null) {
  let pool
  const middleware = async (req, res, next) => {
    const path = req.url.split('?')[0]
    if (!path.startsWith('/api/tracker')) return next()
    const send = (code, body) => {
      res.writeHead(code, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(JSON.stringify(body))
    }
    if (!trustedRequest(req, site)) return send(403, { error: 'Request denied' })
    try {
      pool ??= open()
      if (req.method === 'GET' && path === '/api/tracker') return send(200, await current(pool))
      if (req.method === 'GET' && path === '/api/tracker/revision') {
        const { rows } = await pool.query(
          'SELECT coalesce(max(revision),0) AS revision FROM you_data.revisions',
        )
        return send(200, rows[0])
      }
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
        return send(405, { error: 'Invalid request' })
      const data = await readBody(req)
      if (!validSnapshot(data)) return send(400, { error: 'Invalid tracker' })
      if (path === '/api/tracker/legacy') {
        if (site || req.headers.origin !== 'http://127.0.0.1:5173')
          return send(403, { error: 'Only the original tracker can be imported' })
        return send(200, await captureLegacy(pool, data, req.headers.origin))
      }
      if (path !== '/api/tracker' || !Number.isSafeInteger(data.revision) || data.revision < 0)
        return send(400, { error: 'Invalid revision' })
      const result = await saveSnapshot(pool, data)
      return result ? send(200, result) : send(409, { error: 'Newer revision exists' })
    } catch (error) {
      if (error instanceof RangeError) return send(413, { error: 'Tracker exceeds size limit' })
      if (error instanceof SyntaxError) return send(400, { error: 'Invalid JSON' })
      console.error('Tracker database unavailable:', error.code || error.name)
      return send(503, { error: 'PostgreSQL unavailable' })
    }
  }
  return { middleware, close: () => pool?.end() }
}

export function databasePlugin() {
  function install(server) {
    const api = trackerApi()
    server.middlewares.use(api.middleware)
    server.httpServer?.once('close', () => api.close())
  }
  return { name: 'you-local-postgres', configureServer: install, configurePreviewServer: install }
}
