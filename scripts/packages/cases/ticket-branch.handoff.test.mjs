import assert from 'node:assert/strict'
import test from 'node:test'
import { claim } from '@aiur/work-claims/claim'
import { planBranch, publishBranch } from '@aiur/group-tickets/branch'

test('Only a live writer can publish the installed Tickets branch and one issue link', () => {
  const task = {
    project: 'example/shop', repoId: '7', issue: '32', issueId: '118', generation: 'open',
    workKey: '32', holder: 'agent', claimGeneration: '1', scope: 'docs', role: 'writer',
    target: 'main', base: 'a'.repeat(40), slug: 'shipping', announce: true,
  }
  const claims = { leases: new Map(), receipts: new Map() }
  const view = { current: task, branch: null, notices: [], claims, receipts: new Map(), nowMs: 2, access: 'publish' }
  const writes = []
  const destination = {
    transact(_, effect, visit) {
      return visit({ ...view, write(action) {
        assert.equal(effect.op, action.op)
        writes.push(action.kind)
        if (action.kind === 'create') view.branch = { op: action.op, ref: action.ref, head: action.base }
        else view.notices.push({ id: '11', op: action.op, issueId: action.issueId, body: action.body })
      } })
    },
  }
  assert.equal(publishBranch(task, destination).status, 'withheld')
  assert.deepEqual(writes, [])
  const grant = claim({ repoId: task.repoId, workKey: task.workKey, scopes: [task.scope], holder: task.holder,
    op: 'writer', expectedGeneration: '0', action: 'acquire', ttlMs: 20 }, {
    transact(id, visit) { assert.equal(id, task.repoId); return visit(claims, view.nowMs) },
  })
  assert.deepEqual(grant, { generation: task.claimGeneration, expiresAtMs: 22 })
  const plan = planBranch(task)
  for (let i = 0; i < 2; ++i) assert.deepEqual(publishBranch(task, destination), { status: 'confirmed', plan })
  assert.equal(view.branch.head, task.base)
  assert.equal(view.notices[0].body, plan.message)
  assert.deepEqual(writes, ['create', 'announce'])
})
