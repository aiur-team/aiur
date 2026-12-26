import assert from 'node:assert/strict'
import test from 'node:test'
import { qualifyReceipt, type EvidenceRequest, type VerificationCheck } from './evidence.ts'
import { snapshot } from './snapshot.ts'

const x = { project: 'game', run: 'r1', attempt: 'X' }
const terminal = { scope: x, position: 5, exit: 0, digest: 'D' }
const pass: VerificationCheck = { scope: x, position: 8, digest: 'D', verificationScope: 'live', result: 'pass' }
const request: EvidenceRequest = {
  ...x, through: 8, asOfMs: 120, maxAgeMs: 50, terminal, verificationScope: 'live', checks: [pass],
  events: [{ scope: x, position: 1, source: 'runner', epoch: 'e1', seq: 1, revision: 1, kind: 'start', occurredMs: 100 }],
}

function show(change: Partial<EvidenceRequest> = {}) {
  const view = qualifyReceipt({ ...request, ...change })
  assert.ok(typeof view === 'object', String(view))
  return view
}

test('The dashboard sees the same exit but no verification before the check was recorded', () => {
  const ranEarlier = { ...pass, occurredMs: 80 }
  const before = show({ through: 7, checks: [ranEarlier] })
  const after = show({ checks: [ranEarlier] })
  assert.deepEqual([before.exit, before.digest, before.verified, before.checkPosition], [0, 'D', null, null])
  assert.deepEqual([after.exit, after.digest, after.verified, after.checkPosition], [0, 'D', true, 8])
  assert.deepEqual(after, { ...snapshotForComparison(), verified: true, digest: 'D', verificationScope: 'live',
    checkPosition: 8, mergeCommit: null })
})

function snapshotForComparison() {
  const view = snapshot(request)
  assert.ok(typeof view === 'object')
  return view
}

test('INT-14 · sibling, substitute route and wrong bytes cannot verify this output. A matching failure counts.', () => {
  const unrelated = [{ ...pass, digest: 'Y' }, { ...pass, verificationScope: 'fixture' },
    { ...pass, scope: { ...x, attempt: 'Y' } }]
  const missing = show({ checks: unrelated })
  assert.deepEqual([missing.exit, missing.verified], [0, null])
  const failed = show({ checks: [...unrelated, { ...pass, result: 'fail' }] })
  assert.deepEqual([failed.exit, failed.verified], [0, false])
})

test('A check may precede exit, but both its record and the original output must be visible', () => {
  const checks = [{ ...pass, position: 3 }]
  const early = show({ checks, through: 4 })
  assert.deepEqual([early.exit, early.digest, early.verified], [null, null, null])
  for (const exit of [0, 1, null]) {
    const view = show({ terminal: { ...terminal, exit }, through: 5, checks })
    assert.deepEqual([view.exit, view.verified, view.checkPosition], [exit, true, 3])
  }
  assert.equal(show({ terminal: null }).verified, null)
  for (const digest of [null, ' ']) assert.equal(show({ terminal: { ...terminal, digest } }).verified, null)
  assert.equal(show({ verificationScope: ' ' }).verified, null)
})

test('A completed workflow with an unconfirmed write stays unresolved until an exact result arrives', () => {
  const step = { ...pass, result: 'unfinished' as const }
  const history = [{ ...pass, position: 6 }, step]
  const interrupted = show({ checks: history })
  assert.deepEqual([interrupted.exit, interrupted.verified, interrupted.checkPosition], [0, null, 8])
  const readback = { ...pass, position: 9 }
  assert.deepEqual(show({ checks: [readback, ...history] }), interrupted)
  assert.equal(show({ checks: [readback, ...history], through: 9 }).verified, true)
})

test('INT-15 and LAND-24 · a squash needs its own target, membership and run window', () => {
  const run = { repository: 'team/game', target: 'main', change: '42', fromMs: 10, untilMs: 20 }
  const proof = { position: 7, repository: 'team/game', target: 'main', members: ['41', '42'],
    commit: 'squash', mergedMs: 15, targetReachable: true }
  const merged = (change: Partial<typeof proof>, through = 8) =>
    show({ through, checks: [], merge: { ...run, evidence: { ...proof, ...change } } })
  assert.equal(show({ merge: { ...run, evidence: null } }).mergeCommit, null)
  assert.equal(merged({}, 6).mergeCommit, null)
  for (const change of [{ repository: 'other/game' }, { target: 'next' }, { members: ['41'] }, { members: [] },
    { mergedMs: 9 }, { mergedMs: 21 }, { mergedMs: NaN }, { targetReachable: false }, { commit: ' ' }]) {
    assert.equal(merged(change).mergeCommit, null)
  }
  for (const mergedMs of [10, 15, 20]) {
    const view = merged({ mergedMs })
    assert.deepEqual([view.mergeCommit, view.exit, view.verified], ['squash', 0, null])
  }
  // Simulated release and rollout. A published package cannot establish the health of the deployed route.
  const checks = [{ ...pass, verificationScope: 'package' }, { ...pass, verificationScope: 'fixture' }]
  const merge = { ...run, evidence: proof }
  const published = show({ merge, checks })
  assert.deepEqual([published.mergeCommit, published.verified], ['squash', null])
  assert.equal(show({ merge, checks: [...checks, pass] }).verified, true)
})

test('Invalid positions and mismatched terminal scopes keep the original read refusals', () => {
  for (const position of [-1, NaN, 0.5, Number.MAX_SAFE_INTEGER + 1, null as unknown as number]) {
    assert.equal(qualifyReceipt({ ...request, checks: [{ ...pass, position }] }), 'bad-position')
    assert.equal(qualifyReceipt({ ...request, terminal: { ...terminal, position } }), 'bad-position')
  }
  const other = { ...terminal, scope: { ...x, attempt: 'Y' } }
  assert.equal(qualifyReceipt({ ...request, terminal: other }), 'wrong-scope')
})

// One applicable check, a later check, or two at the same position. Classify each observation
// independently by hand: undefined is unrelated, null is a possible match with no usable result.
const variants: [Partial<VerificationCheck>, boolean | null | undefined][] = [
  [{}, true], [{ result: 'fail' }, false], [{ result: 'unfinished' }, null],
  [{ digest: 'Y' }, undefined], [{ verificationScope: 'fixture' }, undefined],
  [{ scope: { ...x, project: 'other' } }, undefined], [{ scope: { ...x, run: 'r2' } }, undefined],
  [{ scope: { ...x, attempt: 'Y' } }, undefined], [{ scope: { ...x, attempt: null } }, null],
  [{ digest: null }, null], [{ verificationScope: null }, null], [{ digest: 'Y', verificationScope: null }, undefined],
]

function compare(read: typeof qualifyReceipt) {
  let count = 0
  for (const [a, first] of variants) for (const [b, second] of variants) {
    for (const position of [7, 8]) for (const through of [7, 8]) for (const exit of [0, 1, null]) {
      const checks = [{ ...pass, ...a, position: 7 }, { ...pass, ...b, position }]
      let expected = first
      if (position <= through && second !== undefined) {
        expected = position === 7 && first !== undefined && first !== second ? null : second
      }
      for (const order of [checks, checks.toReversed()]) {
        const actual = read({ ...request, checks: order, terminal: { ...terminal, exit }, through })
        assert.ok(typeof actual === 'object')
        assert.deepEqual([actual.exit, actual.verified], [exit, expected ?? null], JSON.stringify(order))
        count++
      }
    }
  }
  return count
}

test('Every pair of 12 check variants at two cuts, including ties in both arrival orders', () => {
  assert.equal(compare(qualifyReceipt), 3456)
})

test('Negative control: crossing the cut, dropping ambiguity or substituting a green exit is detected', () => {
  const wrong: (typeof qualifyReceipt)[] = [
    input => qualifyReceipt({ ...input, through: 8 }),
    input => qualifyReceipt({ ...input, checks: input.checks.filter(check => check.digest !== null) }),
    input => {
      const view = qualifyReceipt(input)
      return typeof view === 'object' && view.exit === 0 ? { ...view, verified: true } : view
    },
  ]
  for (const read of wrong) assert.throws(() => compare(read), assert.AssertionError)
})
