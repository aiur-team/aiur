import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewFindings, type Finding, type FindingsInput } from './findings.ts'

// Simulated trusted policy, identities and complete review pages for one head.
const input: FindingsInput = {
  repository: 'A', policyRev: 'r1', pr: 17, head: 'h', linked: [], author: 'writer', provenance: 'internal',
  policy: { repository: 'A', revision: 'r1', mode: 'required', humanOnly: false, owner: 'owner', humans: ['reviewer', 'owner', 'writer'], tickets: [], threshold: 2 },
  coverage: { reviews: true, threads: true, findings: true }, approvals: [], findings: [],
}
const finding: Finding = { id: 'F', head: 'h', digest: 'd1', binding: true, risk: 2 }
const dismissal = { by: 'reviewer', digest: 'd1', rationale: 'The path is unreachable' }
const review = (findings: Finding[], change: Partial<FindingsInput> = {}) => reviewFindings({ ...input, findings, ...change })
function blocked(findings: Finding[], change: Partial<FindingsInput> = {}) {
  const view = review(findings, change)
  assert.ok(view.kind === 'resolved', JSON.stringify(view))
  return view.blocking.map(row => [row.id, row.reason])
}

test('an author dismissal stays blocked, and a simulated threshold changes only the forecast', () => {
  const own = { ...finding, dismissal: { ...dismissal, by: 'writer' } }
  const reason = 'The author cannot dismiss a finding'
  const live = { kind: 'resolved', head: 'h', policyRev: 'r1', threshold: 2, blocking: [{ id: 'F', digest: 'd1', risk: 2, reason }] }
  assert.deepEqual(review([own]), live)
  assert.deepEqual(review([own], { simulateThreshold: 3 }), { ...live, forecast: { threshold: 3, blocking: [] } })
  assert.deepEqual(review([{ ...own, risk: 1 }], { simulateThreshold: 1 }),
    { ...live, blocking: [], forecast: { threshold: 1, blocking: [{ id: 'F', digest: 'd1', risk: 1, reason }] } })
  for (const simulateThreshold of [0, 4, 2.5]) assert.deepEqual(review([own], { simulateThreshold }), { ...live, forecast: 'invalid' })
})

test('risk at or above the threshold blocks', () => {
  for (const threshold of [1, 2, 3] as const) {
    const all = ([1, 2, 3] as const).map(risk => ({ ...finding, id: 'F' + risk, risk }))
    assert.deepEqual(blocked(all, { policy: { ...input.policy, threshold } }).map(([id]) => id), ['F1', 'F2', 'F3'].slice(threshold - 1))
  }
})

test('clearing the highest finding leaves the others blocking', () => {
  const high = { ...finding, id: 'F1', risk: 3, dismissal }, open = { ...finding, id: 'F2' }
  for (const findings of [[high, open], [open, high]]) assert.deepEqual(blocked(findings), [['F2', 'Independent human dismissal required']])
})

test('a dismissal clears only the evidence and head it judged', () => {
  const cleared = { ...finding, dismissal }
  assert.deepEqual(blocked([cleared]), [])
  assert.deepEqual(blocked([{ ...cleared, digest: 'd2' }]), [['F', 'The dismissal is for different evidence']])
  assert.deepEqual(blocked([{ ...cleared, head: 'older' }]), [['F', 'Recheck this finding on the current head']])
  for (const rationale of ['', '  ', undefined as unknown as string]) {
    assert.deepEqual(blocked([{ ...cleared, dismissal: { ...dismissal, rationale } }]), [['F', 'The dismissal needs a written reason']])
  }
})

test('dismissal authority is checked against the current policy and origin of the change', () => {
  const cleared = { ...finding, dismissal }, human = [['F', 'Dismissal by an authorized human required']], owner = [['F', 'Dismissal by the verified human owner required']]
  assert.deepEqual(blocked([{ ...cleared, dismissal: { ...dismissal, by: 'review-bot' } }]), human)
  assert.deepEqual(blocked([cleared], { policy: { ...input.policy, humans: ['owner'] } }), human)
  for (const change of [{ provenance: 'fork' }, { provenance: 'donor' }, { provenance: 'unknown' }, { author: ' ' }] as Partial<FindingsInput>[]) {
    assert.deepEqual(blocked([cleared], change), owner)
    assert.deepEqual(blocked([{ ...cleared, dismissal: { ...dismissal, by: 'owner' } }], change), [])
  }
})

test('a repeated suggestion needs nothing and hides no blocking finding', () => {
  const { risk, ...suggestion } = { ...finding, id: 'S', binding: false }
  assert.deepEqual(blocked([suggestion, suggestion, { ...suggestion, risk: 3 } as Finding]), [])
  assert.deepEqual(blocked([suggestion, finding, suggestion]), [['F', 'Independent human dismissal required']])
})

test('a missing page or severity is incomplete until it is restored', () => {
  for (const part of ['reviews', 'threads', 'findings']) {
    assert.deepEqual(review([], { coverage: { ...input.coverage, [part]: false } }), { kind: 'incompleteEvidence', gaps: ['policy or coverage'] })
  }
  assert.deepEqual(blocked([finding]), [['F', 'Independent human dismissal required']], 'the restored page blocks')
  for (const risk of [undefined, 0, 4, 1.5, '2' as unknown as number]) {
    assert.deepEqual(review([{ ...finding, risk, dismissal }]), { kind: 'incompleteEvidence', gaps: ['risk of F'] })
  }
  for (const change of [{ id: '' }, { head: ' ' }, { digest: '' }, { binding: undefined }] as unknown as Partial<Finding>[]) {
    assert.deepEqual(review([finding, { ...finding, ...change }]), { kind: 'incompleteEvidence', gaps: ['findings[1]'] })
  }
  assert.deepEqual(review([], { policyRev: 'r2' }), { kind: 'incompleteEvidence', gaps: ['policy or coverage'] })
  assert.deepEqual(review([], { policy: { ...input.policy, threshold: 0 as 1 } }), { kind: 'incompleteEvidence', gaps: ['threshold'] })
})
