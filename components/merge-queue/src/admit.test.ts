import test from 'node:test'
import assert from 'node:assert/strict'
import { admitLanding, planProbes, previewBatch, type Admission } from './admit.ts'

// Simulated target inventory, independent review decisions and latest check receipts.
const target = { repo: 'example/project', branch: 'main', base: 'H', policyRev: 'p1' }
function candidate(pr: number, head: string) {
  const revision = { ...target, pr, head }
  return { pr, head, draft: false, internal: true, author: 'writer',
    review: { ...revision, approved: true, independentHuman: true },
    checks: [{ ...revision, name: 'build', producer: 'ci', result: 'success' }], carried: [] as number[] }
}
const a = candidate(4, 'A')
const b = candidate(2, 'B')
const input: Admission = {
  ...target, members: [a, b], current: true, protected: true, required: [{ name: 'build', producer: 'ci' }],
  writers: ['native'], enforced: true, actor: 'operator', principals: ['team'],
  allowAuthorMerge: false,
}
const preview = (change: Partial<Admission>) => admitLanding({ ...input, ...change })

test('a replaced head invalidates the whole ordered preview, even with green checks', () => {
  const replacement = { ...candidate(4, 'C'), review: a.review }
  assert.equal(preview({ members: [replacement, b] }).kind, 'stale')
  for (const change of [{ base: 'H2' }, { branch: 'other' }, { repo: 'other' }, { policyRev: 'p2' }])
    assert.equal(preview(change).kind, 'stale')
  assert.deepEqual(preview({}), { kind: 'preview', path: 'native', ...target,
    members: [{ pr: 4, head: 'A' }, { pr: 2, head: 'B' }] })
})

test('a matching head alone cannot clear missing protection or incomplete evidence', () => {
  const check = a.checks[0]
  for (const checks of [[], [check, check], [{ ...check, result: 'cancelled' }],
    [{ ...check, head: 'old' }], [{ ...check, pr: b.pr }], [{ ...check, base: 'old' }],
    [{ ...check, producer: 'other' }]]) {
    assert.equal(preview({ members: [{ ...a, checks }, b] }).kind, 'blocked')
  }
  for (const change of [{ protected: false }, { current: false }, { required: null },
    { writers: null }, { writers: ['native', 'external'] }, { writers: ['external'] }, { enforced: false },
    { members: [] }, { members: [a, a] }] as const)
    assert.equal(preview(change).kind, 'blocked')
  assert.equal(preview({ members: [{ ...a, checks: [{ ...check, producer: 'other', result: 'failure' }, check] }, b] }).kind, 'preview')
  const personal = preview({ writers: [] })
  assert.equal(personal.kind, 'preview')
  assert.equal(personal.path, 'protected PR for human review')
})

test('a required check listed twice blocks the batch, even with one valid receipt for each member', () => {
  const build = { name: 'build', producer: 'ci' }, mirror = { name: 'build', producer: 'other' }, lint = { name: 'lint', producer: 'ci' }
  const all = [build, mirror, lint]
  // Every member has one good receipt for each check, so only the list can block.
  const members = [a, b].map(m => ({ ...m, checks: all.map(c => ({ ...m.checks[0], ...c })) }))
  const kind = (required: Admission['required']) => preview({ members, required }).kind
  for (const [i, first] of all.entries()) for (const [j, second] of all.entries())
    assert.equal(kind([first, { ...second }]), i === j ? 'blocked' : 'preview', i + ' then ' + j)
  assert.equal(kind(all), 'preview')
  for (const required of [[build, lint, { ...build }], [lint, build, { ...build }], [build, { ...build }, lint]])
    assert.deepEqual(preview({ members, required }), { kind: 'blocked', reason: 'Target lists the same required check twice' })
  // A known empty list asks for nothing. A missing list is unknown.
  assert.deepEqual([kind([]), kind(null)], ['preview', 'blocked'])
  // A second receipt blocks on its own, with every requirement listed once.
  for (const member of members) {
    const twice = members.map(m => m === member ? { ...m, checks: [...m.checks, m.checks[1]] } : m)
    assert.equal(preview({ members: twice, required: all }).kind, 'blocked')
  }
})

test('review changes, outside drafts, authors and their delegates cannot slip through', () => {
  for (const change of [{ draft: true }, { internal: false }, { review: { ...a.review, approved: false } },
    { internal: false, draft: true, review: { ...a.review, independentHuman: false } },
    { review: { ...a.review, independentHuman: false } }])
    assert.equal(preview({ members: [b, { ...a, ...change }] }).kind, 'blocked')
  assert.equal(preview({ actor: 'writer' }).kind, 'blocked')
  assert.equal(preview({ principals: ['writer'] }).kind, 'blocked')
})

test('unselected or unknown parent work blocks a stacked pull request', () => {
  const stacked = (carried: number[] | null) => ({ ...b, carried })
  for (const members of [[a, stacked([3])], [a, stacked(null)], [stacked([a.pr]), a]])
    assert.equal(preview({ members }).kind, 'blocked')
  assert.equal(preview({ members: [a, stacked([a.pr])] }).kind, 'preview')
})

test('diagnosis spends no probes on a split that would separate a PR from its parent', () => {
  const c = candidate(5, 'C'), d = candidate(6, 'D')
  const members = [a, { ...b, carried: [a.pr] }, c, d]
  const failed = [members, members.slice(0, 2), members.slice(2)]
  const frozen = preview({ members })
  const probes = planProbes(frozen, preview({ members }), failed, 4, true)
  assert.deepEqual(probes.map(group => group.map(m => m.head).join('')), ['AB', 'CD', 'C', 'D'])

  members[1].carried.length = 0
  assert.deepEqual(planProbes(frozen, preview({ members }), failed, 4, true), [])
  const crossing = preview({ members: [a, b, { ...c, carried: [a.pr] }, d] })
  assert.deepEqual(planProbes(crossing, crossing, failed, 4, true), [])
})

test('a repeated batch failure splits only a complete, unchanged ordered preview', () => {
  const batch = [a, b, candidate(5, 'C'), candidate(6, 'D'), candidate(7, 'E')]
  const four = batch.slice(0, 4)
  function probes(members: typeof batch, budget: number, failed: string[],
    change: Partial<Admission> = {}, healthy = true) {
    const groups = failed.map(heads => batch.filter(m => heads.includes(m.head)))
    return planProbes(preview({ members }), preview({ members, ...change }), groups, budget, healthy)
      .map(group => group.map(m => m.head).join(''))
  }
  assert.deepEqual(probes(batch, 2, ['ABCDE']), ['AB', 'CDE'])
  assert.deepEqual(probes(four, 6, ['ABCD', 'AB', 'CD']), ['AB', 'CD', 'A', 'B', 'C', 'D'])
  assert.deepEqual(probes(four, 5, ['ABCD', 'CD']), ['AB', 'CD', 'C', 'D'])
  assert.deepEqual(probes(four, 6, ['ABCD']), ['AB', 'CD'])
  assert.deepEqual(probes(four, 1, ['ABCD']), [])
  assert.deepEqual(probes(four, NaN, ['ABCD']), [])
  assert.deepEqual(probes(four, 2, []), [])
  assert.deepEqual(probes(four, 2, ['ABCD'], {}, false), [])
  const fresh = four.map(m => ({ ...m, review: { ...m.review, base: 'H2' },
    checks: m.checks.map(c => ({ ...c, base: 'H2' })) }))
  assert.equal(preview({ members: fresh, base: 'H2' }).kind, 'preview')
  for (const change of [{ members: fresh, base: 'H2' }, { members: batch }, { members: four.slice(1) },
    { members: [b, a, ...four.slice(2)] }, { members: [candidate(4, 'X'), ...four.slice(1)] },
    { members: [{ ...a, checks: [] }, ...four.slice(1)] }])
    assert.deepEqual(probes(four, 2, ['ABCD'], change), [])
})

test('a batch cannot be submitted through another spelling of any author or an unknown delegate', () => {
  for (const [author, alias] of [['writer', 'Writer'], ['Writer', 'writer'], ['WRITER', ' writer ']]) {
    const members = [{ ...a, author: 'other' }, { ...b, author }]
    assert.equal(preview({ members, actor: alias }).kind, 'blocked')
    assert.equal(preview({ members, principals: ['team', alias] }).kind, 'blocked')
    assert.equal(preview({ members, principals: ['team', alias], allowAuthorMerge: true }).kind, 'preview')
    assert.equal(preview({ members, actor: 'reviewer' }).kind, 'preview')
  }
  assert.equal(preview({ principals: ['team', '  '] }).kind, 'blocked')
  assert.equal(preview({ principals: undefined }).kind, 'blocked')
})

test('an internal review exception needs its own complete decision, never a renamed human vote', () => {
  const decision = { mode: 'off', source: 'example/project ticket #42', provenance: 'internal', author: a.author,
    queued: true, attestedHead: a.head, handoffHead: a.head } as const
  const self = { ...a, review: { ...a.review, independentHuman: false, decision } }
  assert.equal(preview({ members: [self, b] }).kind, 'preview')
  for (const change of [{ handoffHead: 'old' }, { attestedHead: 'old' }, { author: 'other' }, { source: '' },
    { provenance: 'donor' }, { queued: false }, { reviewer: 'owner' }, { mode: 'required' }] as const) {
    const changed = { ...self, review: { ...self.review, decision: { ...decision, ...change } } }
    assert.equal(preview({ members: [changed] }).kind, 'blocked', JSON.stringify(change))
  }
  const contradictory = { ...self, review: { ...self.review, independentHuman: true } }
  assert.equal(preview({ members: [contradictory] }).kind, 'blocked')
})

const ready = (pr: number, readyAtMs: number) => ({ ...candidate(pr, 'h' + pr), readyAtMs })
const waiting = { ...input, members: [ready(4, 75_000), ready(2, 10_000)] }
const clock = { cap: 4, maxWaitMs: 120_000, nowMs: 90_000 }

test('start with one by default, and keep the first proven deadline across arrivals, a restart and a late tick', () => {
  const first = { ...input, members: [ready(2, 10_000)] }
  const now = previewBatch(first, { cap: 4, nowMs: clock.nowMs })
  assert.equal(now.kind, 'preview')
  assert.equal(now.timing, 'available')
  const single = previewBatch(first, clock)
  assert.equal(single.kind, 'preview')
  assert.equal(single.timing, 'wait')
  assert.equal(single.dueAtMs, 130_000)
  for (const nowMs of [129_999, 130_000, 178_000]) {
    const later = previewBatch(structuredClone(waiting), { ...clock, nowMs })
    assert.equal(later.kind, 'preview')
    assert.equal(later.timing, nowMs < 130_000 ? 'wait' : 'available')
    assert.deepEqual([later.oldestReadyAtMs, later.dueAtMs], [10_000, 130_000])
    assert.deepEqual(later.members.map(m => m.pr), [4, 2])
  }
  const full = previewBatch(waiting, { ...clock, cap: 2 })
  assert.equal(full.kind, 'preview')
  assert.equal(full.timing, 'available')
  assert.equal(full.dueAtMs, 75_000)
  const one = previewBatch(waiting, { ...clock, cap: 1 })
  assert.equal(one.kind, 'preview')
  assert.equal(one.timing, 'available')
  assert.deepEqual(one.members, [{ pr: 4, head: 'h4' }])
})

test('keep the original order, stop at a failed check and never shrink away a broken snapshot', () => {
  const members = [ready(4, 10), { ...ready(3, 20), carried: [4] }, ready(1, 1), ready(2, 2)]
  const select = (rows: typeof members, cap = 4) => previewBatch({ ...input, members: rows }, { ...clock, cap })
  const partial = select([members[0], members[1], { ...members[2], checks: [] }, members[3]])
  assert.equal(partial.kind, 'preview')
  assert.deepEqual(partial.members.map(m => m.pr), [4, 3])
  assert.deepEqual(partial.parents, { 3: [4] })
  assert.equal(partial.timing, 'wait')
  assert.equal(partial.oldestReadyAtMs, 10)
  assert.equal(select([{ ...members[0], draft: true }, members[2]]).kind, 'blocked')
  assert.equal(select([{ ...members[0], head: 'changed' }, members[2]]).kind, 'stale')
  for (const rows of [[...members, members[0]], [members[2], members[1], members[0]],
    [...members, { ...ready(5, 1), carried: [10] }], []]) {
    for (const cap of [1, 4, 10]) assert.equal(select(rows, cap).kind, 'blocked')
  }
})

test('a due time gives no exception to current reviews, branch rules or a competing writer', () => {
  const due = { ...clock, nowMs: 150_000 }
  for (const change of [{ writers: ['external'] }, { writers: ['native', 'external'] }, { writers: null },
    { current: false }, { protected: false }, { required: null }, { enforced: false }, { principals: ['writer'] }])
    assert.equal(previewBatch({ ...waiting, ...change } as typeof waiting, due).kind, 'blocked')
  for (const change of [{ base: 'new' }, { policyRev: 'new' }])
    assert.equal(previewBatch({ ...waiting, ...change }, due).kind, 'stale')
  const owner = previewBatch({ ...waiting, writers: [] }, clock)
  assert.equal(owner.kind, 'preview')
  assert.deepEqual([owner.path, owner.timing], ['protected PR for human review', 'review'])
})

test('unknown or impossible bounds cannot justify a dispatch time', () => {
  for (const value of [NaN, Infinity, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    for (const key of ['maxWaitMs', 'nowMs', 'cap'])
      assert.equal(previewBatch(waiting, { ...clock, [key]: value }).kind, 'blocked')
    assert.equal(previewBatch({ ...input, members: [ready(1, value)] }, clock).kind, 'blocked')
  }
  assert.equal(previewBatch(waiting, { ...clock, cap: 0 }).kind, 'blocked')
  assert.equal(previewBatch(waiting, { ...clock, nowMs: 5 }).kind, 'blocked')
  assert.equal(previewBatch(waiting, { ...clock, maxWaitMs: Number.MAX_SAFE_INTEGER }).kind, 'blocked')
})
