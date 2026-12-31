import { startNative, stopNative } from './native.js'
const action = process.argv[2]
if (action === 'stop') stopNative()
else if (action === 'setup') await startNative({ setup: true })
else if (action === 'ensure') {
  if (!process.env.YOU_DB_CONFIG && !process.env.YOU_DATABASE_URL) await startNative()
} else throw Error('Specify setup, ensure or stop.')
