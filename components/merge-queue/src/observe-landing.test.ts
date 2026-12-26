import assert from 'node:assert/strict'
import test from 'node:test'
import { confirmLanding, type Observation, type Submission } from './observe-landing.ts'

const repo = 'team/repo', branch = 'main'
const a = { pr: 8, head: 'h8' }, b = { pr: 9, head: 'h9' }
const one: Submission = { key: 'K', repo, branch, members: [a] }
const both = { ...one, members: [a, b] }
const row = (commit: string, parent = 'B0') => ({ commit, parent, tree: 'tree-' + commit })
const passed = (commit: string, members: Observation['tests'][number]['members'] = null) => ({ tree: 'tree-' + commit, passed: true, members })
const merged = { ...a, repo, branch, state: 'merged', draft: false, commit: 'S' } as const
const open = { ...merged, state: 'open', commit: null } as const
// Simulated host facts. PR 8 was squashed into S on main, and S has the tested tree.
const landing: Observation = { repo, branch, queue: { prs: [], complete: true }, pulls: [merged],
  history: { rows: [row('B0', 'B'), row('S')], complete: true }, tests: [passed('S')], integrations: [] }

function outcomes(more: Partial<Observation> = {}, submission: Submission = one) {
  const result = confirmLanding(submission, { ...landing, ...more })
  assert.ok(result !== 'invalid')
  return result
}
// One word for each PR, such as landed:S, exited or unresolved.
const short = (more?: Partial<Observation>, submission?: Submission) => outcomes(more, submission).map(o => o.status + (o.status === 'landed' ? ':' + o.commit : ''))

test('a squash commit tied to the reviewed PR and found on the target confirms landing', () => {
  assert.deepEqual(outcomes(), [{ ...a, status: 'landed', commit: 'S', key: '["K",8,"landed","S"]' }])
  assert.deepEqual(outcomes({ queue: null, history: { ...landing.history, complete: false } }), outcomes(), 'positive evidence needs no full listing')
})

test('each missing link keeps the landing unresolved', () => {
  const cases: [Partial<Observation>, RegExp][] = [
    [{ pulls: [] }, /single merge record/], [{ pulls: [merged, { ...merged, commit: 'B0' }] }, /single merge record/],
    // Same number and a reachable commit, but another repository.
    [{ pulls: [{ ...merged, repo: 'team/other' }] }, /single merge record/],
    [{ pulls: [{ ...merged, branch: 'dev' }] }, /another branch/], [{ pulls: [{ ...merged, head: 'h8b' }] }, /another head/],
    [{ pulls: [{ ...merged, commit: 'elsewhere' }] }, /not in the target history/], [{ pulls: [{ ...merged, commit: null }] }, /not in the target history/],
    [{ tests: [] }, /No passing/], [{ tests: [{ ...passed('S'), passed: false }] }, /No passing/], [{ tests: [passed('other')] }, /No passing/],
    [{ tests: [passed('S', [b])] }, /No passing/], [{ tests: [passed('S', [{ ...a, head: 'h8b' }])] }, /No passing/], [{ tests: [passed('S', [a, { ...a, head: 'h8b' }])] }, /No passing/],
    // Blank values never match each other.
    [{ pulls: [{ ...merged, commit: '' }], history: { rows: [{ ...row('S'), commit: '' }], complete: true } }, /not in the target history/],
    [{ history: { rows: [{ ...row('S'), tree: '' }], complete: true }, tests: [{ ...passed('S'), tree: '' }] }, /No passing/],
  ]
  for (const [more, reason] of cases) {
    const [result] = outcomes(more)
    assert.equal(result.status, 'unresolved', JSON.stringify(more))
    assert.match('reason' in result ? result.reason : '', reason)
  }
  // GitHub also gives an open PR a trial merge commit. That is not a landing.
  const [trial] = outcomes({ pulls: [{ ...open, commit: 'S' }], queue: null })
  assert.deepEqual(trial, { ...a, status: 'unresolved', reason: 'Not recorded as merged' })
  // Another PR's squash on the same branch says nothing about PR 8.
  assert.deepEqual(short({ pulls: [{ ...merged, ...b }] }), ['unresolved'])
})

test('two green groups for one head confirm only the group that landed', () => {
  const tests = [passed('old-group', [a]), passed('S', [a])]
  for (const order of [tests, [...tests].reverse(), [tests[0], ...tests]]) assert.deepEqual(outcomes({ tests: order }), outcomes())
  assert.deepEqual(short({ tests: [tests[0]] }), ['unresolved'])
})

test('leaving the queue is an exit only with complete evidence, never a landing', () => {
  const exits = [[{}, 'Left the queue while open'], [{ draft: true }, 'Returned to draft'], [{ head: 'h8b' }, 'Head changed'],
    [{ branch: 'dev' }, 'Target branch changed'], [{ state: 'closed' }, 'Closed without merging']] as const
  for (const [change, reason] of exits) {
    const read = { pulls: [{ ...open, ...change }], tests: [] }
    assert.deepEqual(outcomes(read), [{ ...a, status: 'exited', reason, key: '["K",8,"exited"]' }])
  }
  const read = { pulls: [open], tests: [] }
  for (const more of [{ queue: null }, { queue: { prs: [], complete: false } }, { queue: { prs: [8], complete: true } }, { pulls: [] }, { pulls: [open, open] },
    { pulls: [{ ...open, repo: 'team/other' }] }, { pulls: [{ ...open, state: 'unknown' as 'open' }] }, { history: { ...landing.history, complete: false } },
    // The tested group is already on the target, so the PR record may be late.
    { tests: [passed('S', [a])] }]) assert.deepEqual(short({ ...read, ...more }), ['unresolved'], JSON.stringify(more))
  assert.deepEqual(short({ ...read, tests: [passed('never-landed', [a]), passed('S', [b])] }), ['exited'])
  // A later submission of the same head has its own exit.
  assert.notDeepEqual(outcomes(read, { ...one, key: 'K2' }), outcomes(read))
})

test('a partial batch confirms only the PR with its own proof', () => {
  const pulls = [merged, { ...open, ...b }], queue = { prs: [9], complete: true }
  assert.deepEqual(short({ pulls, queue }, both), ['landed:S', 'unresolved'])
  // Only A and B together were tested, and that tree never landed.
  assert.deepEqual(short({ pulls, queue, tests: [passed('AB', [a, b])] }, both), ['unresolved', 'unresolved'])
})

test('a passing later group covers an earlier member only if it names that member', () => {
  const batch = { pulls: [merged, { ...merged, ...b, commit: 'S2' }], history: { rows: [row('S'), row('S2', 'S')], complete: true } }
  const failed = { ...passed('S'), passed: false }
  assert.deepEqual(short({ ...batch, tests: [failed, passed('S2', [a, b])] }, both), ['landed:S', 'landed:S2'])
  for (const members of [null, []]) assert.deepEqual(short({ ...batch, tests: [failed, passed('S2', members)] }, both), ['unresolved', 'landed:S2'])
  // A pass from before this PR landed does not cover it.
  assert.deepEqual(short({ ...batch, history: { rows: [row('S2'), row('S', 'S2')], complete: true }, tests: [passed('S2', [a, b])] }, both), ['unresolved', 'landed:S2'])
})

test('one integration PR lands each member it names, on its exact base and tree', () => {
  const carrier = { pr: 20, head: 'h20', base: 'B0', tree: 'tree-S', members: [a, b] }
  const read = { pulls: [open, { ...open, ...b }, { ...merged, pr: 20, head: 'h20' }], integrations: [carrier] }
  const result = outcomes(read, both)
  assert.deepEqual(result[0], { ...a, status: 'landed', commit: 'S', through: 20, key: '["K",8,"landed","S"]' })
  assert.deepEqual(short(read, both), ['landed:S', 'landed:S'])
  for (const change of [{ base: 'B' }, { tree: 'tree-other' }, { head: 'h20b' }, { members: [{ ...a, head: 'h8b' }, { ...b, head: 'h9b' }] }])
    assert.deepEqual(short({ ...read, integrations: [{ ...carrier, ...change }] }, both), ['unresolved', 'unresolved'], JSON.stringify(change))
  // An abandoned earlier integration PR does not hide the one that landed.
  assert.deepEqual(short({ ...read, integrations: [{ ...carrier, pr: 19, head: 'h19' }, carrier] }, both), ['landed:S', 'landed:S'])
  // An open integration PR is not an exit for its members.
  assert.deepEqual(short({ ...read, tests: [], pulls: [open, { ...open, ...b }, { ...open, pr: 20, head: 'h20' }] }, both), ['unresolved', 'unresolved'])
  // PR 9 is not mapped. It is still open, so it is reported as out of the queue, not landed.
  assert.deepEqual(short({ ...read, integrations: [{ ...carrier, members: [a] }] }, both), ['landed:S', 'exited'])
})

test('a wrong target or an unclear submission gives no result', () => {
  for (const change of [{ key: '' }, { repo: ' ' }, { branch: '' }, { members: [] }, { members: [a, a] }, { members: [{ ...a, head: '' }] }, { members: [{ ...a, pr: NaN }] }])
    assert.equal(confirmLanding({ ...one, ...change }, { ...landing, ...change }), 'invalid', JSON.stringify(change))
  for (const change of [{ repo: 'team/other' }, { branch: 'dev' }]) assert.equal(confirmLanding(one, { ...landing, ...change }), 'invalid')
})
