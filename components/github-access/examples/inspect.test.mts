// The classifier and admission are real. GitHub, the store, access, edits and time are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { GhRequest } from '../src/access.ts'
import type { QuotaState } from '../src/admission.ts'
import { inspectTicket, type Ask, type Desk, type Reply, type View } from './inspect.mts'

const endpoint = 'repos/o/r/issues/7'
const issue = { number: 7, title: 'Blocker', state: 'open', repository_url: 'https://api.github.com/repos/o/r' }
const ticket = { number: 7, title: 'Blocker', state: 'open' }
const hints = { limited: false, remaining: 4000, resetAtMs: 3_600_000 }
const settle = () => new Promise<void>(resolve => setImmediate(resolve))

function office() {
  const quota: QuotaState = { cooldownUntilMs: 0, windows: { core: { remaining: 4000, resetAtMs: 3_600_000 } }, debits: [] }
  const calls: GhRequest[] = [], waiting: { reply(change?: Partial<Reply>): Promise<void>, lose(): Promise<void> }[] = []
  const grants = new Map<string, string | null>([['ann', 'team'], ['bob', 'team'], ['worker', 'team'], ['guest', 'other']])
  const sim = { now: 0, hold: false, body: issue as object, generation: 1 as number | null }
  const desk: Desk = {
    api: 'https://api.github.com', reads: 0,
    now: () => sim.now, grant: viewer => grants.get(viewer) ?? null, generation: at => at === endpoint ? sim.generation : 0,
    held: new Map(), pending: new Map(),
    quota: { quotaRef: 'account', limits: { actorPerHour: 1000, idlePerHour: 0, keepForForeground: 0 },
      store: { transact: (_, decide) => decide(quota, sim.now) } },
    gh(request) {
      calls.push(request)
      const { promise, resolve, reject } = Promise.withResolvers<Reply>(), seen = sim.body
      const reply = (change: Partial<Reply> = {}) => { resolve({ status: 200, body: seen, hints, ...change }); return settle() }
      if (sim.hold) waiting.push({ reply, lose: () => { reject(Error('connection lost')); return settle() } })
      else void reply()
      return promise
    },
  }
  const ask = (viewer: string, purpose: Ask['purpose'], at = desk, maxAgeMs?: number) =>
    inspectTicket({ viewer, repo: 'o/r', number: 7, purpose, maxAgeMs }, at)
  const spent = () => [calls.length, quota.debits.length]
  return { desk, sim, grants, calls, waiting, quota, ask, spent }
}

test('two displays cost nothing, two equal refreshes share one read, and two verdicts bring the total to three', async () => {
  const { desk, sim, calls, ask, spent } = office()
  const none = { kind: 'unavailable', reason: 'no usable copy' }
  assert.deepEqual(await Promise.all([ask('ann', 'display'), ask('bob', 'display')]), [none, none])
  assert.deepEqual(spent(), [0, 0])
  const fresh = { kind: 'fresh', ticket, ageMs: 0 }
  assert.deepEqual(await Promise.all([ask('ann', 'refresh'), ask('worker', 'refresh')]), [fresh, fresh])
  assert.deepEqual(spent(), [1, 1])
  sim.now = 5
  assert.deepEqual(await ask('bob', 'display'), { kind: 'held', ticket, ageMs: 5 })
  const verdict = { kind: 'verdict', ticket, ageMs: 0 }
  for (let i = 0; i < 2; i++) assert.deepEqual(await ask('worker', 'decision'), verdict)
  assert.deepEqual(spent(), [3, 3])
  assert.deepEqual(calls.map(({ mode, visibilityRef }) => [mode, visibilityRef]), [['shared', 'team'], ['independent', 'team'], ['independent', 'team']])

  // The direct path: each of the same six readers sends its own GET.
  const direct = office()
  for (let i = 0; i < 6; i++) assert.deepEqual((await direct.desk.gh!({ ...calls[0] })).body, issue)
  assert.equal(direct.calls.length, 6)

  const { gh, ...offline } = desk
  for (const purpose of ['refresh', 'decision'] as const)
    assert.deepEqual(await ask('ann', purpose, offline), { kind: 'unavailable', reason: 'no GitHub transport' })
  assert.equal((await ask('ann', 'display', offline)).kind, 'held')
  assert.deepEqual(spent(), [3, 3])
})

test('fifty viewers that open, poll and reconnect cost the same as none, with an empty, current or expired copy', async () => {
  for (const copy of ['empty', 'current', 'expired'] as const) {
    const costs: number[][] = []
    for (const viewers of [0, 50]) {
      const { sim, grants, ask, spent } = office()
      if (copy !== 'empty') await ask('worker', 'refresh')
      const seeded = spent()
      const wanted = (): View => copy === 'current' ? { kind: 'held', ticket: { ...ticket, state: 'open' }, ageMs: sim.now }
        : { kind: 'unavailable', reason: 'no usable copy' }
      // Open, two polls and a reconnect. The copy may be shown until it is 15 minutes old.
      for (const at of copy === 'expired' ? [900_000, 900_001, 1_000_000, 1_000_001] : [1, 30_000, 60_000, 899_999]) {
        sim.now = at
        for (let i = 0; i < viewers; i++) grants.set('viewer ' + i, 'team')
        for (const view of await Promise.all(Array.from({ length: viewers }, (_, i) => ask('viewer ' + i, 'display')))) assert.deepEqual(view, wanted())
      }
      await settle()
      assert.deepEqual(spent(), seeded)
      costs.push(spent())
      // Without this read, a broken transport or an empty budget would look like free viewers.
      assert.deepEqual(await ask('worker', 'refresh'), { kind: 'fresh', ticket, ageMs: 0 })
      assert.deepEqual(spent(), seeded.map(n => n + 1))
    }
    assert.deepEqual(costs[1], costs[0])
  }
})

test('ten scheduled checks by three clients need ten reads, and a change blocks the old verdict', async () => {
  const { sim, waiting, ask, spent } = office()
  for (let i = 0; i < 10; i++) {
    sim.now = i * 60_000
    const views = await Promise.all(['ann', 'bob', 'worker'].map(viewer => ask(viewer, 'refresh')))
    assert.deepEqual(views.map(({ kind }) => kind), ['fresh', 'fresh', 'fresh'])
  }
  assert.deepEqual(spent(), [10, 10])
  sim.hold = true
  const old = [ask('worker', 'decision'), ask('ann', 'refresh')]
  sim.generation = 2
  const current = ask('bob', 'refresh')
  assert.equal(spent()[0], 13, 'a read from before the change must not be joined')
  for (const { reply } of waiting.slice(0, 2)) await reply()
  for (const view of await Promise.all(old)) assert.deepEqual(view, { kind: 'unavailable', reason: 'changed during the read' })
  assert.equal((await ask('ann', 'display')).kind, 'unavailable')
  await waiting[2].reply()
  assert.equal((await current).kind, 'fresh')
  // While an edit is unresolved nobody gets an answer, and nobody pays for one.
  sim.generation = null
  for (const purpose of ['display', 'refresh', 'decision'] as const)
    assert.deepEqual(await ask('ann', purpose), { kind: 'unavailable', reason: 'an edit is unresolved' })
  assert.deepEqual(spent(), [13, 13])
  sim.hold = false
  sim.generation = 3
  assert.equal((await ask('ann', 'refresh')).kind, 'fresh')
  assert.equal((await ask('bob', 'display')).kind, 'held')
})

test('a verdict never joins a refresh or another verdict, and leaves no copy', async () => {
  const { desk, sim, waiting, ask, spent } = office()
  sim.hold = true
  const refresh = ask('ann', 'refresh'), verdicts = [ask('ann', 'decision'), ask('ann', 'decision')]
  assert.equal(spent()[0], 3)
  await waiting[1].reply({ body: { ...issue, state: 'closed' } })
  await waiting[2].reply()
  assert.deepEqual((await Promise.all(verdicts)).map(view => 'ticket' in view && view.ticket.state), ['closed', 'open'])
  assert.equal(desk.held.size, 0)
  await waiting[0].reply()
  assert.equal((await refresh).kind, 'fresh')
})

test('a shared read reaches only callers who still hold the same grant', async () => {
  const { sim, grants, waiting, ask, spent } = office()
  sim.hold = true
  const views = ['ann', 'bob', 'guest'].map(viewer => ask(viewer, 'refresh'))
  assert.equal(spent()[0], 2, 'another grant needs its own read')
  // Ann started the read. Losing her access must not take the answer from Bob.
  grants.set('ann', null)
  await waiting[0].reply()
  await waiting[1].reply({ status: 404, body: undefined })
  assert.deepEqual(await Promise.all(views), [{ kind: 'denied' }, { kind: 'fresh', ticket, ageMs: 0 },
    { kind: 'unavailable', reason: 'GitHub answered 404' }])
  assert.deepEqual(await ask('ann', 'display'), { kind: 'denied' })
  assert.equal((await ask('bob', 'display')).kind, 'held')
  assert.equal((await ask('guest', 'display')).kind, 'unavailable')
  // A new grant does not inherit the copy of the old one.
  grants.set('bob', 'team 2')
  assert.equal((await ask('bob', 'display')).kind, 'unavailable')
  const verdict = ask('guest', 'decision')
  grants.set('guest', 'team')
  await waiting[2].reply()
  assert.deepEqual(await verdict, { kind: 'denied' })
  // The only reader lost access, so nothing may be kept for the next one.
  const last = office()
  last.sim.hold = true
  const lost = last.ask('ann', 'refresh')
  last.grants.set('ann', null)
  await last.waiting[0].reply()
  assert.deepEqual([await lost, last.desk.held.size], [{ kind: 'denied' }, 0])
})

test('a reader gets a shared answer only within its own age limit', async () => {
  const { desk, sim, waiting, ask, spent } = office()
  await ask('ann', 'refresh')
  sim.now = 4_999
  const reused = { kind: 'held', ticket, ageMs: 4_999 }
  assert.deepEqual(await ask('bob', 'refresh', desk, 5_000), reused)
  sim.now = 29_999
  assert.equal((await ask('bob', 'refresh', desk, Infinity)).kind, 'held')
  assert.equal(spent()[0], 1)
  // Too old for this caller, for any caller, without a usable limit, and for a verdict.
  for (const [at, purpose, limit] of [[29_999, 'refresh', 5_000], [59_999, 'refresh', Infinity], [59_999, 'refresh', NaN],
    [59_999, 'refresh', undefined], [59_999, 'decision', 60_000]] as const) {
    const before = spent()[0]
    sim.now = at
    assert.notEqual((await ask('bob', purpose, desk, limit)).kind, 'held')
    assert.equal(spent()[0], before + 1)
  }
  sim.hold = true
  // The last copy is too old for everyone, so all of them need a read.
  const start = sim.now += 60_000, before = spent()[0]
  const first = ask('ann', 'refresh')
  sim.now = start + 4_999
  const patient = ask('worker', 'refresh'), strict = ask('bob', 'refresh', desk, 5_000)
  assert.equal(spent()[0], before + 1)
  sim.now = start + 5_000
  const late = ask('bob', 'refresh', desk, 5_000), lost = ask('guest', 'refresh', desk, NaN), other = ask('guest', 'refresh', desk, NaN)
  assert.equal(spent()[0], before + 4)
  for (const { reply } of waiting) await reply()
  const fresh = { kind: 'fresh', ticket, ageMs: 5_000 }
  assert.deepEqual(await Promise.all([first, patient, strict, late]), [fresh, fresh,
    { kind: 'unavailable', reason: 'the shared answer is too old' }, { ...fresh, ageMs: 0 }])
  assert.deepEqual((await Promise.all([lost, other])).map(({ kind }) => kind), ['fresh', 'fresh'])
})

test('a slow read is dated from its start, is not joined after 30 seconds and never replaces a newer copy', async () => {
  const { sim, waiting, ask, spent } = office()
  sim.hold = true
  const slow = ask('ann', 'refresh')
  sim.now = 29_999
  const joined = ask('bob', 'refresh')
  assert.equal(spent()[0], 1)
  sim.now = 30_000
  sim.body = { ...issue, state: 'closed' }
  const next = ask('worker', 'refresh')
  assert.equal(spent()[0], 2)
  // The old reply arrives first. The newer read stays open for others.
  await waiting[0].reply()
  const third = ask('bob', 'refresh')
  assert.equal(spent()[0], 2)
  await waiting[1].reply()
  const closed = { ...ticket, state: 'closed' }
  assert.deepEqual(await Promise.all([slow, joined, next, third]), [{ kind: 'fresh', ticket, ageMs: 30_000 },
    { kind: 'unavailable', reason: 'the shared answer is too old' }, { kind: 'fresh', ticket: closed, ageMs: 0 }, { kind: 'fresh', ticket: closed, ageMs: 0 }])
  assert.deepEqual(await ask('ann', 'display'), { kind: 'held', ticket: closed, ageMs: 0 })
  // A restored clock that runs behind cannot make a copy current.
  sim.now = 29_999
  assert.equal((await ask('ann', 'display')).kind, 'unavailable')
  // Now the newer reply arrives first.
  const turned = office()
  turned.sim.hold = true
  const old = turned.ask('ann', 'refresh')
  turned.sim.now = 30_000
  turned.sim.body = sim.body
  const newer = turned.ask('bob', 'refresh')
  await turned.waiting[1].reply()
  await turned.waiting[0].reply()
  assert.deepEqual((await Promise.all([old, newer])).map(view => 'ticket' in view && view.ticket.state), ['open', 'closed'])
  const kept = await turned.ask('ann', 'display')
  assert.deepEqual(kept, { kind: 'held', ticket: closed, ageMs: 0 })
  // One caller cannot change what the next one sees.
  assert.throws(() => { Object.assign('ticket' in kept ? kept.ticket : {}, { state: 'open' }) }, TypeError)
  Object.assign(kept, { ageMs: 7 })
  assert.deepEqual(await turned.ask('bob', 'display'), { kind: 'held', ticket: closed, ageMs: 0 })
})

test('two forced reads in one millisecond keep the later request, in either reply order', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const { desk, sim, waiting, ask, spent } = office()
    sim.hold = true
    const first = ask('ann', 'refresh', desk, 0)
    sim.body = { ...issue, state: 'closed' }
    const second = ask('bob', 'refresh', desk, 0)
    assert.equal(spent()[0], 2)
    for (const i of order) await waiting[i].reply()
    assert.deepEqual((await Promise.all([first, second])).map(view => 'ticket' in view && view.ticket.state), ['open', 'closed'])
    assert.deepEqual(await ask('ann', 'display'), { kind: 'held', ticket: { ...ticket, state: 'closed' }, ageMs: 0 })
  }
})

test('a clock that goes back gives no answer, no join and no copy', async () => {
  for (const now of [99, NaN]) for (const recorded of [false, true]) {
    const { desk, sim, waiting, ask, spent } = office()
    sim.hold = true
    sim.now = 100
    const views = [ask('ann', 'refresh'), ask('bob', 'refresh'), ask('worker', 'decision')]
    assert.equal(spent()[0], 2)
    // The quota store refuses only an invalid time. The desk refuses the rest.
    const { grant } = desk
    if (recorded) desk.grant = viewer => { sim.now = now; return grant(viewer) }
    else sim.now = now
    for (const { reply } of waiting) { if (recorded) sim.now = 100; await reply() }
    const reason = recorded || now === 99 ? 'the clock went back' : 'use not recorded'
    for (const view of await Promise.all(views)) assert.deepEqual(view, { kind: 'unavailable', reason })
    assert.equal(desk.held.size, 0)
  }
  const { sim, waiting, ask, spent } = office()
  sim.hold = true
  sim.now = 100
  const future = ask('ann', 'refresh')
  sim.now = 99
  const own = ask('bob', 'refresh')
  assert.equal(spent()[0], 2, 'a read from the future must not be joined')
  sim.now = 100
  for (const { reply } of waiting) await reply()
  assert.deepEqual((await Promise.all([future, own])).map(view => 'ageMs' in view && view.ageMs), [0, 1])
})

test('a failed read gives no verdict, keeps the last copy and stays charged', async () => {
  const failures: [Partial<Reply> | 'lost', string][] = [['lost', 'no reply'], [{ status: 304 }, 'GitHub answered 304'], [{ status: 404 }, 'GitHub answered 404'],
    [{ body: undefined }, 'not this ticket'], [{ body: { ...issue, number: 8 } }, 'not this ticket'], [{ body: { ...issue, state: undefined } }, 'not this ticket'], [{ body: { ...issue, title: undefined } }, 'not this ticket'],
    ...['https://api.github.com/repos/o/moved', 'https://api.github.com/repos/o/moved?x=/repos/o/r', 'https://api.github.com/repos/o/moved#/repos/o/r',
      'https://else.example/repos/o/r', 'https://api.github.com/x/repos/o/r', 'https://api.github.com/repos/o/r/', '/repos/o/r', undefined]
      .map((repository_url): [Partial<Reply>, string] => [{ body: { ...issue, repository_url } }, 'not this ticket']), [{ hints: { limited: false, used: -1 } }, 'use not recorded']]
  for (const [failure, reason] of failures) for (const purpose of ['refresh', 'decision'] as const) {
    const { sim, waiting, ask, spent } = office()
    await ask('bob', 'refresh')
    sim.hold = true
    sim.now = 10
    const view = ask('ann', purpose)
    await (failure === 'lost' ? waiting[0].lose() : waiting[0].reply(failure))
    assert.deepEqual(await view, { kind: 'unavailable', reason })
    assert.deepEqual(await ask('ann', 'display'), { kind: 'held', ticket, ageMs: 10 })
    assert.deepEqual(spent(), [2, 2])
    sim.hold = false
    assert.equal((await ask('ann', purpose)).kind, purpose === 'refresh' ? 'fresh' : 'verdict')
  }
})

test('without allowance nothing is sent. The caller learns when to ask again, and displays go on', async () => {
  const { desk, sim, waiting, ask, spent } = office()
  await ask('bob', 'refresh')
  sim.hold = true
  const limited = ask('worker', 'decision')
  await waiting[0].reply({ status: 429, hints: { limited: true, retryAfterMs: 10_000 } })
  assert.deepEqual(await limited, { kind: 'unavailable', reason: 'GitHub answered 429' })
  sim.hold = false
  sim.now = 9_999
  for (const purpose of ['refresh', 'decision'] as const)
    assert.deepEqual(await ask('ann', purpose), { kind: 'unavailable', reason: 'no allowance', retryAtMs: 10_000 })
  assert.equal((await ask('ann', 'display')).kind, 'held')
  assert.deepEqual(spent(), [2, 2])
  sim.now = 10_000
  assert.equal((await ask('ann', 'decision')).kind, 'verdict')
  const broken: Desk = { ...desk, quota: { ...desk.quota, store: { transact() { throw Error('store offline') } } } }
  assert.deepEqual(await ask('ann', 'decision', broken), { kind: 'unavailable', reason: 'not admitted' })
  assert.deepEqual(spent(), [3, 3])
})

test('a write, a bad repository or an unknown caller is refused before anything is read', async () => {
  const { desk, ask, spent } = office()
  assert.deepEqual(await ask('nobody', 'decision'), { kind: 'denied' })
  assert.deepEqual(await ask('ann', 'write' as Ask['purpose']), { kind: 'denied' })
  for (const [repo, number] of [['o/r', 0], ['o/r', 1.5], ['o/..', 7], ['o/r/pulls/1?x=', 7]] as const)
    assert.deepEqual(await inspectTicket({ viewer: 'ann', repo, number, purpose: 'decision' }, desk), { kind: 'denied' })
  assert.deepEqual(spent(), [0, 0])
})
