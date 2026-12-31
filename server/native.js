import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { parseEnv } from 'node:util'
import { execFileSync, spawnSync } from 'node:child_process'
import pg from 'pg'
import { home, localFile as nativeFile, runtimeFile } from './config.js'

const root = process.env.LOCALAPPDATA || home
const bin = process.env.YOU_PG_BIN || join(root, 'Programs', 'YOU-PostgreSQL', '18', 'bin')
const data = join(root, 'YOU-Tracker', 'pgdata-18')
const ctl = join(bin, 'pg_ctl.exe')
const log = join(home, 'postgres-18.log')
const port = 5432
const host = '127.0.0.1'

function settings() {
  const local = parseEnv(readFileSync(nativeFile, 'utf8'))
  const uri = new URL(local.YOU_DATABASE_URL)
  if (
    uri.host !== host + ':' + port ||
    uri.username !== 'you_app' ||
    uri.pathname !== '/you_tracker' ||
    ![uri.password, local.YOU_ADMIN_PASSWORD].every((s) => /^[a-f0-9]{64}$/.test(s))
  )
    throw Error('Unexpected native credentials. Check native.env.')
  return { uri, admin: local.YOU_ADMIN_PASSWORD }
}

// Provision only the login here, like the owner above. Migration 003 grants table access.
async function provisionRuntime(admin) {
  const exists = (await admin.query("SELECT 1 FROM pg_roles WHERE rolname='you_runtime'")).rowCount
  if (!existsSync(runtimeFile)) {
    if (exists)
      throw Error(
        'Missing native-runtime.env for existing you_runtime login. Recover it before continuing.',
      )
    const password = randomBytes(32).toString('hex')
    writeFileSync(
      runtimeFile,
      'YOU_DATABASE_URL=postgresql://you_runtime:' +
        password +
        '@' +
        host +
        ':' +
        port +
        '/you_tracker\n',
      { flag: 'wx', mode: 0o600 },
    )
  }
  const uri = new URL(parseEnv(readFileSync(runtimeFile, 'utf8')).YOU_DATABASE_URL)
  if (
    uri.host !== host + ':' + port ||
    uri.pathname !== '/you_tracker' ||
    uri.username !== 'you_runtime' ||
    !/^[a-f0-9]{64}$/.test(uri.password) ||
    uri.search ||
    uri.hash
  )
    throw Error('Unexpected native runtime settings.')
  if (!exists) await admin.query("CREATE ROLE you_runtime LOGIN PASSWORD '" + uri.password + "'")
}

export function nativeTestUrl(name) {
  if (!/^you_rehearsal_[0-9a-f]{32}$/.test(name)) throw Error('Unrecognized rehearsal database')
  const { uri } = settings()
  uri.pathname = '/' + name
  return uri.href
}

function isRunning() {
  const result = spawnSync(ctl, ['status', '-D', data], { windowsHide: true, stdio: 'ignore' })
  if (result.error) throw result.error
  if (![0, 3].includes(result.status)) throw Error('Could not determine native PostgreSQL status.')
  return result.status === 0
}

export function stopNative() {
  if (!existsSync(join(data, 'PG_VERSION')) || !isRunning()) return
  execFileSync(ctl, ['stop', '-D', data, '-m', 'fast', '-w'], { stdio: 'inherit', windowsHide: true })
}

async function connect(options) {
  const db = new pg.Client({ host, port, ssl: false, connectionTimeoutMillis: 6000, ...options })
  await db.connect()
  return db
}

export async function localAdmin() {
  const admin = await connect({ user: 'postgres', password: settings().admin, database: 'postgres' })
  const { rows } = await admin.query('SHOW data_directory')
  if (
    rows[0].data_directory.replaceAll('\\', '/').toLowerCase() !==
    data.replaceAll('\\', '/').toLowerCase()
  ) {
    await admin.end()
    throw Error('Unexpected PostgreSQL data directory.')
  }
  return admin
}

export async function startNative({ setup = false } = {}) {
  if (!existsSync(ctl))
    throw Error('Install native PostgreSQL 18 or set YOU_PG_BIN to its bin directory.')
  const cluster = existsSync(join(data, 'PG_VERSION'))
  if (!cluster && setup) {
    mkdirSync(home, { recursive: true, mode: 0o700 })
    mkdirSync(data, { recursive: true, mode: 0o700 })
    if (!existsSync(nativeFile)) {
      const secret = () => randomBytes(32).toString('hex')
      const url = 'postgresql://you_app:' + secret() + '@' + host + ':' + port + '/you_tracker'
      writeFileSync(nativeFile, 'YOU_ADMIN_PASSWORD=' + secret() + '\nYOU_DATABASE_URL=' + url + '\n', {
        mode: 0o600,
        flag: 'wx',
      })
    }
    const pwfile = join(home, 'init-' + randomBytes(12).toString('hex') + '.tmp')
    writeFileSync(pwfile, settings().admin + '\n', { flag: 'wx', mode: 0o600 })
    try {
      execFileSync(
        join(bin, 'initdb.exe'),
        [
          '-D',
          data,
          '-U',
          'postgres',
          '-A',
          'scram-sha-256',
          '--pwfile=' + pwfile,
          '--encoding=UTF8',
          '--locale=C',
        ],
        { windowsHide: true, stdio: 'inherit' },
      )
    } finally {
      unlinkSync(pwfile)
    }
    appendFileSync(
      join(data, 'postgresql.conf'),
      "\nlisten_addresses = '127.0.0.1'\nport = 5432\npassword_encryption = 'scram-sha-256'\n",
    )
  } else if (!cluster || !existsSync(nativeFile)) {
    throw Error(
      'Missing native PostgreSQL data or credentials. Check your backups before running npm run db:up.',
    )
  }
  if (!isRunning())
    execFileSync(ctl, ['start', '-D', data, '-l', log, '-w'], { windowsHide: true, stdio: 'inherit' })
  if (setup) {
    const { uri } = settings()
    const admin = await localAdmin()
    try {
      if (!(await admin.query("SELECT 1 FROM pg_roles WHERE rolname='you_app'")).rowCount)
        await admin.query("CREATE ROLE you_app LOGIN PASSWORD '" + uri.password + "'")
      if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname='you_tracker'")).rowCount)
        await admin.query('CREATE DATABASE you_tracker OWNER you_app')
      await provisionRuntime(admin)
    } finally {
      await admin.end()
    }
  }
  if (!existsSync(runtimeFile))
    throw Error('Run npm run db:up to configure the restricted local app login.')
  const runtime = new URL(parseEnv(readFileSync(runtimeFile, 'utf8')).YOU_DATABASE_URL)
  const app = await connect({ user: 'you_runtime', password: runtime.password, database: 'you_tracker' })
  try {
    await app.query('SELECT 1')
    console.log('Native PostgreSQL is ready at 127.0.0.1:5432.')
  } finally {
    await app.end()
  }
}
