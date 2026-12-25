import test from 'node:test'
import assert from 'node:assert/strict'
import { admitLanding, type Admission } from './admit.ts'

// Simulated target inventory, independent review decisions and latest check receipts.
const target = { repo: 'example/project', branch: 'main', base: 'H', policyRev: 'p1' }
function candidate(pr: number, head: string) {
  const revision = { ...target, pr, head }
  return { pr, head, draft: false, internal: true, author: 'writer',
    review: { ...revision, approved: true, independentHuman: true },
    checks: [{ ...revision, name: 'build', result: 'success' }] }
}
const a = candidate(4, 'A')
const b = candidate(2, 'B')
const input: Admission = {
  ...target, members: [a, b], current: true, protected: true, required: ['build'],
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
    [{ ...check, head: 'old' }], [{ ...check, pr: b.pr }], [{ ...check, base: 'old' }]]) {
    assert.equal(preview({ members: [{ ...a, checks }, b] }).kind, 'blocked')
  }
  for (const change of [{ protected: false }, { current: false }, { required: null },
    { writers: null }, { writers: ['native', 'external'] }, { enforced: false },
    { members: [] }, { members: [a, a] }] as const)
    assert.equal(preview(change).kind, 'blocked')
  const personal = preview({ writers: [] })
  assert.equal(personal.kind, 'preview')
  assert.equal(personal.path, 'protected PR for human review')
})

test('review changes, outside drafts, authors and their delegates cannot slip through', () => {
  for (const change of [{ draft: true }, { internal: false }, { review: { ...a.review, approved: false } },
    { internal: false, draft: true, review: { ...a.review, independentHuman: false } },
    { review: { ...a.review, independentHuman: false } }])
    assert.equal(preview({ members: [b, { ...a, ...change }] }).kind, 'blocked')
  assert.equal(preview({ actor: 'writer' }).kind, 'blocked')
  assert.equal(preview({ principals: ['writer'] }).kind, 'blocked')
})

test('simulated diagnosis consumes only a complete, unchanged ordered preview', () => {
  // The peer supplies separate admission and repeated failure evidence.
  // Passing probes never turn this preview into a landing decision.
  const batch = [a, b, candidate(5, 'C'), candidate(6, 'D'), candidate(7, 'E')]
  function probes(expected: string, members: typeof batch, budget: number,
    reproduced: string[], healthy = true) {
    const plan = preview({ members })
    const pending: string[] = []
    if (plan.kind !== 'preview' || plan.base !== 'H' || !healthy ||
        plan.members.map(m => m.head).join('') !== expected) return pending
    function split(group: string) {
      if (group.length < 2 || budget < 2 || !reproduced.includes(group)) return
      const mid = Math.floor(group.length / 2)
      const halves = [group.slice(0, mid), group.slice(mid)]
      pending.push(...halves)
      budget -= 2
      halves.forEach(split)
    }
    split(expected)
    return pending
  }
  const four = batch.slice(0, 4)
  assert.deepEqual(probes('ABCDE', batch, 2, ['ABCDE']), ['AB', 'CDE'])
  assert.deepEqual(probes('ABCD', four, 6, ['ABCD', 'AB', 'CD']), ['AB', 'CD', 'A', 'B', 'C', 'D'])
  assert.deepEqual(probes('ABCD', four, 6, ['ABCD']), ['AB', 'CD'])
  assert.deepEqual(probes('ABCD', four, 1, ['ABCD']), [])
  assert.deepEqual(probes('ABCD', four, 2, ['ABCD'], false), [])
  assert.deepEqual(probes('ABCDE', four, 2, ['ABCDE']), [])
  assert.deepEqual(probes('ABCD', four, 2, []), [])
  assert.deepEqual(probes('ABCD', [{ ...a, checks: [] }, ...four.slice(1)], 2, ['ABCD']), [])
  assert.deepEqual(probes('ABCD', [{ ...a, head: 'X' }, ...four.slice(1)], 2, ['ABCD']), [])
})
