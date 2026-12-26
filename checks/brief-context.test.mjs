import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation'
const rules = JSON.parse(readFileSync(plan + '/integration/methods.json', 'utf8'))
const read = (...args) => execFileSync(process.execPath,
  ['--permission', '--allow-fs-read=.', 'docs/v1.mts', ...args], { encoding: 'utf8', stdio: 'pipe' })

test('a sibling can inspect the component rule without inheriting the owner’s work', () => {
  const usage = rules.find(row => row.ticket === 'V1-22-B')
  for (const text of [read('9140'), read('review', 'V1-22-A')]) {
    assert(text.includes('Component rule (context only)') && text.includes(usage.rule))
    assert(text.includes('BO-22.md#v1-22-b') && text.includes('#9141'))
    assert(text.includes('BO-22.md#v1-22-a') && text.includes('usage.ticket'))
    assert(!text.includes(usage.how) && !text.includes('Suggested check'))
  }
})

test('only the selected unit gets its optional verification procedure', () => {
  const runner = rules.find(row => row.ticket === 'V1-01-C')
  const sibling = read('9061')
  const owner = read('9063')
  assert(sibling.includes(runner.rule) && sibling.includes('BO-01.md#v1-01-c'))
  assert.doesNotMatch(sibling, /Suggested check|aiur-verify/)
  assert.match(owner, /Suggested check .*V1-01-C.*Optional .*TLC/)
  assert.match(owner, /aiur-verify/)
  assert.doesNotMatch(owner, /Component rule \(context only\)/)
})
