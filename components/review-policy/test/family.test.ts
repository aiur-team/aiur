import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { inspect, type Plan } from '../../verify/src/evidence.ts'
import { checkTable } from '../../verify/src/table.ts'
import { chooseProvider } from '../../group-providers/choose.ts'
import { reviewForLanding, type FindingsInput } from '../findings.ts'

const target = { repository: 'o/r', pr: 3, head: 'H', author: 'writer', policyRev: 'P' }
const scope = { branch: 'main', base: 'B', queued: true, dropsOldApprovals: true, objections: [] }
const policy = {
  repository: 'o/r', revision: 'P', owner: 'owner', humans: ['owner'], tickets: [], threshold: 2,
  mode: 'off', humanOnly: false, requireDifferentModel: true,
} as const
const review = {
  ...target, policy, linked: [], provenance: 'internal', approvals: [], findings: [],
  coverage: { reviews: true, findings: true, threads: true }, attestedHead: 'H', handoffHead: 'H',
} as const
const writer = { actor: 'writer', principals: [] as string[], attempt: 'W', receipt: 'writer-run', family: 'code' }
const reviewer = {
  actor: 'reviewer', principals: [] as string[], attempt: 'R', receipt: 'review-run', family: 'other',
  approved: true, fresh: true, readOnly: true, authorized: true,
}
const evidence = {
  ...target, branch: 'main', base: 'B', evidenceRef: 'review/3', complete: true,
  kind: 'model' as const, writers: [writer], reviewer,
}

function approved(input: FindingsInput) {
  const result = reviewForLanding(input, scope)
  return result.kind === 'resolved' && result.receipt.approved
}

test('a worker handoff cannot substitute for the configured review of the actual model family', () => {
  assert.equal(approved({ ...review, modelReview: evidence }), true)
  assert.equal(approved(review), false)
  for (const family of [writer.family, null, ' ']) {
    assert.equal(approved({ ...review, modelReview: { ...evidence, reviewer: { ...reviewer, family } } }), false)
  }
})

test('the reviewer must differ from both writers, including the first', () => {
  const second = { ...writer, actor: 'second', attempt: 'S', receipt: 'second-run', family: 'design' }
  const proof = { ...evidence, writers: [writer, second] }
  assert.equal(approved({ ...review, modelReview: proof }), true)
  assert.equal(approved({ ...review, modelReview: { ...proof, reviewer: { ...reviewer, family: writer.family } } }), false)
  for (const family of [null, '  ']) {
    const writers = [writer, { ...second, family }]
    assert.equal(approved({ ...review, modelReview: { ...proof, writers } }), false, JSON.stringify(family))
  }
})

test('a service author outside the writer list cannot review its own change', () => {
  const author = 'service'
  const proof = { ...evidence, author }
  assert.equal(approved({ ...review, author, modelReview: proof }), true)
  const self = { ...proof, reviewer: { ...reviewer, actor: author } }
  assert.equal(approved({ ...review, author, modelReview: self }), false)
})

test('a trusted classification is required even for an entirely mechanical change', () => {
  const noModel = { ...target, branch: 'main', base: 'B', evidenceRef: 'mechanical', complete: true, kind: 'unassisted' as const }
  assert.equal(approved({ ...review, modelReview: noModel }), true)
  const contradictory = { ...noModel, writers: [writer] }
  assert.equal(approved({ ...review, modelReview: contradictory }), false)
  assert.equal(approved({ ...review, modelReview: { ...noModel, complete: false } }), false)
  assert.equal(approved({ ...review, modelReview: { ...noModel, head: 'old' } }), false)
  assert.equal(approved({ ...review, modelReview: { ...evidence, writers: [] } }), false)
  assert.equal(approved({ ...review, policy: { ...policy, requireDifferentModel: false } }), true)
  assert.equal(approved({ ...review, policy: { ...policy, requireDifferentModel: null as unknown as boolean } }), false)
})

test('all writer identities and the entire reviewed subject must agree', () => {
  for (const changed of [
    { head: 'old' }, { base: 'old' }, { pr: 4 }, { repository: 'different' }, { branch: 'other' }, { author: 'other' },
    { policyRev: 'old' }, { evidenceRef: '' }, { complete: false }, { writers: [{ ...writer, receipt: '' }] },
    { writers: [{ ...writer, family: null }] }, { writers: [writer, { ...writer, actor: 'second', attempt: 'S',
      family: reviewer.family, receipt: 'second-run' }] },
  ]) assert.equal(approved({ ...review, modelReview: { ...evidence, ...changed } }), false, JSON.stringify(changed))
  for (const changed of [
    { actor: 'Writer' }, { principals: ['WRITER'] }, { principals: [' '] }, { receipt: '' },
    { attempt: writer.attempt }, { receipt: writer.receipt }, { authorized: false }, { fresh: false },
    { readOnly: false }, { approved: false },
  ]) assert.equal(approved({ ...review, modelReview: { ...evidence, reviewer: { ...reviewer, ...changed } } }),
    false, JSON.stringify(changed))
})

for (const requireDifferentModel of [true, false])
test('service authors cannot hide a writer from approval or dismissal checks, family gate ' + requireDifferentModel, () => {
  const input = {
    ...review, author: 'service', modelReview: { ...evidence, author: 'service' },
    policy: { ...policy, mode: 'required' as const, humans: ['owner', 'writer'], requireDifferentModel },
    approvals: [{ by: 'writer', head: 'H' }],
  }
  assert.equal(approved(input), false)
  const dismissal = { by: 'writer', head: 'H', id: 'F', digest: 'D', rationale: 'resolved' }
  assert.equal(approved({ ...input, approvals: [{ by: 'owner', head: 'H' }],
    findings: [{ id: 'F', head: 'H', digest: 'D', risk: 2, binding: true, dismissal }] }), false)
})

test('without family comparison a known writer still needs current authorship, without a model review', () => {
  const modelReview = { ...evidence, writers: [{ ...writer, family: null }], reviewer: undefined }
  const current = { ...review, policy: { ...policy, requireDifferentModel: false }, modelReview }
  assert.equal(approved(current), true)
  assert.equal(approved({ ...current, modelReview: { ...modelReview, head: 'other' } }), false)
  assert.equal(approved({ ...current, policy }), false)
})

test('a current model review clears only its own requirement after a push', () => {
  const previous = { ...review, modelReview: evidence, policy: { ...policy, mode: 'required' as const },
    approvals: [{ by: 'owner', head: 'H' }] }
  const changed = { ...previous, head: 'H2', modelReview: { ...evidence, head: 'H2', evidenceRef: 'fresh',
    reviewer: { ...reviewer, receipt: 'new-run', attempt: 'R2' } } }
  assert.equal(approved(previous), true)
  assert.equal(approved(changed), false)
  const current = { ...changed, approvals: [{ by: 'owner', head: 'H2' }] }
  assert.equal(approved({ ...current, modelReview: evidence }), false)
  assert.equal(approved(current), true)
  assert.equal(approved({ ...current, coverage: { ...review.coverage, threads: false } }), false)
  assert.equal(approved({ ...current, findings: [{ id: 'F', digest: 'd', risk: 2, head: 'H2', binding: true }] }), false)
  assert.equal(approved({ ...current, provenance: 'donor', approvals: [{ by: 'reviewer', head: 'H2' }] }), false)
  assert.equal(approved({ ...changed, policy: { ...policy, humanOnly: true } }), false)
  assert.equal(approved({ ...changed, policy }), false, 'the earlier handoff is stale too')
})

// The host maps actual Runner receipts to these Models routes. A requested reviewer can differ from the actual one.
function route(id: string, model: string, family: string | null) {
  const result = chooseProvider({
    host: 'local', operation: 'review', minimum: 'medium',
    candidates: [{ route: { id, model, family, host: 'local', provider: 'broker', transport: 'service',
      account: 'login-' + id, billing: 'subscription', billingRef: 'plan' },
      granted: true, funding: 'funded', operations: ['review'], efforts: ['medium'] }],
  })
  assert.equal(result.status, 'chosen')
  return result.route
}

test('Verify · changing a display name and login cannot establish a new reviewer family', t => {
  const routes = {
    alias: route('second', 'writer-other-login', 'code'),
    missing: route('third', 'unknown', null),
    independent: route('fourth', 'reader', 'other'),
  }
  type Input = { actual: keyof typeof routes, shared: boolean, humanRequired: boolean, humanApproved: boolean }
  const rows: { label: string, input: Input, expected: string }[] = []
  for (const actual of ['alias', 'missing', 'independent'] as const) for (const shared of [false, true])
    for (const humanRequired of [false, true]) for (const humanApproved of [false, true]) {
      rows.push({ label: [actual, shared, humanRequired, humanApproved].join('/'), input: { actual, shared, humanRequired, humanApproved },
        expected: actual === 'independent' && !shared && (!humanRequired || humanApproved) ? 'eligible' : 'hold' })
    }
  const check = (useAlias: boolean) => ({ actual, shared, humanRequired, humanApproved }: Input) => {
    const observed = routes[actual]
    const family = useAlias && actual === 'alias' ? observed.model : observed.family
    return approved({ ...review, policy: { ...policy, humanOnly: humanRequired },
      approvals: humanApproved ? [{ by: 'owner', head: 'H' }] : [],
      modelReview: { ...evidence, writers: [{ ...writer, principals: ['operator'] }],
        reviewer: { ...reviewer, family, principals: shared ? ['Operator'] : [] } } }) ? 'eligible' : 'hold'
  }
  const digest = createHash('sha256')
  for (const path of ['../policy.ts', '../findings.ts', '../../group-providers/choose.ts'])
    digest.update(readFileSync(new URL(path, import.meta.url)))
  const plan: Plan = {
    project: 'aiur', subject: 'Review Policy', operation: 'reviewForLanding', environment: 'fixture',
    digest: digest.digest('hex'), harness: createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex'),
    method: 'typescript', checker: process.version, producer: 'local-comparison', cases: 24,
    rule: 'Require the actual independent family and every required human approval.',
    assumptions: 'Trusted canonical identities, current subject and verified worker receipts.',
    bounds: 'Three reviewer routes, two delegation relationships, two human policies and two approval states.',
    outside: 'Live authentication, the provider and actual landing.',
  }
  const table = { plan, rows, positive: 'independent/false/true/true',
    trace: { observationId: 'family', attempt: 'local', evidence: 'review' },
    control: { label: 'alias/false/false/false', wrong: 'eligible', run: check(true) } }
  const result = inspect(plan, [checkTable(table, check(false))])
  const fault = inspect(plan, [checkTable(table, check(true))])
  assert.equal(result.status, 'passed')
  assert.equal(result.checked, 24)
  assert.equal(fault.status, 'failed')
  assert.deepEqual(fault.failure, { input: table.control.label, expected: 'hold', actual: 'eligible' })
  t.diagnostic(JSON.stringify({ digest: plan.digest, harness: plan.harness, checked: result.checked, failure: fault.failure }))
})

test('the reviewer and every writer must disclose who they represent', () => {
  const delegated = { ...writer, actor: 'worker', principals: ['operator'] }
  const proof = { ...evidence, writers: [delegated] }
  assert.equal(approved({ ...review, modelReview: proof }), true)
  for (const principals of [[' OPERATOR '], ['worker']]) {
    assert.equal(approved({ ...review, modelReview: { ...proof, reviewer: { ...reviewer, principals } } }), false)
  }
  for (const principals of [undefined, [' '], Array(1)]) {
    const unknown = { ...writer, principals: principals as string[] }
    assert.equal(approved({ ...review, modelReview: { ...proof, writers: [unknown] } }), false)
  }
})

for (const requireDifferentModel of [true, false])
test('delegating a change cannot earn human approval or dismissal, family gate ' + requireDifferentModel, () => {
  const permission = { ...policy, mode: 'required' as const, humans: ['owner', 'manager'], requireDifferentModel }
  const modelReview = { ...evidence, writers: [{ ...writer, principals: ['MANAGER'] }] }
  const change = { ...review, policy: permission, modelReview }
  const finding = { id: 'F', digest: 'D', head: 'H', binding: true, risk: 2 as const }
  const dismissal = { ...finding, by: 'manager', rationale: 'fine' }
  assert.equal(approved({ ...change, approvals: [{ by: 'manager', head: 'H' }] }), false)
  assert.equal(approved({ ...change, approvals: [{ by: 'owner', head: 'H' }],
    findings: [{ ...finding, dismissal }] }), false)
  assert.equal(approved({ ...change, approvals: [{ by: 'owner', head: 'H' }] }), true)
})

test('the model verdict cannot be counted again as a human receipt', () => {
  const approval = { by: 'owner', head: 'H' }
  const modelReview = { ...evidence, reviewer: { ...reviewer, actor: 'Owner' } }
  const change = { ...review, policy: { ...policy, humanOnly: true }, approvals: [approval], modelReview }
  assert.equal(approved(change), false)
  const blocked = { id: 'F', digest: 'D', head: 'H', binding: true, risk: 2 as const }
  assert.equal(approved({ ...review, modelReview, findings: [{ ...blocked,
    dismissal: { ...blocked, ...approval, rationale: 'approved' } }] }), false)
})
