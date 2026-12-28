import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { assignAttempt } from '../../group-usage/events.ts'
import type { Saved } from './session.ts'
import { linkUsage, type Observation, type UsageHost } from './usage.ts'

function fixture(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const binding = {
    attempt: 'a', role: 'writer', route: 'plan', account: 'chosen', model: 'worker-3', generation: 'claim-7',
  }
  const session = 's'
  const receipt: Observation = {
    binding, session, provider: 'actual', run: 'r', model: { family: 'worker', release: 'worker-3' },
    ticket: { provider: 'tracker', instance: 'origin', project: 'P', nativeId: 'N', generation: 'life-2' },
  }
  let saved: Saved = { binding: { ...binding }, session, delivered: [], turns: 1, turnOpen: false }
  let granted = true
  const writes: Parameters<UsageHost['assign']>[0][] = []
  const host: UsageHost = {
    ledger: db,
    sessions: {
      transact(attempt, decide) {
        assert.equal(attempt, 'a')
        const { result, save } = decide(structuredClone(saved))
        if (save) saved = structuredClone(save)
        return result
      },
    },
    permits: (attempt, project) => granted && attempt === 'a' && (!project || project === 'P'),
    async observe() { return receipt },
    async fetchPage(request) { return { ...request, revision: 'edit-1', generation: 'life-2', state: 'open', values: {} } },
    assign(record, db, mode) {
      assert.equal(mode, 'initial')
      assert.ok(saved.usageIntent)
      writes.push(record)
      return assignAttempt(record, db, mode)
    },
  }
  return { host, receipt, writes, revoke: () => { granted = false } }
}

test('a late tracker result does not change the assignment chosen on another host', async t => {
  const { host, receipt, writes } = fixture(t)
  const blocked = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>()
  const slow = linkUsage('a', { ...host, async fetchPage(request) {
    blocked.resolve()
    await resume.promise
    return host.fetchPage(request)
  } })
  await blocked.promise
  receipt.ticket.nativeId = 'other'
  const winner = await linkUsage('a', host)
  assert.equal(winner.kind, 'assigned')
  resume.resolve()
  assert.deepEqual(await slow, { kind: 'mismatch' })
  receipt.model = { family: 'different', release: 'worker-3' }
  assert.deepEqual(await linkUsage('a', host), { kind: 'newAttempt' })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].ticket, winner.ticket)
})

test('read failures and revocation have no effect, even if another handle has the same session name', async t => {
  const { host, receipt, revoke, writes } = fixture(t)
  for (const change of [
    { session: 'neighbor' }, { binding: { ...receipt.binding, generation: 'claim-8' } },
    { binding: { ...receipt.binding, account: 'other' } }, { run: '' },
  ]) {
    const result = await linkUsage('a', { ...host, async observe() { return { ...receipt, ...change } } })
    assert.deepEqual(result, { kind: 'mismatch' })
  }
  assert.deepEqual(await linkUsage('a', { ...host, async observe() { return null } }), { kind: 'unavailable' })
  const lost = await linkUsage('a', { ...host, async fetchPage(request) {
    revoke()
    return host.fetchPage(request)
  } })
  assert.deepEqual(lost, { kind: 'denied' })
  assert.deepEqual(await linkUsage('a', host), { kind: 'denied' })
  assert.deepEqual(writes, [])
})

test('a locked ledger leaves a sealed retry, even if a new tracker generation is now visible', async t => {
  const { host, receipt, writes } = fixture(t)
  host.ledger.exec('BEGIN')
  assert.deepEqual(await linkUsage('a', host), { kind: 'unavailable' })
  host.ledger.exec('ROLLBACK')
  receipt.ticket.generation = 'life-3'
  assert.deepEqual(await linkUsage('a', host), { kind: 'mismatch' })
  receipt.ticket.generation = 'life-2'
  const retry = await linkUsage('a', { ...host, async fetchPage() { return null } })
  assert.equal(retry.kind, 'assigned')
  assert.equal(retry.duplicate, false)
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[0], writes[1])
})
