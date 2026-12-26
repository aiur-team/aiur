import assert from 'node:assert/strict'
import test from 'node:test'
import { deliver, type Current, type Message, type Ports, type Saved, type Scope, type Store } from './receipts.ts'

const m7: Message = { source: 'lead', messageId: 'm7', digest: 'd1', channel: 'C', recipient: 'worker', account: 'team',
  session: 'S', targetAttempt: 'X', addressed: true, fromAgent: true, settingsRevision: 2 }
const scope = ({ addressed, fromAgent, settingsRevision, ...rest }: Message): Scope => rest

// A simulated authority and provider, plus a store that keeps only serialized records.
function fixture() {
  const saved = new Map<string, string>()
  const f = {
    now: { account: 'team', session: 'S', attempt: 'X', listening: true, target: 'active',
      settings: { channel: 'C', listener: 'worker', mode: 'sync', locked: false, revision: 2 },
      adapter: { verified: true, ping: true, wake: true, queue: true, steer: true } } as Current | null,
    sent: [] as string[], asked: 0, queued: [] as Scope[], turns: [] as (Scope & { turn: string })[], reads: 0, writes: 0, failWrite: 0,
    before: () => {}, reply: (value: object): object => value,
    mode(mode: Current['settings']['mode'], revision: number) { Object.assign(f.now!.settings, { mode, revision }) },
    run: (change: Partial<Message> = {}) => deliver({ ...m7, ...change }, f.ports, f.store),
    ports: {
      async current() { return structuredClone(f.now) },
      async evidence() { f.reads++; return { queued: f.queued, turns: f.turns } },
      async dispatch(message, action) {
        assert.ok([...saved.values()].some(row => JSON.parse(row).state === 'sending'), 'saved before sending')
        f.asked++
        f.before()
        const { account, session, attempt, settings } = f.now!
        if (settings.revision !== message.settingsRevision || account !== message.account || session !== message.session || attempt !== message.targetAttempt)
          return { refused: 'changed at dispatch' }
        f.sent.push(message.targetAttempt + ':' + action)
        return f.reply({ queued: scope(message) })
      },
    } as Ports,
    store: { update(key, change) {
      const old = saved.get(key)
      const { save, result } = change(old === undefined ? undefined : JSON.parse(old) as Saved)
      if (save) {
        if (++f.writes === f.failWrite) throw new Error('disk full')
        saved.set(key, JSON.stringify(save))
      }
      return result
    } } as Store,
  }
  return f
}
const view = { kind: 'receipt', requested: 'sync', effective: 'sync', reason: 'turn boundary', wake: false }
const queued = { ...view, receipt: 'queued' }, unknown = { ...view, receipt: 'unknown' }

test('two callers dispatch once, and only the matching turn proves consumption', async () => {
  const f = fixture()
  const pair = await Promise.all([f.run(), f.run()])
  assert.deepEqual(pair, [queued, queued])
  assert.deepEqual(f.sent, ['X:queue'])
  f.now = null
  assert.deepEqual(await f.run(), queued, 'a sent message needs no current target')

  const turn = { ...scope(m7), turn: 'T1' }
  for (const change of [{ source: 'other' }, { messageId: 'm8' }, { digest: 'd2' }, { channel: 'D' }, { recipient: 'other' }, { account: 'other' },
    { session: 'S2' }, { targetAttempt: 'Y' }, { turn: ' ' }]) {
    f.turns = [{ ...turn, ...change }]
    assert.deepEqual(await f.run(), queued, JSON.stringify(change))
  }
  f.turns = [turn, { ...turn, turn: 'T2' }]
  assert.deepEqual(await f.run(), { ...unknown, reason: 'more than one turn claims it' })
  f.turns = [turn, turn, { ...turn, targetAttempt: 'Y', turn: 'T9' }]
  // Acceptance stays absent. Only the worker can accept a task.
  assert.deepEqual(await f.run(), { ...view, receipt: 'consumed', turn: 'T1' })
  f.turns = [turn, { ...turn, turn: 'T2' }]
  assert.deepEqual(await f.run(), { ...view, receipt: 'consumed', turn: 'T1' }, 'a replay needs no new evidence')
  assert.equal(f.sent.length, 1)
})

test('changed content or another target conflicts, and the original replay still returns its receipt', async () => {
  const f = fixture()
  assert.deepEqual(await f.run(), queued)
  for (const change of [{ digest: 'd2' }, { targetAttempt: 'Y' }, { session: 'S2' }, { account: 'other' }, { addressed: false }, { fromAgent: false }])
    assert.equal((await f.run(change)).kind, 'conflict', JSON.stringify(change))
  assert.deepEqual(await f.run(), queued)
  assert.equal(f.sent.length, 1)
  for (const change of [{ source: 'peer' }, { messageId: 'm8' }]) assert.deepEqual(await f.run(change), queued)
  assert.equal(f.sent.length, 3)
})

test('a mute before dispatch holds the message for X and never reaches sibling Y', async () => {
  const f = fixture()
  f.mode('mute', 3)
  const held = { kind: 'receipt', requested: 'mute', effective: 'mute', reason: 'quiet', wake: false, receipt: 'held' }
  assert.deepEqual(await f.run(), held)
  f.turns = [{ ...scope(m7), targetAttempt: 'Y', turn: 'T9' }]
  assert.deepEqual(await f.run(), held)
  f.now!.attempt = 'Y'
  f.mode('sync', 4)
  assert.equal((await f.run({ settingsRevision: 4 })).kind, 'stale')
  assert.equal((await f.run({ settingsRevision: 4, targetAttempt: 'Y' })).kind, 'conflict')
  assert.equal(f.asked, 0)
  // Back on X, the old settings revision is still refused.
  f.now!.attempt = 'X'
  assert.equal((await f.run()).kind, 'stale')
  assert.equal(f.asked, 0)
  assert.deepEqual(await f.run({ settingsRevision: 4 }), queued)
  assert.deepEqual(f.sent, ['X:queue'])
})

test('a change during the send is refused by the provider and can be tried again', async () => {
  for (const change of [() => ({ attempt: 'Y' }), () => ({ session: 'S2' }), (f: ReturnType<typeof fixture>) => ({ settings: { ...f.now!.settings, mode: 'mute', revision: 3 } })]) {
    const f = fixture(), original = structuredClone(f.now)
    f.before = () => { Object.assign(f.now!, change(f)) }
    assert.deepEqual(await f.run(), { kind: 'stale', reason: 'changed at dispatch' })
    assert.deepEqual(f.sent, [])
    f.now = original
    f.before = () => {}
    assert.deepEqual(await f.run(), queued)
  }
})

test('a lost or wrong reply stays unknown until provider evidence settles it', async () => {
  for (const reply of [() => { throw new Error('timeout') }, () => ({}), () => ({ queued: { ...scope(m7), targetAttempt: 'Y' } }), () => ({ queued: scope(m7), refused: 'no' })]) {
    const f = fixture()
    f.reply = reply
    assert.deepEqual(await f.run(), unknown)
    const now = f.now
    f.now = null
    assert.deepEqual(await f.run(), unknown)
    f.now = now
    f.queued = [{ ...scope(m7), session: 'S2' }]
    f.turns = [{ ...scope(m7), session: 'S2', turn: 'T9' }]
    assert.deepEqual(await f.run(), unknown)
    f.queued = [scope(m7)]
    assert.deepEqual(await f.run(), queued)
    // The listener is replaced. The endpoint receipt alone still proves no turn.
    f.now!.attempt = 'Y'
    assert.deepEqual(await f.run(), queued)
    assert.equal(f.sent.length, 1)
  }
})

test('a stopped listener, an unknown target and an unusable adapter are not a hold', async () => {
  const f = fixture(), now = f.now!
  for (const change of [{ listening: false }, { adapter: { ...now.adapter, verified: false } }, { adapter: { ...now.adapter, queue: false } },
    { settings: { ...now.settings, listener: 'other' } }]) {
    f.now = { ...now, ...change }
    assert.equal((await f.run()).kind, 'unavailable', JSON.stringify(change))
  }
  f.now = null
  assert.deepEqual(await f.run(), { kind: 'unavailable', reason: 'Cannot read the current target' })
  for (const change of [{ account: 'other' }, { session: 'S2' }]) {
    f.now = { ...now, ...change }
    assert.equal((await f.run()).kind, 'stale')
  }
  assert.equal((await f.run({ digest: ' ' })).kind, 'unavailable')
  assert.equal((await f.run({ messageId: 'm9', addressed: undefined })).kind, 'unavailable')
  assert.equal(f.asked, 0)
  f.now = now
  assert.deepEqual(await f.run(), queued)
})

test('an Async ping happens once and leaves the message held until a turn reads it', async () => {
  const f = fixture()
  f.mode('async', 2)
  const held = { kind: 'receipt', requested: 'async', effective: 'async', reason: 'explicit read', wake: false, receipt: 'held' }
  assert.deepEqual(await f.run(), held)
  f.now!.target = 'idle'
  const pinged = { ...held, reason: 'content-free nudge', wake: true }
  f.reply = () => { throw new Error('timeout') }
  assert.deepEqual(await f.run(), { ...pinged, receipt: 'unknown' })
  f.queued = [scope(m7)]
  assert.deepEqual(await f.run(), pinged)
  assert.deepEqual(await f.run(), pinged)
  const direct = fixture()
  direct.mode('async', 2)
  direct.now!.target = 'idle'
  assert.deepEqual(await direct.run(), pinged)
  assert.deepEqual([...f.sent, ...direct.sent], ['X:ping', 'X:ping'])
  f.turns = [{ ...scope(m7), turn: 'T1' }]
  assert.deepEqual(await f.run(), { ...pinged, receipt: 'consumed', turn: 'T1' })
})

test('held work is not sent if it was already read or queued, or if that is unknown', async () => {
  for (const [change, receipt] of [[{ turns: [{ ...scope(m7), turn: 'T1' }] }, 'consumed'], [{ queued: [scope(m7)] }, 'queued'], [{}, undefined]] as const) {
    const f = fixture()
    f.mode('mute', 2)
    await f.run()
    f.mode('sync', 2)
    Object.assign(f, change)
    if (!receipt) f.ports.evidence = async () => { throw new Error('offline') }
    const result = await f.run()
    assert.equal(result.kind === 'receipt' ? result.receipt : result.kind, receipt ?? 'unavailable')
    assert.deepEqual(f.sent, [])
  }
})

test('a failed save never sends twice, and a slow reply cannot undo known consumption', async () => {
  for (const [failWrite, sent] of [[1, 0], [2, 0], [3, 1]]) {
    const f = fixture()
    f.failWrite = failWrite
    assert.equal((await f.run()).kind, 'unavailable')
    assert.equal(f.sent.length, sent)
    const again = await f.run()
    assert.deepEqual(again, sent ? unknown : queued)
    assert.equal(f.sent.length, 1)
  }
  // Both callers read the same unsent state before either one saves.
  const race = fixture()
  const both = Promise.withResolvers<void>()
  let waiting = 0
  race.ports.current = async () => {
    if (++waiting === 2) both.resolve()
    await both.promise
    return structuredClone(race.now)
  }
  assert.deepEqual(await Promise.all([race.run(), race.run()]), [queued, unknown])
  assert.deepEqual(race.sent, ['X:queue'])
  // A second caller during the send sees an unresolved receipt and sends nothing.
  const slow = fixture()
  let during: unknown
  slow.ports.dispatch = async message => {
    slow.sent.push('X')
    during = await slow.run()
    return { queued: scope(message) }
  }
  assert.deepEqual(await slow.run(), queued)
  assert.deepEqual(during, unknown)
  assert.equal(slow.sent.length, 1)
  const f = fixture()
  let other: unknown
  f.ports.dispatch = async message => {
    f.turns = [{ ...scope(message), turn: 'T1' }]
    other = await f.run()
    return { queued: scope(message) }
  }
  const consumed = { ...view, receipt: 'consumed', turn: 'T1' }
  assert.deepEqual(await f.run(), consumed)
  assert.deepEqual(other, consumed)
})
