import assert from 'node:assert/strict'
import test from 'node:test'
import type { QuotaState } from '../src/admission.ts'
import { inspectTicket, type Host, type Inspection, type Reply, type Snapshot } from './inspect.mts'

const ticket = { repo: 'o/r', number: 7, title: 'Fix', state: 'open' as 'open' | 'closed' }

// Fake GitHub, clock, access and storage. The quota has room, so a missing call is never just an empty budget.
function fixture() {
  const quota: QuotaState = { cooldownUntilMs: 0, windows: {}, debits: [] }
  let next = 0
  const f = {
    now: 0, calls: [] as string[], left: 100, quota, generation: 1, state: ticket.state,
    refs: { worker: 'team', helper: 'team', viewer: 'team', other: 'other' } as Record<string, string | null>,
    gate: async () => {}, reply: (value: Reply): Reply => value,
    host: {
      now: () => f.now,
      access: actor => f.refs[actor] ? { visibilityRef: f.refs[actor], generation: f.generation } : null,
      async gh(request) {
        f.calls.push(request.mode + ' ' + request.argv[1])
        const seen = { ...ticket, state: f.state }, remaining = --f.left
        await f.gate()
        return f.reply({ ticket: seen, hints: { limited: false, remaining, resetAtMs: 3_600_000, used: 1 } })
      },
      budget: { quotaRef: 'user-1', limits: { actorPerHour: 100, idlePerHour: 0, keepForForeground: 0 }, store: { transact: (_, decide) => decide(quota, f.now) } },
      snapshots: new Map<string, Snapshot>(), active: new Map(),
    } as Host,
    ask: (purpose: Inspection['purpose'], more: Partial<Inspection> = {}) =>
      inspectTicket({ repo: 'o/r', issue: 7, actor: purpose === 'display' ? 'viewer' : 'worker', purpose, op: 'op' + ++next, ...more }, f.host),
    // A new process keeps saved answers and loses its pending reads.
    restart: () => { f.host = { ...f.host, snapshots: new Map(JSON.parse(JSON.stringify([...f.host.snapshots]))), active: new Map() } },
    cost: () => [f.calls.length, quota.debits.length],
  }
  return f
}
const live = (at = 0) => ({ kind: 'ok', ticket, source: 'live', validatedAtMs: at, ageMs: 0 })
const none = { kind: 'unavailable', reason: 'No held answer. Refresh to read GitHub' }

test('two viewers cost nothing, two refreshes share one call and two verdicts add two', async () => {
  const f = fixture()
  for (let i = 0; i < 2; i++) { assert.deepEqual(await f.ask('display'), none); f.restart() }
  assert.deepEqual(f.cost(), [0, 0])
  assert.deepEqual(await Promise.all([f.ask('refresh'), f.ask('refresh', { actor: 'helper' })]), [live(), live()])
  assert.deepEqual(f.cost(), [1, 1])
  f.now = 5
  for (let i = 0; i < 2; i++) assert.deepEqual(await f.ask('decision'), { ...live(5), verdict: 'open' })
  assert.deepEqual(f.calls, ['shared', 'independent', 'independent'].map(mode => mode + ' repos/o/r/issues/7'))
  assert.equal(f.quota.debits.length, 3)
  // The dated view has no verdict, even right after one was read.
  assert.deepEqual(await f.ask('display'), { ...live(), source: 'held', ageMs: 5 })
})

test('fifty viewers add no call or quota use to a schedule, and a refresh still reaches GitHub', async () => {
  async function trace(viewers: number) {
    const f = fixture()
    const look = async () => { for (let i = 0; i < viewers; i++) await f.ask('display') }
    await look()
    for (const at of [0, 40_000, 2_000_000]) {
      f.now = at
      await look()
      await f.ask('refresh')
      f.restart()
      await look()
    }
    return f
  }
  const quiet = await trace(0), busy = await trace(50)
  assert.deepEqual(busy.cost(), [3, 3])
  assert.deepEqual(quiet.cost(), busy.cost())
  const spent = ({ quota }: typeof busy) => ({ ...quota, debits: quota.debits.map(({ op, ...rest }) => rest) })
  assert.deepEqual(spent(quiet), spent(busy))
  busy.now += 899_999
  assert.deepEqual(await busy.ask('display'), { ...live(2_000_000), source: 'held', ageMs: 899_999 })
  busy.now++
  assert.deepEqual(await busy.ask('display'), none)
  assert.deepEqual(busy.cost(), [3, 3])
  assert.equal((await busy.ask('refresh')).kind, 'ok')
  assert.deepEqual(busy.cost(), [4, 4])
})

test('a missing transport gives no verdict and spends nothing', async () => {
  const f = fixture()
  await f.ask('refresh')
  delete f.host.gh
  const missing = { kind: 'unavailable', reason: 'No GitHub transport' }
  assert.deepEqual(await f.ask('decision'), missing)
  assert.equal((await f.ask('display')).kind, 'ok')
  f.now = 30_000
  assert.deepEqual(await f.ask('refresh'), missing)
  assert.deepEqual(f.cost(), [1, 1])
})

test('a refresh reuses only an answer younger than its limit', async () => {
  const f = fixture()
  await f.ask('refresh')
  f.now = 29_999
  assert.deepEqual(await f.ask('refresh', { maxAgeMs: 60_000 }), { ...live(), source: 'held', ageMs: 29_999 })
  assert.equal(f.calls.length, 1)
  assert.deepEqual(await f.ask('refresh', { maxAgeMs: 5_000 }), live(29_999))
  f.now = 59_999
  assert.deepEqual(await f.ask('refresh', { maxAgeMs: 60_000 }), live(59_999))
  assert.deepEqual(await f.ask('refresh', { maxAgeMs: 0 }), live(59_999))
  assert.equal(f.calls.length, 4)
  f.now = 10 // A clock that went back proves no age.
  assert.deepEqual(await f.ask('display'), none)
  // Ten checks by three clients over five minutes cost one call for each period.
  const g = fixture()
  for (let i = 0; i < 10; i++) {
    g.now = i * 30_000
    for (const actor of ['worker', 'helper', 'worker']) await g.ask('refresh', { actor })
  }
  assert.deepEqual(g.cost(), [10, 10])
})

test('a decision never joins or reuses a shared read, and a stricter reader does not join an old one', async () => {
  const f = fixture()
  await f.ask('refresh')
  f.now = 30_000
  const gate = Promise.withResolvers<void>()
  f.gate = () => gate.promise
  const slow = f.ask('refresh')
  f.gate = async () => {}
  f.state = 'closed'
  f.now = 36_000
  const decided = await f.ask('decision')
  assert.deepEqual(decided, { ...live(36_000), ticket: { ...ticket, state: 'closed' }, verdict: 'closed' })
  const strict = await f.ask('refresh', { maxAgeMs: 5_000 })
  assert.equal(strict.kind === 'ok' && strict.ticket.state, 'closed')
  assert.equal(f.calls.length, 4)
  gate.resolve()
  assert.deepEqual(await slow, { ...live(30_000), ageMs: 6_000 })
  // The older reply arrived last and did not replace the newer answer.
  const shown = await f.ask('display')
  assert.equal(shown.kind === 'ok' && shown.ticket.state, 'closed')
})

test('access and ticket changes during a read are checked for each reader', async () => {
  const f = fixture()
  await f.ask('decision') // Learn the quota window, so later calls can overlap.
  const gate = Promise.withResolvers<void>()
  f.gate = () => gate.promise
  const pair = [f.ask('refresh'), f.ask('refresh', { actor: 'helper' })], verdict = f.ask('decision')
  f.refs.worker = null
  gate.resolve()
  assert.deepEqual(await Promise.all([...pair, verdict]), [{ kind: 'deny' }, live(), { kind: 'deny' }])
  assert.deepEqual(await f.ask('refresh'), { kind: 'deny' })
  assert.deepEqual(await f.ask('refresh', { repo: '../r', actor: 'helper' }), { kind: 'deny' })
  // Another grant cannot see this answer.
  f.refs.viewer = 'other'
  assert.deepEqual(await f.ask('display'), none)
  f.refs.viewer = 'team'
  assert.equal((await f.ask('display')).kind, 'ok')
  for (const more of [{ issue: 8 }, { repo: 'o/s' }]) assert.deepEqual(await f.ask('display', more), none)
  // A changed grant during a read is as good as none.
  f.gate = async () => { f.refs.helper = 'other' }
  assert.deepEqual(await f.ask('refresh', { actor: 'helper', maxAgeMs: 0 }), { kind: 'deny' })
  f.generation = 2
  assert.deepEqual(await f.ask('display'), none)

  const g = fixture(), wait = Promise.withResolvers<void>()
  await g.ask('decision')
  g.gate = () => wait.promise
  const old = [g.ask('refresh'), g.ask('decision')]
  g.generation = 2
  g.gate = async () => {}
  assert.equal((await g.ask('refresh')).kind, 'ok')
  wait.resolve()
  const changed = { kind: 'unavailable', reason: 'The ticket changed during this read' }
  assert.deepEqual(await Promise.all(old), [changed, changed])
  assert.equal((await g.ask('display')).kind, 'ok', 'the old reply did not replace the new answer')
})

test('a refused, lost or wrong answer is never shown and its cost stays counted', async () => {
  const hints = { limited: false }
  for (const [reply, reason] of [[() => { throw new Error('reset') }, 'GitHub did not answer'], [() => ({ hints }), 'GitHub gave no complete answer for this ticket'],
    [() => ({ hints, ticket: { ...ticket, repo: 'o/other' } }), 'GitHub gave no complete answer for this ticket'],
    [() => ({ hints, ticket: { ...ticket, number: 8 } }), 'GitHub gave no complete answer for this ticket']] as [() => Reply, string][]) {
    const f = fixture()
    f.reply = reply
    assert.deepEqual(await f.ask('refresh'), { kind: 'unavailable', reason })
    assert.deepEqual([f.cost(), f.quota.debits[0].units, await f.ask('display')], [[1, 1], 1, none])
  }
  const f = fixture()
  f.reply = () => ({ hints: { limited: true, retryAfterMs: 60_000 } })
  assert.equal((await f.ask('refresh')).kind, 'unavailable')
  for (const purpose of ['refresh', 'decision'] as const) assert.deepEqual(await f.ask(purpose), { kind: 'cooldown', untilMs: 60_000 })
  assert.deepEqual(f.cost(), [1, 1])
  f.now = 60_000
  f.reply = value => value
  assert.deepEqual(await f.ask('refresh', { op: 'again' }), live(60_000))
  f.now = 90_000
  assert.deepEqual(await f.ask('refresh', { op: 'again' }), { kind: 'unavailable', reason: 'The call was not admitted: duplicate' })
  f.host.budget.store = { transact() { throw new Error('offline') } }
  assert.deepEqual(await f.ask('decision'), { kind: 'unavailable', reason: 'The call was not admitted: unavailable' })
  assert.deepEqual(f.cost(), [2, 2])
})
