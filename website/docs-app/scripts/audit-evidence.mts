// Run from the repository root with the reviewed revision available in local Git.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { readInputs, research, revision } from './audit.ts'

const { findings } = readInputs('.')
const references = findings.flatMap(f => f.evidence)
const files = new Set(references.map(e => e.split('#')[0]))
const lineCounts = Object.fromEntries([...files].sort().map(path => {
  const data = execFileSync('git', ['show', revision + ':' + path], { encoding: 'utf8', maxBuffer: 8 * 1024 ** 2 })
  return [path, data.split(/\r?\n/).length - Number(data.endsWith('\n'))]
}))
const file = research + '/audit/source-lines.json'
const manifest = JSON.stringify({ revision, lineCounts }, null, 2) + '\n'
if (process.argv.includes('--write')) writeFileSync(file, manifest)
else if (readFileSync(file, 'utf8') !== manifest) throw new Error('Source counts differ. Check the review revision.')
console.log('Checked ' + files.size + ' source files for ' + references.length + ' citations at ' + revision)
