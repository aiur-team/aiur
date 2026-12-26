// Pass an actual classified GET through the admission functions. Simulate the quota owner and GitHub.
import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyRead, type GhRequest } from './src/access.ts'
import { admitCall, settleCall, type QuotaState, type QuotaStore } from './src/admission.ts'

test('Snapshot readers spend nothing. A rate-limited independent read pauses every caller on the same account.', async () => {
  const query = { repo: 'org/test', visibilityRef: 'team', argv: ['api', 'repos/org/test/issues/7'] }
  const state: QuotaState = { cooldownUntilMs: 0, windows: {}, debits: [] }
  let now = 100, calls = 0
  const store: QuotaStore = { transact: (_, apply) => apply(state, now) }
  const decision = classifyRead({ ...query, purpose: 'decision' })
  assert.equal(decision.kind, 'independent')
  const broker = (actor: string, op: string) => async (read: GhRequest) => {
    assert.equal(read.mode, 'independent')
    assert.deepEqual(read.argv, [...query.argv, '--method', 'GET'])
    const quotaRef = 'account'
    const debit = admitCall({ quotaRef, op, actor, pool: 'core', units: 1, background: false,
      limits: { actorPerHour: 4, idlePerHour: 2, keepForForeground: 1 } }, store)
    if (debit.kind !== 'admitted') throw Error('deferred')
    calls++
    const reply = calls === 1 ? new Response(null, { status: 429, headers: { 'Retry-After': '10' } })
      : Response.json({ number: 7, state: 'open' })
    const hints = reply.ok ? { limited: false, used: 1 } :
      { limited: true, retryAfterMs: Number(reply.headers.get('Retry-After')) * 1000 }
    const receipt = settleCall({ quotaRef, op: debit.op, hints }, store)
    if (!reply.ok || receipt.kind !== 'settled') throw Error('unavailable')
    return reply.json()
  }
  const display = classifyRead({ ...query, purpose: 'display' })
  assert.equal(display.kind, 'snapshot')
  assert.equal('run' in display, false)
  assert.equal(state.debits.length, 0)
  assert.equal((await decision.run(broker('first', 'one'))).kind, 'unavailable')
  now += 9999
  assert.equal((await decision.run(broker('other', 'two'))).kind, 'unavailable')
  assert.equal(calls, 1)
  now++
  assert.deepEqual(await decision.run(broker('other', 'three')), { kind: 'ok', value: { number: 7, state: 'open' } })
  assert.equal(calls, 2)
})
