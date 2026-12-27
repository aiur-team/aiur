import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, type Step } from './graph.ts'
import { resumeStep, type Outcome, type Ports, type Run } from './instance.ts'

const codex = { id: 'codex', family: 'codex' }, creator = { id: 'creator' }, NOON = Date.UTC(2026, 11, 21, 12), LIMIT = NOON + 1000
const step = (id: string, needs: string[] = [], more: Partial<Step> = {}): Step => ({ id, kind: 'work', by: codex, needs, instructions: 'pack-1/' + id, retries: 1, ...more })
// Fixtures: C needs A and B.
const steps = [step('A'), step('B'), step('C', ['A', 'B'])], available = new Set(['codex', 'creator'])
function digest(of: readonly Step[]) {
  const plan = advance({ steps: of, available })
  assert.ok(plan.error === undefined)
  return plan.definition
}
const keyOf = (id: string, attempt: number, of: readonly Step[] = steps) => JSON.stringify(['run-1', digest(of), id, attempt])

// A simulated shared store and runner. The store saves only over the expected
// version. The runner starts one key once and answers for that key.
function world(of: readonly Step[] = steps, attempts: Run['attempts'] = {}) {
  const shared = { run: { id: 'run-1', version: 1, definition: digest(of), attempts } as Run, commits: 0 }
  const outcomes = new Map<string, Outcome | (object & { state: string })>(), holds = new Set<string>(), asked: string[] = []
  const ports: Ports = {
    async load() { return structuredClone(shared.run) },
    async commit(next, expected) {
      if (shared.run.version !== expected) return false
      shared.run = structuredClone(next)
      shared.commits++
      return true
    },
    async lookup(key) {
      asked.push(key)
      return (outcomes.get(key) ?? { key, state: 'unknown' }) as Outcome
    },
    async mayStart(id) { return ![...holds].some(hold => hold.startsWith(id + ':')) },
  }
  const resume = (id: string, more: Partial<Parameters<typeof resumeStep>[0]> = {}, other: Partial<Ports> = {}) =>
    resumeStep({ steps: of, step: id, available, deadlineMs: LIMIT, nowMs: NOON, ...more }, { ...ports, ...other })
  const answer = (id: string, attempt: number, state: object) => outcomes.set(keyOf(id, attempt, of), { key: keyOf(id, attempt, of), ...state } as Outcome)
  const list = (id: string) => shared.run.attempts[id] ?? []
  return { shared, outcomes, holds, asked, ports, resume, answer, list }
}
const failed = (evidence = 'red', retryable = true) => ({ state: 'failed', retryable, evidence })
const started = (id: string, attempt: number, deadlineMs = LIMIT) => ({ status: 'start', key: keyOf(id, attempt), deadlineMs })

test('A verifies while B fails: a restart offers only B, once, and an old B proof cannot release C', async () => {
  const w = world()
  assert.deepEqual([await w.resume('A'), await w.resume('B')], [started('A', 1), started('B', 1)])
  assert.deepEqual(await w.resume('C'), { status: 'waiting', needs: ['A', 'B'] })
  w.answer('A', 1, { state: 'verified' })
  w.answer('B', 1, failed())
  assert.deepEqual(await w.resume('A'), { status: 'verified' })
  assert.deepEqual(await w.resume('B'), started('B', 2))
  assert.deepEqual([await w.resume('A'), await w.resume('C')], [{ status: 'verified' }, { status: 'waiting', needs: ['B'] }])
  // Until the runner knows more, B is not offered again.
  assert.deepEqual(await w.resume('B'), { status: 'unknown', key: keyOf('B', 2), deadlineMs: LIMIT, overdue: false })
  // The first B reports success after all. Its proof names the wrong attempt.
  w.outcomes.set(keyOf('B', 2), { key: keyOf('B', 1), state: 'verified' })
  assert.deepEqual(await w.resume('B'), { status: 'invalidReceipt' })
  assert.deepEqual(await w.resume('C'), { status: 'waiting', needs: ['B'] })
  w.answer('B', 2, { state: 'verified' })
  await w.resume('B')
  assert.deepEqual(await w.resume('C'), started('C', 1))
})

test('a lost host leaves its attempt, deadline and retries for the next one', async () => {
  const w = world()
  await w.resume('B')
  const saved = structuredClone(w.shared.run)
  // Host A is gone after the runner accepted the work. Another host asks by the same key.
  const later = { nowMs: LIMIT, deadlineMs: LIMIT + 9999 }
  assert.deepEqual(await w.resume('B', later), { status: 'unknown', key: keyOf('B', 1), deadlineMs: LIMIT, overdue: true })
  w.answer('B', 1, { state: 'running' })
  assert.deepEqual(await w.resume('B', later), { status: 'running', key: keyOf('B', 1), deadlineMs: LIMIT, overdue: true })
  assert.deepEqual(w.shared.run, saved)
  // The runner is certain that it never started, so the same attempt is offered.
  w.answer('B', 1, { state: 'notStarted' })
  assert.deepEqual(await w.resume('B', { nowMs: LIMIT - 1, deadlineMs: LIMIT + 9999 }), started('B', 1))
  // From the deadline on it is no longer a start, also with a later deadline from the caller.
  assert.deepEqual(await w.resume('B', later), { status: 'held', reason: 'overdue' })
  assert.deepEqual([w.shared.run, w.asked], [{ ...saved, version: saved.version + 1 }, Array(4).fill(keyOf('B', 1))])
  // The runner was wrong or slow. The late answer is still found by the same key.
  w.answer('B', 1, { state: 'running' })
  assert.equal((await w.resume('B', later)).status, 'running')
  w.answer('B', 1, { state: 'verified' })
  assert.deepEqual([await w.resume('B', later), w.list('B').length], [{ status: 'verified' }, 1])
})

test('a wait for a missing export keeps its retries, and work without that need goes on', async () => {
  const w = world()
  await w.resume('A')
  w.answer('A', 1, { state: 'running' })
  for (let commit = 0; commit < 3; commit++) assert.equal((await w.resume('A')).status, 'running')
  assert.equal(w.list('A').length, 1)
  assert.deepEqual(await w.resume('B'), started('B', 1))
  // A decision that a step needs is required, whatever the question was called.
  const ask = [step('ask', [], { kind: 'decision', by: creator }), step('use', ['ask']), step('other')], d = world(ask)
  await d.resume('ask')
  assert.deepEqual([(await d.resume('use')).status, (await d.resume('other')).status], ['waiting', 'start'])
})

test('a confirmed failure ends the step when no useful retry is left', async () => {
  const w = world()
  await w.resume('A')
  w.answer('A', 1, failed('red', false))
  assert.deepEqual(await w.resume('A'), { status: 'failed', reason: 'notRetryable' })
  // The end is saved, so a later answer cannot start it again.
  w.answer('A', 1, failed())
  assert.deepEqual([await w.resume('A'), w.list('A').length], [{ status: 'failed', reason: 'notRetryable' }, 1])

  const two = [step('B', [], { retries: 2 })], b = world(two)
  await b.resume('B')
  b.answer('B', 1, failed('red'))
  await b.resume('B')
  b.answer('B', 2, failed('other'))
  assert.equal((await b.resume('B')).status, 'start')
  b.answer('B', 3, failed('third'))
  assert.deepEqual([await b.resume('B'), b.list('B').length], [{ status: 'failed', reason: 'noRetries' }, 3])
  const c = world(two)
  await c.resume('B')
  c.answer('B', 1, failed('red'))
  await c.resume('B')
  c.answer('B', 2, failed('red'))
  assert.deepEqual([await c.resume('B'), c.list('B').length], [{ status: 'failed', reason: 'sameFailure' }, 2])
})

test('each hold is checked again before a start and holds on its own', async () => {
  const w = world()
  w.holds.add('B:budget').add('B:creator')
  assert.deepEqual(await w.resume('B'), { status: 'held', reason: 'notAllowed' })
  w.holds.delete('B:creator')
  assert.deepEqual([await w.resume('B'), w.shared.commits], [{ status: 'held', reason: 'notAllowed' }, 0])
  for (const state of [failed(), { state: 'notStarted' }]) {
    const second = world()
    await second.resume('B')
    second.answer('B', 1, state)
    second.holds.add('B:budget')
    assert.deepEqual(await second.resume('B'), { status: 'held', reason: 'notAllowed' })
    second.holds.clear()
    assert.deepEqual(await second.resume('B', { available: new Set(['creator']) }), { status: 'held', reason: 'unavailable' })
    for (const id of ['A', 'B']) assert.deepEqual(await second.resume(id, { nowMs: LIMIT }), { status: 'held', reason: 'overdue' })
    assert.deepEqual([second.list('A').length, second.list('B').length], [0, 1])
    assert.equal(second.shared.commits, state.state === 'failed' ? 2 : 1)
  }
  // A hold on another step holds only that step.
  const mixed = world([step('A', [], { by: creator }), step('B')]), noCreator = { available: new Set(['codex']) }
  assert.deepEqual([(await mixed.resume('A', noCreator)).status, (await mixed.resume('B', noCreator)).status], ['held', 'start'])
  w.holds.clear()
  await w.resume('B')
  w.holds.add('B:budget')
  w.answer('B', 1, { state: 'verified' })
  assert.deepEqual(await w.resume('B'), { status: 'verified' })
  assert.deepEqual(await w.resume('A', { available: new Set(['creator']) }), { status: 'held', reason: 'unavailable' })
  for (const answer of ['yes', 1, undefined]) {
    assert.equal((await w.resume('A', {}, { mayStart: async () => answer as unknown as boolean })).status, 'held')
  }
})

test('a stop, a completion or a competing offer invalidates an older offer', async () => {
  for (const change of ['stop', 'finish', 'offer'] as const) {
    const w = world()
    await w.resume('B')
    w.answer('B', 1, { state: 'notStarted' })
    const late = await w.resume('B', {}, {
      async mayStart() {
        const { run } = w.shared
        if (change === 'stop') {
          assert.ok(await w.ports.commit({ ...run, stopped: true, version: run.version + 1 }, run.version))
        } else {
          assert.deepEqual(await w.resume('B'), started('B', 1))
          if (change === 'finish') {
            w.answer('B', 1, { state: 'verified' })
            assert.equal((await w.resume('B')).status, 'verified')
          }
        }
        return true
      },
    })
    assert.deepEqual(late, { status: 'stale' }, change)
    assert.equal(w.list('B').length, 1)
    assert.equal((await w.resume('B')).status, { stop: 'stopped', finish: 'verified', offer: 'start' }[change])
  }
})

test('a lost re-offer reply cannot establish which host won', async () => {
  const w = world()
  await w.resume('B')
  w.answer('B', 1, { state: 'notStarted' })
  let other
  const late = await w.resume('B', {}, {
    async commit() {
      other = await w.resume('B')
      throw new Error('unknown commit')
    },
  })
  assert.deepEqual(other, started('B', 1))
  assert.deepEqual(late, { status: 'stale' })
  assert.deepEqual(w.list('B'), [{ key: keyOf('B', 1), deadlineMs: LIMIT }])
})

test('a failed admission check preserves the receipt and the original error', async () => {
  const w = world()
  await w.resume('B')
  w.answer('B', 1, failed())
  const unavailable = new Error('capacity check offline')
  await assert.rejects(w.resume('B', {}, { async mayStart() { throw unavailable } }), error => error === unavailable)
  assert.deepEqual(w.list('B'), [{ key: keyOf('B', 1), deadlineMs: LIMIT, failure: 'red' }])
  w.outcomes.clear()
  assert.deepEqual(await w.resume('B'), started('B', 2))
})

test('a hold preserves confirmed failure across a lost reply and a restart without Runner history', async () => {
  const w = world()
  await w.resume('B')
  w.answer('B', 1, failed())
  w.holds.add('B:budget')
  const hidden = await w.resume('B', {}, {
    async commit(next, expected) {
      await w.ports.commit(next, expected)
      throw new Error('lost reply')
    },
  })
  assert.deepEqual(hidden, { status: 'held', reason: 'notAllowed' })
  assert.deepEqual(w.list('B'), [{ key: keyOf('B', 1), deadlineMs: LIMIT, failure: 'red' }])

  const fresh = world()
  fresh.shared.run = structuredClone(w.shared.run)
  fresh.holds.add('B:budget')
  assert.deepEqual(await fresh.resume('B'), hidden)
  fresh.holds.clear()
  assert.deepEqual(await fresh.resume('B', { nowMs: LIMIT }), { status: 'held', reason: 'overdue' })
  assert.equal(fresh.shared.commits, 0)
  const race = await Promise.all([fresh.resume('B'), fresh.resume('B')])
  assert.deepEqual(race.map(r => r.status).sort(), ['stale', 'start'])
  assert.deepEqual(race.find(r => r.status === 'start'), started('B', 2))
  assert.deepEqual(fresh.asked, [])
  assert.equal(fresh.shared.commits, 1)
  assert.deepEqual(fresh.list('B'), [...w.list('B'), { key: keyOf('B', 2), deadlineMs: LIMIT }])
  fresh.answer('B', 2, failed())
  assert.deepEqual(await fresh.resume('B'), { status: 'failed', reason: 'noRetries' })
})

test('a stopped run or another workflow continues nothing', async () => {
  const w = world()
  assert.deepEqual(await w.resume('A', { steps: [step('A', [], { by: creator }), ...steps.slice(1)] }), { status: 'stale' })
  await w.resume('A')
  w.answer('A', 1, { state: 'verified' })
  await w.resume('A')
  assert.deepEqual(await w.resume('B', { steps: [step('A', [], { retries: 9 }), ...steps.slice(1)] }), { status: 'stale' })
  for (const more of [{ step: 'Z' }, { step: 'toString' }, { nowMs: NaN }, { deadlineMs: 1.5 }]) assert.deepEqual(await w.resume(more.step ?? 'B', more), { status: 'invalid' })
  const odd = [step('toString')]
  assert.equal((await world(odd).resume('toString')).status, 'start')
  w.shared.run.stopped = true
  w.answer('B', 1, failed())
  assert.deepEqual([await w.resume('B'), await w.resume('A')], [{ status: 'stopped' }, { status: 'stopped' }])
})

test('an answer without usable facts charges nothing', async () => {
  const w = world()
  await w.resume('B')
  for (const state of [failed(''), failed(' '), failed('\ud800'), { state: 'failed', evidence: 'red' }, { state: 'failed', retryable: 'no', evidence: 'red' }]) {
    w.answer('B', 1, state)
    assert.deepEqual(await w.resume('B'), { status: 'invalidReceipt' }, JSON.stringify(state))
  }
  w.answer('B', 1, { state: 'crashed' })
  assert.equal((await w.resume('B')).status, 'unknown')
  assert.deepEqual([w.shared.commits, w.list('B').length], [1, 1])
})

test('a change by the caller while it waits does not reach the saved run', async () => {
  const w = world(), input = { steps: structuredClone(steps), step: 'B', available, deadlineMs: LIMIT, nowMs: NOON }
  const running = resumeStep(input, w.ports)
  input.step = 'C'
  input.steps.length = 0
  assert.deepEqual(await running, started('B', 1))
})

// Runs two hosts through the real function. Each call to a port waits until the
// schedule picks its host, so every order of calls is tried. A save may also be
// lost before or after it lands.
type Fault = 'none' | 'before' | 'after'
async function race(first: object, turns: readonly number[], faults: readonly Fault[], checkVersion = true) {
  const w = world(steps, { B: [{ key: keyOf('B', 1), deadlineMs: LIMIT }] })
  w.answer('B', 1, first)
  const queue: ((() => void) | undefined)[] = [], results: unknown[][] = [[], []], choices: number[] = []
  const busy = [true, true]
  async function host(n: number) {
    const turn = () => new Promise<void>(go => { queue[n] = go })
    let saves = 0
    const ports: Ports = {
      load: async () => { await turn(); return w.ports.load() },
      lookup: async key => { await turn(); return w.ports.lookup(key) },
      mayStart: async id => { await turn(); return w.ports.mayStart(id) },
      async commit(next, expected) {
        await turn()
        const fault = saves++ ? 'none' : faults[n]
        if (fault === 'before') throw new Error('lost')
        const saved = await w.ports.commit(next, checkVersion ? expected : w.shared.run.version)
        if (fault === 'after') throw new Error('lost')
        return saved
      },
    }
    // The second host looks twice and reports what its worker finished.
    for (let round = 0; round <= n; round++) {
      const result = await w.resume('B', {}, ports)
      results[n].push(result)
      if (result.status === 'start' && n === 1) w.answer('B', w.list('B').length, { state: 'verified' })
    }
    busy[n] = false
  }
  const both = [host(0), host(1)]
  for (;;) {
    while ([0, 1].some(n => busy[n] && !queue[n])) await Promise.resolve()
    const ready = [0, 1].filter(n => queue[n])
    if (!ready.length) break
    const pick = ready.length === 1 ? ready[0] : turns[choices.length] ?? 0
    if (ready.length === 2) choices.push(pick)
    const go = queue[pick]!
    queue[pick] = undefined
    go()
  }
  await Promise.all(both)
  return { w, results: results.flat() as Awaited<ReturnType<typeof resumeStep>>[], choices }
}
async function everyOrder(first: object, faults: readonly Fault[], check: (raced: Awaited<ReturnType<typeof race>>) => void | Promise<void>, checkVersion = true) {
  let orders = 0
  for (let turns: number[] | undefined = []; turns;) {
    const raced = await race(first, turns, faults, checkVersion)
    orders++
    await check(raced)
    // The next order: change the last choice that still has another side.
    const last = raced.choices.lastIndexOf(0)
    turns = last < 0 ? undefined : [...raced.choices.slice(0, last), 1]
  }
  return orders
}

test('bounded: in every order of two hosts and every lost save, one failure gives one retry', async () => {
  const lost: Fault[] = ['none', 'before', 'after'], firsts = { failed: failed(), final: failed('red', false), notStarted: { state: 'notStarted' }, running: { state: 'running' }, unknown: { state: 'unknown' }, verified: { state: 'verified' } }
  let orders = 0
  for (const [name, first] of Object.entries(firsts)) for (const a of lost) for (const b of lost) {
    orders += await everyOrder(first, [a, b], async ({ w, results, choices }) => {
      const about = JSON.stringify([name, a, b, choices]), keys = new Set(results.flatMap(result => result.status === 'start' ? [result.key] : []))
      const attempts = w.list('B')
      if (name === 'failed') {
        // One debit and one successor, found again by its key after a lost reply.
        for (const key of keys) assert.equal(key, keyOf('B', 2), about)
        const next = await w.resume('B')
        const after = w.list('B')
        assert.deepEqual(after.map(({ key }) => key), [keyOf('B', 1), keyOf('B', 2)], about)
        assert.equal(after[0].failure, 'red', about)
        assert.ok(['start', 'unknown', 'verified'].includes(next.status), about)
      } else {
        assert.equal(attempts.length, 1, about)
        for (const key of keys) assert.deepEqual([name, key], ['notStarted', keyOf('B', 1)], about)
        if (name === 'notStarted') {
          const offers = results.filter(result => result.status === 'start').length
          assert.ok(offers + Number(!!attempts[0].verified) <= w.shared.commits, about)
        }
        assert.equal(attempts[0].deadlineMs, LIMIT, about)
      }
      // A recorded success is never lost again.
      if (results.some(({ status }) => status === 'verified')) assert.equal(w.list('B').at(-1)!.verified, true, about)
    })
  }
  assert.equal(orders, 15_698)
})

test('bounded: a store that skips the version check loses a recorded success', async () => {
  let lost = 0
  await everyOrder(failed(), ['none', 'none'], ({ w, results }) => {
    if (results.some(({ status }) => status === 'verified') && !w.list('B').at(-1)!.verified) lost++
  }, false)
  assert.ok(lost > 0)
})
