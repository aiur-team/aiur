import assert from 'node:assert/strict'
import test from 'node:test'
import { checkpoint, definition, plan, type Finding, type Step } from './plan.mts'

const one = (id: string, by: string, needs: string[] = [], reviews?: string): Step => ({ id, by, needs, ...(reviews && { reviews }) })

test('BO-19 allowed: A and B come first, C follows, and only a changed reviewer changes the definition', () => {
  const steps = [one('A', 'ann'), one('B', 'bo'), one('C', 'cy', ['A', 'B'])]
  assert.deepEqual([plan(steps, new Set()), plan(steps, new Set(['A'])), plan(steps, new Set(['A', 'B']))], [['A', 'B'], ['B'], ['C']])
  assert.equal(definition(steps), definition([{ needs: ['B', 'A'], by: 'cy', id: 'C' }, steps[1], steps[0]]))
  assert.notEqual(definition(steps), definition([steps[0], steps[1], { ...steps[2], by: 'di' }]))
})

test('BO-19 refused: a loop, a self review, an unknown step, a missing name and a finding without an owner', () => {
  const cases = [[one('A', 'ann', ['C']), one('B', 'bo'), one('C', 'cy', ['A', 'B'])], [one('A', 'ann', ['A'])], [one('A', 'ann'), one('R', 'ann', ['A'], 'A')], [one('A', 'ann', ['Z'])], [one('A', '')]]
  assert.deepEqual(cases.map(steps => plan(steps, new Set())), ['cycle', 'cycle', 'self review', 'invalid', 'invalid'])
  assert.equal(checkpoint([{ project: 'p', finding: 'slow', owner: '', nextWindow: 'gone' }]), 'invalid')
})

test('BO-19 bounded: every graph of three steps', () => {
  const ids = ['A', 'B', 'C'], subsets = [0, 1, 2, 3, 4, 5, 6, 7].map(mask => ids.filter((_, i) => mask & 1 << i))
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map(order => order.map(i => ids[i]))
  let loops = 0, early = 0, plans = 0
  for (const a of subsets) for (const b of subsets) for (const c of subsets) for (const done of subsets) {
    const needs: Record<string, string[]> = { A: a, B: b, C: c }, result = plan(ids.map(id => one(id, id, needs[id])), new Set(done))
    // Some order runs every step after all its needs, or there is a loop.
    assert.equal(result !== 'cycle', orders.some(order => order.every((id, i) => needs[id].every(need => order.indexOf(need) < i))))
    if (result === 'cycle') loops++
    else if (typeof result === 'string') { early++; assert.ok(done.some(id => needs[id].some(need => !done.includes(need)))) }
    else { plans++; for (const id of ids) assert.equal(result.includes(id), !done.includes(id) && !needs[id].some(need => !done.includes(need))) }
  }
  assert.deepEqual([loops, early, plans], [3_896, 78, 122])
})

test('BO-19 bounded: every checkpoint of up to three rows', () => {
  const rows: Finding[] = ['p', 'q'].flatMap(project => ['ann', 'bo'].flatMap(owner => (['gone', 'still there', 'not measured', undefined] as const)
    .map(nextWindow => ({ project, finding: 'slow', owner, nextWindow }))))
  const counts: Record<string, number> = { open: 0, verified: 0, failed: 0, conflict: 0 }
  let lists: Finding[][] = [[]]
  for (let size = 0; size <= 3; size++) {
    for (const list of lists) {
      const result = checkpoint(list)
      assert.ok(result !== 'invalid')
      assert.deepEqual(checkpoint([...list].reverse()), result)
      assert.equal(result.length, new Set(list.map(({ project }) => project)).size)
      for (const { key, owner, check } of result) {
        counts[check]++
        const own = list.filter(({ project }) => project === JSON.parse(key)[0]), clean = own.some(row => row.nextWindow === 'gone')
        const bad = own.some(row => row.nextWindow === 'still there')
        if (owner === 'conflict') { counts.conflict++; assert.ok(own.some(row => row.owner !== own[0].owner)) } else assert.ok(own.every(row => row.owner === owner))
        // Nobody claims a fix without a clean window, or while a reader still saw the problem.
        if (check === 'verified') assert.ok(clean && !bad)
        if (check === 'failed') assert.ok(bad)
        if (!clean && !bad) assert.equal(check, 'open')
      }
    }
    lists = lists.flatMap(list => rows.map(row => [...list, row]))
  }
  assert.deepEqual(counts, { open: 3_288, verified: 2_140, failed: 2_140, conflict: 2_368 })
})
