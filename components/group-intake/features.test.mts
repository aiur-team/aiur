// Synthetic Linear pages. No network or write. A real tracker read supplies the revision to Intake.
import assert from 'node:assert/strict'
import test from 'node:test'
import { linearTracker, issueQuery, relationQuery } from '../group-tracker/src/linear.ts'
import { read } from '../group-tracker/src/tracker.ts'
import { proposalDigest, validateProposal, type Proposal } from './src/intake-policy.ts'

test('Extend a reviewed ticket only while its tracker revision and blocker evidence remain current', async () => {
  const project = 'project', id = '00000000-0000-4000-8000-000000000001'
  let updatedAt = '2026-01-01', lostPage = false
  const tracker = linearTracker({ organizationId: 'org', projectId: project, states: { first: 'open' },
    async query({ query, variables }) {
      assert.equal(query, variables.after ? relationQuery : issueQuery)
      if (variables.after && lostPage) throw Error('unavailable')
      const pageInfo = { hasNextPage: !variables.after, endCursor: variables.after ? null : 'page2' }
      const issue = { id, identifier: 'T-1', title: 'Restore a file', updatedAt, project: { id: project },
        state: { id: 'first' }, archivedAt: null, inverseRelations: { nodes: [], pageInfo } }
      return { data: { organization: { id: 'org' }, issue } }
    },
  })
  async function lookup() {
    const ticket = await read({ provider: 'linear', instance: 'org', project, nativeId: id, fields: ['title'] }, tracker)
    assert.equal(ticket.kind, 'ok')
    const item = { project, ref: ticket.ref, revision: ticket.revision, claim: null, overlap: ['restore'] }
    return { scope: [project], complete: ticket.coverage.prerequisites === 'complete', candidates: [item] }
  }
  const initial = await lookup(), actor = 'planner'
  const proposal: Proposal = { project, action: 'extend', target: initial.candidates[0].ref, needs: ['restore', 'autosave'] }
  const review = { actor, proposalDigest: proposalDigest(proposal), lookup: initial }
  const inspect = async () => validateProposal({ proposal, actor, review, fresh: await lookup() })
  const preview = await inspect()
  assert.ok(preview.kind === 'current' && preview.target?.expectedRevision === '2026-01-01')
  lostPage = true
  assert.equal((await inspect()).kind, 'incomplete')
  lostPage = false
  updatedAt = '2026-01-02'
  assert.equal((await inspect()).kind, 'stale')
})
