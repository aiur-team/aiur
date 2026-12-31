// The only mutations here are in the disposable host's tracker copy. No GitHub ticket changes.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deserialize, serialize } from 'node:v8'
import { acceptance, checkEarned } from '@aiur/group-tickets/acceptance'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { inspect, member, intent, titleOpen, withCorrection } from './proof.mjs'
import { pins, requireSame } from './identity.mjs'
import { home } from './shared.mjs'

const { primary, ticket } = pins
function snapshot(state, decision) {
  const row = state.tracker.tickets.get(ticket.ref)
  const lease = state.tracker.claims.leases.get(ticket.ref)
  const current = { ...ticket, revision: row.revision, generation: row.generation }
  const grant = { ...current, holder: lease.holder, claimGeneration: lease.generation,
    expiresAtMs: lease.expiresAtMs, action: 'close' }
  const evidence = { complete: true, closed: !row.open, confirmedLaunch: true, attempt: 'stopped',
    owner: 'self', granted: true, ready: false, automatic: false, competingOffer: false, labels: [], steps: [],
    proof: intent.proof, children: [], prs: [{ ...member, state: 'merged' }] }
  return structuredClone({ ...current, target: 'main', atMs: 40, receipt: state.receipt, conditional: true,
    accepted: decision.accepted, held: row.held ?? false, unpublished: false, postLanding: 'passed', grant, evidence })
}
function applyOnce(state, decision, apply) {
  assert(!state.receipt)
  const draft = snapshot(state, decision)
  apply(draft, primary.revision + '-closed')
  if (!draft.receipt) return
  assert(draft.evidence.closed)
  Object.assign(state.tracker.tickets.get(ticket.ref), { open: false, revision: draft.revision })
  state.receipt = draft.receipt
  state.committed = structuredClone(decision)
  state.writes = (state.writes ?? 0) + 1
}
function diagnose(mode, changed, proof) {
  const state = withCorrection()
  const initial = inspect(state, mode)
  const decision = proof ?? initial.decision
  const result = closeIfCurrent(intent, {
    read() { return snapshot(state, state.committed ?? decision) },
    transact(_, apply) {
      const atCommit = changed ? inspect(state, changed).decision : decision
      applyOnce(state, atCommit, apply)
    }
  })
  titleOpen(state)
  assert.equal(state.writes ?? 0, result.status === 'Done' ? 1 : 0)
  return { initial, result }
}

function variants() {
  const modes = ['healthy', 'lost-id', 'prior-good', 'first-patch', 'wrong-input', 'wrong-instance',
    'unavailable', 'page-lost', 'two-matches', 'missing', 'other-build', 'extra-route', 'wrong-audience',
    'tag-swap', 'fresh-pair', 'gap', 'replaced', 'permissions', 'ends-unhealthy', 'earlier-probe', 'shared-change']
  for (const mode of modes) {
    const { initial, result } = diagnose(mode)
    const { accepted, steps } = initial.decision
    const expected = ['healthy', 'lost-id', 'fresh-pair'].includes(mode) ? true :
      ['first-patch', 'wrong-input'].includes(mode) ? false : null
    assert.equal(accepted, expected, mode)
    assert.equal(result.status, expected ? 'Done' : 'withheld', mode)
    assert.equal(result.delivered, expected ? true : null)
    assert.equal(steps[0].met, true)
    assert.equal(steps[1].met, mode === 'shared-change' ? null : true)
    assert.equal(steps[2].met, expected)
    if (mode === 'prior-good') assert.equal(steps[2].reason, 'evidence does not match')
    if (mode === 'first-patch') assert.equal(steps[2].reason, 'not served')
    if (mode === 'wrong-input') assert.equal(steps[2].reason, 'check failed')
    console.log(JSON.stringify({ mode, accepted, closure: result.status,
      checks: steps.map(s => s.earned?.receipt ?? s.reason ?? 'landed') }))
  }
  const { set, evidence } = inspect(withCorrection(), 'healthy')
  const missing = acceptance(ticket, set, evidence.slice(0, 2))
  assert.equal(missing.accepted, null)
  assert.equal(diagnose('healthy', null, missing).result.status, 'withheld')
  const older = structuredClone(evidence)
  older[2].observedMs = set.agreements[2].agreedMs - 1
  const stale = acceptance(ticket, set, older)
  assert.equal(stale.steps[2].reason, 'evidence before agreement')
  assert.equal(diagnose('healthy', null, stale).result.status, 'withheld')
  const partial = acceptance(ticket, { ...set, complete: false }, evidence)
  assert.equal(diagnose('healthy', null, partial).result.status, 'withheld')
  // The first check passed. A late change invalidates it during the conditional write.
  assert.equal(diagnose('healthy', 'wrong-input').result.status, 'uncertain')
  assert.equal(diagnose('healthy', 'tag-swap').result.status, 'uncertain')
  console.log(JSON.stringify({ mode: 'changed-at-commit', reads: 2, writes: 0, earlier: 'held', partial: 'held', missing: 'held' }))
}

function recover() {
  const db = new DatabaseSync(join(home, 'close.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS saved (id INTEGER PRIMARY KEY, state BLOB NOT NULL) STRICT')
  const load = () => deserialize(db.prepare('SELECT state FROM saved WHERE id=1').get().state)
  if (!db.prepare('SELECT 1 FROM saved WHERE id=1').get()) {
    db.prepare('INSERT INTO saved VALUES(1,?)').run(serialize(withCorrection()))
  }
  const result = closeIfCurrent(intent, {
    read() {
      const state = load()
      return snapshot(state, state.committed ?? inspect(state, 'healthy').decision)
    },
    transact(_, apply) {
      db.exec('BEGIN IMMEDIATE')
      const state = load()
      requireSame(state)
      applyOnce(state, inspect(state, 'healthy').decision, apply)
      assert(state.receipt)
      assert.equal(state.writes, 1)
      db.prepare('UPDATE saved SET state=? WHERE id=1').run(serialize(state))
      db.exec('COMMIT')
      process.exit(63)
    }
  })
  const state = load()
  assert.equal(result.status, 'Done')
  assert.equal(result.delivered, true)
  assert.equal(state.writes, 1)
  assert.deepEqual(result.receipt, state.receipt)
  assert.deepEqual(state.receipt.intent, intent)
  titleOpen(state)
  const earned = state.committed.steps.flatMap(s => s.earned ?? [])
  assert.deepEqual(earned.map(row => row.end.target), ['/play', '/practice'])
  const check = (mode, row) => {
    const { set, evidence } = inspect(state, mode)
    return checkEarned(row, set, evidence)
  }
  const issue = check('wrong-input', earned[1])
  assert.equal(issue.state, 'regressed')
  assert.equal(issue.reason, 'check failed')
  assert.deepEqual(check('wrong-input', earned[1]), issue)
  assert.equal(check('wrong-input', earned[0]).state, 'holds')
  assert.equal(check('tag-swap', earned[1]).state, 'unknown')
  assert.equal(check('fresh-pair', earned[1]).state, 'holds')
  assert.deepEqual(load().committed, state.committed)
  assert.equal(load().writes, 1)
  db.close()
  console.log(JSON.stringify({ controls: ticket.ref, status: result.status, writes: state.writes,
    proof: earned.map(r => [r.end.target, r.receipt]), title: pins.side.ref, correction: 'unreleased',
    titleOpen: true, later: ['holds', issue.state, 'unknown', 'holds'], repairDispatched: false }))
}

if (process.argv[2] === 'alternatives') variants()
else recover()
