import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { parseEnv } from 'node:util'
import pg from 'pg'

export const home = join(homedir(), '.you-tracker')
export const localFile = join(home, 'native.env')

export const runtimeFile = join(home, 'native-runtime.env')
export const useNative = !process.env.YOU_DB_CONFIG && !process.env.YOU_DATABASE_URL

export function connection(file = process.env.YOU_DB_CONFIG || runtimeFile, override) {
  const config =
    !override && !process.env.YOU_DATABASE_URL && file && existsSync(file)
      ? parseEnv(readFileSync(file, 'utf8'))
      : {}
  const uri = override || process.env.YOU_DATABASE_URL || config.YOU_DATABASE_URL
  if (!uri) throw Error('Database settings missing. Run npm run db:up.')
  let url
  try {
    url = new URL(uri)
  } catch {
    throw Error('Invalid PostgreSQL connection URL.')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash)
    throw Error('Use a Postgres URL without query parameters. Percent-encode the password.')
  const ca = process.env.YOU_DB_CA || config.YOU_DB_CA
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return {
    connectionString: uri,
    ssl:
      local && !ca ? false : { rejectUnauthorized: true, ...(ca && { ca: readFileSync(ca, 'utf8') }) },
    connectionTimeoutMillis: 6000,
    statement_timeout: 15000,
    max: 3,
  }
}

export function poolFor(options = connection()) {
  const pool = new pg.Pool(options)
  pool.on('error', () => console.error('PostgreSQL connection interrupted.'))
  return pool
}
