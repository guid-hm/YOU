import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { shellFiles } from '../server/assets.js'

const files = shellFiles('dist')
const template = readFileSync('scripts/worker.js', 'utf8')
const hash = createHash('sha256').update(template)
for (const name of files) hash.update(name).update(readFileSync('dist/' + name))
writeFileSync(
  'dist/sw.js',
  template
    .replace('__BUILD_ID__', hash.digest('hex').slice(0, 16))
    .replace('/*__SHELL__*/', JSON.stringify(files.map((name) => '/' + name))),
)
