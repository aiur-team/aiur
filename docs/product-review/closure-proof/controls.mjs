// Deliberately wrong versions of one installed pure operation, held only in memory.
// A positive control and an exact differing output are required. Errors never count as detection.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as real from '@aiur/group-tickets/acceptance'
import { code, materialize, historical, ticket } from './scenarios.mjs'

const original = readFileSync(new URL(import.meta.resolve('@aiur/group-tickets/acceptance')), 'utf8')
const table = new Map()
for (const line of readFileSync(0, 'utf8').trimEnd().split('\n')) {
  const row = line.split(',')
  if (row[0] === 'C') table.set(row[1], row[2] + '/' + row[3])
  else table.set(row.slice(1,-1).join(','), row.at(-1))
}
const changes = [
  ['empty', 'steps.length && steps.every', 'steps.every', '', 'y/'],
  ['any-promise', 'steps.every(({ met }) => met === true)', 'steps.some(({ met }) => met === true)', 'LM', 'y/y?'],
  ['mixed', 'steps.some(({ met }) => met === false)', 'steps.every(({ met }) => met === false)', 'LN', '?/yn'],
  ['revision', "say('at', present.at)", "say('at', 1)", 'YR', 'y/yy'],
  ['build', "say('build', (serving ?? use).build)", "say('build', 'one')", 'YB', 'y/yy'],
  ['changes', "say('changes', new Set(serving.changes))", "say('changes', new Set())", 'YC', 'y/yy'],
  ['one-switch', 'exposure.enabled);', 'true);', 'YD', 'n/yn'],
  ['two-audiences', '`switch ${exposure.cohort}`', "'switch'", 'YI', '?/??'],
  ['partial-read', "verdict.reason === 'no evidence'", 'false', 'YU', '?/y?'],
  ['older-observation', 'observedMs < agreedMs', 'observedMs < 0', 'Z', 'y/y'],
  ['two-replies', 'row.observedMs === first.observedMs && same(', 'same(', 'J', 'y/y'],
  ['repeat', '!rest.every(row => row.observedMs', 'rest.length || !rest.every(row => row.observedMs', 'Q', '?/?'],
  ['later-failure', "verdict.reason === 'check failed' && observedMs > earned.observedMs",
    'false', 'F,1,10,1,20', 'unknown'],
  ['same-observation', 'observedMs > earned.observedMs', 'observedMs >= earned.observedMs', 'F,1,10,1,10', 'regressed'],
  ['older-revision', 'verdict.at < earned.at', 'false', 'Y,2,10,1,20', 'holds'],
  ['unchanged-switch', 'verdict.at > earned.at', 'verdict.at >= earned.at', 'D,1,10,1,20', 'regressed']
]
function read(mod, key) {
  if (key.includes(',')) {
    const [label, ...times] = key.split(',')
    return historical(mod, label, ...times.map(Number)).result.state
  }
  const { set, evidence } = materialize(key)
  const value = mod.acceptance(ticket, set, evidence)
  return code(value.accepted) + '/' + value.steps.map(step => code(step.met)).join('')
}
const results = []
for (const [name, from, to, key, altered] of changes) {
  assert.equal(original.split(from).length, 2, name + ' changed source')
  const copy = original.replace(from, () => to)
  const candidate = await import('data:text/javascript;base64,' + Buffer.from(copy).toString('base64'))
  const expected = table.get(key)
  assert.equal(read(real, key), expected, name)
  assert.notEqual(altered, expected, name)
  const observed = read(candidate, key)
  assert.equal(observed, altered, name)
  results.push({ name, key, expected, observed })
}
console.log(JSON.stringify(results, null, 2))
