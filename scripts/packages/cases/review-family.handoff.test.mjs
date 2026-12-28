import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { chooseProvider } from '@aiur/group-providers/choose'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { fundedWorker } from '@aiur/group-runner/funded'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { openSession } from '@aiur/group-runner/session'
import { reviewForLanding } from '@aiur/review-policy/findings'
import { allowsProtectedWrite, enqueueReviewed } from '@aiur/merge-queue/enqueue'

const target = { repo: 'team/project', branch: 'main', base: 'B', policyRev: 'P' }
const member = { pr: 8, head: 'H' }
const author = 'service'
const check = { name: 'suite', producer: 'ci' }
const subject = { ...member, branch: target.branch, base: target.base, policyRev: target.policyRev, repository: target.repo, author }

// The provider and delegation records are synthetic. Runner owns admission, settings checks and readback.
async function worker(reservations, role, login, family, principals, changed = false) {
  const route = { id: login, account: login, host: 'local', provider: 'vendor', transport: 'native',
    billing: 'subscription', billingRef: 'plan', model: 'release-' + login, family }
  const grant = { route, granted: true, operations: [role], efforts: ['medium'], funding: 'funded' }
  const choice = chooseProvider({ host: route.host, minimum: 'medium', operation: role, candidates: [grant] })
  assert.equal(choice.status, 'chosen')
  const intent = { key: login, intentDigest: JSON.stringify([subject, role, login]) }
  const { attempt } = reserveAttempt(intent, reservations)
  const preview = { route: choice.route, login, generation: '1' }
  const hold = { attempt, effort: choice.effort, limitRef: 'limit-' + attempt }
  const decision = { ...hold, operation: role, preview, windows: ['week'] }
  const current = { ...preview, operations: [role], signedIn: true, granted: true }
  const live = { ...hold, current, events: [], held: true, fresh: true }
  const observed = structuredClone(live)
  if (changed) observed.current.route.family = 'different'
  const permissions = role === 'review' ? ['read'] : ['read', 'edit']
  let saved, answer
  const sessions = { transact(id, step) {
    assert.equal(id, attempt)
    const { result, save } = step(structuredClone(saved))
    if (save) saved = structuredClone(save)
    return result
  } }
  const funded = fundedWorker(decision, () => live, {
    async open() { return 'session-' + attempt },
    async find() { assert.fail('cannot resume another worker') },
    async receipts() { return [] },
    async deliver() { assert.fail('no guides') },
    async restrict(session, rules) {
      return { ...rules, role, session, revision: member.head, model: observed.current.route.model,
        effort: observed.effort, report: observed }
    },
    async turn(session, _, turn) {
      answer = { binding: turn.binding, session, disposition: 'Terminal', exit: 0, turn: 1, events: 'session',
        outcome: 'answer', answerRef: 'answer-' + attempt }
      return { output: role === 'review' ? 'approved' : 'written' }
    },
  })
  const binding = { ...funded.binding, role }
  const payload = { inputHash: JSON.stringify([subject, binding]), revision: member.head, limitRef: hold.limitRef, deadlineMs: 100 }
  assert.equal(reserveAttempt(intent, reservations, { attempt, payload }).admitted, true)
  const run = { binding, revision: member.head, step: role, required: [], optional: [], maxGuideBytes: 0,
    hosted: false, progressIntervalMs: 0, tools: { required: permissions, permitted: permissions },
    limits: { deadlineMs: 100, callsPerTurn: 1, turns: 1, spendCap: hold.limitRef } }
  const session = await openSession(run, funded.provider, sessions, () => 1)
  if (changed) {
    assert.equal(session.kind, 'unsupported')
    assert.equal(answer, undefined)
    return
  }
  assert.equal(session.kind, 'ready')
  const result = await session.turn(role)
  assert.equal(result.kind, 'done')
  return async (access = 'result', drift = false) => {
    const recovered = await recoverAttempt(intent.key, 0, {
      reservations, sessions, access: () => access,
      async lookup() {
        const record = { ...payload, ...structuredClone(answer) }
        if (drift) record.binding.model = 'replacement'
        if (access === 'status') { delete record.answerRef; delete record.outcome }
        return record
      },
      async cancel() { assert.fail('no cancellation during review') },
    })
    if (recovered.disposition !== 'Terminal' || recovered.exit !== 0 || recovered.outcome !== 'answer' ||
        recovered.attempt !== attempt || recovered.answerRef !== answer.answerRef) return
    const receipt = { actor: role, principals, family: observed.current.route.family, attempt, receipt: recovered.answerRef }
    return role === 'review' ? { ...receipt, approved: result.output === 'approved', fresh: true,
      authorized: true, readOnly: !permissions.includes('edit') } : receipt
  }
}

function request(writer, reviewer) {
  const proof = { ...subject, kind: 'model', complete: true, evidenceRef: 'verified-diff', writers: [writer], reviewer }
  const decision = reviewForLanding({
    ...subject, provenance: 'internal', findings: [], approvals: [], linked: [],
    policy: { repository: target.repo, revision: target.policyRev, threshold: 2, humans: ['owner'],
      mode: 'off', humanOnly: false, owner: 'owner', tickets: [], requireDifferentModel: true },
    coverage: { reviews: true, findings: true, threads: true }, modelReview: proof,
    attestedHead: member.head, handoffHead: member.head,
  }, { ...target, queued: true, dropsOldApprovals: true, objections: [] })
  assert.equal(decision.kind, 'resolved')
  return {
    key: 'proposal', provider: 'native', generation: 1, mode: 'automatic', method: 'squash',
    authorityRef: 'grant', proofRefs: ['current-check'], authorized: true, paused: false,
    admission: { ...target, protected: true, current: true, enforced: true, writers: ['native'],
      actor: 'maintainer', principals: [], allowAuthorMerge: false, required: [check],
      members: [{ ...member, draft: false, internal: true, author, carried: [], review: decision.receipt,
        checks: [{ ...target, ...member, ...check, result: 'success' }] }] },
  }
}

test('installed landing rechecks funded attempt receipts, delegation and the original review after restart', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const writer = await worker(db, 'writer', 'first', 'writer-family', ['builder'])
  const alias = await worker(db, 'review', 'second', 'writer-family', [])
  const delegated = await worker(db, 'review', 'third', 'other', ['Builder'])
  const reviewer = await worker(db, 'review', 'fourth', 'other', ['review-team'])
  const replacement = await worker(db, 'review', 'fifth', 'other', ['review-team'])
  await worker(db, 'review', 'sixth', 'other', [], true)
  const current = async (read = reviewer) => request(await writer(), await read())
  const journal = new Map()
  let inserts = 0
  const host = {
    provider: 'native', atomic: true, transact: decide => decide(journal),
    async enqueue(intent, allowed) {
      assert.ok(allowed(await current()))
      inserts++
      return { intent, kind: 'queued', entry: 'ticket', complete: true }
    },
    async lookup() { assert.fail('no duplicate submission') },
  }
  const proposed = await current()
  for (const read of [alias, delegated, () => reviewer('status'), () => reviewer('result', true)]) {
    assert.equal((await enqueueReviewed(await current(read), host)).kind, 'blocked')
  }
  assert.equal(inserts, 0)
  assert.equal((await enqueueReviewed(proposed, host)).kind, 'queued')
  assert.equal(inserts, 1)
  const saved = JSON.parse(JSON.stringify(journal.get(proposed.key).intent))
  const newReview = await current(replacement)
  assert.ok(newReview.admission.members[0].review.approved)
  const newPrincipal = request({ ...await writer(), principals: ['other-builder'] }, await reviewer())
  assert.ok(newPrincipal.admission.members[0].review.approved)
  for (const live of [newReview, newPrincipal, await current(alias), await current(delegated),
    await current(() => reviewer('status')), await current(() => reviewer('result', true))]) {
    assert.equal(allowsProtectedWrite(saved, live), false)
  }
  assert.equal(allowsProtectedWrite(saved, await current()), true)
})
