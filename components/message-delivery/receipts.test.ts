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
