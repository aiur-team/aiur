import test from 'node:test'
import assert from 'node:assert/strict'
import { admitLanding, planProbes, type Admission } from './admit.ts'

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
