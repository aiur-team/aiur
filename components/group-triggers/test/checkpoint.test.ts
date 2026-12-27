// A retention worker cleans one host for each due pass. A timer, a disk event and a coordinator can all ask for it.
// planAction and dueWindow are real. The target, its permissions, the clock and the gateways are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { planAction, windowStart, type Rule, type Signal } from '../plan.ts'
import { dueWindow, type Source } from '../windows.ts'

const DAY = 86_400_000, MONDAY = Date.UTC(2026, 11, 21), NOON = MONDAY + DAY / 2
type Mode = 'on' | 'watching' | 'off'
type Operation = {
  key: string, lock: string, target: string, work: string
  windowUtcMs: number, evidence: string, state: 'reserved' | 'running' | 'done' | 'refused'
}
type State = {
  nowMs: number, modes: Record<string, Mode>
  // The work each target needs now: ticket generation and revision. A closed ticket has none.
  current: Record<string, string>
  operations: Operation[], effects: string[]
}
type Weaker = 'old answers are enough' | 'the lock holds for one window' | 'permission is checked once' | 'a late start is fine'
type Wake = Omit<Signal, 'windowUtcMs' | 'enabled' | 'rule'> & { rule: Rule & { period: 'daily' }, nowMs: number, sources: Source[] }

/** Simulated owner of the work. Each method is one atomic step, and state is all that survives a restart. */
class Target {
  state: State
  weaker?: Weaker
  constructor(state: State, weaker?: Weaker) { this.state = state; this.weaker = weaker }

  look(rule: string, key: string, lock: string) {
    const last = this.state.operations.findLast(o => o.lock === lock && ['running', 'done'].includes(o.state))
    return { mode: this.state.modes[rule] ?? 'off', operation: this.#known(key, lock),
      checkpoint: last && { windowUtcMs: last.windowUtcMs, evidence: last.evidence } }
  }

  /** Return the operation that already exists, or save a new one. A watched rule saves nothing. */
  reserve(wanted: Omit<Operation, 'state'>, rule: string) {
    const known = this.weaker === 'old answers are enough' ? undefined : this.#known(wanted.key, wanted.lock)
    if (known) return known
    if (!this.#fresh(wanted)) return 'stale'
    const refusal = this.#refusal(rule)
    if (refusal) return refusal
    const operation: Operation = { ...wanted, state: 'reserved' }
    this.state.operations.push(operation)
    return operation
  }

  /** Start with the permission of the rule that asks now, whoever made the reservation. */
  start(key: string, rule: string) {
    const operation = this.state.operations.findLast(o => o.key === key)
    assert.ok(operation)
    const refusal = this.weaker === 'permission is checked once' ? undefined : this.#refusal(rule)
    if (refusal) return refusal
    if (operation.state !== 'reserved') return operation.state
    if (!this.#fresh(operation) && this.weaker !== 'a late start is fine') return operation.state = 'refused'
    // A reservation does not prove that the target is still free.
    if (this.weaker !== 'old answers are enough' && this.state.operations.some(o => this.#holds(o, operation.lock))) return 'unresolved'
    // look() must see starts in execution order, even when a reservation resumes late.
    const log = this.state.operations
    log.splice(log.indexOf(operation), 1)
    log.push(operation)
    operation.state = 'running'
    this.state.effects.push('start ' + operation.target)
    return 'started'
  }

  /** The owner has proof of what happened. It closes the same operation. */
  settle(key: string, ran: boolean) {
    const operation = this.state.operations.find(o => o.key === key)
    assert.ok(operation)
    operation.state = ran ? 'done' : 'refused'
  }

  #refusal(rule: string) {
    const mode = this.state.modes[rule]
    return mode === 'on' ? undefined : mode === 'watching' ? 'wouldStart' : 'ignored'
  }

  #known(key: string, lock: string) {
    // Another reservation on this target is old. start refuses it, so it never ran and holds nothing.
    const known = this.state.operations.findLast(o => o.key === key || this.#holds(o, lock))
    return known && { ...known }
  }

  #holds(o: Operation, lock: string) {
    return o.lock === lock && o.state === 'running' && this.weaker !== 'the lock holds for one window'
  }

  #fresh({ target, work, windowUtcMs }: Pick<Operation, 'target' | 'work' | 'windowUtcMs'>) {
    return this.state.current[target] === work && windowStart('daily', this.state.nowMs) === windowUtcMs
  }
}

type Call = 'look' | 'reserve' | 'start'
/** The connection to the target. It has no call that opens a ticket or a session. A lost request or reply throws. */
type Link = { [K in Call]: (...args: Parameters<Target[K]>) => Promise<ReturnType<Target[K]>> }

// blockedBy names the unresolved operation that holds the target.
type Outcome = { answer: string, key?: string, occurrenceId?: string, blockedBy?: string }

/** Take one wakeup to at most one start. It remembers nothing, so a restart is the same call again. */
async function driveCheckpoint(wake: Wake, link: Link): Promise<Outcome> {
  const { rule, scope, target, subject, revision, nowMs, sources } = wake
  const windowUtcMs = windowStart(rule.period, wake.occurredMs)
  // The target owns the switch, so this is only a preview until the lookup returns it.
  const action = planAction({ ...wake, windowUtcMs, enabled: true })
  if (typeof action === 'string') return { answer: action }
  const { operationKey: key, occurrenceId, exclusiveScope: lock = key } = action
  const say = (answer: string, blockedBy?: string) => ({ answer, key, occurrenceId, blockedBy })
  try {
    const { mode, operation, checkpoint } = await link.look(rule.name, key, lock)
    let found: Operation | string | undefined = operation
    if (!found) {
      const due = dueWindow({ enabled: mode !== 'off', period: rule.period, nowMs, sources, ignoreBy: new Set(['retention']), checkpoint })
      if (typeof due === 'string') return say(due)
      if (due.gap) return say('gap')
      found = await link.reserve({ key, lock, target, work: JSON.stringify([scope, subject, revision]), windowUtcMs, evidence: due.evidence }, rule.name)
    }
    if (typeof found === 'string') return say(found)
    if (found.key !== key) return say('unresolved', found.key)
    return say(found.state === 'reserved' ? await link.start(key, rule.name) : found.state)
  } catch (error) {
    if (!(error instanceof Lost)) throw error
    return say('uncertain')
  }
}

class Lost extends Error {}
const connect = (target: Target, before = async (_: Call) => {}, after: (call: Call, reply: unknown) => Promise<void> = before): Link => {
  const call = <K extends Call>(name: K) => async (...args: Parameters<Target[K]>) => {
    await before(name)
    const reply = (target[name] as (...a: Parameters<Target[K]>) => ReturnType<Target[K]>)(...args)
    await after(name, reply)
    return reply
  }
  return { look: call('look'), reserve: call('reserve'), start: call('start') }
}

const work = (subject = 'policy', revision = 'r1', scope = 'repo') => JSON.stringify([scope, subject, revision])
const world = (more: Partial<State> = {}): State => ({ nowMs: NOON, modes: { nightly: 'on', pressure: 'on', coordinator: 'on' },
  current: { 'host-a': work(), 'host-b': work() }, operations: [], effects: [], ...more })
const items = (...ids: string[]): Source[] => [{ name: 'worktrees', items: ids.map(id => ({ id, digest: 'ended', by: 'runner' })) }]
const timer: Wake = { scope: 'repo', target: 'host-a', subject: 'policy', revision: 'r1', exclusive: true, rule: { name: 'nightly', period: 'daily' },
  origin: 'timer', signalId: 'monday', occurredMs: NOON, nowMs: NOON, sources: items('w1') }
const pressure: Wake = { ...timer, rule: { name: 'pressure', topic: 'disk.warning', period: 'daily' }, topic: 'disk.warning', origin: 'host-a', signalId: 'e1', occurredMs: NOON - 5 }
const coordinator: Wake = { ...timer, rule: { name: 'coordinator', period: 'daily' }, origin: 'gateway-2', signalId: 'sweep-7' }
const tuesday = { occurredMs: NOON + DAY, nowMs: NOON + DAY, signalId: 'tuesday' }
const deliveries = [pressure, pressure, timer, coordinator]

const restart = (target: Target) => new Target(JSON.parse(JSON.stringify(target.state)), target.weaker)
async function drive(target: Target, ...wakes: Wake[]) {
  const answers: string[] = []
  for (const wake of wakes) answers.push((await driveCheckpoint(wake, connect(target))).answer)
  return answers
}

/** Try every order of target calls. Two orders that lead to the same state and the same replies continue as one. */
async function everyOrder(wakes: Wake[], create: () => Target, check: (target: Target, answers: string[]) => void, between?: (target: Target) => void) {
  const orders: number[][] = [[]], seen = new Set<string>()
  let ends = 0
  for (const order of orders) {
    const target = create(), waiting = new Map<number, () => void>(), heard = wakes.map((): unknown[] => [])
    const drivers = wakes.map((wake, i) => driveCheckpoint(wake, connect(target,
      () => new Promise<void>(go => waiting.set(i, go)), async (_, reply) => { heard[i].push(reply) })))
    // One extra turn can change the world at any moment, for example to revoke a rule.
    if (between) waiting.set(wakes.length, () => between(target))
    await new Promise(setImmediate)
    for (const i of order) {
      const go = waiting.get(i)
      assert.ok(go)
      waiting.delete(i)
      go()
      await new Promise(setImmediate)
    }
    if (!waiting.size) {
      ends++
      check(target, (await Promise.all(drivers)).map(({ answer }) => answer))
      continue
    }
    const state = JSON.stringify([target.state, heard, [...waiting.keys()].sort()])
    if (seen.has(state)) continue
    seen.add(state)
    for (const i of waiting.keys()) orders.push([...order, i])
  }
  return ends
}

test('watching first, then one event twice, a timer and a coordinator start one cleanup', async () => {
  const target = new Target(world({ modes: { nightly: 'watching', pressure: 'watching', coordinator: 'watching' } }))
  const before = structuredClone(target.state)
  assert.deepEqual(await drive(target, ...deliveries), Array(4).fill('wouldStart'))
  assert.deepEqual(target.state, before)
  for (const rule of Object.keys(target.state.modes)) target.state.modes[rule] = 'on'
  assert.deepEqual(await drive(target, ...deliveries), ['started', 'running', 'running', 'running'])
  assert.deepEqual(target.state.effects, ['start host-a'])
  // Every signal names the same operation and keeps its own identity. The replay is the same signal.
  const seen = await Promise.all([...deliveries, { ...pressure, signalId: 'e2' }].map(wake => driveCheckpoint(wake, connect(target))))
  assert.equal(new Set(seen.map(r => r.key)).size, 1)
  assert.equal(new Set(seen.map(r => r.occurrenceId)).size, 4)
})

test('every order of the four deliveries gives one start, and a second host has its own', async () => {
  const ends = await everyOrder(deliveries, () => new Target(world()), ({ state }, answers) => {
    assert.deepEqual(state.effects, ['start host-a'])
    assert.equal(state.operations.length, 1)
    assert.equal(answers.filter(answer => answer === 'started').length, 1)
  })
  assert.ok(ends > 10, String(ends))
  const other = { ...timer, target: 'host-b' }
  await everyOrder([timer, pressure, other], () => new Target(world()), ({ state }) =>
    assert.deepEqual(state.effects.toSorted(), ['start host-a', 'start host-b']))
})

test('a revoked rule never reaches the worker, whenever the permission ends', async () => {
  const off = new Target(world({ modes: { nightly: 'on', pressure: 'off' } }))
  // It stops after the lookup and never asks for a reservation.
  assert.equal((await driveCheckpoint(pressure, connect(off, async call => assert.equal(call, 'look')))).answer, 'ignored')
  assert.deepEqual(off.state.operations, [])
  // The other rule still has its own permission.
  assert.deepEqual(await drive(off, timer), ['started'])

  const outcomes = new Set<string>()
  await everyOrder([pressure, pressure], () => new Target(world()), ({ state }, answers) => {
    const revoked = state.effects.indexOf('revoked')
    assert.ok(state.effects.lastIndexOf('start host-a') <= revoked, state.effects.join())
    for (const answer of answers) outcomes.add(answer)
  }, ({ state }) => { state.modes.pressure = 'off'; state.effects.push('revoked') })
  for (const answer of ['started', 'ignored']) assert.ok(outcomes.has(answer), answer)
})

test('a connection lost at any call still gives one start after a restart', async () => {
  for (const name of ['look', 'reserve', 'start'] as const) for (const side of ['request', 'reply'] as const) {
    const lose = async (call: Call) => { if (call === name) throw new Lost() }
    const keep = async () => {}
    const first = new Target(world())
    const { answer } = await driveCheckpoint(pressure, side === 'request' ? connect(first, lose, keep) : connect(first, keep, lose))
    assert.equal(answer, 'uncertain')
    const again = restart(first), label = name + ' ' + side
    const ran = name === 'start' && side === 'reply'
    assert.deepEqual(first.state.effects, ran ? ['start host-a'] : [], label)
    assert.deepEqual(await drive(again, timer, pressure), [ran ? 'running' : 'started', 'running'], label)
    assert.deepEqual(again.state.effects, ['start host-a'], label)
  }
})

test('a rule starts only with its own permission, also when another rule made the reservation', async () => {
  // The first gateway reserves and stops before its start request leaves.
  async function reserved(wake: Wake) {
    const target = new Target(world())
    const lose = async (call: Call) => { if (call === 'start') throw new Lost() }
    assert.equal((await driveCheckpoint(wake, connect(target, lose, async () => {}))).answer, 'uncertain')
    assert.equal(target.state.operations[0].state, 'reserved')
    return restart(target)
  }
  const nightly = await reserved(timer)
  for (const [mode, answer] of [['off', 'ignored'], ['watching', 'wouldStart']] as const) {
    nightly.state.modes.pressure = mode
    assert.deepEqual(await drive(nightly, pressure), [answer])
    assert.deepEqual(nightly.state.effects, [])
  }
  assert.deepEqual(await drive(nightly, timer), ['started'])

  // Revoking the rule that reserved does not take the day from the rule that is still allowed.
  const revoked = await reserved(pressure)
  revoked.state.modes.pressure = 'off'
  assert.deepEqual(await drive(revoked, pressure, timer), ['ignored', 'started'])
  // The stopped request of the first gateway arrives late, even after its rule is on again.
  revoked.state.modes.pressure = 'on'
  assert.equal(revoked.start(revoked.state.operations[0].key, 'pressure'), 'running')
  assert.deepEqual(revoked.state.effects, ['start host-a'])

  // The disk rule is revoked at every point of both wakeups. The timer always gets the day's one cleanup done.
  const starters = new Set<string>()
  await everyOrder([pressure, timer], () => new Target(world()), ({ state }, [disk, night]) => {
    assert.deepEqual(state.effects.filter(effect => effect !== 'revoked'), ['start host-a'])
    if (disk === 'started') assert.ok(state.effects.indexOf('start host-a') < state.effects.indexOf('revoked'))
    assert.ok([disk, night].filter(answer => answer === 'started').length === 1, disk + ' ' + night)
    starters.add(disk === 'started' ? 'disk' : 'night')
  }, ({ state }) => { state.modes.pressure = 'off'; state.effects.push('revoked') })
  assert.equal(starters.size, 2)

  // Nobody came back on Monday. Tuesday goes on, and Monday's late request starts nothing.
  const left = await reserved(timer), monday = left.state.operations[0].key
  left.state.nowMs += DAY
  assert.deepEqual(await drive(left, { ...timer, ...tuesday }), ['started'])
  assert.equal(left.start(monday, 'nightly'), 'refused')
  assert.deepEqual(left.state.effects, ['start host-a'])
})

test('a late start waits while a newer revision runs on the same host', async () => {
  const target = new Target(world()), newer = { ...timer, revision: 'r2', sources: items('w2') }
  const old = await driveCheckpoint(timer, connect(target, async call => { if (call === 'start') throw new Lost() }, async () => {}))
  target.state.current['host-a'] = work('policy', 'r2')
  assert.deepEqual(await drive(target, newer), ['started'])
  // r1 is current again. Its reservation is valid, but r2 still holds the host.
  target.state.current['host-a'] = work()
  assert.equal(target.start(old.key!, 'nightly'), 'unresolved')
  assert.deepEqual(await drive(target, timer), ['unresolved'])
  assert.deepEqual(target.state.effects, ['start host-a'])
  target.settle(target.state.operations[1].key, true)
  assert.deepEqual(await drive(target, timer), ['started'])

  // Monday reserved r1 first but ran it last. Tuesday compares against the work that ran.
  const next = { ...coordinator, ...tuesday }
  for (const ran of [true, false]) {
    const restored = restart(target)
    restored.settle(old.key!, ran)
    restored.state.nowMs += DAY
    const same = ran ? timer.sources : newer.sources
    const changed = ran ? newer.sources : timer.sources
    assert.deepEqual(await drive(restart(restored), { ...next, sources: same }, { ...next, sources: changed }),
      ['unchanged', 'started'])
  }
})

/** Monday's cleanup of host-a ran, but its reply never came back. */
async function lostReply(weaker?: Weaker) {
  const target = new Target(world(), weaker)
  const { answer, key } = await driveCheckpoint(timer, connect(target, async () => {}, async call => { if (call === 'start') throw new Lost() }))
  assert.equal(answer, 'uncertain')
  assert.ok(key)
  target.state.nowMs += DAY
  return { target: restart(target), key }
}

test('Tuesday starts nothing on a host whose Monday cleanup is unresolved, and another host goes on', async () => {
  const next = { ...coordinator, ...tuesday, sources: items('w1', 'w2') }
  const { target, key } = await lostReply()
  const blocked = await driveCheckpoint(next, connect(target))
  assert.notEqual(blocked.key, key)
  // The answer names Monday's operation, so the owner knows which one to look up.
  assert.deepEqual([blocked.answer, blocked.blockedBy], ['unresolved', key])
  assert.deepEqual(await drive(target, { ...next, target: 'host-b' }, next), ['started', 'unresolved'])
  assert.deepEqual(target.state.effects, ['start host-a', 'start host-b'])

  const ran = restart(target), never = restart(target)
  ran.settle(key, true)
  assert.deepEqual(await drive(ran, { ...next, sources: items('w1') }, next), ['unchanged', 'started'])
  // With proof that Monday never ran, the same evidence is due again.
  never.settle(key, false)
  assert.equal(never.start(key, 'nightly'), 'refused')
  assert.deepEqual(await drive(never, { ...next, sources: items('w1') }), ['started'])
})

test('an old signal, an old revision and a closed ticket start nothing', async () => {
  const late = new Target(world({ nowMs: NOON + DAY }))
  assert.deepEqual(await drive(late, { ...pressure, nowMs: NOON + DAY }), ['stale'])
  // This gateway's clock is a day behind. The target uses its own.
  assert.deepEqual(await drive(late, pressure), ['stale'])
  // The reservation is from Monday, and the start arrives on Tuesday.
  const slow = new Target(world())
  const link = connect(slow, async call => { if (call === 'start') slow.state.nowMs += DAY })
  assert.equal((await driveCheckpoint(timer, link)).answer, 'refused')

  const moved = new Target(world({ current: { 'host-a': work('policy', 'r2') } }))
  assert.deepEqual(await drive(moved, timer, { ...timer, revision: 'r2' }), ['stale', 'started'])
  // LIFE-05: the ticket was closed and reopened as generation 2. The wake is from generation 1.
  const ticket = { ...timer, subject: 'ticket-7/1' }
  const closed = new Target(world({ current: {} }))
  assert.deepEqual(await drive(closed, ticket), ['stale'])
  closed.state.current['host-a'] = work('ticket-7/2')
  assert.deepEqual(await drive(closed, ticket, { ...ticket, subject: 'ticket-7/2' }), ['stale', 'started'])
  for (const { state } of [late, slow]) assert.deepEqual(state.effects, [])
  for (const { state } of [moved, closed]) assert.deepEqual(state.effects, ['start host-a'])
})

test('two listeners on one saved wait get one admission, and a newer wait does not inherit it', async () => {
  const wait = { ...timer, target: 'step-4', subject: 'wait-1' }, webhook = { ...pressure, target: 'step-4', subject: 'wait-1', origin: 'gateway-1' }
  const current = { 'step-4': work('wait-1') }
  await everyOrder([wait, webhook], () => new Target(world({ current })), ({ state }) => assert.deepEqual(state.effects, ['start step-4']))
  const target = new Target(world({ current }))
  const first = await driveCheckpoint(webhook, connect(target))
  target.state.current['step-4'] = work('wait-2')
  const newer = await driveCheckpoint({ ...wait, subject: 'wait-2' }, connect(target))
  assert.deepEqual([newer.answer, newer.blockedBy], ['unresolved', first.key])
  // Another project with the same names is other work.
  const elsewhere = await driveCheckpoint({ ...wait, scope: 'fork' }, connect(target))
  assert.deepEqual([elsewhere.answer, elsewhere.blockedBy], ['stale', undefined])
})

test('a hook and a sweep tell each owner once about a merge, and again only for new work', async () => {
  const merge = { subject: 'main', revision: 'm1', sources: items('m1') }
  const target = new Target(world({ current: { ann: work('main', 'm1'), bo: work('main', 'm1') } }))
  const [hook, sweep] = [{ ...pressure, ...merge }, { ...coordinator, ...merge }]
  assert.deepEqual(await drive(target, ...['ann', 'bo'].flatMap(owner => [{ ...hook, target: owner }, { ...sweep, target: owner }])),
    ['started', 'running', 'started', 'running'])
  for (const { key } of [...target.state.operations]) target.settle(key, true)
  target.state.nowMs += DAY
  const later = { ...sweep, ...tuesday, target: 'ann' }
  // Its own audit record is no new work, and a source that was not read is no silence.
  const audit = [{ name: 'worktrees', items: [...merge.sources[0].items!, { id: 'log', digest: 'x', by: 'retention' }] }]
  assert.deepEqual(await drive(target, later, { ...later, sources: audit }, { ...later, sources: [{ name: 'worktrees', items: null }] }, { ...later, sources: items('m1', 'm2') }),
    ['unchanged', 'unchanged', 'gap', 'started'])
})

test('a bare timer gives the same result for one timer, and extra starts for a second signal or no change', async () => {
  const wakes = [timer, { ...timer, ...tuesday, sources: items('w2') }]
  async function compare(list: Wake[]) {
    const target = new Target(world())
    let calls = 0
    for (const wake of list) {
      target.state.nowMs = wake.nowMs
      const { key, answer } = await driveCheckpoint(wake, connect(target, async () => { calls++ }, async () => {}))
      if (answer === 'started') target.settle(key!, true)
    }
    // The direct path starts the cleanup at every wakeup, with one call each.
    return { bare: list.length, planned: target.state.effects.length, calls }
  }
  assert.deepEqual(await compare(wakes), { bare: 2, planned: 2, calls: 6 })
  assert.deepEqual(await compare([timer, pressure, { ...timer, ...tuesday }]), { bare: 3, planned: 1, calls: 5 })
})

test('negative control: each weaker target breaks its promise', async () => {
  let most = 0
  await everyOrder([timer, pressure], () => new Target(world(), 'old answers are enough'), ({ state }) => { most = Math.max(most, state.effects.length) })
  assert.equal(most, 2)

  const { target } = await lostReply('the lock holds for one window')
  assert.deepEqual(await drive(target, { ...timer, ...tuesday, sources: items('w2') }), ['started'])
  assert.deepEqual(target.state.effects, ['start host-a', 'start host-a'])

  const revoke = (weaker: Weaker) => new Target(world(), weaker)
  const unsafe = revoke('permission is checked once')
  await driveCheckpoint(pressure, connect(unsafe, async call => { if (call === 'start') unsafe.state.modes.pressure = 'off' }))
  const late = revoke('a late start is fine')
  await driveCheckpoint(pressure, connect(late, async call => { if (call === 'start') late.state.nowMs += DAY }))
  for (const { state } of [unsafe, late]) assert.deepEqual(state.effects, ['start host-a'])
})
