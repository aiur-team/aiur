import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { health } from '@aiur/main-branch-health/health'
import { latestChecks } from '@aiur/pr-evidence-check/checks'
import { proposalDigest, validateProposal } from '@aiur/group-intake/intake-policy'
import { deliver } from '@aiur/message-delivery/receipts'

const repo = 'github.com/example/orchard', branch = 'main', pr = 41
const head = 'a'.repeat(40), base = 'b'.repeat(40), older = 'c'.repeat(40)
const check = { context: 'tests', producer: 'actions' }
const push = { ...check, kind: 'check', trigger: { workflow: 'ci', event: 'push', ref: 'refs/heads/main' } }

function snapshot(tip, result, complete = true) {
  return {
    repo, branch, tip, policyRev: 'policy-1', required: [push], complete, observedAtMs: tip === base ? 2 : 1,
    observations: [{ ...push, sha: tip, attempt: 'test-' + tip, order: 1, result }],
  }
}

const partial = [snapshot(base, 'cancelled', false), snapshot(older, 'success')]
const covered = [snapshot(base, 'failure'), snapshot(older, 'success')]

// The saved history manifest orders these two tips newest first. An older pass cannot fill a gap.
function lastGreen(history) {
  const tips = [base, older]
  if (history.length !== tips.length) return 'unknown'
  for (const [index, row] of history.entries()) {
    if (row.repo !== repo || row.branch !== branch || row.tip !== tips[index] ||
        row.policyRev !== 'policy-1' || !isDeepStrictEqual(row.required, [push])) return 'unknown'
    const { verdict } = health(row)
    if (verdict === 'pass') return row.tip
    if (verdict !== 'fail') return 'unknown'
  }
  return 'unknown'
}

const rule = { ...check, pr, trigger: { workflow: 'ci', event: 'pull_request', ref: 'refs/pull/41/merge' } }
const failure = { run: 70, attempt: 3, job: 703 }
const fault = { repo, branch, base, test: 'cart total', message: 'expected 12, got 0' }
const subject = { ...fault, ...rule, head, ...failure, data: 'cart-fixture-1' }
const reproduction = { subject, complete: true, ref: 'reproduction-3' }

function run(order, result, { run, attempt, job }) {
  return { ...rule, sha: head, repo, order, result, attempt: JSON.stringify([run, attempt, job]) }
}

const interrupted = run(1, 'failure', { run: 70, attempt: 1, job: 701 })
const passed = run(2, 'success', { run: 70, attempt: 2, job: 702 })
const failed = run(3, 'failure', failure)
const runs = [failed, passed, interrupted]
const current = { repo, pr, open: true, head, base, pages: [{ runs, total: 3 }] }

function stillFailing(pull) {
  if (pull.repo !== repo || pull.pr !== pr || pull.open !== true || pull.head !== head || pull.base !== base) return false
  const result = latestChecks({ repo, head, required: [rule], pages: pull.pages })
  if (result === 'invalidEvidence') return false
  const latest = result[0]?.latest
  return latest?.attempt === failed.attempt && latest.result === 'failure'
}

function draft(pull, history, repro) {
  if (!stillFailing(pull)) return null
  const { run, attempt, job } = failure
  const note = {
    key: JSON.stringify([repo, pr, head, run, attempt, job]),
    link: 'https://' + repo + '/actions/runs/' + run + '/job/' + job,
    fault, lastGreen: lastGreen(history),
  }
  if (repro?.complete === true && repro.ref && isDeepStrictEqual(repro.subject, subject)) note.reproduction = repro.ref
  return note
}

// A reviewer already matched the repository, target, test and message to this open repair.
const proposal = { project: repo, action: 'extend', target: '#58', needs: [JSON.stringify(fault)] }
const repair = { project: repo, ref: '#58', revision: 'v2', claim: { holder: 'Kim', generation: 'worker-3' } }
const reassigned = { ...repair, claim: { holder: 'Pat', generation: 'worker-4' } }
const fresh = { scope: [repo], complete: true, candidates: [repair] }
const actor = 'reviewer'
const review = {
  actor, proposalDigest: proposalDigest(proposal),
  lookup: { ...fresh, candidates: [{ ...repair, overlap: proposal.needs }] },
}

function originalDirection(note) {
  return {
    source: repo, channel: repair.ref, messageId: note.key,
    digest: createHash('sha256').update(JSON.stringify(note)).digest('hex'),
    recipient: repair.claim.holder, targetAttempt: repair.claim.generation, addressed: true,
    account: 'project', session: 'original', route: 'repair-thread', fromAgent: true,
  }
}

// A local stand-in for the recipient's atomic journal. Dispatch records an intention only.
function recipient() {
  const suggestions = []
  let journal = new Map()
  function offer(note, { pull = current, tickets = fresh, operation = 'dispatch', observations = [],
    grant = true, canRead = true, loseReply = false, lookup = 'first' } = {}) {
    const origin = originalDirection(note)
    return deliver({ ...origin, operation, settingsRevision: 1 }, {
      transact(key, request, decide) {
        const saved = journal.get(key)
        const match = validateProposal({ proposal, actor, review, fresh: tickets })
        const authorized = match.kind === 'current' && match.target?.claim?.holder === origin.recipient &&
          match.target.claim.generation === origin.targetAttempt && stillFailing(pull)
        const step = decide({
          lookup: saved ? 'existing' : lookup, saved, origin, current: authorized ? origin : null,
          nowMs: 10, readByMs: 15, readUntilMs: canRead ? 20 : undefined, sendUntilMs: grant ? 20 : undefined,
          settings: { channel: origin.channel, listener: origin.recipient, revision: 1, mode: 'sync', locked: true },
          hold: false, event: null, target: 'active', observations,
          adapter: { verified: true, queue: true, wake: false, steer: false, ping: false },
        })
        if (step.save) journal.set(key, structuredClone(step.save))
        if (step.dispatch) {
          suggestions.push({ action: step.dispatch, request })
          if (loseReply) throw new Error('acknowledgment lost after recording')
        }
        return step.result
      },
    })
  }
  return { offer, suggestions, reopen() { journal = structuredClone(journal) } }
}

function historyAndReproduction() {
  const unrelated = { ...reproduction, subject: { ...subject, head: older } }
  const note = draft(current, partial, unrelated)
  assert.deepEqual(note, {
    key: JSON.stringify([repo, 41, head, 70, 3, 703]),
    link: 'https://github.com/example/orchard/actions/runs/70/job/703',
    fault, lastGreen: 'unknown',
  })
  for (const row of [{ ...covered[0], branch: 'release' }, { ...covered[0], policyRev: 'old' },
    { ...covered[0], required: [] }, snapshot(base, 'success', false)]) {
    assert.equal(lastGreen([row, covered[1]]), 'unknown')
  }
  assert.equal(lastGreen([covered[1]]), 'unknown')
  const complete = draft(current, covered, reproduction)
  assert.equal(complete.lastGreen, older)
  assert.equal(complete.reproduction, 'reproduction-3')
  for (const repro of [unrelated, { ...reproduction, complete: false },
    { ...reproduction, subject: { ...subject, data: 'other' } }]) {
    assert.equal('reproduction' in draft(current, covered, repro), false)
  }
  return note
}

function staleOrDenied(note) {
  const replacements = [
    run(4, 'success', { run: 70, attempt: 4, job: 704 }),
    run(4, 'failure', { run: 70, attempt: 4, job: 704 }),
    run(4, 'queued', { run: 70, attempt: 4, job: 704 }),
    run(4, 'failure', { run: 71, attempt: 1, job: 711 }),
  ]
  const stale = [
    { repo: 'github.com/example/other' }, { pr: 42 }, { open: false },
    { head: older }, { base: older }, { pages: [null] },
    { pages: [{ runs: [{ ...failed, result: 'success' }] }] },
    { pages: [{ runs: [{ ...failed, producer: 'another' }] }] },
    { pages: [{ runs: [passed, interrupted], total: 2 }] },
    { pages: [{ runs, total: 4 }] },
    ...replacements.map(row => ({ pages: [{ runs: [row, ...runs], total: 4 }] })),
  ]
  for (const change of stale) {
    const pull = { ...current, ...change }
    assert.equal(draft(pull, covered, reproduction), null)
    const host = recipient()
    assert.equal(host.offer(note, { pull }).receipt, 'held')
    assert.deepEqual(host.suggestions, [])
  }
  for (const change of [{ complete: false }, { candidates: [] },
    { candidates: [reassigned] },
    { candidates: [{ ...repair, claim: { ...repair.claim, generation: 'worker-4' } }] },
    { candidates: [{ ...repair, revision: 'v3' }] }]) {
    const host = recipient()
    assert.equal(host.offer(note, { tickets: { ...fresh, ...change } }).receipt, 'held')
    assert.deepEqual(host.suggestions, [])
  }
  const host = recipient()
  assert.equal(host.offer(note, { canRead: false }), 'locked')
  assert.equal(host.offer(note, { grant: false }), 'locked')
  assert.equal(host.offer(note, { lookup: 'unknown' }), 'unavailable')
  assert.deepEqual(host.suggestions, [])
}

test('LAND-20 ties one advisory repair reference to the latest verified failure', () => {
  assert.equal(lastGreen(partial), 'unknown')
  const note = historyAndReproduction()
  staleOrDenied(note)

  const { offer, reopen, suggestions } = recipient()
  assert.equal(offer(note, { loseReply: true }), 'unavailable')
  const key = originalDirection(note)
  assert.deepEqual([key.channel, key.recipient, key.targetAttempt, key.messageId], ['#58', 'Kim', 'worker-3', note.key])
  assert.deepEqual(suggestions, [{ action: 'queue', request: key }])
  reopen()
  const recover = { operation: 'reconcile', grant: false }
  assert.equal(offer(note, { ...recover, canRead: false }), 'locked')
  assert.equal(offer(note, recover).receipt, 'unknown')
  const tickets = { ...fresh, candidates: [reassigned] }
  assert.equal(offer(note, { tickets }).receipt, 'unknown')
  assert.equal(offer(note).receipt, 'unknown')
  assert.equal(offer(draft(current, covered, reproduction)), 'conflict')
  const delivered = { kind: 'delivered', atMs: 10, key }
  const result = offer(note, { ...recover, observations: [delivered] })
  assert.equal(result.receipt, 'delivered')
  assert.equal(result.turn, undefined)
  assert.equal(result.acceptedTask, undefined)
  assert.equal(offer(note).receipt, 'delivered')
  assert.deepEqual(suggestions, [{ action: 'queue', request: key }])
})
