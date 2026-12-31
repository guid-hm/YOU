import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { shellFiles } from '../server/assets.js'

// Ship only runtime files. Credentials, database backups and dependencies stay out.
const files = [
  'package.json',
  'package-lock.json',
  'src/model.js',
  'server/api.js',
  'server/assets.js',
  'server/config.js',
  'server/production.js',
  'server/start.js',
  'server/store.js',
  'server/schema.sql',
  'server/transfer.js',
  'deploy/you-tracker.service',
  'deploy/you-backup.service',
  'deploy/you-backup.timer',
  'dist/sw.js',
  ...shellFiles('dist').map((name) => 'dist/' + name),
]
const output = 'release/you-release.tar.gz'
mkdirSync('release', { recursive: true })
execFileSync(process.platform === 'win32' ? 'tar.exe' : 'tar', ['-czf', output, ...files], {
  stdio: 'inherit',
})
console.log('Server release ready:', output)
