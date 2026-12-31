import { migrate, verifySchema } from '../server/migrate.js'
import { connectRender, deploymentConnections } from './render-database.mjs'

async function upgrade() {
  if (process.env.YOU_PREFLIGHT === '1') {
    console.log('Preflight only. No migrations applied.')
    return
  }
  if (process.env.YOU_PREFLIGHT !== '0') throw Error('Set YOU_PREFLIGHT explicitly.')
  const { runtime, owner, runtimeRole } = deploymentConnections()
  // Check both logins before starting a transaction.
  const app = await connectRender(runtime)
  try {
    const db = await connectRender(owner)
    try {
      const names = await migrate(db, { runtimeRole })
      console.log(names.length ? 'Applied ' + names.join(', ') : 'No migrations pending.')
    } finally {
      await db.end()
    }
    await verifySchema(app, { restricted: true })
    console.log('Database schema, defaults and runtime permissions verified.')
  } finally {
    await app.end()
  }
}
try {
  await upgrade()
} catch (error) {
  // Never send connection strings, server details or tracker contents to build logs.
  console.error('Pre-deploy database check failed.', error.code || error.name)
  process.exitCode = 1
}
