import assert from 'node:assert/strict'
import test from 'node:test'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import type { Effect, EffectTransaction } from '../../work-claims/src/commit.ts'
import { planBranch, publishBranch, type BranchDestination, type BranchView, type BranchWrite } from './branch.ts'

const task = {
  project: 'aiur-team/aiur', repoId: '1241902373', issue: '10115', issueId: '7333432603',
  workKey: '10115', generation: 'created', holder: 'private-worker', claimGeneration: '1',
  scope: 'components/group-tickets/src/branch.ts', role: 'writer' as const,
  target: 'v1', base: '98f43872a4b34270d4403c279cd9506b7c6aa9b6', slug: 'branch-notice', announce: true,
}
const message = 'Work branch · [aiur/10115-branch-notice](https://github.com/aiur-team/aiur/tree/aiur/10115-branch-notice) from [v1 at 98f43872](https://github.com/aiur-team/aiur/commit/98f43872a4b34270d4403c279cd9506b7c6aa9b6).'
const plan = { branch: 'aiur/10115-branch-notice', ref: 'refs/heads/aiur/10115-branch-notice', base: task.base, message }

test('Only the reviewed branch and existing commit appear in the original issue link', () => {
  const privateInput = { ...task, machine: 'private-machine', login: 'private-id', prompt: 'private-question' }
  assert.deepEqual(planBranch(privateInput), plan)
  assert.deepEqual(planBranch({ ...task, claimGeneration: '2', holder: 'new' }), plan)
  assert.deepEqual(planBranch({ ...task, announce: false }), { branch: plan.branch, ref: plan.ref, base: task.base })
})

test('No branch is proposed for a reader, a moving target, a missing pin or unreviewed text', () => {
  for (const change of [
    { role: 'reader' as const }, { announce: 1 as never }, { target: plan.branch }, { target: 'aiur' },
    { target: plan.branch + '/other' }, { slug: 'branch-notice\n' }, { slug: '../v1' }, { issue: '010115' },
    { project: 'org/evil](link)' }, { target: 'v1](url)' }, { base: task.base.slice(0, 8) }, { base: '0'.repeat(40) },
    { holder: ' ' }, { generation: '' }, { claimGeneration: '0' }, { issueId: '' }, { scope: '' }, { workKey: '' },
  ]) assert.equal(planBranch({ ...task, ...change }), undefined)
})

function fixture() {
  const claims: RepositoryState = { leases: new Map(), receipts: new Map() }
  const grant = claim({ repoId: task.repoId, workKey: task.workKey, scopes: [task.scope], holder: task.holder,
    op: 'acquire', expectedGeneration: '0', action: 'acquire', ttlMs: 10 }, {
    transact(id, apply) { assert.equal(id, task.repoId); return apply(claims, 1) },
  })
  assert.deepEqual(grant, { generation: '1', expiresAtMs: 11 })
  const journal = {
    claims, receipts: new Map<string, Effect>(), writes: [] as BranchWrite[],
    view: { current: { ...task }, branch: null, notices: [] } as BranchView,
    access: 'publish' as EffectTransaction['access'], nowMs: 2,
  }

  function connect(lose?: BranchWrite['kind'], before?: (round: number) => void): BranchDestination {
    let round = 0
    return {
      transact(bound, effect, decide) {
        assert.equal(bound.repoId, task.repoId)
        assert.equal(effect.place, undefined)
        before?.(++round)
        const tx = structuredClone(journal)
        let written: BranchWrite['kind'] | undefined
        const outcome = decide({ ...tx, ...tx.view, write(action) {
          assert.equal(effect.op, action.op)
          written = action.kind
          if (action.kind === 'create') {
            assert.equal(tx.view.branch, null)
            tx.view.branch = { ref: action.ref, head: action.base, op: action.op }
          } else {
            assert.deepEqual(tx.view.notices, [])
            tx.view.notices = [{ id: '42', issueId: action.issueId, op: action.op, body: action.body }]
          }
          tx.writes.push(action)
        } })
        Object.assign(journal, tx)
        if (written && written === lose) throw new Error('Reply lost after commit')
        return outcome
      },
    }
  }
  return { journal, connect }
}

test('Create once at the approved commit and announce once after either lost reply, even on a fresh caller', () => {
  for (const loss of ['create', 'announce', undefined] as const) {
    const { journal, connect } = fixture()
    assert.equal(publishBranch(task, connect(loss)).status, loss ? 'uncertain' : 'confirmed')
    assert.equal(journal.writes.length, loss === 'create' ? 1 : 2)
    for (let retry = 0; retry < 2; retry++) assert.deepEqual(publishBranch(task, connect()), { status: 'confirmed', plan })
    assert.equal(journal.receipts.size, 2)
    assert.deepEqual(journal.writes.map(({ op, ...change }) => change), [
      { kind: 'create', ref: plan.ref, base: plan.base },
      { kind: 'announce', issueId: task.issueId, issue: task.issue, body: message },
    ])
  }
})

test('Neither a historical grant nor an advisory task permits a write after authority changes', () => {
  for (const access of ['history', 'denied', 'unknown'] as const) {
    const { journal, connect } = fixture()
    journal.access = access
    assert.deepEqual(publishBranch(task, connect()), { status: access === 'unknown' ? 'uncertain' : 'withheld' })
    assert.equal(journal.writes.length, 0)
  }
  for (const edit of [
    { generation: 'reopened' }, { scope: 'other' }, { issueId: 'changed' }, { issue: '10116' },
    { holder: 'other' }, { claimGeneration: '2' }, { workKey: 'changed' }, { repoId: 'another' },
    { base: 'f'.repeat(40) }, { target: 'next' }, { slug: 'old' }, { role: 'reader' as const },
    { project: 'aiur-team/renamed' }, { announce: false },
  ]) {
    const { journal, connect } = fixture()
    journal.view.current = { ...task, ...edit }
    assert.deepEqual(publishBranch(task, connect()), { status: 'withheld' })
    assert.equal(journal.writes.length, 0)
  }
  const { journal, connect } = fixture()
  journal.claims.leases.clear()
  assert.deepEqual(publishBranch(task, connect()), { status: 'withheld' })
  assert.equal(journal.writes.length, 0)
  journal.view.current = null
  assert.deepEqual(publishBranch(task, connect()), { status: 'withheld' })
  assert.equal(journal.writes.length, 0)
})

test('No takeover of an existing ref even at the same commit or with a matching operation but no receipt', () => {
  for (const op of [null, 'another']) {
    const { journal, connect } = fixture()
    journal.view.branch = { ref: plan.ref, head: task.base, op }
    assert.deepEqual(publishBranch(task, connect()), { status: 'withheld' })
    assert.equal(journal.writes.length, 0)
  }
  const { journal, connect } = fixture()
  publishBranch(task, connect('create'))
  journal.receipts.clear()
  assert.deepEqual(publishBranch(task, connect()), { status: 'withheld' })
  assert.equal(journal.writes.length, 1)
})

test('A claim loss, revoked grant or changed destination between the two writes fences the notice', () => {
  const changes: ((journal: ReturnType<typeof fixture>['journal']) => void)[] = [
    journal => { journal.nowMs = 11 },
    journal => { journal.claims.leases.clear() },
    journal => { journal.access = 'denied' },
    journal => { journal.view.current = null },
    journal => { journal.view.current = { ...task, issueId: 'another' } },
    journal => { journal.view.branch = null },
    journal => { journal.view.notices = 'unknown' },
    journal => {
      const ref = journal.view.branch
      assert.ok(ref && ref !== 'unknown')
      journal.view.branch = { ...ref, head: 'f'.repeat(40) }
    },
    journal => { journal.receipts.clear() },
    journal => {
      const [created] = journal.writes
      journal.receipts.set(created.op, { ...journal.receipts.get(created.op)!, digest: 'wrong-intent' })
    },
  ]
  for (const change of changes) {
    const { journal, connect } = fixture()
    const result = publishBranch(task, connect(undefined, i => { if (i === 2) change(journal) }))
    assert.notEqual(result.status, 'confirmed')
    assert.deepEqual(journal.writes.map(w => w.kind), ['create'])
  }
})

test('Unknown or contradictory destinations do not repair themselves with a second create or comment', () => {
  for (const kind of ['unknown-branch', 'unknown-notices', 'missing-notices', 'mismatch', 'ambiguous', 'wrong-author', 'wrong-body', 'edited-ref'] as const) {
    const { journal, connect } = fixture()
    assert.equal(publishBranch(task, connect('announce')).status, 'uncertain')
    const view = journal.view
    assert.ok(view.notices && view.notices !== 'unknown' && view.branch && view.branch !== 'unknown')
    const [original] = view.notices
    if (kind === 'unknown-branch') view.branch = 'unknown'
    else if (kind === 'edited-ref') view.branch = { ...view.branch, head: 'd'.repeat(40) }
    if (kind === 'unknown-notices') view.notices = 'unknown'
    if (kind === 'missing-notices') view.notices = []
    if (kind === 'mismatch') view.notices = [{ ...original, issueId: 'other' }]
    if (kind === 'ambiguous') view.notices = [original, { ...original, id: 'other' }]
    if (kind === 'wrong-author') view.notices = [{ ...original, op: null }]
    if (kind === 'wrong-body') view.notices = [{ ...original, body: 'edited' }]
    assert.notEqual(publishBranch(task, connect()).status, 'confirmed')
    assert.deepEqual(journal.writes.map(w => w.kind), ['create', 'announce'])
  }
})

test('A successful write reply alone cannot confirm the final state', () => {
  const { journal, connect } = fixture()
  const status = publishBranch(task, connect(undefined, i => { if (i === 3) journal.view.notices = 'unknown' }))
  assert.deepEqual(status, { status: 'uncertain' })
  assert.equal(journal.writes.length, 2)
})

test('Branch-only pickup never requires notice history or posts. Changes to caller data cannot redirect it.', () => {
  const { journal, connect } = fixture()
  const local = { ...task, announce: false }
  journal.view.current = { ...local }
  delete journal.view.notices
  const result = publishBranch(local, connect(undefined, () => {
    local.announce = true
    local.project = 'somewhere/else'
    local.base = '1'.repeat(40)
  }))
  assert.deepEqual(result, { status: 'confirmed', plan: { branch: plan.branch, ref: plan.ref, base: task.base } })
  assert.deepEqual(journal.writes.map(w => w.kind), ['create'])
})

test('Readers do not consult the host. Pure supervision never confirms an autonomous effect.', () => {
  let calls = 0
  const destination = { observe() { calls++; throw new Error('read failed') } }
  assert.deepEqual(publishBranch({ ...task, role: 'reader' }, destination), { status: 'withheld' })
  assert.equal(calls, 0)
  assert.deepEqual(publishBranch(task, {}), { status: 'supervised', plan, next: 'inspect' })
  assert.deepEqual(publishBranch(task, destination), { status: 'uncertain' })
  assert.equal(calls, 1)
})

test('Another pickup winning the lock never adds a second ref or comment, including after a lost reply', () => {
  for (const race of [1, 2, 3]) {
    for (const loss of ['create', 'announce', undefined] as const) {
      const { journal, connect } = fixture()
      const outer = publishBranch(task, connect(undefined, round => {
        if (round === race) publishBranch(task, connect(loss))
      }))
      assert.deepEqual(outer, { status: 'confirmed', plan })
      assert.deepEqual(journal.writes.map(w => w.kind), ['create', 'announce'])
      assert.equal(journal.receipts.size, 2)
    }
  }
})

test('A later assignment cannot inherit the first receipt or repeat the write with another slug', () => {
  const { journal, connect } = fixture()
  assert.equal(publishBranch(task, connect('create')).status, 'uncertain')
  const successor = { ...task, holder: 'next', claimGeneration: '2' }
  const granted = claim({ repoId: task.repoId, workKey: task.workKey, scopes: [task.scope],
    holder: successor.holder, op: 'next', expectedGeneration: '1', ttlMs: 10, action: 'acquire' }, {
    transact: (_, apply) => apply(journal.claims, 11),
  })
  assert.deepEqual(granted, { generation: '2', expiresAtMs: 21 })
  journal.nowMs = 12
  journal.view.current = successor
  assert.equal(publishBranch(task, connect()).status, 'withheld')
  assert.equal(publishBranch(successor, connect()).status, 'withheld')
  journal.view.current = { ...successor, slug: 'somewhere-else' }
  journal.view.branch = null
  assert.equal(publishBranch(journal.view.current, connect()).status, 'uncertain')
  assert.deepEqual(journal.writes.map(w => w.kind), ['create'])
})
