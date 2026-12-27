import assert from 'node:assert/strict'
import test from 'node:test'
import { play, step, type State } from '../../docs/formal/BO-38/call.mts'
import { callDigest, receiveAction, type Receiver } from './src/receive.ts'
import { reconcileCall, type CallHost, type CallRecord } from './src/receipts.ts'

const changes = ['local change', 'reboot', 'upgrade', 'deadline', 'lose proof', 'end grant'] as const
type Change = typeof changes[number]

/** Each change can happen at most once while the owner's read is outstanding. */
function* during(state: State, order: Change[] = []): Generator<{ state: State, order: Change[] }> {
  yield { state, order }
  for (const change of changes) {
    if (order.includes(change)) continue
    const next = step(state, { do: change })
    if (next) yield* during(next.state, [...order, change])
  }
}

function expected(state: State): 'done' | 'refused' | 'denied' | 'unknown' {
  const arrival = step(state, { do: 'arrive' })
  assert.ok(arrival)
  assert.equal(arrival.state.acted.A, state.acted.A)
  if (!state.grant) return 'denied'
  if (!arrival.state.reply) return 'unknown'
  const reply = step(arrival.state, { do: 'reply' })
  assert.ok(reply)
  if (reply.answer === 'receipt') return 'done'
  assert.equal(reply.answer, 'refused')
  return 'refused'
}

const binding = { kind: 'local', host: 'host', instance: 'X', boot: '1' } as const
const body = { gateway: 'A', project: 'P', binding, op: 'pause', major: 1, payload: '{}', expectedGeneration: '3', expiresMs: 200, key: 'k1' }
const call = { ...body, digest: callDigest('me', body) }
const receipt = {
  caller: 'me', target: '["A","local","host","X"]', project: 'P', key: 'k1', digest: call.digest, receipt: 'r', applied: '4',
}

/** Simulated wire, journal and owner. Receipt retention and the receiver share a clock that only moves forward. */
async function deliver(start: State, end: State) {
  let live = start, sends = 0, reads = 0, effects = 0
  let record: CallRecord | undefined
  const receiver: Receiver = {
    gateway: 'A', machine: () => ({ ...binding, boot: String(live.boot) }),
    permits: () => live.grant, generation: () => String(live.generation),
    now: () => live.expired ? body.expiresMs : body.expiresMs - 1,
    handlers: () => ({ pause: { major: live.major, parse: JSON.parse, async apply() { effects++; throw Error('unexpected pause') } } }),
    async saved() {
      reads++
      await Promise.resolve()
      live = end
      return live.proof ? receipt : null
    },
  }
  const host: CallHost = {
    permits: receiver.permits, now: receiver.now, signal: new AbortController().signal,
    target: {
      async identify() { return { ...binding, boot: String(live.boot) } },
      async send(actor, action) { sends++; return receiveAction(actor, action, receiver) },
      async find() { return live.proof ? receipt : null },
    },
    journal: {
      async read() { return record },
      async begin(_, row) { if (record) return false; record = row; return true },
      async finish(_, outcome) { assert.ok(record); assert.equal(record.outcome, null); record.outcome = outcome },
    },
  }
  async function ask() {
    const answer = await reconcileCall('me', call, host)
    if (typeof answer === 'string') return answer
    if (answer.status === 'done') assert.deepEqual(answer, { ...receipt, status: 'done' })
    return answer.status
  }
  const first = await ask()
  assert.ok(record)
  const saved = record.outcome?.status ?? null
  const again = await ask()
  assert.equal(record.outcome?.status ?? null, saved)
  assert.deepEqual([sends, reads, effects], [1, 1, 0])
  return { first, saved, again }
}

test('Gateway matches BO-38 if a grant or receipt expires while checking a rejected delivery', async () => {
  const counts = { done: 0, refused: 0, unknown: 0, denied: 0 }
  const send = { do: 'send', content: '{}' } as const
  const sent = play(['discover', send]).state
  const paused = play(['discover', send, 'repeat', 'arrive', 'lose reply']).state
  for (const base of [sent, paused]) {
    for (const reason of ['local change', 'reboot', 'upgrade'] as const) {
      // A committed pause already advanced the generation.
      const start = reason === 'local change' && base.proof ? base : step(base, { do: reason })?.state
      assert.ok(start)
      for (const { state, order } of during(start)) {
        const first = expected(state)
        counts[first]++
        const saved = first === 'done' || first === 'refused' ? first : null
        assert.deepEqual(await deliver(start, state), { first, saved, again: first }, JSON.stringify({ paused: base.acted.A, reason, order }))
      }
    }
  }
  assert.deepEqual(counts, { done: 26, refused: 15, unknown: 60, denied: 335 })
})
