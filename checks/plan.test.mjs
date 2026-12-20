import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'

const research = 'docs/research/2026-12-15-aiur-v1-component-review'
const plan = research + '/implementation'
const integration = plan + '/integration'
const run = (...args) => execFileSync(process.execPath, ['--permission', '--allow-fs-read=.', ...args],
  { encoding: 'utf8', timeout: 45_000 })

for (const [script, ...args] of [
  ['docs/v1.mts', '--check'],
  ['docs/research/2026-12-17-reuse-options/report.mts', '--test'],
  [plan + '/tools/pack.mts'],
  [plan + '/tools/receipt.mts'],
  [plan + '/tools/scope.mts', '--test'],
  [plan + '/tools/proof.mts', '--test'],
  [integration + '/check.mts', '--plan'],
  ...['uses.mts', 'surfaces.mts', 'meter.mts', 'batch-check.mts', 'methods.mts', 'wait-orders.mjs']
    .map(file => [integration + '/' + file])
]) {
  test([script, ...args].join(' '), () => run(script, ...args))
}

test('the pilot opens by issue or plan ID and uses the V1 package root', () => {
  const brief = run('docs/v1.mts', '9061')
  assert.equal(brief, run('docs/v1.mts', 'V1-01-A'))
  assert.match(brief, /Only components\/group-runner\/src\/attempt\.ts /)
  assert.match(brief, /BO-01\.md#v1-01-a/)
  assert.match(brief, /Try a native tool first/)
})

test('the ticket specification keeps pauses and blockers separate across machines', () => {
  const spec = readFileSync(plan + '/components/BO-09.md', 'utf8')
  const operation = spec.split('## Interfaces\n')[1].split('```')[1]
  for (const field of ['scope:', 'atMs:', 'phase:', 'pauses:', 'blockers:', 'coverage:', 'eligible:']) {
    assert.ok(operation.includes(field), 'Missing decision evidence ' + field)
  }
  const rules = JSON.parse(readFileSync(research + '/library/src/catalog.json')).authority
  assert.doesNotMatch(rules.find(entry => entry.key === 'ticket').rule, /one reason|single reason/i)
})

test('local document links work without a legacy checkout', () => {
  const files = readdirSync('docs', { recursive: true }).filter(f => f.endsWith('.md')).map(f => join('docs', f))
  for (const file of ['README.md', 'AGENTS.md', 'V1.md', ...files]) {
    const text = readFileSync(file, 'utf8')
    for (const [,path] of text.matchAll(/(?:\]\(|^\[[^\]\n]+\]:\s+)([^\s)#]+)/gm)) {
      if (/^<?https?:\/\//.test(path)) continue
      const target = join(dirname(file), decodeURIComponent(path))
      assert(!target.startsWith('..') && existsSync(target), file + ' links to ' + path)
    }
  }
})
