import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewForLanding } from '@aiur/review-policy/findings'
import { admitLanding } from '@aiur/merge-queue/admit'
import { allowsProtectedWrite, enqueueReviewed } from '@aiur/merge-queue/enqueue'
import { confirmLanding } from '@aiur/merge-queue/observe-landing'

const target = { repo: 'team/project', branch: 'main', base: 'B', policyRev: 'rules' }
const member = { pr: 8, head: 'H' }
const check = { name: 'suite', producer: 'ci' }

function request(reviewedHead, change = {}) {
  const { policy, review, scope, admission, merge } = change
  const approval = reviewForLanding({
    repository: target.repo, ...member, author: 'author', provenance: 'internal', linked: [], findings: [],
    policyRev: target.policyRev, policy: { repository: target.repo, revision: target.policyRev, threshold: 2,
      mode: 'required', humanOnly: true, owner: 'owner', humans: ['owner', 'peer'], tickets: [], ...policy },
    coverage: { reviews: true, findings: true, threads: true }, approvals: [{ by: 'owner', head: reviewedHead }], ...review,
  }, { ...target, queued: true, dropsOldApprovals: true, objections: [], ...scope })
  assert.equal(approval.kind, 'resolved')
  const identity = { ...target, ...member }
  return {
    key: 'submit', provider: 'native', generation: 4, mode: 'after_approval', method: 'squash',
    authorityRef: 'grant', proofRefs: ['review', 'job'], authorized: true, paused: false, ...merge,
    admission: { ...target, protected: true, current: true, enforced: true, writers: ['native'],
      actor: 'maintainer', principals: [], allowAuthorMerge: false, required: [check], ...admission,
      members: [{ ...member, draft: false, internal: true, author: 'author', carried: [],
        review: approval.receipt,
        checks: [{ ...identity, ...check, result: 'success' }] }] },
  }
}

async function recoverReviewedEntry() {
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
}

const off = { mode: 'off', humanOnly: false }
const worker = { approvals: [], attestedHead: 'H', handoffHead: 'H' }
const self = (change = {}) => request('old', { policy: off, review: worker, merge: { mode: 'automatic' }, ...change })

async function submit(plan, current = plan) {
  const journal = new Map(), inserted = []
  const result = await enqueueReviewed(plan, {
    provider: 'native', atomic: true, transact: decide => decide(journal),
    async enqueue(intent, allowed) {
      if (!allowed(current)) return { kind: 'refused', intent, complete: true }
      inserted.push(intent)
      return { kind: 'queued', intent, complete: true, entry: 'E' }
    },
    async lookup() { assert.fail('unexpected lookup') },
  })
  assert.equal(inserted.length, Number(result.kind === 'queued'))
  return result.kind
}

async function checkAdmissionPaths() {
  const plan = self()
  assert.equal(plan.admission.members[0].review.independentHuman, false)
  assert.equal(await submit(plan), 'queued')
  for (const mode of ['human', 'after_approval'])
    assert.equal(await submit(self({ merge: { mode } })), mode === 'human' ? 'preview' : 'blocked')
  for (const identity of [{ actor: 'Author' }, { principals: ['AUTHOR'] }]) {
    assert.equal(await submit(self({ admission: identity })), 'blocked')
    assert.equal(await submit(self({ admission: { ...identity, allowAuthorMerge: true } })), 'queued')
  }
  for (const provenance of ['external', 'fork', 'donor', 'unknown']) {
    const change = { ...worker, provenance, approvals: [{ by: 'owner', head: 'H' }] }
    // Even a caller misclassifying this PR as internal cannot clear the trusted provenance.
    assert.equal(await submit(self({ review: change })), 'blocked')
  }
  for (const change of [{ policy: { ...off, humanOnly: true } }, { scope: { objections: ['owner'] } },
    { review: { ...worker, handoffHead: 'old' } }, { review: { ...worker, attestedHead: 'old' } },
    { review: { ...worker, author: 'other' } }, { merge: { mode: 'automatic', authorized: false } }])
    assert.equal(await submit(self(change)), 'blocked')
  for (const build of [() => request('H'), self]) {
    const personal = build()
    personal.admission.writers = []
    assert.equal(admitLanding(personal.admission).path, 'protected PR for human review')
    assert.equal(await submit(personal), 'preview')
    personal.admission.members[0].carried = [9]
    assert.equal(await submit(personal), 'blocked')
  }
}

async function recheckAtInsertion() {
  const human = request('H', { merge: { mode: 'automatic' } })
  const another = request('H', { merge: { mode: 'automatic' }, review: { approvals: [{ by: 'peer', head: 'H' }] } })
  assert.equal(await submit(human), 'queued')
  assert.equal(await submit(human, another), 'refused')
  assert.equal(await submit(human, self()), 'refused')
  assert.equal(await submit(self(), human), 'refused')
  assert.equal(await submit(request('H', { scope: { objections: ['owner'] } })), 'blocked')
  for (const adjust of [
    p => { p.admission.members[0].head = 'next' },
    p => { p.admission.base = 'next' },
    p => { p.authorized = false },
    p => { p.admission.allowAuthorMerge = true },
    p => { p.mode = 'human' },
  ]) {
    const live = self()
    adjust(live)
    assert.equal(await submit(self(), live), 'refused')
  }
}

async function checkFamilyAtLanding() {
  const writer = { actor: 'author', principals: [], attempt: 'write', family: 'one', receipt: 'worker' }
  const reviewer = { actor: 'reviewer', principals: [], attempt: 'read', family: 'two', receipt: 'verdict',
    fresh: true, readOnly: true, authorized: true, approved: true }
  const proof = { ...member, repository: target.repo, policyRev: target.policyRev, branch: target.branch, base: target.base,
    author: 'author', complete: true, kind: 'model', evidenceRef: 'current-diff', writers: [writer], reviewer }
  const policy = { ...off, requireDifferentModel: true }
  const reviewed = (now = proof, other = {}) => self({ policy, review: { ...worker, modelReview: now }, ...other })
  const by = change => reviewed({ ...proof, reviewer: { ...reviewer, ...change } })
  const original = reviewed()
  assert.equal(original.admission.members[0].review.independentHuman, false)
  assert.equal(await submit(self({ policy })), 'blocked')
  assert.equal(await submit(reviewed(proof, { merge: { mode: 'after_approval' } })), 'blocked')
  assert.equal(await submit(reviewed(proof, { policy: { ...policy, humanOnly: true } })), 'blocked')
  assert.equal(await submit(reviewed(proof, { admission: { principals: ['Author'] } })), 'blocked')
  const delegated = { ...proof, writers: [{ ...writer, actor: 'builder' }] }
  assert.equal(await submit(reviewed(delegated, { admission: { principals: ['Builder'] } })), 'blocked')
  const byDelegate = { ...proof, writers: [{ ...writer, actor: 'builder', principals: ['caller'] }] }
  assert.equal(await submit(reviewed(byDelegate, { admission: { actor: 'Caller' } })), 'blocked')
  assert.equal(await submit(reviewed(byDelegate, { admission: { principals: ['CALLER'] } })), 'blocked')
  const objection = reviewed(proof, { scope: { objections: ['Reviewer'] } })
  assert.equal(await submit(objection), 'blocked')
  assert.equal(await submit(original, objection), 'refused')
  const writersOnly = { ...delegated, reviewer: undefined }
  assert.equal(await submit(reviewed(writersOnly, { policy: off })), 'queued')
  assert.equal(await submit(reviewed(writersOnly, { policy: off, admission: { principals: ['Builder'] } })), 'blocked')
  assert.equal(await submit(by({ family: 'one' })), 'blocked')
  assert.equal(await submit(by({ family: null })), 'blocked')
  assert.equal(await submit(by({ principals: ['author'] })), 'blocked')
  assert.equal(await submit(original, by({ actor: 'other' })), 'refused')

  const journal = new Map()
  const queued = await enqueueReviewed(original, {
    provider: 'native', atomic: true, transact: decide => decide(journal),
    async enqueue(intent, allowed) {
      assert.ok(Object.isFrozen(intent.reviews[0].decision.modelReview.writers))
      assert.equal(allowed(reviewed()), true)
      return { kind: 'queued', intent, entry: 'Q', complete: true }
    },
    async lookup() { assert.fail('unexpected recovery') },
  })
  assert.equal(queued.kind, 'queued')
  const saved = structuredClone(journal.get(original.key).intent)
  let writes = 0
  const land = live => {
    if (allowsProtectedWrite(saved, live)) writes++
  }
  const failed = reviewed()
  failed.admission.members[0].checks[0].result = 'failure'
  const changed = reviewed()
  changed.admission.members[0].head = 'other'
  for (const live of [failed, changed, objection, self(), reviewed(delegated), reviewed(byDelegate), by({ actor: 'other' }), by({ family: 'three' }),
    by({ receipt: 'changed' }), by({ attempt: 'new' }), by({ authorized: false }), by({ fresh: false }),
    reviewed({ ...proof, evidenceRef: 'changed' }), reviewed({ ...proof, base: 'old' }),
    reviewed({ ...proof, writers: [{ ...writer, receipt: 'other' }] }),
    reviewed(proof, { scope: { objections: ['owner'] } }), reviewed(proof, { merge: { authorized: false } }),
    reviewed(proof, { admission: { enforced: false } }), reviewed(proof, { admission: { principals: ['author'] } })])
    land(live)
  assert.equal(writes, 0)
  land(reviewed())
  assert.equal(writes, 1)
}

test('review policy and admission preserve authority through a lost reply, recheck and landing', async () => {
  await recoverReviewedEntry()
  await checkAdmissionPaths()
  await recheckAtInsertion()
  await checkFamilyAtLanding()
})
