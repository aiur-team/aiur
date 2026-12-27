import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateReview } from '@aiur/review-policy/policy'
import { enqueueReviewed } from '@aiur/merge-queue/enqueue'
import { confirmLanding } from '@aiur/merge-queue/observe-landing'

const target = { repo: 'team/project', branch: 'main', base: 'B', policyRev: 'rules' }
const member = { pr: 8, head: 'H' }
const check = { name: 'suite', producer: 'ci' }

function request(reviewedHead) {
  const review = evaluateReview({
    repository: target.repo, ...member, author: 'author', provenance: 'internal', linked: [],
    policyRev: target.policyRev, policy: { repository: target.repo, revision: target.policyRev,
      mode: 'required', humanOnly: true, owner: 'owner', humans: ['owner'], tickets: [] },
    coverage: { reviews: true, findings: true, threads: true }, approvals: [{ by: 'owner', head: reviewedHead }],
  })
  assert.equal(review.kind, 'resolved')
  const approved = review.requiresHuman && review.reasons.length === 0
  const identity = { ...target, ...member }
  return {
    key: 'submit', provider: 'native', generation: 4, mode: 'after_approval', method: 'squash',
    authorityRef: 'grant', proofRefs: ['review', 'job'], authorized: true, paused: false,
    admission: { ...target, protected: true, current: true, enforced: true, writers: ['native'],
      actor: 'maintainer', principals: [], allowAuthorMerge: false, required: [check],
      members: [{ ...member, draft: false, internal: true, author: 'author', carried: [],
        review: { ...identity, approved, independentHuman: approved },
        checks: [{ ...identity, ...check, result: 'success' }] }] },
  }
}

test('a reviewed head enters once after a lost reply and lands only with the tested group tree', async () => {
  // Simulate the protected host and reopen its local journal. No provider calls.
  const sends = [], reads = []
  let journal = new Map(), entry
  const host = {
    provider: 'native', atomic: true, transact: decide => decide(journal),
    async enqueue(intent, allowed) {
      sends.push(intent)
      if (!allowed(request('H'))) return { intent, complete: true, kind: 'refused' }
      entry = { intent: structuredClone(intent), complete: true, kind: 'queued', entry: 'E' }
      throw Error('reply lost after insertion')
    },
    async lookup(intent) {
      reads.push(intent)
      return structuredClone(entry)
    },
  }
  assert.equal((await enqueueReviewed(request('old'), host)).kind, 'blocked')
  assert.equal(sends.length, 0)
  assert.equal((await enqueueReviewed(request('H'), host)).kind, 'uncertain')
  assert.equal(Object.isFrozen(sends[0]), true)
  assert.equal(sends[0].action, 'merge_queue')
  assert.equal(sends[0].bypassRules, false)
  journal = structuredClone(journal)
  const queued = await enqueueReviewed(request('H'), host)
  assert.equal(queued.kind, 'queued')
  assert.equal(queued.entry, 'E')
  assert.deepEqual(sends, [entry.intent])
  assert.deepEqual(reads, [entry.intent])

  const submission = { ...queued.intent, entry: queued.entry }
  const route = { kind: 'group', sha: 'group', entries: ['E'] }
  const mappings = [{
    test: { request: submission, members: [member], tree: 'tested', route, authorized: true, result: 'success' },
    association: { ...target, members: [member], route, commit: 'S' },
  }]
  const confirm = tree => confirmLanding(submission, {
    history: { ...target, tip: 'S', path: [{ parent: 'B', commit: 'S', tree }] }, mappings,
  })
  assert.equal(confirm('other').kind, 'uncertain')
  const landed = confirm('tested')
  assert.equal(landed.kind, 'landed')
  assert.equal(landed.commit, 'S')
  assert.deepEqual(landed.verifiedMembers, [member])
})
