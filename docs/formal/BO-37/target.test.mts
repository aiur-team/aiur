import assert from 'node:assert/strict'
import test from 'node:test'
import { registry, target, targets, type WeakerTarget } from './target.mts'

test('BO-37 bounded: every request against every small registry', () => {
  assert.deepEqual(targets(), { count: 7_680, results: { 'denied': 1_920, 'ambiguous': 2_612, 'unknown-project': 2_854, 'found': 294 }, found: [] })
  assert.deepEqual(target(registry.slice(0, 1), { host: 'h', change: false }, ['P']), registry[0])
  assert.equal(target(registry.slice(0, 1), { host: 'h', change: true, folder: 'X' }, ['P']), 'ambiguous')
})

test('BO-37 negative control: each weaker target rule breaks the promise it should keep', () => {
  const names: Record<WeakerTarget, string> = { 'the folder names the target': 'changed without a named instance', 'one match is enough for a change': 'changed without a named instance',
    'ignore the project name': 'another target',
    'ignore the host': 'another target', 'list hidden projects': 'hidden project shown', 'the first match wins': 'guessed' }
  for (const [weaker, fault] of Object.entries(names)) assert.ok(targets(weaker as WeakerTarget).found.includes(fault), weaker)
})
