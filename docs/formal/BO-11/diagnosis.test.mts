import assert from 'node:assert/strict'
import test from 'node:test'
import { diagnose } from './diagnosis.mts'

test('BO-11 bounded: a red group blames only members that fail alone', () => {
  const causes = ['a', 'b', 'c', 'd', 'ab', 'ac', 'ad', 'bc', 'bd', 'cd'], tally = { runs: 0, alone: 0, unresolved: 0 }
  let blamed = 0
  for (const [i, one] of causes.entries()) for (const other of causes.slice(i)) for (let budget = 0; budget <= 6; budget++) for (const lost of ['', 'ab', 'cd', 'a', 'c']) {
    const red = (part: string) => [one, other].some(cause => [...cause].every(pr => part.includes(pr)))
    const probe = (part: string) => part === lost ? 'lost' : red(part) ? 'red' : 'green'
    const { alone, unresolved, used } = diagnose('abcd', probe, budget)
    assert.ok(alone.every(red) && used <= budget && alone.length + unresolved.length > 0)
    // With enough probes and every reply, the answer is exact.
    if (budget === 6 && !lost) {
      assert.equal(alone.sort().join(''), [...'abcd'].filter(red).join(''))
      if (one === other && one.length === 2) assert.deepEqual(unresolved, [one === 'ab' || one === 'cd' ? one : 'abcd'])
    }
    tally.runs++; tally.alone += alone.length; tally.unresolved += unresolved.length
    blamed += diagnose('abcd', probe, budget, true).alone.filter(pr => !red(pr)).length
  }
  assert.deepEqual(tally, { runs: 1_925, alone: 390, unresolved: 2_012 })
  // Weaker: blame every member of two green halves.
  assert.ok(blamed > 0)
})
