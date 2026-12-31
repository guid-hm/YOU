import { startNative, stopNative } from './native.js'
import { connection, localFile, poolFor } from './config.js'
import { migrate, verifySchema } from './migrate.js'
const action = process.argv[2]
if (action === 'stop') stopNative()
else if (action === 'setup') {
  if (process.env.YOU_DB_CONFIG || process.env.YOU_DATABASE_URL)
    throw Error('Clear database overrides before provisioning the local database.')
  await startNative({ setup: true })
  const owner = poolFor(connection(localFile))
  try {
    await migrate(owner, { runtimeRole: 'you_runtime' })
  } finally {
    await owner.end()
  }
} else if (action === 'ensure') {
  if (!process.env.YOU_DB_CONFIG && !process.env.YOU_DATABASE_URL) await startNative()
} else throw Error('Specify setup, ensure or stop.')

if (action !== 'stop') {
  const pool = poolFor()
  try {
    await verifySchema(pool, { restricted: true })
  } finally {
    await pool.end()
  }
}
