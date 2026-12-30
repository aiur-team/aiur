import assert from 'node:assert/strict'
import test from 'node:test'
import { changeMode } from './settings.ts'
import { deliver, readReceipt, type ReceiptSnapshot, type DeliveryState, type DeliveryStore, type Direction, type Observation } from './receipts.ts'

const x: Direction = {
  source: 'project', channel: 'build', messageId: 'm7', digest: 'd1', recipient: 'worker',
  account: 'one', session: 'original', targetAttempt: 'X', route: 'native', addressed: true, fromAgent: true,
}
const y = { ...x, session: 'new', targetAttempt: 'Y' }
const submit = { ...x, settingsRevision: 1, operation: 'dispatch' } as const
const inspect = { ...submit, operation: 'reconcile' } as const
const queued: Observation = { key: x, kind: 'queued' }
const consumed = { key: x, kind: 'consumed', turn: 't1', atMs: 6 } as const

function fixture(retainReferences = false) {
  const live: DeliveryState = {
    lookup: 'first', event: null, origin: x, current: x, nowMs: 5, readByMs: 10,
    readUntilMs: 20, sendUntilMs: 12, hold: false,
    settings: { channel: x.channel, listener: x.recipient, revision: 1, mode: 'sync', locked: true },
    target: 'active', adapter: { verified: true, ping: true, queue: true, wake: true, steer: true },
    observations: [],
  }
  const journal = new Map<string, DeliveryState['saved']>()
  const sent: { key: Direction, action: string }[] = []
  const route = { loseReply: false, paused: () => {} }
  function connect(): DeliveryStore {
    return {
      transact(key, request, decide) {
        route.paused()
        const saved = structuredClone(journal.get(key))
        const step = decide({ ...live, lookup: saved ? 'existing' : live.lookup, saved })
        if (step.save) journal.set(key, retainReferences ? step.save : structuredClone(step.save))
        if (step.dispatch) {
          assert.ok(step.save)
          sent.push({ key: request, action: step.dispatch })
          if (route.loseReply) throw new Error('reply lost after enqueue')
        }
        return step.result
      },
    }
  }
  return { live, connect, journal, sent, route }
}

function status(result: ReturnType<typeof deliver>) {
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('two submissions enqueue once. A provider receipt is neither consumption nor task acceptance', async () => {
  const { live, connect, sent, journal } = fixture()
  const replies = await Promise.all([connect(), connect()].map(async store => {
    await Promise.resolve()
    return deliver(submit, store)
  }))
  for (const reply of replies) assert.equal(status(reply).receipt, 'unknown')
  assert.deepEqual(sent, [{ key: x, action: 'queue' }])
  live.observations = [queued]
  assert.equal(status(deliver(inspect, connect())).receipt, 'queued')
  assert.equal(deliver({ ...submit, digest: 'd2' }, connect()), 'conflict')
  const retry = status(deliver(submit, connect()))
  assert.equal(retry.receipt, 'queued')
  assert.equal(retry.turn, undefined)
  assert.equal(retry.acceptedTask, undefined)
  live.nowMs = 6
  live.observations = [{ ...consumed, key: y }]
  assert.equal(status(deliver(inspect, connect())).receipt, 'queued')
  live.observations = [consumed]
  const proof = status(deliver(inspect, connect()))
  assert.equal(proof.receipt, 'consumed')
  assert.equal(proof.turn, 't1')
  assert.equal(proof.acceptedTask, undefined)
  assert.equal(sent.length, 1)
  assert.equal(journal.size, 1)
})

test('a muted listener and a sibling replacing X during dispatch hold the original without a wake', () => {
  const { live, connect, sent, journal, route } = fixture()
  route.paused = () => {
    const update = changeMode({
      channel: x.channel, listener: x.recipient, requested: 'mute', expectedRevision: 1,
    }, {
      transact(_, decide) {
        const { result, save } = decide({
          setting: { ...live.settings, notice: null }, pending: 0, locked: true,
        }, { role: 'owner', id: 'owner' })
        if (save?.mode === 'mute') live.settings = { ...live.settings, mode: save.mode, revision: save.revision }
        return result
      },
    })
    assert.ok(typeof update === 'object' && update.changed)
    live.current = y
  }
  assert.equal(status(deliver(submit, connect())).receipt, 'held')
  assert.equal(live.settings.revision, 2)
  assert.deepEqual([...journal.values()][0]?.key, x)
  route.paused = () => {}
  live.settings = { ...live.settings, mode: 'sync', revision: 3 }
  live.observations = [{ ...consumed, key: y }]
  live.nowMs = 6
  assert.equal(deliver({ ...submit, ...y, settingsRevision: 3 }, connect()), 'conflict')
  live.current = x
  assert.equal(status(deliver({ ...submit, settingsRevision: 3 }, connect())).receipt, 'held')
  assert.deepEqual(sent, [])
})

test('a lost reply survives a reconnect. Read authorization does not revive dispatch', () => {
  const { live, connect, sent, route } = fixture()
  route.loseReply = true
  assert.equal(deliver(submit, connect()), 'unavailable')
  route.loseReply = false
  live.current = y
  live.sendUntilMs = 5
  live.settings = { ...live.settings, revision: 2, mode: 'mute' }
  assert.equal(status(deliver(inspect, connect())).receipt, 'unknown')
  live.observations = [queued]
  assert.equal(status(deliver(submit, connect())).receipt, 'queued')
  live.nowMs = 10
  live.readUntilMs = 10
  assert.equal(deliver(inspect, connect()), 'locked')
  live.nowMs = 11
  live.observations = [consumed]
  assert.equal(deliver(inspect, connect()), 'locked')
  live.observations = []
  live.readUntilMs = 20
  const restored = status(deliver(inspect, connect()))
  assert.equal(restored.turn, 't1')
  assert.equal(restored.missed, true)
  assert.equal(restored.acceptedTask, undefined)
  const accept = { key: x, kind: 'accepted', turn: 't1', task: 'fix' } as const
  live.observations = [{ ...accept, turn: 'other' }, { ...accept, key: y }]
  assert.equal(status(deliver(inspect, connect())).acceptedTask, undefined)
  live.observations = [accept, { ...accept }]
  assert.equal(status(deliver(inspect, connect())).acceptedTask, 'fix')
  assert.equal(sent.length, 1)
})

test('late consumption cannot erase a missed deadline or use a new deadline', () => {
  for (const atMs of [4, 9, 10, 11, 13]) {
    const { live, connect } = fixture()
    deliver(submit, connect())
    live.readByMs = 30
    live.nowMs = 12
    live.observations = [{ ...consumed, atMs }]
    const result = status(deliver(inspect, connect()))
    assert.equal(result.turn, atMs === 4 || atMs === 13 ? undefined : 't1')
    assert.equal(result.missed, atMs !== 9 && atMs !== 10)
  }
})

test('incomplete authority or a missing receipt never permits a first or replacement send', () => {
  const { live, connect, sent, journal } = fixture()
  assert.equal(deliver(inspect, connect()), 'unavailable')
  live.lookup = 'unknown'
  assert.equal(deliver(submit, connect()), 'unavailable')
  live.lookup = 'existing'
  assert.equal(deliver(submit, connect()), 'unavailable')
  live.lookup = 'first'
  live.current = y
  assert.equal(deliver({ ...submit, ...y }, connect()), 'conflict')
  assert.equal(journal.size, 0)
  assert.equal(sent.length, 0)
})

test('only the originally addressed account, route, session and attempt can report the turn', () => {
  const { live, connect, sent } = fixture()
  assert.equal(status(deliver(submit, connect())).receipt, 'unknown')
  live.nowMs = 6
  let rows = 0
  for (const account of ['one', 'two']) for (const session of ['original', 'other']) {
    for (const targetAttempt of ['X', 'Y']) for (const route of ['native', 'khala']) {
      for (const digest of ['d1', 'd2']) {
        const key = { ...x, account, session, targetAttempt, route, digest }
        if (account === 'one' && session === 'original' && targetAttempt === 'X' &&
            route === 'native' && digest === 'd1') continue
        live.current = key
        live.origin = key
        live.observations = [{ ...consumed, key }]
        assert.equal(deliver({ ...submit, ...key }, connect()), 'conflict')
        assert.equal(status(deliver(inspect, connect())).receipt, 'unknown')
        rows++
      }
    }
  }
  assert.equal(rows, 31)
  for (const prop of ['source', 'channel', 'messageId', 'recipient'] as const) {
    live.observations = [{ ...consumed, key: { ...x, [prop]: 'other' } }]
    assert.equal(status(deliver(inspect, connect())).receipt, 'unknown')
  }
  live.observations = [consumed]
  assert.equal(status(deliver(inspect, connect())).turn, 't1')
  assert.equal(sent.length, 1)
  const next = { ...y, messageId: 'm8' }
  live.origin = live.current = next
  assert.equal(status(deliver({ ...submit, ...next }, connect())).receipt, 'unknown')
  assert.equal(sent.length, 2)
})

test('current send and read grants must both outlast dispatch', () => {
  for (const expiry of [undefined, 4, 5, 6]) for (const grant of ['readUntilMs', 'sendUntilMs'] as const) {
    const { live, connect, sent, route } = fixture()
    route.paused = () => { live[grant] = expiry }
    const value = deliver(submit, connect())
    if (expiry === 6) assert.equal(status(value).receipt, 'unknown')
    else assert.equal(value, 'locked')
    assert.equal(sent.length, Number(expiry === 6))
  }
})

test('stopped, unsupported and stale differ from a durable hold', () => {
  const { live, connect, sent } = fixture()
  live.target = 'stopped'
  assert.equal(deliver(submit, connect()), 'unavailable')
  assert.equal(status(deliver(inspect, connect())).reason, 'listener stopped')
  live.target = 'active'
  live.adapter.queue = false
  assert.equal(deliver(submit, connect()), 'unavailable')
  live.adapter.queue = true
  live.settings.revision = 2
  assert.equal(deliver(submit, connect()), 'stale')
  assert.equal(status(deliver(inspect, connect())).receipt, 'unknown')
  assert.deepEqual(sent, [])
  assert.equal(status(deliver({ ...submit, settingsRevision: 2 }, connect())).receipt, 'unknown')
  assert.deepEqual(sent, [{ key: x, action: 'queue' }])

  for (const mode of ['mute', 'sync'] as const) {
    const held = fixture()
    held.live.settings.mode = mode
    held.live.hold = mode === 'sync'
    assert.equal(status(deliver(submit, held.connect())).receipt, 'held')
    held.live.settings.mode = 'sync'
    held.live.hold = false
    assert.equal(status(deliver(submit, held.connect())).receipt, 'held')
    assert.deepEqual(held.sent, [])
  }
})

test('a ping alone cannot supply a body, consuming turn or task acceptance', () => {
  const { live, sent, connect } = fixture()
  live.target = 'idle'
  live.settings.mode = 'async'
  const input = { ...submit, body: 'never store' }
  assert.equal(status(deliver(input, connect())).receipt, 'held')
  live.nowMs = 6
  live.observations = [queued, consumed, { key: x, kind: 'accepted', turn: 't1', task: 'fix' },
    { key: x, kind: 'failed', atMs: 6 }, { key: x, kind: 'superseded', atMs: 6 }]
  const result = status(deliver(inspect, connect()))
  assert.equal(result.receipt, 'held')
  assert.equal(result.turn, undefined)
  assert.equal(result.acceptedTask, undefined)
  assert.deepEqual(sent, [{ key: x, action: 'ping' }])
})

test('acceptance in a batch needs the same proven turn in either observation order', () => {
  const accept = { key: x, kind: 'accepted', turn: 't1', task: 'fix' } as const
  for (const observations of [[accept, consumed], [consumed, accept], [accept], [accept, { ...consumed, key: y }]]) {
    const { live, connect } = fixture()
    deliver(submit, connect())
    live.nowMs = 6
    live.observations = observations
    const proof = status(deliver(inspect, connect()))
    const exact = observations.includes(consumed)
    assert.equal(proof.turn, exact ? 't1' : undefined)
    assert.equal(proof.acceptedTask, exact ? 'fix' : undefined)
  }
})

test('caller edits to a returned status cannot satisfy a pending turn in a by-reference store', () => {
  const { live, connect, journal } = fixture(true)
  const first = status(deliver(submit, connect()))
  first.turn = 'forged'
  first.receipt = 'consumed'
  first.acceptedTask = 'forged'
  assert.equal([...journal.values()][0]?.status.turn, undefined)
  live.observations = [queued]
  const seen = status(deliver(inspect, connect()))
  assert.equal(seen.receipt, 'queued')
  seen.turn = 'forged'
  live.observations = [{ key: x, kind: 'accepted', turn: 'forged', task: 'fix' }]
  const proof = status(deliver(inspect, connect()))
  assert.equal(proof.turn, undefined)
  assert.equal(proof.acceptedTask, undefined)
})

const failed = { key: x, kind: 'failed', atMs: 6 } as const
const superseded = { key: x, kind: 'superseded', atMs: 6 } as const

test('a sender cannot supply its own terminal result or turn and replay cannot wake twice', () => {
  const { live, sent, connect } = fixture()
  live.target = 'idle'
  const claims = { ...submit, observations: [superseded, consumed] }
  assert.equal(status(deliver(claims, connect())).wake, true)
  live.nowMs = 6
  assert.equal(status(deliver(claims, connect())).receipt, 'unknown')
  live.observations = [failed]
  assert.equal(status(deliver(claims, connect())).receipt, 'failed')
  assert.deepEqual(sent, [{ key: x, action: 'wake' }])
})

test('a confirmed failure or supersession survives queue echoes, lost replies and a new listener', () => {
  for (const fact of [failed, superseded]) for (const ackFirst of [false, true]) {
    const { live, sent, connect, route } = fixture()
    route.loseReply = true
    assert.equal(deliver(submit, connect()), 'unavailable')
    route.loseReply = false
    live.nowMs = 6
    if (ackFirst) {
      live.observations = [queued]
      assert.equal(status(deliver(inspect, connect())).receipt, 'queued')
    }
    live.current = y
    live.readUntilMs = 6
    live.observations = [fact]
    assert.equal(deliver(inspect, connect()), 'locked')
    live.readUntilMs = 20
    live.nowMs = 7
    live.observations = []
    const restored = status(deliver(submit, connect()))
    assert.equal(restored.receipt, fact.kind)
    assert.equal(restored.missed, false)
    live.nowMs = 10
    live.observations = [queued, fact, { ...consumed, key: y }, { key: x, kind: 'accepted', turn: 't1', task: 'fix' }]
    assert.deepEqual(deliver(inspect, connect()), { ...restored, missed: true })
    assert.equal(deliver({ ...submit, ...y }, connect()), 'conflict')
    assert.deepEqual(sent, [{ key: x, action: 'queue' }])
  }
})

test('terminal evidence must belong to the issued message, time window and exact attempt', () => {
  const { live, connect, sent } = fixture()
  live.target = 'stopped'
  live.observations = [{ ...failed, key: { ...y, messageId: 'earlier' } }]
  assert.equal(deliver(submit, connect()), 'unavailable')
  live.nowMs = 7
  assert.equal(status(deliver(inspect, connect())).receipt, 'unknown')
  live.target = 'active'
  assert.equal(status(deliver(submit, connect())).receipt, 'unknown')
  live.nowMs = 8
  for (const fact of [failed, superseded]) {
    live.observations = [fact, { ...fact, atMs: 9 }, { ...fact, atMs: NaN }, { ...fact, atMs: 7.5 }]
    assert.equal(status(deliver(inspect, connect())).receipt, 'unknown')
    for (const field of Object.keys(x) as (keyof Direction)[]) {
      const key = { ...x, [field]: typeof x[field] === 'boolean' ? false : 'elsewhere' }
      live.observations = [{ ...fact, atMs: 8, key }]
      assert.equal(status(deliver(inspect, connect())).receipt, 'unknown', field)
    }
  }
  live.observations = [{ ...consumed, atMs: 8 }]
  assert.equal(status(deliver(inspect, connect())).turn, 't1')
  assert.equal(sent.length, 1)
})

test('conflicting outcomes cannot prove a turn or authorize another dispatch in any receipt order', () => {
  const pairs: [Observation, Observation][] = [
    [failed, superseded], [consumed, failed], [superseded, consumed],
    [consumed, { ...consumed, turn: 'other' }], [consumed, { ...consumed, atMs: 7 }],
  ]
  const orders = pairs.flatMap(([a, b]) => [[a, b], [b, a]])
  for (const [first, second] of orders) for (const split of [false, true]) {
    const { live, connect, sent, journal } = fixture()
    deliver(submit, connect())
    live.nowMs = 8
    const accept = { key: x, kind: 'accepted', turn: 't1', task: 'fix' } as const
    if (split) {
      live.observations = [first, first, accept]
      assert.equal(status(deliver(inspect, connect())).receipt, first.kind)
    }
    live.observations = split ? [second] : [first, accept, second]
    assert.equal(deliver(inspect, connect()), 'conflict')
    const saved = [...journal.values()][0]
    assert.equal(saved?.status.turn, undefined)
    assert.equal(saved?.status.acceptedTask, undefined)
    live.observations = [queued, consumed, accept]
    assert.equal(deliver(submit, connect()), 'conflict')
    live.observations = []
    assert.equal(deliver(inspect, connect()), 'conflict')
    assert.deepEqual(sent, [{ key: x, action: 'queue' }])
  }
})

test('blank direction, consuming turn and task identities supply no authority', () => {
  const { live, connect, sent, journal } = fixture()
  const fields = ['source', 'channel', 'messageId', 'digest', 'recipient', 'account', 'session', 'targetAttempt', 'route']
  for (const field of fields) {
    const blank = { ...x, [field]: ' \t\u00a0' }
    live.origin = live.current = blank
    assert.equal(deliver({ ...submit, ...blank }, connect()), 'conflict', field)
  }
  assert.equal(journal.size, 0)
  live.origin = live.current = x
  deliver(submit, connect())
  live.nowMs = 6
  live.observations = [{ ...consumed, turn: '  ' }]
  assert.equal(status(deliver(inspect, connect())).receipt, 'unknown')
  live.observations = [consumed, { key: x, kind: 'accepted', turn: 't1', task: '\n' }]
  const result = status(deliver(inspect, connect()))
  assert.equal(result.turn, 't1')
  assert.equal(result.acceptedTask, undefined)
  assert.equal(sent.length, 1)
})

test('a proposal can issue only once, before the synchronous transaction ends', async () => {
  const { live } = fixture()
  let delayed!: Parameters<DeliveryStore['transact']>[2]
  const after = deliver(submit, { transact(_key, _request, apply) {
    delayed = apply
    return 'unavailable'
  } })
  assert.equal(after, 'unavailable')
  assert.deepEqual(delayed(live), { result: 'unavailable' })
  const once = deliver(submit, { transact(_key, _request, apply) {
    const step = apply(live)
    assert.equal(step.dispatch, 'queue')
    assert.deepEqual(apply(live), { result: 'unavailable' })
    return step.result
  } })
  assert.equal(status(once).receipt, 'unknown')
  assert.deepEqual(delayed(live), { result: 'unavailable' })
  await Promise.resolve()
  assert.deepEqual(delayed(live), { result: 'unavailable' })
})

test('a fabricated or asynchronous result cannot establish a turn', () => {
  const { live, connect } = fixture()
  const claim = { ...status(deliver(submit, connect())), receipt: 'consumed', turn: 'invented' } as const
  assert.equal(deliver(inspect, { transact: () => claim }), 'unavailable')
  assert.equal(deliver(submit, { transact(_key, _request, apply) {
    const answer = apply(live)
    return Object.assign(status(answer.result), claim)
  } }), 'unavailable')
  assert.equal(deliver(submit, { transact: () => Promise.resolve(claim) as never }), 'unavailable')
})

test('conflicting task acknowledgments leave the consuming turn intact but confer no handoff', () => {
  const a = { key: x, kind: 'accepted', turn: 't1', task: 'one' } as const
  const b = { ...a, task: 'two' }
  for (const [first, second] of [[a, b], [b, a]]) for (const split of [false, true]) {
    const { live, connect, sent } = fixture()
    deliver(submit, connect())
    live.nowMs = 6
    if (split) {
      live.observations = [first, consumed]
      assert.equal(status(deliver(inspect, connect())).acceptedTask, first.task)
    }
    live.observations = split ? [second] : [second, consumed, first]
    for (const query of [inspect, submit]) {
      const actual = status(deliver(query, connect()))
      assert.deepEqual([actual.receipt, actual.turn, actual.acceptedTask, actual.taskConflict], ['consumed', 't1', undefined, true])
      live.observations = [first]
    }
    assert.equal(sent.length, 1)
  }
})

test('a complete origin read cannot authorize a first send beside an existing receipt', () => {
  for (const earlier of [queued, consumed, failed, superseded]) {
    const { live, sent, connect } = fixture()
    live.nowMs = 9
    live.observations = [earlier]
    assert.equal(deliver(submit, connect()), 'conflict')
    live.observations = []
    assert.equal(deliver(submit, connect()), 'conflict')
    assert.equal(sent.length, 0)
  }
})

test('restoring reads or changing accounts cannot replay a direction known at the endpoint', () => {
  for (const field of Object.keys(x) as (keyof Direction)[]) {
    const separate = ['source', 'channel', 'messageId', 'recipient'].includes(field)
    for (const retry of [false, true]) {
      const { live, sent, connect } = fixture()
      if (retry) assert.equal(deliver({ ...submit, settingsRevision: 0 }, connect()), 'stale')
      const key = { ...x, [field]: typeof x[field] === 'boolean' ? false : 'elsewhere' }
      live.nowMs = 7
      live.readUntilMs = 5
      live.observations = [{ ...consumed, key }]
      assert.equal(deliver(inspect, connect()), 'locked')
      live.observations = []
      live.readUntilMs = 12
      const result = deliver(submit, connect())
      if (separate) assert.equal(status(result).receipt, 'unknown')
      else assert.equal(result, 'conflict', field)
      assert.equal(sent.length, Number(separate))
    }
  }
})

test('the authority chooses chat or the current event subscription, independently of the sender', () => {
  for (const mode of ['sync', 'mute', 'async', 'steer'] as const) {
    for (const attention of ['off', 'queued', 'immediate'] as const) for (const target of ['active', 'idle'] as const) {
      const { live, sent, connect } = fixture()
      live.settings.mode = mode
      live.target = target
      live.event = { attention, revision: 2 }
      if (attention !== 'off') assert.equal(deliver(submit, connect()), 'stale')
      const attempt = { ...submit, settingsRevision: 2, attention: 'immediate' }
      const result = status(deliver(attempt, connect()))
      const action = attention === 'off' ? [] : [attention === 'queued' ? 'queue' : target === 'active' ? 'nextTurn' : 'wake']
      assert.deepEqual([result.attention, result.revision], [attention, 2])
      assert.deepEqual(sent.map(s => s.action), action)
      assert.deepEqual(deliver(attempt, connect()), result)
      assert.equal(sent.length, action.length)
    }
  }
  const { live, connect, sent } = fixture()
  live.settings.mode = 'steer'
  for (const event of [undefined, {}, { attention: 'urgent', revision: 1 }]) {
    Object.assign(live, { event })
    assert.equal(deliver(submit, connect()), 'unavailable')
  }
  live.event = null
  const forged = { ...submit, event: { attention: 'off', revision: 1 } }
  deliver(forged, connect())
  assert.deepEqual(sent.map(row => row.action), ['steer'])
})

const endpoint = { key: x, kind: 'delivered', atMs: 6 } as const

test('delivery time is the earliest valid observation across batch orders and restarts', () => {
  const later = { ...endpoint, atMs: 7 }
  const orders: Observation[][] = [[later, endpoint], [endpoint,later], [queued,later,endpoint], [consumed,endpoint,queued]]
  for (const facts of orders) {
    for (const batch of [false,true]) {
      const {live,connect,journal,sent} = fixture()
      deliver(submit,connect())
      live.nowMs = 8
      for (const events of batch ? [facts] : facts.map(fact=>[fact])) {
        live.observations = events
        deliver(inspect,connect())
      }
      const record = [...journal.values()][0]!
      assert.equal(record.deliveredAtMs,6)
      assert.equal(record.status.receipt,facts.includes(consumed)?'consumed':'delivered')
      assert.equal(sent.length,1)
    }
  }
})

test('a partial delivery record cannot turn into a new dispatch or prove arrival', () => {
  const {live,connect,journal,sent} = fixture()
  deliver(submit,connect())
  live.nowMs=8
  live.observations=[endpoint]
  deliver(inspect,connect())
  live.observations=[]
  const saved=[...journal.values()][0]!
  delete saved.deliveredAtMs
  assert.equal(deliver(inspect,connect()),'unavailable')
  delete saved.issued
  assert.equal(deliver(submit,connect()),'unavailable')
  assert.equal(sent.length,1)
})

test('a scoped endpoint acknowledgement advances a queue without claiming a turn or reviving dispatch', () => {
  const { live, connect, sent } = fixture()
  deliver(submit, connect())
  live.observations = [queued]
  assert.equal(status(deliver(inspect, connect())).receipt, 'queued')
  live.nowMs = 8
  live.observations = [endpoint, queued, endpoint, { key: x, kind: 'accepted', turn: 't1', task: 'private' }]
  const arrived = status(deliver(inspect, connect()))
  assert.equal(arrived.receipt, 'delivered')
  assert.equal(arrived.turn, undefined)
  assert.equal(arrived.acceptedTask, undefined)
  live.current = y
  live.settings.mode = 'mute'
  live.nowMs = 10
  live.observations = [queued, { ...consumed, key: y }]
  const replay = status(deliver(submit, connect()))
  assert.equal(replay.receipt, 'delivered')
  assert.equal(replay.missed, true)
  live.observations = [consumed]
  const seen = status(deliver(inspect, connect()))
  assert.equal(seen.receipt, 'consumed')
  assert.equal(seen.turn, 't1')
  assert.equal(seen.missed, true)
  assert.equal(sent.length, 1)
})

test('inspect an immutable original snapshot without dispatch, reconciliation or disclosure of private fields', () => {
  const { live, connect, journal, sent } = fixture()
  deliver(submit, connect())
  const saved = structuredClone([...journal.values()][0]!)
  const snapshot: ReceiptSnapshot = {
    saved, lookup: 'existing', nowMs: 8, origin: x, readUntilMs: 20, observations: [],
  }
  const original = structuredClone(snapshot)
  assert.deepEqual(readReceipt(x, snapshot), { receipt: 'unknown', missed: false })
  const withFacts = (...observations: Observation[]) => readReceipt(x, { ...snapshot, observations })
  assert.deepEqual(withFacts(queued), { receipt: 'queued', missed: false })
  for (const atMs of [4, 9, NaN, 6.5]) assert.deepEqual(withFacts({ ...endpoint, atMs }), { receipt: 'unknown', missed: false })
  for (const field of Object.keys(x) as (keyof Direction)[]) {
    const key = { ...x, [field]: typeof x[field] === 'boolean' ? false : 'other' }
    assert.deepEqual(withFacts({ ...endpoint, key }), { receipt: 'unknown', missed: false }, field)
    assert.equal(readReceipt(key, snapshot), 'locked', field)
    assert.equal(readReceipt(x, { ...snapshot, saved: { ...saved, key } }), 'locked', field)
  }
  assert.deepEqual(withFacts(queued, endpoint, queued), { receipt: 'delivered', missed: false })
  assert.deepEqual(readReceipt(x, { ...snapshot, nowMs: 10, observations: [endpoint] }), { receipt: 'delivered', missed: true })
  for (const terminal of [failed, superseded, consumed]) {
    for (const facts of [[terminal, endpoint], [endpoint, terminal]])
      assert.deepEqual(withFacts(...facts), { receipt: terminal.kind, missed: false })
  }
  assert.equal(withFacts(consumed, endpoint, failed), 'conflict')
  assert.deepEqual(snapshot, original)
  assert.deepEqual([...journal.values()], [saved])
  assert.equal(sent.length, 1)
  assert.deepEqual(live.observations, [])
})

test('held messages, pings, expired grants and incomplete journals never manufacture delivery', () => {
  for (const mode of ['mute', 'async', 'sync'] as const) {
    const { live, connect, journal } = fixture()
    live.settings.mode = mode
    live.target = 'idle'
    deliver(submit, connect())
    const saved = [...journal.values()][0]!
    const snapshot: ReceiptSnapshot = { ...live, lookup: 'existing', nowMs: 8, saved, observations: [endpoint] }
    assert.deepEqual(readReceipt(x, snapshot), { receipt: mode === 'sync' ? 'delivered' : 'held', missed: false })
    assert.equal(readReceipt(x, { ...snapshot, readUntilMs: 8 }), 'locked')
    assert.equal(readReceipt(x, { ...snapshot, readUntilMs: undefined }), 'locked')
    assert.equal(readReceipt(x, { ...snapshot, lookup: 'unknown' }), 'unavailable')
    assert.equal(readReceipt(x, { ...snapshot, saved: undefined }), 'unavailable')
    if (mode !== 'sync') continue
    for (const partial of [
      { ...saved, issued: undefined },
      { ...saved, issued: { ...saved.issued!, atMs: 9 } },
      { ...saved, status: { ...saved.status, receipt: 'consumed' } },
      { ...saved, status: { ...saved.status, receipt: 'delivered' } },
    ]) assert.equal(readReceipt(x, { ...snapshot, saved: partial as typeof saved }), 'unavailable')
    live.observations = [endpoint]
    live.nowMs = 8
    deliver(inspect, connect())
    const persisted = [...journal.values()][0]!
    assert.deepEqual(readReceipt(x, { ...snapshot, saved: persisted, observations: [] }), { receipt: 'delivered', missed: false })
    assert.equal(readReceipt(x, { ...snapshot, saved: { ...persisted, deliveredAtMs: 4 } }), 'unavailable')
  }
})

/** What an authenticated host saw in the input of one turn: the digest of the whole text that arrived there. */
const pulled = { key: x, kind: 'pulled', turn: 't1', atMs: 6, received: 'd1' } as const
const fix = { key: x, kind: 'accepted', turn: 't1', task: 'fix' } as const

/** A message that never left its origin. No body was sent, by a ping at 5 or a hold at 5. */
function waiting(start: 'ping' | 'mute' | 'owner' | 'replaced') {
  const host = fixture()
  host.live.target = 'idle'
  host.live.settings.mode = start === 'ping' ? 'async' : start === 'mute' ? 'mute' : 'sync'
  host.live.hold = start === 'owner'
  if (start === 'replaced') host.live.current = y
  assert.equal(status(deliver(submit, host.connect())).receipt, 'held')
  assert.equal(host.sent.length, Number(start === 'ping'))
  return host
}

test('a full read at 6 after a ping or hold at 5 counts once, and acceptance needs its own evidence', () => {
  for (const start of ['ping', 'mute', 'owner', 'replaced'] as const) {
    const { live, connect, journal, sent } = waiting(start), before = structuredClone(sent)
    live.nowMs = 8
    live.observations = [pulled]
    const saved = structuredClone([...journal.values()][0]!)
    assert.deepEqual(readReceipt(x, { ...live, lookup: 'existing', saved }), { receipt: 'consumed', missed: false }, start)
    assert.deepEqual([...journal.values()], [saved])
    const seen = status(deliver(inspect, connect()))
    assert.deepEqual([seen.receipt, seen.turn, seen.missed, seen.acceptedTask], ['consumed', 't1', false, undefined], start)
    // Replays, a later reread and facts about a body that nobody sent change nothing.
    live.nowMs = 9
    for (const facts of [[], [pulled, pulled], [{ ...pulled, turn: 't2', atMs: 9 }], [{ ...pulled, atMs: 9 }], [queued, endpoint, failed, superseded, { ...consumed, turn: 't2' }],
      [{ ...fix, turn: 't2' }], [{ ...fix, key: y }]] as Observation[][]) {
      live.observations = facts
      assert.deepEqual(status(deliver(inspect, connect())), seen, JSON.stringify(facts))
    }
    live.observations = [fix]
    assert.deepEqual(status(deliver(inspect, connect())), { ...seen, acceptedTask: 'fix' })
    // Restored attention, a new grant and another worker cannot send what was read.
    Object.assign(live, { observations: [], hold: false, current: x, target: 'active', nowMs: 11 })
    live.settings = { ...live.settings, mode: 'steer' }
    assert.deepEqual(status(deliver(submit, connect())), { ...seen, acceptedTask: 'fix' })
    live.origin = live.current = y
    assert.equal(deliver({ ...submit, ...y }, connect()), 'conflict')
    assert.deepEqual(sent, before)
  }
})

test('only the whole message in the exact turn counts. A call, a preview, a sibling or a wrong time does not', () => {
  for (const start of ['ping', 'mute'] as const) {
    const { live, connect } = waiting(start)
    live.nowMs = 8
    const others = (Object.keys(x) as (keyof Direction)[]).map(field =>
      ({ ...pulled, key: { ...x, [field]: typeof x[field] === 'boolean' ? false : 'other' } }))
    const facts = [...others, { ...pulled, key: y }, { ...pulled, received: 'preview' }, { ...pulled, received: '' },
      { ...pulled, received: undefined }, { ...pulled, turn: ' ' }, { ...pulled, turn: undefined },
      ...[4, 9, 6.5, NaN, -1, undefined].map(atMs => ({ ...pulled, atMs })), consumed, { ...consumed, received: 'd1' }, endpoint, queued, fix] as Observation[]
    for (const fact of facts) {
      live.observations = [fact]
      const result = status(deliver(inspect, connect()))
      assert.deepEqual([result.receipt, result.turn, result.acceptedTask], ['held', undefined, undefined], JSON.stringify(fact))
    }
    live.observations = facts
    assert.equal(status(deliver(inspect, connect())).receipt, 'held')
    // The first and the last moment count.
    for (const atMs of [5, 8]) {
      const saved = waiting(start)
      saved.live.nowMs = 8
      saved.live.observations = [{ ...pulled, atMs }]
      assert.equal(status(deliver(inspect, saved.connect())).turn, 't1')
    }
  }
})

test('a full read keeps the original deadline, and lost access hides it without losing it', () => {
  for (const [atMs, checked, missed] of [[9, 12, false], [10, 12, false], [11, 12, true], [9, 10, true]] as const) {
    const { live, connect } = waiting('ping')
    live.readByMs = 30
    if (checked === 10) {
      live.nowMs = 10
      assert.equal(status(deliver(inspect, connect())).missed, true)
    }
    Object.assign(live, { nowMs: 12, readUntilMs: 12, sendUntilMs: 12, current: y, observations: [{ ...pulled, atMs }] })
    assert.equal(deliver(inspect, connect()), 'locked')
    Object.assign(live, { nowMs: 13, readUntilMs: 20, observations: [] })
    const seen = status(deliver(inspect, connect()))
    assert.deepEqual([seen.receipt, seen.turn, seen.missed], ['consumed', 't1', missed], String(atMs))
  }
})

test('two turns at the first moment leave a conflict that keeps the missed deadline and never sends', () => {
  for (const [checked, now, missed] of [[8, 9, false], [8, 12, true], [10, 9, true]] as const) {
    const { live, connect, journal, sent } = waiting('mute')
    live.nowMs = checked
    deliver(inspect, connect())
    Object.assign(live, { nowMs: now, observations: [pulled, { ...pulled, turn: 't2' }] })
    assert.equal(deliver(inspect, connect()), 'conflict')
    assert.deepEqual([...journal.values()][0]?.status, { receipt: 'conflict', missed })
    Object.assign(live, { target: 'active', observations: [pulled] })
    live.settings = { ...live.settings, mode: 'sync' }
    assert.equal(deliver(submit, connect()), 'conflict')
    assert.deepEqual(sent, [])
  }
})

test('an old hold without a time stays unresolved, and a damaged record is never repaired by a read', () => {
  const { live, connect, journal } = waiting('mute')
  const [id, saved] = [...journal.entries()][0]!
  assert.ok(saved)
  live.nowMs = 8
  live.observations = [pulled]
  const { heldAtMs, ...legacy } = saved
  assert.equal(heldAtMs, 5)
  journal.set(id, legacy)
  assert.equal(status(deliver(inspect, connect())).receipt, 'held')
  assert.equal([...journal.values()][0]?.heldAtMs, undefined)
  const read = { ...saved, consumedAtMs: 6, status: { ...saved.status, receipt: 'consumed', turn: 't1' } } as typeof saved
  const snapshot: ReceiptSnapshot = { ...live, lookup: 'existing', saved: read, observations: [] }
  assert.deepEqual(readReceipt(x, snapshot), { receipt: 'consumed', missed: false })
  for (const patch of [{ heldAtMs: 9 }, { heldAtMs: NaN }, { heldAtMs: 7 }, { heldAtMs: undefined }, { consumedAtMs: 9 }, { consumedAtMs: 6.5 }, { consumedAtMs: undefined },
    { status: { ...read.status, turn: undefined } }, { status: { ...read.status, turn: ' ' } }])
    assert.equal(readReceipt(x, { ...snapshot, saved: { ...read, ...patch } as typeof saved }), 'unavailable', JSON.stringify(patch))
  for (const wrong of [9, NaN]) assert.equal(readReceipt(x, { ...snapshot, saved: { ...saved, heldAtMs: wrong } }), 'unavailable')
})

test('a read cannot settle a body that was sent, and a read before the first decision neither counts nor blocks it', () => {
  const issued = fixture()
  deliver(submit, issued.connect())
  issued.live.nowMs = 8
  issued.live.observations = [pulled, fix]
  assert.deepEqual([status(deliver(inspect, issued.connect()))].map(s => [s.receipt, s.turn, s.acceptedTask]), [['unknown', undefined, undefined]])
  issued.live.observations = [{ ...consumed, turn: 't2', atMs: 8 }]
  assert.equal(status(deliver(inspect, issued.connect())).turn, 't2')

  const early = fixture()
  early.live.observations = [{ ...pulled, atMs: 4 }]
  early.live.adapter.queue = false
  assert.equal(deliver(submit, early.connect()), 'unavailable')
  early.live.adapter.queue = true
  assert.equal(status(deliver(submit, early.connect())).receipt, 'unknown')
  assert.equal(early.sent.length, 1)
  // Evidence of a body with no issuance still stops the send.
  early.journal.clear()
  early.live.observations = [{ ...pulled, atMs: 4 }, endpoint]
  assert.equal(deliver(submit, early.connect()), 'conflict')
  assert.equal(early.sent.length, 1)
})

test('only a clean preview can be sent later. Traces of a hold or a read stop it in every operation', () => {
  function preview() {
    const host = fixture()
    host.live.adapter.queue = false
    assert.equal(deliver(submit, host.connect()), 'unavailable')
    const [id, saved] = [...host.journal.entries()][0]!
    assert.ok(saved && !saved.issued && saved.status.receipt === 'unknown')
    host.live.nowMs = 8
    host.live.adapter.queue = true
    host.live.settings = { ...host.live.settings, mode: 'steer', revision: 2 }
    return { ...host, id, saved }
  }
  const clean = preview()
  assert.equal(status(deliver(inspect, clean.connect())).receipt, 'unknown')
  assert.equal(status(deliver({ ...submit, settingsRevision: 2 }, clean.connect())).receipt, 'unknown')
  assert.deepEqual(clean.sent, [{ key: x, action: 'steer' }])

  const turn = { turn: 't1' }, traces: { [field: string]: unknown, status?: object }[] = [
    ...[-1, 0, 5, 8, 9, 6.5, NaN].map(heldAtMs => ({ heldAtMs })), { consumedAtMs: 6 }, { deliveredAtMs: 6 }, { readByMs: NaN },
    { issued: { action: 'queue', atMs: 9 } }, { issued: { action: 'other', atMs: 5 } },
    { status: turn }, { status: { ...turn, acceptedTask: 'fix' } }, { status: { acceptedTask: 'fix' } }, { status: { taskConflict: true } },
    { status: { missed: undefined } }, { status: { wake: undefined } }, { status: turn, consumedAtMs: 6 }, { status: turn, consumedAtMs: 6, heldAtMs: 5 },
  ]
  for (const trace of traces) for (const facts of [[], [pulled], [pulled, fix], [consumed]] as Observation[][]) {
    const { live, connect, journal, sent, id, saved } = preview(), name = JSON.stringify([trace, facts.map(fact => fact.kind)])
    const damaged = { ...saved, ...trace, status: { ...saved.status, ...trace.status } } as typeof saved
    journal.set(id, structuredClone(damaged))
    live.observations = facts
    assert.equal(readReceipt(x, { ...live, lookup: 'existing', saved: damaged }), 'unavailable', name)
    for (const request of [inspect, submit, { ...submit, settingsRevision: 2 }]) assert.equal(deliver(request, connect()), 'unavailable', name)
    live.readUntilMs = 8
    assert.equal(deliver(inspect, connect()), 'locked', name)
    assert.deepEqual([...journal.values()], [damaged], name)
    assert.deepEqual(sent, [], name)
  }
})

test('a real record that lost a field is not sent again, except one without a wake that looks like a preview', () => {
  const starts = {
    wake: { target: 'idle' }, queue: {}, ping: { target: 'idle', mode: 'async' }, hold: { mode: 'mute' },
    preview: { adapter: { verified: true, ping: true, queue: false, wake: true, steer: true } }, stale: { revision: 2 },
  } as const
  for (const [name, start] of Object.entries(starts)) for (const field of ['issued', 'readByMs', 'key'] as const) for (const lost of [undefined, null]) {
    const { live, connect, journal, sent } = fixture()
    const { mode = 'sync', revision = 1, ...rest } = start as { mode?: 'sync', revision?: number }
    Object.assign(live, rest, { settings: { ...live.settings, mode, revision } })
    deliver(submit, connect())
    const before = structuredClone(sent), [id, saved] = [...journal.entries()][0]!
    assert.ok(saved)
    const partial = { ...saved, [field]: lost }
    if (lost === undefined) delete partial[field]
    journal.set(id, partial)
    Object.assign(live, { nowMs: 8, target: 'idle', adapter: { ...live.adapter, queue: true }, settings: { ...live.settings, mode: 'sync', revision: 3 } })
    const again = { ...submit, settingsRevision: 3 }, label = [name, field, lost].join(' ')
    const quiet = name === 'ping' || name === 'hold'
    if (field === 'issued' && (quiet || (lost === undefined && name !== 'wake'))) {
      const seen = status(deliver(again, connect()))
      if (quiet) assert.deepEqual([seen.receipt, sent], ['held', before], label)
      // Known limit. Without its issuance, a queued message looks like these valid previews. The host must keep it.
      else assert.deepEqual(sent, [...before, { key: x, action: 'wake' }], label)
      continue
    }
    assert.equal(readReceipt(x, { ...live, lookup: 'existing', saved: partial }), 'unavailable', label)
    for (const request of [again, inspect]) assert.equal(deliver(request, connect()), 'unavailable', label)
    live.readUntilMs = 8
    for (const request of [again, inspect]) assert.equal(deliver(request, connect()), 'locked', label)
    assert.deepEqual([[...journal.values()], sent], [[partial], before], label)
  }
})

test('after a replacement, a locked answer hides the read but records it, and only a grant for the original shows it', () => {
  const { live, connect, journal, sent } = waiting('mute')
  Object.assign(live, { nowMs: 8, origin: y, current: y, observations: [pulled], readUntilMs: undefined })
  assert.equal(deliver(inspect, connect()), 'locked')
  const saved = structuredClone([...journal.values()][0]!)
  assert.deepEqual([saved.status.receipt, saved.status.turn, saved.consumedAtMs], ['consumed', 't1', 6])
  live.observations = []
  const snapshot: ReceiptSnapshot = { ...live, lookup: 'existing', saved }
  assert.equal(readReceipt(x, { ...snapshot, readUntilMs: 20 }), 'locked')
  assert.equal(readReceipt(x, { ...snapshot, origin: x }), 'locked')
  assert.deepEqual(readReceipt(x, { ...snapshot, origin: x, readUntilMs: 20 }), { receipt: 'consumed', missed: false })
  live.readUntilMs = 20
  assert.equal(status(deliver(inspect, connect())).turn, 't1')
  assert.deepEqual(sent, [])
})

test('an acceptance before the proven read is not kept. It counts when it is replayed with the read or after it', () => {
  for (const start of ['ping', 'mute'] as const) for (const together of [true, false]) {
    const { live, connect, sent } = waiting(start), before = structuredClone(sent)
    const check = (...facts: Observation[]) => {
      live.observations = facts
      const { receipt, turn, acceptedTask } = status(deliver(inspect, connect()))
      return [receipt, turn, acceptedTask]
    }
    live.nowMs = 8
    assert.deepEqual(check(fix), ['held', undefined, undefined])
    if (!together) assert.deepEqual(check(pulled), ['consumed', 't1', undefined])
    assert.deepEqual(check(...together ? [fix, pulled] : [fix]), ['consumed', 't1', 'fix'])
    assert.equal(status(deliver(submit, connect())).acceptedTask, 'fix')
    assert.deepEqual(sent, before)
  }
})

// A bounded replay. The names say what really happened. The answers follow from the promise, not from the code.
const happened = {
  first: pulled, reread: { ...pulled, turn: 't2', atMs: 8 }, late: { ...pulled, turn: 't3', atMs: 11 }, twin: { ...pulled, turn: 't4' },
  early: { ...pulled, atMs: 4 }, sibling: { ...pulled, key: y }, preview: { ...pulled, received: 'preview' },
  endpoint: { key: x, kind: 'delivered', atMs: 6 }, wake: consumed, accept: fix,
} satisfies { [name: string]: Observation }
type Name = keyof typeof happened
const reads: Partial<Record<Name, [turn: string, atMs: number]>> = { first: ['t1', 6], reread: ['t2', 8], late: ['t3', 11], twin: ['t4', 6] }

/** Deadline 10, checked at 12. The first proven read stays. Two turns at its exact time leave no turn. */
function promised(batches: Name[][], known: boolean) {
  let turn = '', at = 0, missed = false, task: string | undefined, disputed = false
  for (const batch of batches) {
    const found = known ? batch.flatMap(name => reads[name] ? [reads[name]] : []).sort((a, b) => a[1] - b[1]) : []
    if (!turn && found[0]) [turn, at] = found[0]
    if (found.some(([other, time]) => time === at && other !== turn)) disputed = true
    missed ||= !turn || at > 10
    if (turn === 't1' && batch.includes('accept')) task = 'fix'
  }
  return disputed ? 'conflict' : { receipt: turn ? 'consumed' : 'held', turn: turn || undefined, task, missed }
}

function replay(host: (fact: Observation) => Observation) {
  const names = Object.keys(happened) as Name[], orders: Name[][] = names.map(a => [a])
  for (const a of names) for (const b of names) if (a !== b) {
    orders.push([a, b])
    for (const c of names) if (c !== a && c !== b) orders.push([a, b, c])
  }
  const count = { cases: 0, read: 0, held: 0, conflict: 0 }
  for (const start of ['ping', 'mute', 'legacy'] as const) for (const order of orders) for (const batches of [[order], order.map(name => [name])]) {
    const { live, connect, journal, sent } = waiting(start === 'ping' ? 'ping' : 'mute')
    if (start === 'legacy') for (const record of journal.values()) delete record?.heldAtMs
    live.nowMs = 12
    let result: unknown
    // Each check reopens the saved record. A second check of the last batch is a retry.
    for (const batch of [...batches, batches.at(-1)!]) {
      live.observations = batch.map(name => host(happened[name]))
      const seen = deliver(inspect, connect())
      result = typeof seen === 'object' ? { receipt: seen.receipt, turn: seen.turn, task: seen.acceptedTask, missed: seen.missed } : seen
    }
    const expected = promised([...batches, batches.at(-1)!], start !== 'legacy')
    assert.deepEqual(result, expected, [start, ...batches.map(b => b.join('+'))].join(' '))
    assert.equal(sent.length, Number(start === 'ping'))
    count.cases++
    count[typeof expected === 'string' ? 'conflict' : expected.turn ? 'read' : 'held']++
  }
  return count
}

test('bounded replay of 4,920 histories. A host with the wrong clock, key or witness breaks the promise', () => {
  // By hand: 820 orders, three starts, whole or split. 2 × (4 + 92) meet both turns at 6. 1,640 old holds and 4 × 156 orders have no proven read.
  assert.deepEqual(replay(fact => fact), { cases: 4920, read: 2464, held: 2264, conflict: 192 })
  const lookupTime = (fact: Observation) => fact.kind === 'pulled' ? { ...fact, atMs: 12 } : fact
  const anyWorker = (fact: Observation) => ({ ...fact, key: x })
  const callOnly = (fact: Observation) => fact.kind === 'pulled' ? { ...fact, received: x.digest } : fact
  const wakeIsRead = (fact: Observation) => fact.kind === 'consumed' ? { ...fact, kind: 'pulled' as const, received: x.digest } : fact
  const readIsTask = (fact: Observation) => fact.kind === 'pulled' ? { ...fix, turn: fact.turn, key: fact.key } : fact
  assert.throws(() => replay(lookupTime), /ping first/)
  assert.throws(() => replay(anyWorker), /ping sibling/)
  assert.throws(() => replay(callOnly), /ping preview/)
  assert.throws(() => replay(wakeIsRead), /ping wake/)
  assert.throws(() => replay(readIsTask), /ping first/)
})
