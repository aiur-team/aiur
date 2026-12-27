import assert from 'node:assert/strict'
import test from 'node:test'
import { claim, type Claim, type ConditionalStore, type RepositoryState } from './claim.ts'
import { changeHolder } from './transfer.ts'
import { commitEffect, type Effect, type Destination, type EffectTransaction } from './commit.ts'

const a: Claim = {
  repoId: 'R', workKey: '42', scopes: ['branch', 'place'], holder: 'A',
  expectedGeneration: '0', action: 'acquire', op: 'initial', ttlMs: 10,
}
const push: Effect = {
  repoId: 'R', workKey: '42', scope: 'branch', place: 'place', holder: 'A',
  generation: '4', op: 'publish', digest: 'head-x',
}

function fixture() {
  const session = {
    now: 0,
    access: 'publish' as EffectTransaction['access'],
    repair: undefined as Effect | undefined,
    wait: () => {},
    fail: 'none' as 'none' | 'stage' | 'reply' | 'offline',
  }
  let durable = {
    claims: { leases: new Map(), receipts: new Map() } as RepositoryState,
    receipts: new Map<string, Effect>(),
    writes: [] as Effect[],
  }
  const store: ConditionalStore = {
    transact(repo, decide) {
      assert.equal(repo, a.repoId)
      return decide(durable.claims, session.now)
    },
  }
  assert.deepEqual(claim(a, store), { generation: '1', expiresAtMs: 10 })
  function handoff(holder: string, nextHolder: string, from: number) {
    const grant = changeHolder({
      ...a, action: 'transfer', holder, nextHolder, op: 'transfer-' + from, expectedGeneration: String(from),
    }, store)
    assert.deepEqual(grant, { generation: String(from + 1), expiresAtMs: session.now + 10 })
  }
  handoff('A', 'B', 1)
  handoff('B', 'C', 2)
  handoff('C', 'A', 3)
  session.now = 9

  const destination: Destination = {
    transactEffect(effect, decide) {
      if (session.fail === 'offline') throw new Error('disconnected')
      session.wait()
      const draft = structuredClone(durable)
      const repair = session.repair
      const authorizedRepair = repair && effect.digest === repair.digest && effect.op === repair.op
      const result = decide({
        claims: draft.claims, nowMs: session.now, receipts: draft.receipts,
        access: authorizedRepair ? 'publish' : session.access,
        write() {
          draft.writes.push(effect)
          if (session.fail === 'stage') throw new Error('transaction aborted')
        },
      })
      durable = draft
      if (session.fail === 'reply') throw new Error('reply lost')
      return result
    },
  }
  return { session, store, destination, handoff, state: () => durable }
}

test('one protected write and receipt, including after a lost reply and transfer', () => {
  const { session, destination, handoff, state } = fixture()
  session.fail = 'reply'
  assert.equal(commitEffect(push, destination), 'uncertain')
  assert.deepEqual(state().writes, [push])
  assert.deepEqual(state().receipts.get(push.op), push)
  handoff('A', 'B', 4)
  session.fail = 'none'
  session.access = 'history'
  const retry = { ...push, transport: 'retry' }
  assert.deepEqual(commitEffect(retry, destination), { id: push.op })
  for (const mismatch of ['digest', 'place', 'scope', 'workKey', 'generation', 'holder'] as const) {
    assert.equal(commitEffect({ ...push, [mismatch]: '5' }, destination), 'conflict', mismatch)
  }
  session.access = 'denied'
  assert.equal(commitEffect(push, destination), 'lost')
  session.access = 'unknown'
  assert.equal(commitEffect(push, destination), 'uncertain')
  assert.equal(state().writes.length, 1)
  assert.equal(state().receipts.size, 1)
})

test('the transaction sees the new holder even when the target head is unchanged', () => {
  const { session, destination, handoff, state } = fixture()
  session.wait = () => handoff('A', 'B', 4)
  assert.equal(commitEffect(push, destination), 'lost')
  assert.equal(state().writes.length, 0)
  assert.equal(state().receipts.size, 0)
  session.wait = () => {}
  const replacement = { ...push, holder: 'B', generation: '5' }
  assert.deepEqual(commitEffect(replacement, destination), { id: push.op })
  assert.deepEqual(state().writes, [replacement])
})

test('a pause after validation blocks a new publication but preserves a separately authorized repair', () => {
  const { session, destination, state } = fixture()
  session.wait = () => { session.access = 'history' }
  assert.equal(commitEffect(push, destination), 'lost')
  const repair = { ...push, op: 'repair', digest: 'fix-for-current-incident' }
  assert.equal(commitEffect(repair, destination), 'lost')
  session.repair = repair
  assert.equal(commitEffect({ ...repair, digest: 'different' }, destination), 'lost')
  assert.equal(commitEffect(push, destination), 'lost')
  assert.deepEqual(commitEffect(repair, destination), { id: 'repair' })
  assert.deepEqual(state().writes, [repair])
  assert.equal(state().receipts.size, 1)
})

test('release followed by clock rollback cannot revive a lease with the same generation', () => {
  const { store, session, destination, state } = fixture()
  session.wait = () => {
    const release = claim({ ...a, action: 'release', expectedGeneration: '4', op: 'release' }, store)
    assert.deepEqual(release, { generation: '4', expiresAtMs: 9 })
    session.now = 8
  }
  assert.equal(commitEffect(push, destination), 'uncertain')
  assert.equal(state().claims.observedAtMs, 9)
  assert.equal(state().writes.length, 0)
  assert.equal(state().receipts.size, 0)
})

test('a replay or refusal advances the same repository clock used for lease operations', () => {
  for (const kind of ['replay', 'refusal'] as const) {
    const { session, destination, store, state } = fixture()
    if (kind === 'replay') assert.deepEqual(commitEffect(push, destination), { id: push.op })
    session.now = 10
    assert.deepEqual(commitEffect(push, destination), kind === 'replay' ? { id: push.op } : 'lost')
    session.now = 9
    assert.equal(commitEffect({ ...push, op: 'later' }, destination), 'uncertain')
    assert.equal(claim({ ...a, workKey: '43', scopes: ['docs'], op: 'other' }, store), 'conflict')
    if (kind === 'replay') assert.deepEqual(commitEffect(push, destination), { id: push.op })
    assert.equal(state().writes.length, kind === 'replay' ? 1 : 0)
  }
})

test('failed transactions save neither half and a timely reconnect can publish', () => {
  const { session, destination, state } = fixture()
  const readOnly: Destination & { read(): RepositoryState } = { read: () => state().claims }
  assert.equal(commitEffect(push, readOnly), 'unsupported')
  for (const failure of ['offline', 'stage'] as const) {
    session.fail = failure
    assert.equal(commitEffect(push, destination), 'uncertain')
    assert.equal(state().writes.length, 0)
    assert.equal(state().receipts.size, 0)
  }
  session.fail = 'none'
  assert.deepEqual(commitEffect(push, destination), { id: push.op })
  assert.equal(state().writes.length, 1)
  assert.equal(state().receipts.size, 1)
})

test('only the matched scope, place, generation and holder may publish before expiry', () => {
  const variants = [
    push,
    { ...push, holder: 'B' },
    { ...push, generation: '1' },
    { ...push, scope: 'outside' },
    { ...push, place: 'outside' },
    { ...push, workKey: '43' },
  ]
  let cases = 0
  for (const time of [9, 10, 11]) {
    for (const access of ['publish', 'history', 'denied', 'unknown'] as const) {
      for (const input of variants) {
        const { session, destination, state } = fixture()
        session.wait = () => { session.now = time; session.access = access }
        const permitted = time === 9 && input === push && access === 'publish'
        const refusal = access === 'unknown' ? 'uncertain' : 'lost'
        assert.deepEqual(commitEffect(input, destination), permitted ? { id: push.op } : refusal)
        assert.deepEqual(state().writes, permitted ? [push] : [])
        assert.equal(state().receipts.size, Number(permitted))
        assert.equal(state().claims.observedAtMs, time)
        cases++
      }
    }
  }
  assert.equal(cases, 72)
})
