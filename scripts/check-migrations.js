import { appendFileSync, readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { catalog, lockFile, normalize } from '../server/migration-files.js'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const files = catalog(true)
const base = process.env.MIGRATION_BASE
// The first PR already has a published 001, even though main originally has no SQL.
const original = '0344e9bf4f6763a97a1051af84c954395a4bf9ec17b224126cc8b90fcb10fdf4  001_relational.sql'
if (files[0].line !== original) throw Error('Restore the original 001 migration.')
if (process.env.GITHUB_ACTIONS && !base) throw Error('Missing migration comparison commit')
if (base) {
  if (!/^[a-f0-9]{40}$/.test(base) || /^0+$/.test(base)) throw Error('Invalid migration base')
  const prior = git('ls-tree', '-r', '--name-only', base, 'server/migrations', 'server/migrations.lock')
  for (const path of prior.split('\n').filter(Boolean)) {
    const previous = normalize(git('show', base + ':' + path))
    const current = normalize(readFileSync(path, 'utf8'))
    if (path === 'server/migrations.lock') {
      if (!current.startsWith(previous)) throw Error('Migration checksums are append-only')
    } else if (current !== previous) throw Error('Cannot edit a published migration: ' + path)
  }
}

// Catch common accidents. Database grants are the enforcement boundary at runtime.
const ddl =
  /\b(?:CREATE(?:\s+OR\s+REPLACE)?(?:\s+UNIQUE)?|ALTER|DROP)\s+(?:TABLE|VIEW|INDEX|TRIGGER|DOMAIN|TYPE|FUNCTION|SCHEMA|SEQUENCE|EXTENSION|PROCEDURE|POLICY)\b|\bTRUNCATE\s+/i
const sources = git('ls-files', '--cached', '--others', '--exclude-standard', '-z').split('\0')
for (const path of sources) {
  if (!path || !existsSync(path) || path.startsWith('server/migrations/')) continue
  if (path.endsWith('.sql')) throw Error('SQL belongs in server/migrations: ' + path)
  if (!/\.(?:[cm]?[jt]sx?|sh|ps1)$/i.test(path) || path.endsWith('.test.js')) continue
  if (
    [
      'server/rehearse.js',
      'server/migrate.js',
      'scripts/check-migrations.js',
      'server/upgrade-fixture.js',
    ].includes(path)
  )
    continue
  if (ddl.test(readFileSync(path, 'utf8'))) throw Error('Schema SQL outside a migration: ' + path)
}
for (const file of files) {
  const sql = file.sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ')
  if (!sql.trim()) throw Error('Blank migration: ' + file.name)
  if (
    /\b(?:DROP|TRUNCATE|COMMIT|ROLLBACK|DELETE\s+FROM|START\s+TRANSACTION|ALTER\s+SYSTEM|RENAME\s+(?:COLUMN|TO))\b/i.test(
      sql,
    )
  )
    throw Error('Potentially destructive migration needs separate review: ' + file.name)
  if (/\b(?:jsonb?|schema_migrations)\b/i.test(sql))
    throw Error('Unsupported tracker storage or migration history edit: ' + file.name)
}
const additions = files.filter((file) => !file.sealed)
if (additions.length) {
  if (process.argv[2] !== '--seal') throw Error('Run npm run db:seal after reviewing new migrations.')
  appendFileSync(lockFile, additions.map((file) => file.line + '\n').join(''))
}
console.log(
  'Verified ' + files.length + ' consecutive migrations' + (base ? ' against ' + base.slice(0, 8) : ''),
)
