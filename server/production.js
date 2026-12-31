import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { trackerApi, trustedHost } from './api.js'
import { mime, shellFiles } from './assets.js'

export function productionSettings(env) {
  const port = Number(env.YOU_PORT ?? 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid YOU_PORT')
  const { YOU_ORIGIN: origin, YOU_TAILSCALE_LOGIN: login } = env
  if (origin === undefined && login === undefined) return { port, site: null }
  if (!origin || !login || !/^[^\s,]+$/.test(login))
    throw Error('Set both YOU_ORIGIN and YOU_TAILSCALE_LOGIN.')
  const url = new URL(origin)
  if (
    url.origin !== origin ||
    url.protocol !== 'https:' ||
    url.port ||
    !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(url.hostname)
  )
    throw Error('YOU_ORIGIN must be your exact https://device.tailnet.ts.net origin without a path.')
  return { port, site: { origin, login, host: url.host } }
}

export function productionServer({
  site,
  open,
  dist = fileURLToPath(new URL('../dist/', import.meta.url)),
}) {
  // Load the build at startup, serving neither source code nor files outside the allowlist.
  const files = new Map(
    [...shellFiles(dist), 'sw.js'].map((name) => [
      '/' + name,
      {
        type: mime[extname(name)],
        bytes: readFileSync(join(dist, name)),
      },
    ]),
  )
  const api = trackerApi(open, site)
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    )
    if (!trustedHost(req, site)) {
      res.writeHead(403).end('Access denied')
      return
    }
    const path = req.url.split('?')[0]
    if (path.startsWith('/api/')) {
      return api.middleware(req, res, () => res.writeHead(404).end())
    }
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    const file = files.get(path === '/' ? '/index.html' : path)
    if (!file) return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type': file.type,
      'Content-Length': file.bytes.length,
      'Cache-Control': path.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'no-cache',
    })
    res.end(req.method === 'HEAD' ? undefined : file.bytes)
  })
  server.once('close', () => api.close())
  return server
}
