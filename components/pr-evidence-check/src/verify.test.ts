import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { verify, type Inspection, type Receipt, type Requirement } from './verify.ts'
import { evaluateReview } from '../../review-policy/policy.ts'
import { admitLanding } from '../../merge-queue/src/admit.ts'
import { inspect, type Plan } from '../../verify/src/evidence.ts'
import { checkTable } from '../../verify/src/table.ts'

const subject = { repo: 'owner/game', pr: 7, head: 'B', scopeHash: 'routes-v2', policyRev: 'P' }
const tests: Requirement = { kind: 'check', context: 'tests', producer: 'ci', scope: 'commit' }
const design: Requirement = { kind: 'artifact', context: 'visual', producer: 'ci', scope: 'pr', checkRef: 'both-widths', digest: 'D' }
const build: Requirement = { ...tests, context: 'build' }
const green: Receipt = { repo: subject.repo, sha: subject.head, kind: 'check', producer: 'ci',
  context: 'tests', attempt: 'a', result: 'success', order: 1 }
const photo: Receipt = { ...green, kind: 'artifact', context: 'visual', pr: 7, scopeHash: 'routes-v2',
  policyRev: 'P', checkRef: 'both-widths', digest: 'D' }
const later: Receipt = { ...photo, attempt: 'b', order: 2 }
const shot = '["artifact","visual","ci"]', testId = '["check","tests","ci"]'

function input(required: Requirement[], evidence: Receipt[]): Inspection {
  return { ...subject, required, evidence, checksComplete: true }
}

function report(data: Inspection) {
  const result = verify(data)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('a shared commit supports the tests, an old image is stale and lint cannot satisfy build', () => {
  const evidence = [{ ...green, pr: 18 }, { ...photo, sha: 'A' }, { ...green, context: 'lint' }]
  const request = input([tests, design, build], evidence)
  const before = structuredClone(request)
  assert.deepEqual(report(request), {
    head: 'B', satisfied: [testId], missing: ['["check","build","ci"]'], stale: [shot], failed: [], unknown: [],
  })
  assert.deepEqual(request, before)
  assert.deepEqual(report(input([tests, design], [green, photo])).satisfied, [testId, shot])
})

test('a failed test, cancelled run, incomplete listing and absent job have different evidence', () => {
  const one = (result: string) => report(input([tests], [{ ...green, result }]))
  assert.deepEqual(one('failure').failed, [testId])
  assert.deepEqual(one('cancelled').failed, [])
  assert.deepEqual(one('cancelled').unknown, [testId])
  assert.deepEqual(one('cancelled').reasons, [{ requirement: testId, reason: 'cancelled' }])
  for (const state of ['queued', 'timed_out', 'skipped', 'neutral', 'unknown']) {
    assert.deepEqual(one(state).unknown, [testId])
  }
  const incomplete = report({ ...input([tests, design], [green]), checksComplete: false })
  assert.deepEqual(incomplete.unknown, [testId, shot])
  assert.deepEqual(incomplete.missing, [])
  assert.deepEqual(report(input([tests], [])).missing, [testId])
})

test('trusted upload, duplicate test and worker prose cannot establish a required visual check', () => {
  const upload = { ...photo, producer: 'upload', workerReport: { result: 'success', producer: 'ci' } }
  const seen = report(input([tests, design], [green, { ...green }, upload]))
  assert.deepEqual(seen.satisfied, [testId])
  assert.deepEqual(seen.missing, [shot])
  for (const digest of [undefined, '', ' ']) {
    assert.deepEqual(report(input([{ ...design, digest }], [photo])).unknown, [shot])
    assert.deepEqual(report(input([design], [{ ...photo, digest }])).unknown, [shot])
  }
  assert.equal(verify(input([tests, design], [green, { ...photo, digest: 'other' }])), 'invalidEvidence')
})

test('a PR result requires the selected repository, policy, scope and approved comparison', () => {
  for (const change of [{ repo: 'fork/game' }, { pr: 8 }, { context: 'lint' }, { kind: 'check' as const }])
    assert.deepEqual(report(input([design], [{ ...photo, ...change }])).missing, [shot])
  for (const field of ['scopeHash', 'policyRev', 'checkRef']) {
    assert.deepEqual(report(input([design], [{ ...photo, [field]: 'outdated' }])).stale, [shot])
    assert.deepEqual(report(input([design], [{ ...photo, [field]: undefined }])).unknown, [shot])
    assert.deepEqual(report(input([design], [photo, { ...later, result: 'failure', [field]: 'old' }])).failed, [])
  }
  const nested = { ...design, context: 'visual/mobile', checkRef: 'small' }
  assert.deepEqual(report(input([design, nested], [photo])).missing, ['["artifact","visual/mobile","ci"]'])
})

test('incomplete identities, unordered retries and contradictory observations cannot expose earlier green', () => {
  const uncertain = [
    { order: undefined }, { order: 1 }, { order: -1 }, { order: NaN }, { order: 1.5 },
    { attempt: '' }, { attempt: 'a' }, { sha: '' }, { pr: undefined }, { pr: 0 }, { producer: ' ' },
    { repo: '' }, { context: '' }, { kind: undefined },
  ]
  for (const change of uncertain) {
    const next = { ...later, ...change } as Receipt
    for (const rows of [[photo, next], [next, photo]]) assert.deepEqual(report(input([design], rows)).unknown, [shot])
  }
  const other = { ...later, pr: 8, result: 'failure' }
  assert.deepEqual(report(input([design], [other, photo])).satisfied, [shot])
  assert.deepEqual(report(input([design], [{ ...later, pr: undefined, order: 0 }, photo])).satisfied, [shot])
  assert.equal(verify(input([tests], [green, { ...green, result: 'failure' }])), 'invalidEvidence')
  assert.deepEqual(report(input([tests], [{ ...green, order: undefined }])).satisfied, [testId])
})

test('three receipts for one attempt get the same verdict in every order', () => {
  const again = { ...green, order: 2 }, queued = { ...green, result: 'queued' }, next = { ...green, attempt: 'b', order: 2 }
  const unordered = { ...green, order: undefined }
  const cases: [string, Receipt[], string][] = [
    ['a contradiction, and the attempt at a second order', [green, again, queued], 'invalidEvidence'],
    ['a contradiction, and the attempt without an order', [green, queued, unordered], 'invalidEvidence'],
    ['a contradiction without any order', [unordered, { ...unordered, result: 'queued' }, next], 'invalidEvidence'],
    ['a contradiction, and a newer attempt', [green, queued, next], 'invalidEvidence'],
    ['a contradiction, and an older attempt', [{ ...next, order: 0 }, green, queued], 'invalidEvidence'],
    ['a contradiction, and a negative order', [green, queued, { ...green, order: -1 }], 'attempt order'],
    ['a contradiction, and an empty attempt', [green, queued, { ...green, attempt: '' }], 'attempt order'],
    ['one attempt at two orders, one of them twice', [green, green, again], 'attempt order'],
    ['one attempt at two orders with different results', [green, green, { ...queued, order: 2 }], 'attempt order'],
    ['two orders, and an older attempt', [{ ...next, order: 0 }, green, again], 'attempt order'],
    ['two attempts at one order', [green, { ...next, order: 1 }, green], 'attempt order'],
    ['two attempts, one without an order', [green, { ...next, order: undefined }, green], 'attempt order'],
    ['three exact copies', [green, { ...green }, { ...green }], 'satisfied'],
    ['an exact copy without an order', [unordered, { ...unordered }, { ...unordered }], 'satisfied'],
    ['a copy, and a newer queued attempt', [green, { ...green }, { ...next, result: 'queued' }], 'pending'],
    ['a contradiction on another head', [green, { ...green, sha: 'A' }, { ...queued, sha: 'A' }], 'satisfied'],
    ['a contradiction in another PR', [green, { ...green, pr: 8 }, { ...queued, pr: 8 }], 'satisfied'],
  ]
  for (const [name, rows, expected] of cases) for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const own = (row: Receipt) => ({ ...row, scopeHash: subject.scopeHash, policyRev: 'P', pr: row.pr ?? 7 })
    const data = input([{ ...tests, scope: 'pr' }], [rows[i], rows[j], rows[k]].map(own)), result = verify(data)
    const verdict = typeof result === 'string' ? result : result.satisfied.length ? 'satisfied' : result.reasons?.[0].reason
    assert.equal(verdict, expected, name + ' ' + i + j + k)
    assert.deepEqual(report({ ...data, checksComplete: false }).reasons, [{ requirement: testId, reason: 'incomplete listing' }], name)
  }
})

test('invalid subjects and ambiguous or empty policies cannot claim coverage', () => {
  const valid = input([tests], [green])
  for (const change of [{ head: ' ' }, { repo: '' }, { pr: 0 }, { pr: NaN }, { pr: 1.5 },
    { scopeHash: '' }, { policyRev: '' }, { required: [] }, { required: [tests, { ...tests, scope: 'pr' as const }] }])
    assert.equal(verify({ ...valid, ...change }), 'invalidEvidence')
  for (const change of [{ producer: '' }, { context: ' ' }, { checkRef: '' }])
    assert.equal(verify(input([{ ...tests, ...change }], [green])), 'invalidEvidence')
})

test('context and producer names with shared punctuation stay two requirements with separate receipts', () => {
  const pairs = [
    [['ci/build', 'github'], ['ci', 'build/github']],
    [['a","b', 'c'], ['a', 'b","c']],
    [['a\\', 'b'], ['a', '\\b']],
    [['ci ', 'x'], ['ci', ' x']],
  ]
  for (const pair of pairs) for (const [first, second] of [pair, [...pair].reverse()]) {
    const [one, two] = [first, second].map(([context, producer]) => ({ ...tests, context, producer }))
    const [a, b] = [one, two].map(rule => JSON.stringify([rule.kind, rule.context, rule.producer]))
    const mine = { ...green, context: one.context, producer: one.producer }
    const other = { ...green, context: two.context, producer: two.producer }
    assert.deepEqual(report(input([one, two], [mine, other])).satisfied, [a, b])
    const partial = (...rows: Receipt[]) => report(input([one, two], [mine, ...rows]))
    assert.deepEqual(partial().missing, [b])
    assert.deepEqual(partial({ ...other, result: 'failure' }).failed, [b])
    assert.deepEqual(partial({ ...other, sha: 'A' }).stale, [b])
    const cancelled = partial({ ...other, result: 'cancelled' })
    assert.deepEqual(cancelled.reasons, [{ requirement: b, reason: 'cancelled' }])
    for (const result of [partial(), cancelled]) assert.deepEqual(result.satisfied, [a])
    assert.equal(verify(input([one, two, { ...one, scope: 'pr' }], [mine, other])), 'invalidEvidence')
  }
})

test('review and admission still require a current approval alongside current passing evidence', () => {
  const target = { repo: subject.repo, branch: 'main', base: 'base', policyRev: 'P' }
  const revision = { ...target, pr: 7, head: 'B' }
  const check = { name: 'tests', producer: 'ci' }
  function preview(receipt: Receipt, approvedHead = 'B') {
    const decision = evaluateReview({
      repository: target.repo, pr: 7, head: 'B', policyRev: 'P', author: 'writer', linked: [], provenance: 'internal',
      policy: { repository: target.repo, revision: 'P', owner: 'admin', mode: 'required',
        humanOnly: true, humans: ['reader'], tickets: [] },
      coverage: { reviews: true, threads: true, findings: true }, approvals: [{ by: 'reader', head: approvedHead }],
    })
    assert.ok(decision.kind === 'resolved')
    const proof = report(input([tests], [receipt]))
    const checks = proof.satisfied.includes(testId) ? [{ ...revision, ...check, result: 'success' }] : []
    return admitLanding({ ...target, protected: true, current: true, required: [check], writers: ['native'],
      principals: [], enforced: true, allowAuthorMerge: false, actor: 'admin', members: [{
        pr: 7, head: 'B', author: 'writer', internal: true, draft: false, carried: [], checks,
        review: { ...revision, approved: decision.reasons.length === 0, independentHuman: decision.approvedBy !== undefined },
      }] }).kind
  }
  assert.equal(preview(green), 'preview')
  assert.equal(preview(green, 'A'), 'blocked')
  for (const change of [{ sha: 'A' }, { result: 'failure' }, { result: 'cancelled' }, { producer: 'upload' }])
    assert.equal(preview({ ...green, ...change }), 'blocked')
})

test('Verify compares independent rerun outcomes and catches filtering out a newer narrow run', t => {
  const histories: [string, Receipt[], string][] = [
    ['weaker checker', [photo, { ...later, checkRef: 'desktop-only' }], 'stale'],
    ['none', [], 'missing'],
    ['green', [photo], 'satisfied'],
    ['red', [photo, { ...later, result: 'failure' }], 'failed'],
    ['recovered', [later, { ...photo, result: 'failure' }], 'satisfied'],
    ['queued', [{ ...later, result: 'queued' }, photo], 'unknown'],
    ['unknown head', [photo, { ...later, sha: '' }], 'unknown'],
    ['missing producer', [photo, { ...later, producer: '' }], 'unknown'],
    ['missing PR', [{ ...later, pr: undefined }, photo], 'unknown'],
    ['cancelled', [photo, { ...later, result: 'cancelled' }], 'unknown'],
  ]
  const siblings = [{ ...later, pr: 8 }, { ...later, repo: 'fork' }, { ...later, producer: 'upload' }]
  const rows = histories.flatMap(([name, history, result]) => siblings.flatMap((other, index) =>
    [true, false].map(checksComplete => ({
      label: [name, index, checksComplete].join('/'), expected: checksComplete ? result : 'unknown',
      input: { ...input([design], [...history, other]), checksComplete },
    }))))
  const hash = (path: URL) => createHash('sha256').update(readFileSync(path)).digest('hex')
  const plan: Plan = {
    project: 'aiur', subject: 'PR Check', operation: 'verify', environment: 'fixture',
    digest: hash(new URL('./verify.ts', import.meta.url)), harness: hash(new URL(import.meta.url)),
    rule: 'Only current evidence from the approved checker satisfies the visual requirement.',
    assumptions: 'Authenticated receipts and artifact bytes checked by the host.',
    method: 'typescript', checker: process.version, producer: 'local-comparison',
    bounds: 'Ten histories, three unrelated green siblings and two listing states.', cases: 60,
    outside: 'Live attestation, page collection, branch movement and merge authority.',
  }
  function verdict(snapshot: Inspection) {
    const result = report(snapshot)
    return (['satisfied', 'missing', 'stale', 'failed', 'unknown'] as const).find(key => result[key].includes(shot))!
  }
  const weaker = (data: Inspection) => verdict({ ...data,
    evidence: data.evidence.filter(row => row.checkRef === 'both-widths') })
  const table = { plan, rows, positive: 'green/0/true',
    trace: { observationId: 'check', attempt: 'local', evidence: 'visual-table' },
    control: { label: 'weaker checker/0/true', wrong: 'satisfied', run: weaker } }
  const actual = inspect(plan, [checkTable(table, verdict)])
  assert.equal(actual.status, 'passed', JSON.stringify(actual.failure ?? actual.reason))
  assert.equal(actual.checked, 60)
  const fault = inspect(plan, [checkTable(table, weaker)])
  assert.equal(fault.status, 'failed')
  assert.deepEqual(fault.failure, { input: 'weaker checker/0/true', expected: 'stale', actual: 'satisfied' })
  t.diagnostic(JSON.stringify({ digest: plan.digest, harness: plan.harness, checked: actual.checked, failure: fault.failure }))
})
