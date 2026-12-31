import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { runInNewContext } from 'node:vm'
import { productionServer, productionSettings } from '../server/production.js'

const env = { YOU_ORIGIN: 'https://myserver.example.ts.net', YOU_TAILSCALE_LOGIN: 'person@example.com' }
const { site } = productionSettings(env)
const proxy = {
  host: site.host,
  'x-forwarded-host': site.host,
  'x-forwarded-proto': 'https',
  'tailscale-user-login': site.login,
}
const apiHeaders = { ...proxy, 'x-you-tracker': '1', 'sec-fetch-site': 'same-origin' }
async function serve(t, site, pool = { query: async () => ({ rows: [{ revision: 17 }] }), end() {} }) {
  const open = () => pool
  const server = productionServer({ site, open })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return (path, headers = {}, method = 'GET', body) =>
    new Promise((resolve, reject) => {
      const req = request(
        { host: '127.0.0.1', port: server.address().port, method, path, headers },
        (res) => {
          const chunks = []
          res.on('data', (chunk) => chunks.push(chunk))
          res.on('end', () =>
            resolve({ code: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }),
          )
        },
      )
      req.on('error', reject)
      req.end(body)
    })
}
test('server requires a complete private origin and login pair', () => {
  assert.equal(productionSettings({}).site, null)
  for (const settings of [
    { YOU_TAILSCALE_LOGIN: site.login },
    { YOU_ORIGIN: site.origin },
    { ...env, YOU_ORIGIN: 'https://example.com' },
    { ...env, YOU_ORIGIN: site.origin + '/path' },
    { ...env, YOU_PORT: '65536' },
  ])
    assert.throws(() => productionSettings(settings))
})
test('production restricts static and API requests to the configured Serve identity and origin', async (t) => {
  const get = await serve(t, site)
  assert.equal((await get('/', proxy)).code, 200)
  assert.equal((await get('/')).code, 403)
  const ok = await get('/api/tracker/revision', apiHeaders)
  assert.equal(ok.code, 200)
  assert.equal(JSON.parse(ok.body).revision, 17)
  assert.equal(ok.headers['cache-control'], 'no-store')
  for (const changes of [
    { 'tailscale-user-login': 'another@example.com' },
    { 'tailscale-user-login': '' },
    { 'x-forwarded-proto': 'http' },
    { 'x-forwarded-host': 'example.com' },
    { host: 'localhost:3000' },
  ]) {
    assert.equal((await get('/', { ...proxy, ...changes })).code, 403)
    assert.equal((await get('/api/tracker', { ...apiHeaders, ...changes })).code, 403)
  }
  assert.equal((await get('/api/tracker', proxy)).code, 403)
  assert.equal(
    (await get('/api/tracker', { ...apiHeaders, origin: 'https://example.org' }, 'POST')).code,
    403,
  )
  assert.equal((await get('/api/tracker', apiHeaders, 'POST')).code, 403)
  assert.equal((await get('/api/tracker', { ...apiHeaders, origin: site.origin }, 'POST')).code, 405)
})
test('private HTTPS writes reach the tracker and stale device saves are rejected', async (t) => {
  const tracker = {
    name: '',
    weekday: 0,
    goals: [],
    letters: [],
    checks: {},
    entries: {},
    lines: {},
    reviews: {},
  }
  let row = { revision: 1, tracker, theme: 'dark' }
  const pool = {
    connect: async () => pool,
    release() {},
    end() {},
    async query(sql, values) {
      if (sql.startsWith('INSERT INTO you_data.revisions')) {
        if (values[0] !== row.revision) return { rows: [] }
        row = { revision: row.revision + 1, theme: values[1], tracker: JSON.parse(values[2]) }
      }
      return { rows: [row] }
    },
  }
  const call = await serve(t, site, pool)
  const headers = { ...apiHeaders, origin: site.origin, 'content-type': 'application/json' }
  const body = JSON.stringify({ ...row, theme: 'light' })
  assert.equal((await call('/api/tracker/legacy', headers, 'POST', body)).code, 403)
  assert.equal((await call('/api/tracker', headers, 'POST', body)).code, 200)
  assert.equal((await call('/api/tracker', headers, 'POST', body)).code, 409)
  const saved = await call('/api/tracker', apiHeaders)
  assert.equal(saved.headers['cache-control'], 'no-store')
  assert.deepEqual(JSON.parse(saved.body), { revision: 2, tracker, theme: 'light' })
})
test('local mode serves only built files and a complete standalone manifest', async (t) => {
  const get = await serve(t, null)
  assert.equal((await get('/api/tracker', { 'x-you-tracker': '1' })).code, 200)
  assert.equal((await get('/', proxy)).code, 403)
  for (const path of [
    '/server/start.js',
    '/.env',
    '/package.json',
    '/src/main.jsx',
    '/assets/../server/config.js',
    '/missing.js',
    '/api/unknown',
  ])
    assert.equal((await get(path)).code, 404)
  const root = await get('/')
  assert.match(String(root.body), /rel="manifest"/)
  assert.match(root.headers['content-security-policy'], /frame-ancestors 'none'/)
  const manifest = await get('/manifest.webmanifest')
  assert.equal(manifest.headers['content-type'], 'application/manifest+json')
  const data = JSON.parse(manifest.body)
  assert.equal(data.display, 'standalone')
  assert.equal(data.start_url, '/#/today')
  assert.ok(data.icons.some((i) => i.purpose === 'maskable'))
  for (const { src, sizes } of [...data.icons, { src: '/apple-touch-icon.png', sizes: '180x180' }]) {
    const icon = await get(src)
    assert.equal(icon.headers['content-type'], 'image/png')
    assert.equal(icon.body.readUInt32BE(16) + 'x' + icon.body.readUInt32BE(20), sizes)
  }
})
test('generated service worker caches only the interface and can reopen it offline', async (t) => {
  const get = await serve(t, null)
  const worker = await get('/sw.js')
  assert.equal(worker.headers['cache-control'], 'no-cache')
  const handlers = {},
    origin = 'https://host.example.ts.net',
    files = new Map()
  const cache = {
    async addAll(requests) {
      for (const request of requests) {
        assert.doesNotMatch(request.url, /^\/api/)
        const res = await get(request.url)
        assert.equal(res.code, 200, request.url)
        files.set(request.url, res.body)
      }
    },
    match: (key) => files.get(key),
  }
  const caches = {
    open: async () => cache,
    keys: async () => ['other-cache', 'you-interface-old'],
    delete: async (key) => assert.equal(key, 'you-interface-old'),
  }
  const self = {
    location: { origin },
    addEventListener: (name, handler) => (handlers[name] = handler),
    clients: { claim() {} },
  }
  runInNewContext(String(worker.body), {
    self,
    caches,
    URL,
    Request: class {
      constructor(url) {
        this.url = url
      }
    },
  })
  for (const name of ['install', 'activate']) {
    let done
    handlers[name]({ waitUntil: (p) => (done = p) })
    await done
  }
  let response
  const load = (path, method = 'GET') =>
    handlers.fetch({
      request: { url: new URL(path, origin).href, method },
      respondWith: (p) => (response = p),
    })
  load('/api/tracker')
  load('/api/tracker/revision')
  load('/api/tracker', 'POST')
  load('https://elsewhere.test/')
  assert.equal(response, undefined)
  load('/')
  const html = String(await response)
  assert.match(html, /id="root"/)
  for (const [, url] of html.matchAll(/(?:href|src)="(\/[^"]+)"/g)) assert.ok(files.has(url), url)
})
