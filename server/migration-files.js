import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'

export const lockFile = new URL('./migrations.lock', import.meta.url)
const dir = new URL('./migrations/', import.meta.url)
export const normalize = (text) => text.replaceAll('\r\n', '\n')
export const checksum = (sql) => createHash('sha256').update(normalize(sql)).digest('hex')

export function catalog(allowNew = false, directory = dir, ledger = lockFile) {
  const files = readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )
  const locked = normalize(readFileSync(ledger, 'utf8')).trimEnd().split('\n')
  if (!files.length || locked.length > files.length) throw Error('Missing migration file')
  return files.map((file, i) => {
    const name = file.name
    if (
      !file.isFile() ||
      !/^\d{3}_[a-z][a-z0-9_]*\.sql$/.test(name) ||
      Number(name.slice(0, 3)) !== i + 1
    )
      throw Error('Expected the next consecutive NNN_description.sql file. Found ' + name)
    const sql = normalize(readFileSync(new URL(name, directory), 'utf8'))
    const hash = checksum(sql)
    const line = hash + '  ' + name
    if (!sql.trim()) throw Error('Empty migration: ' + name)
    if (i < locked.length && locked[i] !== line)
      throw Error('Sealed migration changed: ' + name + '. Restore it and append a new SQL file.')
    if (i >= locked.length && !allowNew) throw Error('Run npm run db:seal to record ' + name)
    return { name, sql, hash, line, sealed: i < locked.length }
  })
}

export function checkHistory(rows, files) {
  if (rows.length > files.length) throw Error('Database is newer than this release')
  for (const [i, row] of rows.entries()) {
    if (row.name !== files[i].name || row.checksum !== files[i].hash)
      throw Error('Applied migration changed: ' + row.name)
  }
  return files.slice(rows.length)
}
