// Ticket owner → child grant → Runner admission and recovery. SQLite is real. The lease owner and stop signal are controlled.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { finish, type Tree } from '../agent-sandbox/src/cleanup.ts'
import { DatabaseSync } from 'node:sqlite'
import { claim, ownsChild, type ChildJob, type ConditionalStore, type RepositoryState } from './src/claim.ts'
import { changeHolder } from './src/transfer.ts'
import { reserveAttempt } from '../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt } from '../group-runner/src/recovery.ts'

const request = { repoId: 'example', workKey: 'ticket', scopes: ['renderer'], holder: 'first',
  ttlMs: 300, expectedGeneration: '0', op: 'acquire', action: 'acquire' } as const
const payload = { inputHash: 'input', revision: 'rev', deadlineMs: 900, limitRef: 'local' }

function reserve(db: DatabaseSync, owner: ConditionalStore, job: ChildJob) {
  const { expectedGeneration: generation, child } = job
  const coordinated = { work: job.workKey, generation, child }
  const intent = { key: 'run/' + generation + '/' + child, intentDigest: 'job', coordinated }
  const reservation = reserveAttempt(intent, db)
  assert.ok(typeof reservation === 'object')
  const { attempt } = reservation
  return { attempt, intent, admit(holdsClear: boolean) {
    // The fixture serializes this check and the local admission. It cannot fence a separate destination.
    const owned = ownsChild(job, owner)
    return reserveAttempt(intent, db, { attempt, payload, grant: {
      ...coordinated, attempt, owned, holdsClear, host: true, spend: true,
    } })
  } }
}

test('renewing the parent does not admit an expired child or free its scope', t => {
  let now = 100
  const authority: RepositoryState = { leases: new Map(), receipts: new Map() }
  const owner: ConditionalStore = { transact: (_, decide) => decide(authority, now) }
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const initial = claim(request, owner)
  assert.ok(typeof initial === 'object')
  const child = { ...request, expectedGeneration: initial.generation, child: 'build', op: 'child', ttlMs: 10 }
  const granted = { generation: '1', expiresAtMs: 110 }
  assert.deepEqual(claim(child, owner), granted)
  const pending = reserve(db, owner, child)
  now = 105
  assert.deepEqual(changeHolder({ ...request, action: 'renew', op: 'renew', expectedGeneration: '1' }, owner),
    { generation: '1', expiresAtMs: 405 })
  now = 110
  assert.deepEqual(claim(child, owner), granted)
  // Only the replay has seen the child's expiry when the clock slips.
  now = 109
  assert.equal(pending.admit(true), 'denied')
  now = 110
  assert.equal(pending.admit(true), 'denied')
  assert.equal(claim({ ...child, child: 'other', op: 'competing' }, owner), 'lost')
  assert.equal(db.prepare('SELECT binding FROM attempts WHERE attempt = ?').get(pending.attempt)?.binding, null)
})

test('an unbound attempt needs a known child grant for its generation and scope', t => {
  const authority: RepositoryState = { leases: new Map(), receipts: new Map() }
  const owner: ConditionalStore = { transact: (_, decide) => decide(authority, 100) }
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const initial = claim({ ...request, scopes: ['renderer', 'textures'] }, owner)
  assert.ok(typeof initial === 'object')
  const child = { ...request, expectedGeneration: initial.generation, child: 'build', op: 'child' }
  const pending = reserve(db, owner, child)
  assert.equal(pending.admit(true), 'denied')
  assert.deepEqual(claim(child, owner), initial)
  assert.equal(reserve(db, owner, { ...child, scopes: ['textures'] }).admit(true), 'denied')
  const children = authority.leases.get(request.workKey)!.children
  const original = children.get(child.child)!
  assert.deepEqual(original, { ...initial, scopes: ['renderer'] })
  // Simulate an adapter returning stale or incomplete child evidence.
  children.set(child.child, { ...original, generation: '0' })
  assert.equal(pending.admit(true), 'denied')
  children.set(child.child, { ...original, expiresAtMs: NaN })
  assert.equal(pending.admit(true), 'denied')
  children.set(child.child, original)
  assert.deepEqual(pending.admit(true), { attempt: pending.attempt, admitted: true })
})

for (const cause of ['transfer', 'expiry']) test('No second writer after ' + cause + ' until the first tree is clear', async t => {
  let now = 100
  const authority: RepositoryState = { leases: new Map(), receipts: new Map() }
  const owner: ConditionalStore = { transact: (_, decide) => decide(authority, now) }
  const initial = claim(request, owner)
  assert.ok(typeof initial === 'object')
  const old = { ...request, expectedGeneration: initial.generation, child: 'build', op: 'child' }
  assert.deepEqual(claim(old, owner), initial)
  const dir = mkdtempSync(join(tmpdir(), 'claim-'))
  const file = join(dir, 'attempts.sqlite')
  let db = new DatabaseSync(file)
  t.after(() => {
    if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const first = reserve(db, owner, old)
  assert.deepEqual(first.admit(true), { attempt: first.attempt, admitted: true })
  const handoff = { ...request, action: 'transfer', op: 'move', expectedGeneration: initial.generation, nextHolder: 'second' } as const
  const takeover = { ...request, holder: handoff.nextHolder, op: 'take', expectedGeneration: initial.generation }
  if (cause === 'expiry') {
    assert.equal(claim({ ...takeover, op: 'early' }, owner), 'lost')
    now = initial.expiresAtMs + 1
    assert.equal(changeHolder(handoff, owner), 'lost')
  }
  const move = () => cause === 'expiry' ? claim(takeover, owner) : changeHolder(handoff, owner)
  const next = move()
  assert.ok(typeof next === 'object')
  assert.deepEqual(move(), next)
  db.close()
  db = new DatabaseSync(file)
  assert.deepEqual(reserve(db, owner, old).admit(true), { attempt: first.attempt, admitted: false })
  const replacement = { ...old, op: 'next child', holder: handoff.nextHolder, expectedGeneration: next.generation }
  const second = reserve(db, owner, replacement)
  assert.equal(second.admit(true), 'denied') // the new holder has no child grant yet
  assert.deepEqual(claim(replacement, owner), next)

  const binding = { attempt: first.attempt, route: 'local', model: 'one', role: 'worker', account: 'a' }
  const receipt = { ...payload, binding, generation: initial.generation, session: 's', turn: 1, events: [] }
  const tree = { host: 'local', boot: 'boot1', grant: 'slot', binding: first.attempt }
  let released: Tree | null = null
  async function reconcile(record?: Receipt, members = 1, observed = tree) {
    const status = await recoverAttempt(first.intent.key, 0, {
      reservations: db,
      sessions: { transact: (_, apply) => apply({ binding, session: 's', turns: 1, turnOpen: true, delivered: [] }).result },
      access: () => 'status', lookup: async () => record, cancel: async () => assert.fail(),
    })
    if (status === 'uncertain' || status.disposition !== 'Terminal') return second.admit(false)
    // Terminal is about the session. Only the original host can confirm its
    // entire worker tree is sealed, empty and released for this binding.
    const proof = await finish(tree, {
      async stop() {}, async observe() { return { ...observed, members, sealed: true } },
    }, { async released() { return released }, async release(exact) { released = exact; return exact } })
    return second.admit(proof.kind === 'observed' && proof.released)
  }
  assert.equal(await reconcile(), 'denied')
  assert.equal(await reconcile({ ...receipt, disposition: 'Started' }), 'denied')
  assert.equal(await reconcile({ ...receipt, disposition: 'Terminal', stopped: true, generation: 'wrong' }), 'denied')
  assert.equal(await reconcile({ ...receipt, disposition: 'Terminal', exit: 0 }), 'denied')
  const stopped = { ...receipt, disposition: 'Terminal', stopped: true } as const
  assert.equal(await reconcile(stopped), 'denied') // worker stopped but a helper is alive
  assert.equal(await reconcile(stopped, 0, { ...tree, binding: second.attempt }), 'denied')
  assert.deepEqual(await reconcile(stopped, 0), { attempt: second.attempt, admitted: true })
  assert.deepEqual(await reconcile(stopped), { attempt: second.attempt, admitted: false })
})
