import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { home, poolFor, connection, localFile, runtimeFile, useNative } from './config.js'
import { migrate, verifySchema } from './migrate.js'
import { exportRows, importRows, verifyBackup } from './backup.js'

const [action, file] = process.argv.slice(2)
if (action === 'migrate' && useNative && !existsSync(runtimeFile))
  throw Error('Run npm run db:up first to provision you_runtime.')
if (action === 'migrate' && !useNative && !process.env.YOU_RUNTIME_ROLE)
  throw Error('Set YOU_RUNTIME_ROLE to the restricted app login before migrating.')
const pool = poolFor(useNative && action === 'migrate' ? connection(localFile) : connection())
function read(path) {
  if (!path) throw Error('Supply a .you-backup file.')
  return JSON.parse(readFileSync(path, 'utf8'))
}
async function run() {
  if (action !== 'migrate') await verifySchema(pool)
  switch (action) {
    case 'migrate': {
      const applied = await migrate(pool, {
        runtimeRole: useNative ? 'you_runtime' : process.env.YOU_RUNTIME_ROLE || '',
      })
      await verifySchema(pool)
      console.log(applied.length ? 'Applied ' + applied.join(', ') : 'Database already up to date.')
      break
    }
    case 'import':
      await importRows(pool, read(file))
      console.log('Restored and verified all relational tables.')
      break
    case 'verify':
      await verifyBackup(pool, read(file))
      console.log('Verified all relational tables.')
      break
    case 'status': {
      const { rows } = await exportRows(pool)
      console.log('Revision', rows.settings[0].revision)
      console.table(
        Object.fromEntries(Object.entries(rows).map(([name, items]) => [name, items.length])),
      )
      break
    }
    case 'export': {
      const data = await exportRows(pool)
      if (!data.rows.settings[0].revision) throw Error('Tracker is empty.')
      const dir = process.env.YOU_BACKUP_DIR || join(home, 'backups')
      if (!file) mkdirSync(dir, { recursive: true, mode: 0o700 })
      const out = file
        ? resolve(file)
        : join(dir, 'YOU-' + new Date().toISOString().replaceAll(':', '-') + '.you-backup')
      writeFileSync(out, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
      await verifyBackup(pool, read(out))
      console.log('Verified relational backup:', out)
      break
    }
    default:
      throw Error('Use migrate, export, import, verify or status.')
  }
}
try {
  await run()
} catch (error) {
  console.error(error.code || error.message)
  process.exitCode = 1
} finally {
  await pool.end()
}
