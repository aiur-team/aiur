// Ticket owner → child grant → Runner admission and recovery. SQLite is real. The lease owner and stop signal are controlled.
import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { claim, type ConditionalStore, type RepositoryState } from './src/claim.ts'
import { changeHolder } from './src/transfer.ts'
import { reserveAttempt } from '../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt } from '../group-runner/src/recovery.ts'

test('Reassign an orphan without starting a second writer before the first one stops', async t => {
  const authority: RepositoryState = { leases: new Map(), receipts: new Map() }
  const owner: ConditionalStore = { transact: (_, decide) => decide(authority, 100) }
  const request = { repoId: 'example', workKey: 'ticket', scopes: ['renderer'], holder: 'first',
    ttlMs: 300, expectedGeneration: '0', op: 'acquire', action: 'acquire' } as const
  const initial = claim(request, owner)
  assert.ok(typeof initial === 'object')
  const old = { ...request, expectedGeneration: initial.generation, child: 'build', op: 'child' }
  assert.deepEqual(claim(old, owner), initial)
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const payload = { inputHash: 'input', revision: 'rev', deadlineMs: 200, limitRef: 'local' }
  function reserve(generation: string) {
    const coordinated = { work: request.workKey, generation, child: old.child }
    const intent = { key: 'run/' + generation, intentDigest: 'job', coordinated }
    const reservation = reserveAttempt(intent, db)
    assert.ok(typeof reservation === 'object')
    const { attempt } = reservation
    return { attempt, intent, admit(holdsClear: boolean) {
      const lease = authority.leases.get(request.workKey)
      const owned = lease?.generation === generation && lease.children.has(old.child)
      return reserveAttempt(intent, db, { attempt, payload, grant: {
        ...coordinated, attempt, owned, holdsClear, host: true, spend: true,
      } })
    } }
  }
  const first = reserve(initial.generation)
  assert.deepEqual(first.admit(true), { attempt: first.attempt, admitted: true })
  const handoff = { ...request, action: 'transfer', op: 'move', expectedGeneration: initial.generation, nextHolder: 'second' } as const
  const next = changeHolder(handoff, owner)
  assert.ok(typeof next === 'object')
  assert.deepEqual(changeHolder(handoff, owner), next)
  assert.deepEqual(first.admit(true), { attempt: first.attempt, admitted: false })
  const second = reserve(next.generation)
  assert.equal(second.admit(true), 'denied') // the new holder has no child grant yet
  assert.deepEqual(claim({ ...old, op: 'next child', holder: handoff.nextHolder, expectedGeneration: next.generation }, owner), next)

  const binding = { attempt: first.attempt, route: 'local', model: 'one', role: 'worker', account: 'a' }
  const receipt = { ...payload, binding, generation: initial.generation, session: 's', turn: 1, events: [] }
  async function reconcile(record?: Receipt) {
    const status = await recoverAttempt(first.intent.key, 0, {
      reservations: db,
      sessions: { transact: (_, apply) => apply({ binding, session: 's', turns: 1, turnOpen: true, delivered: [] }).result },
      access: () => 'status', lookup: async () => record, cancel: async () => assert.fail(),
    })
    return second.admit(status !== 'uncertain' && status.disposition === 'Terminal')
  }
  assert.equal(await reconcile(), 'denied')
  assert.equal(await reconcile({ ...receipt, disposition: 'Started' }), 'denied')
  assert.equal(await reconcile({ ...receipt, disposition: 'Terminal', stopped: true, generation: 'wrong' }), 'denied')
  const stopped = { ...receipt, disposition: 'Terminal', stopped: true } as const
  assert.deepEqual(await reconcile(stopped), { attempt: second.attempt, admitted: true })
  assert.deepEqual(await reconcile(stopped), { attempt: second.attempt, admitted: false })
})
