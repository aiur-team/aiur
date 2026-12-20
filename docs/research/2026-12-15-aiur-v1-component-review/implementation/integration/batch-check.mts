// Paper model for BISECT.md. Letters stand for distinct, ordered heads on one
// healthy base. The original verdict is given and excluded from the cost.
import assert from 'node:assert/strict'

type Fails = (heads: string) => boolean

function replay(batch: string, fails: Fails, cap: number, initial: 'failed' | 'passed' = 'failed') {
  const calls: string[] = []
  const reproduced = new Set<string>()
  const interactions: string[] = []
  const unstable: string[] = []
  const queue = initial === 'failed' ? [batch] : []
  const results = new Map<string, boolean>()
  for (let i = 0; i < queue.length; i++) {
    const group = queue[i]
    // The root needs only confirmation. A passing child needs no retry.
    if (group !== batch) {
      if (calls.length === cap) break
      calls.push(group)
      results.set(group, fails(group))
      if (!results.get(group)) continue
    }
    if (calls.length === cap) break
    calls.push(group)
    if (!fails(group)) {
      unstable.push(group)
    } else if (group.length === 1) {
      reproduced.add(group)
    } else {
      const mid = Math.floor(group.length / 2)
      queue.push(group.slice(0, mid), group.slice(mid))
    }
  }
  // Only two observed passes count. A missing probe cannot establish a pass.
  for (let i = 1; i < queue.length; i += 2) {
    const left = queue[i], right = queue[i + 1]
    if (results.get(left) === false && results.get(right) === false) interactions.push(left + right)
  }
  const singletons = [...batch].filter(head => reproduced.has(head)).join('')
  return { calls, singletons, interactions, unstable }
}

let failures = 0, green = 0
for (let n = 1; n <= 10; n++) {
  const batch = 'ABCDEFGHIJ'.slice(0, n)
  const limit = 4 * n - 3
  const noProbe = () => assert.fail('unexpected probe of a passing group')
  assert.deepEqual(replay(batch, noProbe, limit, 'passed'), {
    calls: [], singletons: '', interactions: [], unstable: []
  })
  green++
  for (let mask = 1; mask < 2 ** n; mask++) {
    const faults = [...batch].filter((_, i) => mask & (1 << i))
    const result = replay(batch, group => faults.some(head => group.includes(head)), limit + 1)
    assert.equal(result.singletons, faults.join(''))
    assert.deepEqual(result.interactions, [])
    assert.deepEqual(result.unstable, [])
    assert.ok(result.calls.length <= limit)
    if (faults.length === n) assert.equal(result.calls.length, limit)
    failures++
  }
}
assert.equal(failures, 2036)
assert.equal(green, 10)
assert.equal(failures + green, 2046)

// Same four-head examples as the table. Check every cap before and including
// the full schedule, even when the budget expires mid-confirmation.
const onlyC: Fails = group => group.includes('C')
const bothEnds: Fails = group => group.includes('A') || group.includes('D')
assert.deepEqual(replay('ABCD', onlyC, 13).calls, ['ABCD', 'AB', 'CD', 'CD', 'C', 'C', 'D'])
const full = replay('ABCD', bothEnds, 13)
assert.equal(full.singletons, 'AD')
for (let cap = 0; cap <= full.calls.length; cap++) {
  const partial = replay('ABCD', bothEnds, cap)
  assert.deepEqual(partial.calls, full.calls.slice(0, cap))
  assert.deepEqual(partial.interactions, [])
  for (const head of partial.singletons) assert.equal(partial.calls.filter(x => x === head).length, 2)
}
assert.deepEqual(replay('ABCD', bothEnds, 3).calls, ['ABCD', 'AB', 'AB'])
assert.deepEqual(replay('ABCD', () => false, 13), {
  calls: ['ABCD'], singletons: '', interactions: [], unstable: ['ABCD']
})

const together: Fails = group => group.includes('B') && group.includes('C')
assert.deepEqual(replay('ABCD', together, 13), {
  calls: ['ABCD', 'AB', 'CD'], singletons: '', interactions: ['ABCD'], unstable: []
})
assert.deepEqual(replay('ABCD', together, 2).interactions, [])

// A fails by itself. B masks that failure, so the passing AB hides A.
// A later combination without B must still be checked on its actual base.
const masked: Fails = group => onlyC(group) || (group.includes('A') && !group.includes('B'))
assert.equal(masked('AB'), false)
assert.equal(masked('AD'), true)
assert.equal(masked('A'), true)
assert.equal(replay('ABCD', masked, 13).singletons, 'C')

console.log(failures + ' independent failure sets and ' + green + ' passing batches checked.')
console.log('Budget, retry, interaction and masking controls passed.')
