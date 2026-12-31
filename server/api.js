import { poolFor } from './config.js'
import { current, getRevision, saveChanges } from './store.js'
import { InvalidChange } from './write.js'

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
        return send(200, await getRevision(pool))
      }
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
        return send(405, { error: 'Invalid request' })
      if (path !== '/api/tracker') return send(404, { error: 'Unknown operation' })
      const data = await readBody(req)
      if (data?.format !== 'rows-v1') return send(409, { error: 'Reload to use the latest tracker' })
      const result = await saveChanges(pool, data)
      return result ? send(200, result) : send(409, { error: 'Newer revision exists' })
    } catch (error) {
      if (
        error instanceof InvalidChange ||
        error instanceof TypeError ||
        /^(22|23|P0002)/.test(error.code ?? '')
      )
        return send(400, { error: 'Invalid tracker change' })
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
