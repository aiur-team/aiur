// Follow reviewed changes through target admission and a failed batch on recorded checks.
// These are previews. No queue request, rerun, approval or merge is sent.
import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateReview, type ReviewInput } from '../review-policy/policy.ts'
import { observeTip } from '../main-branch-health/src/observe.ts'
import { health } from '../main-branch-health/src/health.ts'
import { admitLanding, planProbes, type Admission } from './src/admit.ts'

const target = { repo: 'org/project', branch: 'main', base: 'stable', policyRev: 'r1' }
const build = { name: 'test', producer: 'ci' }
const policy = { repository: target.repo, revision: target.policyRev, mode: 'required',
  humanOnly: false, owner: 'owner', humans: ['owner', 'reviewer'], tickets: [] } as const

function candidate(pr: number, changes: Partial<ReviewInput> = {}): Admission['members'][number] {
  const head = 'h' + pr
  const input: ReviewInput = { repository: target.repo, pr, head, policyRev: target.policyRev, policy,
    linked: [], author: 'writer', provenance: 'internal', coverage: { reviews: true, threads: true, findings: true },
    approvals: [{ by: 'reviewer', head }], ...changes }
  const decision = evaluateReview(input)
  assert.equal(decision.kind, 'resolved')
  const revision = { ...target, pr, head }
  const approved = decision.reasons.length === 0
  return { pr, head, draft: false, internal: input.provenance === 'internal', author: input.author, carried: [],
    // A trusted host must also bind the decision to its original branch and
    // base. evaluateReview currently sees neither. Keep that receipt fixed.
    review: { repo: decision.repository, pr: decision.pr, head: decision.head, policyRev: decision.policyRev,
      branch: target.branch, base: target.base, approved, independentHuman: approved && decision.requiresHuman },
    checks: [{ ...revision, ...build, result: 'success' }] }
}
const input: Admission = { ...target, current: true, protected: true, required: [build], writers: ['native'],
  enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false, members: [1, 2, 3, 4].map(pr => candidate(pr)) }

test('A review cannot clear a changed head. Even a reviewed donor draft cannot enter this internal queue.', () => {
  const check = (member: Admission['members'][number]) => admitLanding({ ...input, members: [member] }).kind
  assert.equal(check(candidate(1)), 'preview')
  assert.equal(admitLanding({ ...input, base: 'other' }).kind, 'stale')
  assert.equal(check({ ...candidate(1), head: 'fix' }), 'stale')
  assert.equal(check(candidate(1, { approvals: [{ by: 'writer', head: 'h1' }] })), 'blocked')
  const donor = candidate(1, { provenance: 'donor', approvals: [{ by: 'owner', head: 'h1' }] })
  assert.equal(donor.review.approved, true)
  assert.equal(check({ ...donor, draft: true }), 'blocked')
  assert.equal(check(donor), 'blocked')
  // The current preview has no landing authority for a self-review. #9115
  // will need to distinguish the trusted policy path from a human approval.
  const self = candidate(1, { policy: { ...policy, mode: 'off' }, approvals: [], attestedHead: 'h1', handoffHead: 'h1' })
  assert.equal(self.review.approved, true)
  assert.equal(self.review.independentHuman, false)
  assert.equal(check(self), 'blocked')
})

test('Split a reproduced batch on a healthy base only. A later red check, lost page or moving head stops probes.', async () => {
  const frozen = admitLanding(input)
  assert.equal(frozen.kind, 'preview')
  const repeatedFailure = [frozen.members]
  const rule = { kind: 'check', context: build.name, producer: build.producer } as const
  async function split(last: string | null, current = input) {
    const seen = await observeTip({ repo: target.repo, branch: target.branch, tip: target.base }, {
      async tip() { return target.base },
      async policy() { return { revision: target.policyRev, required: [rule] } },
      async page(kind, repo, sha, cursor) {
        assert.deepEqual([kind, repo, sha], ['check', target.repo, target.base])
        if (!cursor) return { rows: [{ ...rule, sha, attempt: 'one', order: 1, result: 'success' }], next: '2' }
        return last === null ? null : { rows: [{ ...rule, sha, attempt: 'two', order: 2, result: last }] }
      },
      now: () => 40,
    })
    assert.equal(seen.kind, 'observed')
    const base = health(seen.snapshot)
    return planProbes(frozen, admitLanding(current), repeatedFailure, 2, base.verdict === 'pass')
  }
  assert.deepEqual((await split('success')).map(half => half.map(m => m.pr)), [[1, 2], [3, 4]])
  assert.deepEqual(await split('failure'), [])
  assert.deepEqual(await split(null), [])
  assert.deepEqual(await split('success', { ...input, base: 'moved' }), [])
})

test('a green merge group on the landed SHA cannot start probes before the target passes', async () => {
  const frozen = admitLanding(input)
  assert.equal(frozen.kind, 'preview')
  const trigger = { workflow: 'ci', event: 'push', ref: 'refs/heads/main' }
  const rule = { kind: 'check', context: build.name, producer: build.producer, trigger } as const
  const queued = { ...rule, sha: target.base, trigger: { ...trigger, event: 'merge_group' },
    attempt: 'queue', result: 'success' }
  for (const result of [null, 'queued', 'failure', 'success']) {
    const rows = result ? [queued, { ...rule, sha: target.base, attempt: 'target', result }] : [queued]
    const read = await observeTip({ repo: target.repo, branch: target.branch, tip: target.base }, {
      async tip() { return target.base },
      async policy() { return { revision: target.policyRev, required: [rule] } },
      async page() { return { rows, total: rows.length } },
      now: () => 40,
    })
    assert.equal(read.kind, 'observed')
    const probes = planProbes(frozen, frozen, [frozen.members], 2, health(read.snapshot).verdict === 'pass')
    assert.equal(probes.length, result === 'success' ? 2 : 0)
  }
})
