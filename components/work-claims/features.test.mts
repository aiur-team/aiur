// Ticket owner → child grant → Runner admission and recovery. SQLite is real. The lease owner and stop signal are controlled.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { finish, type Tree } from '../agent-sandbox/src/cleanup.ts'
import { DatabaseSync } from 'node:sqlite'
import { claim, type ConditionalStore, type RepositoryState } from './src/claim.ts'
import { changeHolder } from './src/transfer.ts'
import { reserveAttempt } from '../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt } from '../group-runner/src/recovery.ts'

for (const cause of ['transfer', 'expiry']) test('No second writer after ' + cause + ' until the first tree is clear', async t => {
  let now = 100
  const authority: RepositoryState = { leases: new Map(), receipts: new Map() }
  const owner: ConditionalStore = { transact: (_, decide) => decide(authority, now) }
  const request = { repoId: 'example', workKey: 'ticket', scopes: ['renderer'], holder: 'first',
    ttlMs: 300, expectedGeneration: '0', op: 'acquire', action: 'acquire' } as const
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
  const payload = { inputHash: 'input', revision: 'rev', deadlineMs: 900, limitRef: 'local' }
  function reserve(generation: string, holder: string) {
    const coordinated = { work: request.workKey, generation, child: old.child }
    const intent = { key: 'run/' + generation, intentDigest: 'job', coordinated }
    const reservation = reserveAttempt(intent, db)
    assert.ok(typeof reservation === 'object')
    const { attempt } = reservation
    return { attempt, intent, admit(holdsClear: boolean) {
      const lease = authority.leases.get(request.workKey)
      const owned = lease?.generation === generation && lease.holder === holder &&
        now < lease.expiresAtMs && lease.children.has(old.child)
      return reserveAttempt(intent, db, { attempt, payload, grant: {
        ...coordinated, attempt, owned, holdsClear, host: true, spend: true,
      } })
    } }
  }
  const first = reserve(initial.generation, request.holder)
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
  assert.deepEqual(first.admit(true), { attempt: first.attempt, admitted: false })
  const second = reserve(next.generation, handoff.nextHolder)
  assert.equal(second.admit(true), 'denied') // the new holder has no child grant yet
  assert.deepEqual(claim({ ...old, op: 'next child', holder: handoff.nextHolder, expectedGeneration: next.generation }, owner), next)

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
