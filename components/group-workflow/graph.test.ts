import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, type Receipt, type Step } from './graph.ts'

const codex = { id: 'codex-writer', family: 'codex' }, claude = { id: 'claude-reviewer', family: 'claude' }, creator = { id: 'creator' }
const everyone = new Set([codex.id, claude.id, creator.id])
const work = (id: string, needs: string[] = [], more: Partial<Step> = {}): Step => ({ id, kind: 'work', by: codex, needs, instructions: 'pack-1/' + id, retries: 1, ...more })
// Fixtures: two checks that join, and a code change with a review and a decision.
const join = [work('A'), work('B'), work('C', ['A', 'B'])]
const change = [work('code'), work('review', ['code'], { kind: 'review', by: claude, reviews: ['code'], differentFamily: true }),
  work('approve', ['review'], { kind: 'decision', by: creator })]

function plan(steps: readonly Step[], receipts: Receipt[] = [], available: ReadonlySet<string> = everyone) {
  const result = advance({ steps, receipts, available })
  assert.ok(result.error === undefined, JSON.stringify(result))
  return result
}
const fails = (steps: readonly Step[], receipts: Receipt[] = []) => {
  const { error, at } = advance({ steps, receipts, available: everyone }) as { error?: string, at?: string[] }
  return [error, ...at ?? []]
}
const edit = (steps: readonly Step[], id: string, more: Partial<Step>) => steps.map(step => step.id === id ? { ...step, ...more } : step)

test('A and B are ready first, C joins them, and a loop starts nothing', () => {
  const first = plan(join), proof = (step: string) => ({ step, by: codex.id, definition: first.definition })
  assert.deepEqual([first.ready, first.waiting, first.held], [['A', 'B'], [{ step: 'C', needs: ['A', 'B'] }], []])
  const half = plan(join, [proof('A')])
  assert.deepEqual([half.ready, half.waiting], [['B'], [{ step: 'C', needs: ['B'] }]])
  assert.deepEqual(plan(join, [proof('B'), proof('A')]).ready, ['C'])
  const loop = advance({ steps: edit(join, 'A', { needs: ['C'] }), available: everyone })
  assert.deepEqual(loop, { error: 'cycle', at: ['A', 'C'] })
  assert.deepEqual(fails([...edit(join, 'A', { needs: ['A'] })]), ['cycle', 'A'])
})

test('a code step, an independent review and a decision come in order', () => {
  const first = plan(change)
  assert.deepEqual([first.ready, first.waiting], [['code'], [{ step: 'approve', needs: ['review'] }, { step: 'review', needs: ['code'] }]])
  // Only the reviewer changes, so only the definition changes.
  const other = plan(edit(change, 'review', { by: { id: 'gemini-reviewer', family: 'gemini' } }), [], new Set([...everyone, 'gemini-reviewer']))
  assert.notEqual(other.definition, first.definition)
  assert.deepEqual([other.ready, other.waiting], [first.ready, first.waiting])
})

test('a review is held when nobody independent can do it', () => {
  const held = (more: Partial<Step>, available = everyone) => plan(edit(change, 'review', more), [], available).held
  assert.deepEqual(held({}, new Set([codex.id, creator.id])), [{ step: 'review', reason: 'unavailable' }])
  // Another login of the writer's family is not independent. A bot login has a real family too.
  assert.deepEqual(held({ by: { id: 'release-bot', family: 'codex' } }), [{ step: 'review', reason: 'sameFamily' }])
  assert.deepEqual(held({ by: { id: 'someone' } }), [{ step: 'review', reason: 'unknownFamily' }])
  assert.deepEqual(plan(edit(change, 'code', { by: { id: codex.id } })).held, [{ step: 'review', reason: 'unknownFamily' }])
  assert.deepEqual(held({ by: { id: 'release-bot', family: 'codex' }, differentFamily: false }, new Set([...everyone, 'release-bot'])), [])
  assert.deepEqual(fails(edit(change, 'review', { by: codex })), ['selfReview', 'review'])
  assert.deepEqual(fails(edit(change, 'review', { by: codex, differentFamily: false })), ['selfReview', 'review'])
})

test('only the named person finishes a step, whatever the author may merge', () => {
  const { definition } = plan(change), code = { step: 'code', by: codex.id, definition }
  assert.deepEqual(plan(change, [code]).ready, ['review'])
  // The author has permission to merge. That is not a review.
  assert.deepEqual(fails(change, [code, { step: 'review', by: codex.id, definition }]), ['invalidReceipt', 'review'])
  assert.deepEqual(plan(change, [code, { step: 'review', by: claude.id, definition }]).ready, ['approve'])
  assert.deepEqual(fails(change, [{ step: 'approve', by: creator.id, definition }]), ['invalidReceipt', 'approve'])
  assert.deepEqual(fails(change, [{ step: 'other', by: codex.id, definition }]), ['invalidReceipt', 'other'])
  assert.equal(fails(change, [{ definition } as Receipt])[0], 'invalidReceipt')
})

test('a finished review from the writer\'s own family does not count', () => {
  const steps = edit(change, 'review', { by: { id: 'release-bot', family: 'codex' } }), { definition } = plan(steps)
  assert.deepEqual(fails(steps, [{ step: 'code', by: codex.id, definition }, { step: 'review', by: 'release-bot', definition }]), ['invalidReceipt', 'review'])
})

test('a new default pack leaves a saved definition alone', () => {
  const pack = { steps: structuredClone(change) as Step[] }, saved = structuredClone(pack.steps), before = plan(saved)
  pack.steps = edit(pack.steps, 'review', { by: { id: 'gemini-reviewer', family: 'gemini' }, instructions: 'pack-2/review' })
  assert.deepEqual(plan(saved), before)
  assert.notEqual(plan(pack.steps).definition, before.definition)
  // Proof from the old definition does not count for the new one.
  assert.deepEqual(fails(pack.steps, [{ step: 'code', by: codex.id, definition: before.definition }]), ['stale', 'code'])
})

test('every effective choice is part of the definition and the written order is not', () => {
  const { definition } = plan(change)
  assert.equal(plan([...change].reverse()).definition, definition)
  assert.equal(plan(edit(join, 'C', { needs: ['B', 'A', 'B'] })).definition, plan(join).definition)
  assert.equal(plan(change, [], new Set()).definition, definition)
  const changes: Partial<Step>[] = [{ retries: 2 }, { instructions: 'x' }, { by: { ...claude, family: 'c2' } }, { by: { ...claude, id: 'c2' } }, { differentFamily: false }]
  assert.equal(new Set([definition, ...changes.map(more => plan(edit(change, 'review', more)).definition)]).size, changes.length + 1)
  assert.notEqual(plan(edit(change, 'approve', { kind: 'work' })).definition, definition)
  assert.notEqual(plan(edit(change, 'approve', { needs: ['review', 'code'] })).definition, definition)
  // Leaving a stage out is another definition too.
  assert.notEqual(plan([change[0], { ...change[2], needs: ['code'] }]).definition, definition)
  const two = [work('x'), work('y'), work('r', ['x', 'y'], { kind: 'review', by: claude, reviews: ['x'] })]
  assert.notEqual(plan(two).definition, plan(edit(two, 'r', { reviews: ['y'] })).definition)
})

test('a broken definition is refused with its step', () => {
  assert.deepEqual(fails([...join, work('A')]), ['duplicateStep', 'A'])
  assert.deepEqual(fails(edit(join, 'C', { needs: ['A', 'Z'] })), ['unknownStep', 'C', 'Z'])
  assert.deepEqual(fails(edit(change, 'review', { reviews: ['gone'] })), ['unknownStep', 'review', 'gone'])
  for (const more of [{ retries: -1 }, { retries: 0.5 }, { instructions: ' ' }, { instructions: '\ud800' }, { by: { id: '' } }, { by: { id: 'x', family: '' } }, { kind: 'magic' as 'work' }, { needs: [''] }, { reviews: ['A'] }, { differentFamily: 'false' as unknown as boolean }]) {
    assert.deepEqual(fails(edit(join, 'B', more)), ['invalidStep', 'B'], JSON.stringify(more))
  }
  // A review names finished work that it can really see.
  assert.deepEqual(fails(edit(change, 'review', { reviews: [] })), ['invalidStep', 'review'])
  assert.deepEqual(fails(edit(change, 'review', { needs: [] })), ['invalidStep', 'review'])
  assert.deepEqual(fails([...change, work('again', ['approve'], { kind: 'review', by: claude, reviews: ['approve'] })]), ['invalidStep', 'again'])
})

test('values that change between two reads are read once', () => {
  // The first read is good. A second read would give something else.
  const changing = <T extends object>(target: T, field: keyof T & string, later: unknown): T => {
    let reads = 0
    return Object.defineProperty({ ...target }, field, { enumerable: true, get: () => reads++ ? later : target[field] })
  }
  const { definition } = plan(change), proof = { step: 'code', by: codex.id, definition }
  assert.equal(plan([changing(change[0], 'instructions', 'other'), ...change.slice(1)]).definition, definition)
  assert.deepEqual(plan(change, [changing(proof, 'step', 'review')]).ready, ['review'])
})

test('bounded: every graph of three steps starts exactly what its proof allows', () => {
  // Each step may need any set of the three, itself included. Each graph runs
  // with every set of finished steps. The reference tries all start orders.
  const ids = ['A', 'B', 'C'], sets = Array.from({ length: 8 }, (_, bits) => ids.filter((_, i) => bits & 1 << i))
  const orders = ids.flatMap(a => ids.flatMap(b => ids.map(c => [a, b, c]))).filter(order => new Set(order).size === 3)
  let cases = 0, loops = 0, refused = 0
  for (const a of sets) for (const b of sets) for (const c of sets) {
    const needs: Record<string, string[]> = { A: a, B: b, C: c }, steps = ids.map(id => work(id, needs[id]))
    const possible = orders.some(order => order.every((id, i) => needs[id].every(need => order.slice(0, i).includes(need))))
    const first = advance({ steps, available: everyone })
    for (const done of sets) {
      cases++
      const about = JSON.stringify([needs, done])
      if (!possible) {
        loops++
        // Proof cannot get past a loop. Nothing here has a digest to name.
        const receipts = done.map(step => ({ step, by: codex.id, definition: 'none' }))
        assert.equal(advance({ steps, receipts, available: everyone }).error, 'cycle', about)
        continue
      }
      assert.ok(first.error === undefined, about)
      const receipts = done.map(step => ({ step, by: codex.id, definition: first.definition }))
      const result = advance({ steps, receipts, available: everyone })
      if (done.some(id => needs[id].some(need => !done.includes(need)))) {
        refused++
        assert.equal(result.error, 'invalidReceipt', about)
        continue
      }
      assert.ok(result.error === undefined, about)
      const rest = ids.filter(id => !done.includes(id)), open = (id: string) => needs[id].filter(need => !done.includes(need))
      assert.deepEqual(result.ready, rest.filter(id => !open(id).length), about)
      assert.deepEqual(result.waiting, rest.filter(id => open(id).length).map(step => ({ step, needs: open(step) })), about)
    }
  }
  // 25 of the 512 graphs have no loop.
  assert.deepEqual([cases, loops], [4096, (512 - 25) * 8])
  assert.ok(refused > 0)
})
