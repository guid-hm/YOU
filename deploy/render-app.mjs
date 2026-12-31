import { createServer } from 'node:http'
import { verifySchema } from '../server/migrate.js'
import { trustedHost } from '../server/api.js'
import { connectRender, renderConnection } from './render-database.mjs'
import { productionServer, productionSettings } from '../server/production.js'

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
const pool = await connectRender(renderConnection(env.YOU_DATABASE_URL))
const checkOnly = env.YOU_PREFLIGHT === '1'
if (!checkOnly) await verifySchema(pool, { restricted: true })
const server = checkOnly
  ? createServer((req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      if (!trustedHost(req, site)) return res.writeHead(403).end('Access denied')
      res
        .writeHead(200, { 'Content-Type': 'text/plain' })
        .end('Private access and database TLS verified')
    })
  : productionServer({ site, open: () => pool })
if (checkOnly) await pool.end()
server.listen(3000, '127.0.0.1', () => console.log('YOU listening privately'))
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
