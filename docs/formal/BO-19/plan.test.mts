import assert from 'node:assert/strict'
import test from 'node:test'
import { checkpoint, definition, plan, type Finding, type Step, type WeakerCheck } from './plan.mts'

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
  const reading: Finding = { project: 'p', finding: 'slow', owner: 'ann', nextWindow: 'gone', version: 1, exposed: 3 }
  for (const wrong of [{ project: '' }, { finding: '' }, { owner: '' }, { version: 0 }, { version: 1.5 }, { version: undefined as unknown as number }])
    assert.equal(checkpoint([{ ...reading, ...wrong }]), 'invalid')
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

// The first digest with four answers, a correction in which nobody used the change, and a correction that was used.
const windows = [{ nextWindow: 'gone', version: 1, exposed: 3 }, { nextWindow: 'still there', version: 1, exposed: 3 }, { nextWindow: 'not measured', version: 1, exposed: 3 },
  { nextWindow: undefined, version: 1, exposed: undefined }, { nextWindow: 'gone', version: 2, exposed: 0 }, { nextWindow: 'gone', version: 2, exposed: 2 }] as const

test('BO-19 bounded: every checkpoint of up to three rows', () => {
  const rows: Finding[] = ['p', 'q'].flatMap(project => ['ann', 'bo'].flatMap(owner => windows.map(window => ({ project, finding: 'slow', owner, ...window }))))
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
        const own = list.filter(({ project }) => project === JSON.parse(key)[0])
        const has = (...kinds: number[]) => own.some(row => kinds.some(i => row.nextWindow === windows[i].nextWindow && row.exposed === windows[i].exposed))
        if (owner === 'conflict') { counts.conflict++; assert.ok(own.some(row => row.owner !== own[0].owner)) } else assert.ok(own.every(row => row.owner === owner))
        // Judged by the kind of each row. A correction replaces the first digest. Without a use there is no fix, and one unmeasured copy keeps it open.
        const corrected = has(4, 5), fixed = corrected ? !has(4) : has(0) && !has(1, 2, 3), broken = !corrected && has(1) && !has(0)
        assert.equal(check, fixed ? 'verified' : broken ? 'failed' : 'open')
      }
    }
    if (size < 3) lists = lists.flatMap(list => rows.map(row => [...list, row]))
  }
  assert.deepEqual(counts, { open: 13_860, verified: 7_608, failed: 3_612, conflict: 7_920 })
})

// One finding is read four times. Before each read one more row arrives. The timer keeps which findings already have a Request.
function readings(weaker?: WeakerCheck) {
  const faults = new Set<string>()
  let histories = 0
  const visit = (rows: readonly Finding[], asked: ReadonlySet<string>, requests: number) => {
    if (rows.length === 4) { histories++; return }
    for (const window of windows) {
      const next = [...rows, { project: 'p', finding: 'slow', owner: 'ann', ...window }], result = checkpoint(next, asked, weaker)
      assert.ok(result !== 'invalid')
      const [{ key, owner, check, ask }] = result, sent = requests + Number(ask)
      if (sent !== 1) faults.add('asked twice')
      if (owner !== 'ann') faults.add('owner lost')
      if (check === 'verified' && next.some(row => row.exposed === 0)) faults.add('fixed without a use')
      if (check === 'verified' && next.at(-1)!.version === 1 && next.every(row => row.version === 1) && next.some(row => row.nextWindow !== 'gone')) faults.add('fixed without a measurement')
      visit(next, new Set([...asked, key]), sent)
    }
  }
  visit([], new Set(), 0)
  return { histories, faults }
}

test('BO-19 recovery: a correction to zero uses opens a verified check again, with the same owner and no second Request', () => {
  const [first, , , , corrected, used] = windows.map(window => ({ project: 'p', finding: 'slow', owner: 'ann', ...window })), asked = new Set(['["p","slow"]'])
  const read = (rows: Finding[], before = asked) => { const result = checkpoint(rows, before); return result !== 'invalid' && result.map(({ owner, check, ask }) => [owner, check, ask]) }
  assert.deepEqual([read([first], new Set()), read([first, corrected]), read([corrected, first])], [[['ann', 'verified', true]], [['ann', 'open', false]], [['ann', 'open', false]]])
  // A later digest in which the change was used settles it.
  assert.deepEqual(read([first, corrected, { ...used, version: 3 }]), [['ann', 'verified', false]])
  // The number of uses is missing, so it proves nothing.
  assert.deepEqual(read([{ ...first, exposed: undefined }]), [['ann', 'open', false]])
  assert.deepEqual([readings().histories, [...readings().faults]], [1_296, []])
})

test('BO-19 negative control: each weaker checkpoint breaks its promise', () => {
  const expected: Record<WeakerCheck, string> = {
    'one clean copy is enough': 'fixed without a measurement', 'zero attempts prove a fix': 'fixed without a use', 'the first digest still counts': 'fixed without a use',
    'a correction asks again': 'asked twice',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(readings(weaker as WeakerCheck).faults.has(fault), weaker)
})
