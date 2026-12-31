import { createServer } from 'node:http'
import { trustedHost } from '../server/api.js'
import { connection, poolFor } from '../server/config.js'
import { productionServer, productionSettings } from '../server/production.js'
import { migrate } from './once.mjs'

const { site, port } = productionSettings(process.env)
const env = process.env
if (
  !['0', '1'].includes(env.YOU_PREFLIGHT) ||
  env.RENDER !== 'true' ||
  env.RENDER_SERVICE_TYPE !== 'worker' ||
  !site ||
  port !== 3000 ||
  !env.YOU_DATABASE_URL ||
  env.YOU_DB_CA ||
  env.YOU_DB_CONFIG
)
  throw Error('Expected the configured Render worker and private site')
const config = connection()
const url = new URL(config.connectionString)
if (
  url.hostname !== env.YOU_RENDER_DB_HOST ||
  !/^dpg-[a-z0-9-]+$/.test(url.hostname) ||
  (url.port && url.port !== '5432') ||
  !url.username ||
  !url.password ||
  url.pathname.length < 2
)
  throw Error('Expected the exact internal Render database hostname and credentials')
const pool = poolFor({ ...config, ssl: { rejectUnauthorized: false } })
const { rows } = await pool.query('SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()')
if (rows[0]?.ssl !== true) throw Error('Database TLS check failed')
const checkOnly = env.YOU_PREFLIGHT === '1'
if (!checkOnly) {
  const result = await pool.query(
    'SELECT revision FROM you_data.revisions ORDER BY revision DESC LIMIT 1',
  )
  if (!result.rowCount) throw Error('Import and verify your tracker first')
}
const server = checkOnly
  ? createServer((req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      if (!trustedHost(req, site)) return res.writeHead(403).end('Access denied')
      if (req.url === '/preflight-transfer') return migrate(req, res, site, pool)
      res
        .writeHead(200, { 'Content-Type': 'text/plain' })
        .end('Private access and database TLS verified')
    })
  : productionServer({ site, open: () => pool })
if (checkOnly) server.on('close', () => pool.end())
server.listen(3000, '127.0.0.1', () => console.log('YOU listening privately'))
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
