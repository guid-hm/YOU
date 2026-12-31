import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog, checkHistory, checksum } from './migration-files.js'
import { deploymentConnections } from '../deploy/render-database.mjs'

test('published SQL is immutable and line endings are portable', () => {
  const files = catalog()
  const applied = files.map(({ name, hash }) => ({ name, checksum: hash }))
  assert.equal(checksum('one\r\ntwo'), checksum('one\ntwo'))
  assert.deepEqual(checkHistory(applied, files), [])
  assert.deepEqual(checkHistory(applied.slice(0, 1), files), files.slice(1))
  assert.throws(() => checkHistory(applied.slice(1), files), /changed/)
  assert.throws(() => checkHistory(applied, files.slice(0, -1)), /newer/)
  const edited = files.map((f) => ({ ...f }))
  edited[0].hash = checksum(edited[0].sql + '\nALTER TABLE you.goals ADD COLUMN bad int;')
  assert.throws(() => checkHistory(applied, edited), /changed/)
})
test('Render requires separate logins on the same internal database', () => {
  const env = {
    RENDER: 'true',
    RENDER_SERVICE_TYPE: 'worker',
    YOU_RENDER_DB_HOST: 'dpg-test',
    YOU_DATABASE_URL: 'postgresql://writer:test@dpg-test/tracker',
    YOU_MIGRATION_URL: 'postgresql://owner:test@dpg-test/tracker',
  }
  assert.equal(deploymentConnections(env).runtimeRole, 'writer')
  for (const url of [
    undefined,
    env.YOU_DATABASE_URL,
    env.YOU_MIGRATION_URL + '/other',
    env.YOU_MIGRATION_URL.replace('dpg-test', 'dpg-other'),
    env.YOU_MIGRATION_URL + '?sslmode=disable',
  ])
    assert.throws(() => deploymentConnections({ ...env, YOU_MIGRATION_URL: url }))
})

test('edited, missing, out-of-sequence and unsealed files fail before PostgreSQL is opened', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'you-migration-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'migrations')
  mkdirSync(dir)
  const ledger = join(root, 'lock')
  const read = (allowNew = false) => catalog(allowNew, pathToFileURL(dir + '/'), ledger)
  const file = join(dir, '001_initial.sql')
  const original = 'CREATE TABLE example(id int);'
  writeFileSync(ledger, checksum(original) + '  001_initial.sql\n')
  assert.throws(() => read(), /Missing/)
  writeFileSync(file, original + '\nALTER TABLE example ADD COLUMN extra int;')
  assert.throws(() => read(true), /Sealed migration changed/)
  writeFileSync(file, original)
  assert.equal(read().length, 1)
  writeFileSync(join(dir, '003_late.sql'), 'SELECT 3;')
  assert.throws(() => read(true), /consecutive/)
  writeFileSync(join(dir, '002_extra.sql'), 'ALTER TABLE example ADD COLUMN extra int;')
  assert.throws(() => read(), /db:seal/)
  assert.equal(read(true).filter((row) => !row.sealed).length, 2)
})
