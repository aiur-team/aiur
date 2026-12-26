import assert from 'node:assert/strict'
import test from 'node:test'
import { blame, blames, type Seen, type WeakerBlame } from './blame.mts'

const green: Seen = { on: 'this input', base: 'used', failure: 'same', result: 'passed' }, target: Seen = { ...green, on: 'target', result: 'failed' }

test('BO-34 allowed: a green run of the same input proves a flake, and the same failure on the used base proves a target fault', () => {
  assert.deepEqual([blame([green]), blame([target])], ['flake', 'target fault'])
  // The same test failed and passed on the used base, in both orders.
  const passed: Seen = { ...target, result: 'passed' }
  assert.deepEqual([blame([target, passed]), blame([passed, target])], ['flake', 'flake'])
  assert.equal(blame([target, { ...passed, base: 'old' }]), 'target fault')
})

test('BO-34 refused: one failure, another input, another test or a base that moved blames nobody', () => {
  for (const seen of [[], [{ ...green, on: 'another head' }], [{ ...green, failure: 'other' }], [{ ...green, base: null }], [{ ...green, result: 'failed' }],
    [{ ...target, base: 'old' }], [{ ...target, failure: 'other' }], [{ ...target, failure: null }], [{ ...target, result: 'passed' }]] as Seen[][])
    assert.equal(blame(seen), 'unknown', JSON.stringify(seen))
})

test('BO-34 bounded: every pair of observations that a real fault can give', () => {
  assert.deepEqual(blames(), { results: { flake: 110, 'target fault': 208, unknown: 8_167 }, found: [] })
})

test('BO-34 negative control: each weaker proof blames the wrong cause', () => {
  const expected: Record<WeakerBlame, string> = {
    'another head is the same input': 'new fault excused', 'an old base is enough': 'new fault excused', 'any other test is enough': 'new fault excused',
    'an unknown base is the used one': 'new fault excused', 'an unknown test is the same': 'new fault excused', 'one failure is a flake': 'new fault excused',
    'one failed run on the target is enough': 'flake called a target fault',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(blames(weaker as WeakerBlame).found.includes(fault), weaker)
})
