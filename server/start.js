import { productionServer, productionSettings } from './production.js'
import { poolFor } from './config.js'
import { verifySchema } from './migrate.js'

const settings = productionSettings(process.env)
if (process.argv.includes('--tailscale') && !settings.site) {
  throw Error('This service requires YOU_ORIGIN and YOU_TAILSCALE_LOGIN.')
}
if (
  process.platform === 'win32' &&
  !settings.site &&
  !process.env.YOU_DB_CONFIG &&
  !process.env.YOU_DATABASE_URL
) {
  const { startNative } = await import('./native.js')
  await startNative()
}
const init = poolFor()
try {
  await verifySchema(init, { restricted: true })
} finally {
  await init.end()
}
const server = productionServer(settings)
server.listen(settings.port, '127.0.0.1', () => {
  console.log(
    'YOU listening on 127.0.0.1:' +
      settings.port +
      (settings.site ? ' via ' + settings.site.origin : ' (local only)'),
  )
})
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
