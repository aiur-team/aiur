// A simulated merge caller asks for the review decision twice: when it plans, and in the step that lands.
// The review, evidence and admission code is real. Policy, people, checks and the queue are simulated. Nothing is merged.
import assert from 'node:assert/strict'
import test from 'node:test'
import { admitLanding, type Admission } from '../../merge-queue/src/admit.ts'
import { verify, type Inspection, type Receipt } from '../../pr-evidence-check/src/verify.ts'
import { reviewForLanding, type Finding, type FindingsInput } from '../findings.ts'

/** Everything the caller reads about one pull request at one moment. */
type Facts = {
  review: FindingsInput
  objections: readonly string[] // people whose request for changes is open on this pull request
  checks: Inspection
  planned: { branch: string, base: string } // the target that the review and checks were made for
  target: Omit<Admission, 'members' | 'required'>
  carried: readonly number[] | null
  dropsOldApprovals: boolean // the host removes an approval when the head changes
}
type Answer = { lands: boolean, by?: 'human' | 'self-review', reasons: string[] }

/** What this caller would do on one set of facts. The review rules stay in the evaluator, and nothing here repeats them. */
function answer({ review, objections, checks, planned, target, carried, dropsOldApprovals }: Facts, evaluate?: typeof reviewForLanding): Answer {
  const no = (...reasons: string[]): Answer => ({ lands: false, reasons })
  let decision: ReturnType<typeof reviewForLanding> | undefined
  try { decision = evaluate?.(review, { ...planned, queued: !!target.writers?.length, dropsOldApprovals, objections }) } catch { /* no decision */ }
  if (decision?.kind !== 'resolved') return no('No review decision')
  const { repo: repository, pr, head, policyRev } = decision.receipt, report = verify(checks)
  if (report === 'invalidEvidence' || report.head !== head || checks.repo !== repository || checks.pr !== pr || checks.policyRev !== policyRev)
    return no('The checks are not for the reviewed revision')
  const reasons = [...decision.reasons,
    ...[...report.missing, ...report.stale, ...report.failed, ...report.unknown].map(name => 'Not passed: ' + name)]
  if (reasons.length) return no(...reasons)

  const at = { repo: repository, ...planned, policyRev, pr, head }
  const member = { pr, head, draft: false, internal: review.provenance === 'internal', author: review.author, carried,
    review: decision.receipt,
    checks: checks.required.map(({ context, producer }) => ({ ...at, name: context, producer, result: 'success' })) }
  const admitted = admitLanding({ ...target, required: checks.required.map(({ context, producer }) => ({ name: context, producer })), members: [member] })
  if (admitted.kind !== 'preview') return no(admitted.reason)
  return { lands: true, by: decision.receipt.independentHuman ? 'human' : 'self-review', reasons }
}

/** Compare the direct path, which trusts the saved answer, with a caller that reads everything again as it lands. */
function compareLanding(saved: Facts, live: Facts | null, evaluate: typeof reviewForLanding | undefined = reviewForLanding) {
  const direct = answer(saved, reviewForLanding), now = live ? answer(live, evaluate) : { lands: false, reasons: ['The current facts are unreadable'] }
  const moved = live && live.review.head !== saved.review.head
  // The request names one head. Another approved head needs its own request.
  return { direct, fresh: moved && now.lands ? { lands: false, reasons: ['The request was for another head'] } : now }
}

const policy = { repository: 'o/r', revision: 'r1', mode: 'required', humanOnly: false, owner: 'owner', humans: ['owner', 'reviewer', 'writer'], tickets: [], threshold: 2 } as const
const tests = { kind: 'check', context: 'tests', producer: 'ci', scope: 'commit' } as const
const green: Receipt = { repo: 'o/r', kind: 'check', context: 'tests', producer: 'ci', sha: 'A', attempt: 'one', order: 1, result: 'success' }
const finding: Finding = { id: 'F', head: 'A', risk: 2, binding: false, digest: 'd' }

type Change = { review?: Partial<FindingsInput>, policy?: Partial<FindingsInput['policy']>, checks?: Partial<Inspection>, target?: Partial<Facts['target']> } &
  Partial<Pick<Facts, 'objections' | 'carried' | 'dropsOldApprovals' | 'planned'>>
/** Facts for one head with a current approval, a self-review, a handoff and green checks. */
function facts(head = 'A', change: Change = {}): Facts {
  const { review, policy: rules, checks, target, ...rest } = change, policyRev = rules?.revision ?? 'r1'
  return {
    review: { repository: 'o/r', pr: 7, head, policyRev, policy: { ...policy, ...rules }, linked: [], author: 'writer', provenance: 'internal',
      coverage: { reviews: true, threads: true, findings: true }, approvals: [{ by: 'reviewer', head }], attestedHead: head, handoffHead: head, findings: [], ...review },
    checks: { repo: 'o/r', pr: 7, head, scopeHash: 's', policyRev, required: [tests], checksComplete: true, evidence: [{ ...green, sha: head }], ...checks },
    target: { repo: 'o/r', branch: 'main', base: 'M', policyRev, current: true, protected: true, writers: ['native'], enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false, ...target },
    objections: [], planned: { branch: 'main', base: 'M' }, carried: [], dropsOldApprovals: true, ...rest,
  }
}
const off = { mode: 'off' } as const
const human = { lands: true, by: 'human', reasons: [] }, self = { lands: true, by: 'self-review', reasons: [] }
const needsHuman = 'Independent human approval required on this head', refused = (...reasons: string[]) => ({ lands: false, reasons })
const fresh = (live: Facts, saved = facts()) => compareLanding(saved, live).fresh

test('an approval at A does not land B, and without an evaluator nothing lands', () => {
  const pushed = facts('B', { review: { approvals: [{ by: 'reviewer', head: 'A' }] } })
  assert.deepEqual(compareLanding(facts(), pushed), { direct: human, fresh: refused(needsHuman) })
  assert.deepEqual(fresh(facts()), human)
  // B is approved and green too, but this request was for A.
  assert.deepEqual(fresh(facts('B')), refused('The request was for another head'))
  assert.deepEqual(fresh(facts('B'), facts('B')), human)
  for (const rules of [{}, off]) {
    const live = facts('A', { policy: rules })
    assert.deepEqual(answer(live), refused('No review decision'))
    assert.deepEqual(compareLanding(live, live, () => { throw new Error('offline') }).fresh, refused('No review decision'))
    assert.deepEqual(fresh(facts('A', { policy: rules, review: { coverage: { reviews: true, threads: false, findings: true } } })), refused('No review decision'))
    assert.equal(compareLanding(live, null).fresh.lands, false)
  }
})

test('the same findings block under both policies, and only a listed person or an allowed self-review clears the rest', () => {
  assert.deepEqual([fresh(facts()), fresh(facts('A', { policy: off }))], [human, self])
  const dismissal = { by: 'reviewer', id: 'F', head: 'A', digest: 'd', rationale: 'The input is a constant.' }
  for (const rules of [{}, off]) {
    assert.equal(fresh(facts('A', { policy: rules, review: { findings: [finding] } })).lands, false)
    assert.equal(fresh(facts('A', { policy: rules, review: { findings: [{ ...finding, dismissal }] } })).lands, true)
  }
  // A fresh model review and the resumed writer both approve. Neither is the required person.
  const approvals = [{ by: 'review-model', head: 'A' }, { by: 'writer', head: 'A' }]
  assert.deepEqual(fresh(facts('A', { review: { approvals } })), refused(needsHuman))
  assert.deepEqual(fresh(facts('A', { policy: off, review: { approvals } })), self)
  assert.deepEqual(fresh(facts('A', { policy: off, review: { attestedHead: 'old' } })), refused('Worker self-review required on this head'))
  assert.deepEqual(fresh(facts('A', { policy: off, review: { handoffHead: undefined } })), refused('Worker handoff required on this head'))
  // Outside work never takes the self-review path, and the internal queue refuses it even with the owner's approval.
  assert.equal(fresh(facts('A', { policy: off, review: { provenance: 'fork' } })).lands, false)
  assert.equal(fresh(facts('A', { review: { provenance: 'fork', approvals: [{ by: 'owner', head: 'A' }] } })).lands, false)
})

test('another spelling of the author approves nothing', () => {
  for (const [author, by] of [['Reviewer', 'reviewer'], [' REVIEWER', 'reviewer'], ['OWNER', 'owner']])
    assert.deepEqual(fresh(facts('A', { review: { author, approvals: [{ by, head: 'A' }] } })), refused(needsHuman))
  for (const rules of [{}, off]) for (const target of [{ actor: 'Writer' }, { principals: ['team', ' writer '] }]) {
    assert.equal(fresh(facts('A', { policy: rules, target })).lands, false)
    assert.equal(fresh(facts('A', { policy: rules, target: { ...target, allowAuthorMerge: true } })).lands, true)
  }
})

test('at the same head a stricter policy, a removed reviewer or an open objection stops the landing', () => {
  const saved = facts('A', { policy: off })
  const strict = facts('A', { policy: { revision: 'r2', humans: ['owner'] } })
  assert.deepEqual(compareLanding(saved, strict), { direct: self, fresh: refused(needsHuman) })
  assert.deepEqual(fresh(facts('A', { policy: { revision: 'r2', humans: ['owner'] }, review: { approvals: [{ by: 'owner', head: 'A' }] } }), saved), human)
  // Checks from before the policy change do not count for the new policy.
  assert.deepEqual(fresh(facts('A', { policy: { revision: 'r2' }, checks: { policyRev: 'r1' } }), saved), refused('The checks are not for the reviewed revision'))
  for (const rules of [{}, off]) {
    // A listed author cannot approve, but can hold the work. Somebody without a role cannot.
    for (const by of ['owner', 'writer']) assert.deepEqual(fresh(facts('A', { policy: rules, objections: [by] })), refused('Changes requested by ' + by))
    assert.equal(fresh(facts('A', { policy: rules, objections: ['passer-by'] })).lands, true)
  }
})

test('the newest required check of this head decides under both policies, in any order', () => {
  const name = 'Not passed: ' + JSON.stringify(['check', 'tests', 'ci'])
  for (const rules of [{}, off]) {
    for (const result of ['failure', 'pending', 'cancelled']) {
      const list = [green, { ...green, attempt: 'two', order: 2, result }, { ...green, context: 'optional', attempt: 'three' }]
      for (const evidence of [list, [...list].reverse()])
        for (let sweep = 0; sweep < 2; sweep++) assert.deepEqual(fresh(facts('A', { policy: rules, checks: { evidence } })), refused(name))
      assert.equal(fresh(facts('A', { policy: rules, checks: { evidence: [...list, { ...green, attempt: 'four', order: 4 }] } })).lands, true)
    }
    for (const checks of [{ evidence: [] }, { checksComplete: false }, { evidence: [{ ...green, sha: 'B' }] }, { evidence: [{ ...green, producer: 'upload' }] }])
      assert.deepEqual(fresh(facts('A', { policy: rules, checks })), refused(name))
    for (const checks of [{ head: 'B', evidence: [{ ...green, sha: 'B' }] }, { pr: 8 }, { repo: 'o/fork', evidence: [{ ...green, repo: 'o/fork' }] }, { required: [] }])
      assert.deepEqual(fresh(facts('A', { policy: rules, checks })), refused('The checks are not for the reviewed revision'))
  }
})

test('a queue that keeps old approvals, a moved base or an unselected parent stops the landing', () => {
  assert.deepEqual(fresh(facts('A', { dropsOldApprovals: false })), refused('The queue keeps old approvals'))
  assert.deepEqual(fresh(facts('A', { dropsOldApprovals: false, target: { writers: [] } })), human, 'a person lands a protected pull request')
  assert.deepEqual(fresh(facts('A', { dropsOldApprovals: false, policy: off })), self)
  for (const rules of [{}, off]) {
    const changes: Change[] = [{ target: { base: 'N' } }, { target: { branch: 'release' } }, { target: { current: false } }, { target: { protected: false } }, { target: { writers: ['external'] } }, { target: { writers: null } }, { target: { enforced: false } }, { carried: [6] }, { carried: null }]
    for (const change of changes)
      assert.equal(fresh(facts('A', { policy: rules, ...change })).lands, false, JSON.stringify(change))
    // After the base moved, evidence for the new combination is needed. Then it lands.
    assert.equal(fresh(facts('A', { policy: rules, target: { base: 'N' }, planned: { branch: 'main', base: 'N' } })).lands, true)
  }
})

test('thirty looks at an approval by the author alone give one unchanged reason and no landing', () => {
  const live = facts('A', { review: { approvals: [{ by: 'writer', head: 'A' }] } })
  assert.deepEqual(new Set(Array.from({ length: 30 }, () => JSON.stringify(fresh(live)))), new Set([JSON.stringify(refused(needsHuman))]))
})

test('an owner objection survives a narrower reviewer list and incomplete inputs give no receipt', () => {
  const restricted = { ...off, humans: ['reviewer'] }
  const objection = facts('A', { policy: restricted, objections: [' Owner '] })
  assert.equal(fresh(objection).lands, false)
  const { review, planned } = objection
  const scope = { ...planned, queued: true, dropsOldApprovals: true, objections: [] }
  for (const patch of [{ linked: undefined }, { author: '' }, { policy: { ...review.policy, humans: [null] } },
    { policy: { ...review.policy, tickets: undefined } }, { approvals: [null] }]) {
    assert.deepEqual(reviewForLanding({ ...review, ...patch } as unknown as FindingsInput, scope), { kind: 'incompleteEvidence' })
  }
})
