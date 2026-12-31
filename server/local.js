import { startNative, stopNative } from './native.js'
import { poolFor } from './config.js'
import { migrate } from './migrate.js'
const action = process.argv[2]
if (action === 'stop') stopNative()
else if (action === 'setup') {
  if (process.env.YOU_DB_CONFIG || process.env.YOU_DATABASE_URL)
    throw Error('Clear database overrides before provisioning the local database.')
  await startNative({ setup: true })
} else if (action === 'ensure') {
  if (!process.env.YOU_DB_CONFIG && !process.env.YOU_DATABASE_URL) await startNative()
} else throw Error('Specify setup, ensure or stop.')

if (action !== 'stop') {
  const pool = poolFor()
  try {
    await migrate(pool)
  } finally {
    await pool.end()
  }
}
