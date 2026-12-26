import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { files } from '../docs/formal/catalog.mts'

/** Require an explicit selection. An empty diff must never start a full run. */
export function select(args) {
  if (args.length === 1 && args[0] === '--all') return [...files.keys()]
  assert.ok(args.length && args.every(id => files.has(id)), 'Use --all or known model IDs')
  assert.equal(new Set(args).size, args.length, 'Duplicate model ID')
  return args
}

async function verify(ids) {
  const root = join(import.meta.dirname, '..')
  const worker = join(root, 'checks/run-formal.mjs')
  const allowed = [worker, join(root, 'components/verify/tools'), join(root, 'docs')]
  // Keep each process isolated. In a large checkout one serial check competes with the entire CI budget.
  const groups = Array.from({ length: Math.min(3, availableParallelism(), ids.length) }, () => [])
  let index = 0
  for (const id of ids) groups[index++ % groups.length].push(id)
  const results = await Promise.all(groups.map(async ids => {
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--permission', ...allowed.map(path => '--allow-fs-read=' + path), worker, ...ids,
    ], { cwd: root, env: {}, timeout: 180_000, encoding: 'utf8' })
    const rows = JSON.parse(stdout)
    assert.deepEqual(rows.map(row => row.file), ids.map(id => join(root, 'docs/formal', files.get(id))))
    return rows
  }))
  const all = results.flat()
  assert.deepEqual(all.map(row => row.file).sort(), ids.map(id => join(root, 'docs/formal', files.get(id))).sort())
  for (const row of all) {
    assert.match(row.sha256, /^[a-f0-9]{64}$/)
    assert.ok(Number.isSafeInteger(row.passed) && row.passed > 0, row.file)
    assert.equal(row.failed, 0, row.file)
    console.log('model', row.file.slice(root.length + 1), row.sha256, row.passed, 'passed')
  }
  console.log(all.length + ' reference models · ' + all.reduce((n, row) => n + row.passed, 0) + ' named checks')
}

if (import.meta.main === undefined) throw Error('Use Node 24.2 or newer')
if (import.meta.main) await verify(select(process.argv.slice(2)))
