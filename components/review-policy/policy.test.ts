import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateReview, type ReviewInput } from './policy.ts'

// Simulated trusted target policy and complete evidence for a single revision.
const policy = {
  repository: 'A', revision: 'r1', mode: 'required', humanOnly: false,
  owner: 'owner', humans: ['reviewer', 'owner'],
  tickets: [
    { ticket: '42', pr: 17, mode: 'off' },
    { ticket: '50', mode: 'off' },
    { ticket: '51', mode: 'required' },
    { ticket: '52', pr: 18, mode: 'required' },
  ],
} as const
const input: ReviewInput = {
  repository: 'A', policyRev: 'r1', pr: 17, head: 'h', policy,
  ticket: '42', linked: [], author: 'writer', provenance: 'internal',
  coverage: { reviews: true, threads: true, findings: true }, approvals: [],
}
const link = (ticket: string, repository = 'A') => ({ repository, ticket })
function explain(change: Partial<ReviewInput> = {}) {
  const view = evaluateReview({ ...input, ...change })
  assert.equal(view.kind, 'resolved')
  return view
}

test('only an independently assigned ticket with the exact PR can relax the default', () => {
  const cases = [
    [17, '42', [], 'off', 'A ticket #42'],
    [18, '42', [], 'required', 'A repository'],
    [17, undefined, [link('42')], 'required', 'A repository'],
    [17, '50', [], 'required', 'A repository'],
    [17, '42', [link('50'), link('51')], 'required', 'A ticket #51'],
    [17, '42', [link('52')], 'required', 'A ticket #52'],
    [17, '52', [], 'required', 'A repository'],
  ] as const
  for (const [pr, ticket, linked, mode, source] of cases) {
    const result = explain({ pr, ticket, linked })
    assert.equal(result.mode, mode)
    assert.equal(result.source, source)
    assert.deepEqual(explain({ pr, ticket, linked: [...linked].reverse() }), result)
  }
  const foreign = explain({ repository: 'B', policy: { ...policy, repository: 'B', tickets: [{ ticket: '42', mode: 'required' }] },
    ticket: undefined, linked: [link('42', 'A')] })
  assert.equal(foreign.source, 'B repository')
  assert.equal(foreign.requiresHuman, true)
})

test('an exception still needs both current worker proofs', () => {
  assert.equal(explain().reasons.length, 2)
  assert.equal(explain({ attestedHead: 'h', handoffHead: 'old' }).reasons.length, 1)
  assert.deepEqual(explain({ attestedHead: 'h', handoffHead: 'h' }).reasons, [])
})

test('a human-only floor survives the ticket exception and self approval', () => {
  const restricted = { ...policy, humanOnly: true }
  const view = explain({ policy: restricted, approvals: [{ by: 'writer', head: 'h' }] })
  assert.equal(view.requiresHuman, true)
  assert.equal(view.source, 'A human-only policy')
  assert.deepEqual(explain({ policy: restricted, approvals: [{ by: 'reviewer', head: 'h' }] }).reasons, [])
})

test('donors, forks and uncertain authors need independent owner approval on this head', () => {
  for (const provenance of ['donor', 'fork', 'external', 'unknown'] as const) {
    const approvals = [{ by: 'reviewer', head: 'h' }, { by: 'owner', head: 'old' }]
    const held = explain({ provenance, approvals })
    assert.equal(held.requiresHuman, true)
    assert.ok(held.reasons.length)
    const current = [{ by: 'owner', head: 'h' }]
    assert.deepEqual(explain({ provenance, approvals: current }).reasons, [])
    const unverified = { ...policy, humans: ['reviewer'] }
    assert.ok(explain({ provenance, policy: unverified, approvals: current }).reasons.length)
    assert.ok(explain({ provenance, author: 'owner', approvals: current }).reasons.length)
  }
})

test('unknown coverage or a mismatched target policy cannot grant an exception', () => {
  for (const change of [{ repository: 'B' }, { policyRev: 'r2' },
    { policy: { ...policy, tickets: [...policy.tickets, { ticket: '53', mode: 'Required' as never }] } },
    { coverage: { ...input.coverage, reviews: false } }]) {
    assert.equal(evaluateReview({ ...input, ...change }).kind, 'incompleteEvidence')
  }
})

test('changing case cannot confer independence or confer a place on the trust list', () => {
  const decide = (author: string, by: string, provenance: ReviewInput['provenance'] = 'internal') =>
    explain({ ticket: undefined, author, provenance, approvals: [{ by, head: 'h' }] }).reasons
  for (const author of ['Reviewer', 'REVIEWER', '  Reviewer '])
    assert.equal(decide(author, 'reviewer').length, 1)
  assert.equal(decide('OWNER', 'owner', 'fork').length, 1)
  assert.equal(decide('writer', 'Reviewer').length, 1)
  assert.equal(decide('writer', 'reviewer', 'fork').length, 1)
  assert.deepEqual(decide('writer', 'owner', 'fork'), [])
  assert.deepEqual(decide('writer', 'reviewer'), [])
  const both = { ...policy, humans: ['Reviewer', 'reviewer'] }
  assert.equal(explain({ policy: both, ticket: undefined, author: 'reviewer', approvals: [{ by: 'Reviewer', head: 'h' }] }).reasons.length, 1)
})
