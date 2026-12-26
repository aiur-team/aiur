// implementation/components/BO-50.md · integration/KHALA.md · launch/PROGRESS.md
// #9251–9254. The idle wake oracle is pinned to V0 9fa063c5, src/priv/listener_spec/v1/wake.v1.json.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-50',
  scope: 'Two callers race to notify one assigned worker. Track one message through a settings change, lost acknowledgement, sibling replacement and explicit acceptance.',
  assumptions: [
    'The authority authenticates the actor, resolves actual capabilities and serializes settings and recipient intent at the effect. The shared record outlives the sender.',
    'Each key includes source, channel, message, recipient, account, session and target attempt. The record pins its digest and route. Trusted replies supply the actual consuming turn.',
    'The worker explicitly acknowledges a task separately. A trusted clock supplies an immutable read deadline at tick 10. Consumption carries the observed turn time, and a deadline event means no matching turn was confirmed by that tick.',
  ],
  invariants: [
    'Only an eligible, current listener can wake. Chat and event settings remain separate. Self-reduction requires opt-in within the owner floor. Restoration announces newly held items once.',
    'At most one dispatch per key. A timeout, sibling or second route cannot redirect it. Only authorized readers see status.',
    'An endpoint receipt cannot imply consumption. Only the matching turn can support a separate acceptance. Late evidence preserves a missed read deadline.',
  ],
  progress: 'An eligible dispatch can be reconciled by key after a restart. Without matching evidence it stays unresolved. Report an overdue direction once.',
  exclusions: [
    'The finite race uses one directed message. Manual reads, concurrent storage, provider identity, real turn delivery, separate task completion and public alerts need boundary tests.',
    'V1-50-B requires owner opt-in for self-adjustment. This is a design obligation. The current settings helper alone cannot establish that consent.',
  ],
  tickets: {
    'V1-50-A': 'Compare the pinned wake cases with verified primitives and explain unsupported attention without escalation.',
    'V1-50-B': 'Condition one channel change on actor, revision and owner lock. Restore one held count without replaying bodies.',
    'V1-50-C': 'Dispatch once to the intended attempt. Preserve a hold or unknown result until authorized evidence arrives.',
    'V1-50-D': 'Reopen a scoped receipt after failure. A different account cannot see it and a sibling cannot acknowledge it.',
  },
} as const

const modes = ['mute', 'async', 'sync', 'steer'] as const
type Mode = typeof modes[number]
type Target = 'active' | 'idle' | 'pull'
type Adapter = { proven: boolean, ping: boolean, steer: boolean, wake: boolean, queue: boolean }
type Preview = {
  mode: Mode, adapter: Adapter, target: Target
  addressed: boolean, sender: 'human' | 'agent' | 'unknown'
  event?: 'off' | 'queued' | 'immediate'
}
const supported: Adapter = { proven: true, ping: true, steer: true, wake: true, queue: true }
const message: Preview = { mode: 'sync', target: 'idle', adapter: supported, addressed: true, sender: 'agent' }

export function decide(p: Preview) {
  const { adapter, target, sender, event, addressed } = p
  if (!adapter.proven || target === 'pull') return 'unsupported'
  if (event) {
    if (event === 'off') return 'quiet'
    if (event === 'queued') return adapter.queue ? 'queue' : 'unsupported'
    if (!adapter.wake || (target === 'active' && !adapter.queue)) return 'unsupported'
    return target === 'idle' ? 'wake' : 'next-turn'
  }
  if (p.mode === 'mute' || sender === 'unknown') return 'quiet'
  if (p.mode === 'async') {
    if (target === 'active' || !addressed) return 'quiet'
    return adapter.ping ? 'ping' : 'unsupported'
  }
  const steer = p.mode === 'steer' && adapter.steer
  if (target === 'active') return steer ? 'steer' : adapter.queue ? 'queue' : 'unsupported'
  if (!steer && sender === 'agent' && !addressed) return 'quiet'
  return adapter.wake ? 'wake' : 'unsupported'
}

test('BO-50 · all 16 idle cases distinguish a content-free ping from a wake', () => {
  // Human broadcast, agent broadcast, addressed human, addressed agent.
  const idle = {
    steer: ['wake', 'wake', 'wake', 'wake'], sync: ['wake', 'quiet', 'wake', 'wake'],
    async: ['quiet', 'quiet', 'ping', 'ping'], mute: ['quiet', 'quiet', 'quiet', 'quiet'],
  }
  for (const mode of modes) for (const [index, expected] of idle[mode].entries()) {
    const sender = index % 2 ? 'agent' : 'human'
    assert.equal(decide({ ...message, mode, sender, addressed: index >= 2 }), expected)
  }
})

test('BO-50 · no stronger interrupt on an unsupported host. Event attention is independent.', () => {
  assert.equal(decide({ ...message, mode: 'async', adapter: { ...supported, ping: false } }), 'unsupported')
  assert.equal(decide({ ...message, mode: 'steer', addressed: false, adapter: { ...supported, steer: false } }), 'quiet')
  assert.equal(decide({ ...message, target: 'pull' }), 'unsupported')
  assert.equal(decide({ ...message, sender: 'unknown' }), 'quiet')
  for (const mode of modes) {
    const active = { ...message, mode, target: 'active' } as const
    assert.equal(decide({ ...active, event: 'off' }), 'quiet')
    assert.equal(decide({ ...active, event: 'queued' }), 'queue')
    assert.equal(decide({ ...active, event: 'immediate' }), 'next-turn')
    assert.equal(decide({ ...message, mode, adapter: { ...supported, proven: false } }), 'unsupported')
  }
})

type Channel = 'C' | 'D'
// Cumulative counters for one channel. A notice advances only the announcement
// cursor. It cannot remove unread messages or prove consumption.
type Settings = {
  mode: Mode, locked: boolean, revision: number, held: number, announced: number
  selfMinimum?: Mode
}
type Channels = Record<Channel, Settings>
function change(channels: Channels, channel: Channel, mode: Mode, actor: 'owner' | 'self' | 'sibling', revision: number) {
  const prev = channels[channel]
  const refuse = actor === 'sibling' || revision !== prev.revision ||
    (actor === 'self' && (prev.locked || !prev.selfMinimum ||
      modes.indexOf(mode) < modes.indexOf(prev.selfMinimum) || modes.indexOf(mode) > modes.indexOf(prev.mode)))
  if (refuse || prev.mode === mode) return { channels, notice: null }
  const restored = modes.indexOf(prev.mode) < 2 && modes.indexOf(mode) >= 2
  return {
    channels: { ...channels, [channel]: {
      ...prev, mode, revision: revision + 1, announced: restored ? prev.held : prev.announced,
    } },
    notice: restored && prev.held > prev.announced ? prev.held - prev.announced : null,
  }
}

test('BO-50 · a stale or locked channel cannot restore attention or disturb a sibling channel', () => {
  const start: Settings = { mode: 'sync', revision: 1, locked: false, held: 3, announced: 0, selfMinimum: 'async' }
  const pair = { C: start, D: start }
  const lower = change(pair, 'C', 'async', 'self', 1).channels
  assert.equal(lower.C.mode, 'async')
  assert.deepEqual(lower.D, start)
  assert.equal(change(lower, 'C', 'sync', 'owner', 1).channels, lower)
  assert.equal(change(lower, 'C', 'sync', 'self', 2).channels, lower)
  assert.equal(change(lower, 'C', 'mute', 'sibling', 2).channels, lower)
  const locked = { ...lower, C: { ...lower.C, locked: true, revision: 3 } }
  assert.equal(change(locked, 'C', 'mute', 'self', 3).channels, locked)
  const restored = change(locked, 'C', 'sync', 'owner', 3)
  assert.equal(restored.notice, 3)
  assert.equal(change(restored.channels, 'C', 'sync', 'owner', 3).notice, null)
})

type Key = {
  source: 'room' | 'direct', route: 'native' | 'bridge', channel: Channel, recipient: 'agent' | 'peer'
  message: 'm7' | 'm8', digest: 'original' | 'changed', account: 'A' | 'B'
  session: 'original' | 'replacement', attempt: 'X' | 'Y'
}
const intended: Key = {
  source: 'room', route: 'native', channel: 'C', recipient: 'agent', message: 'm7',
  digest: 'original', account: 'A', session: 'original', attempt: 'X',
}
type Turn = 't1' | 't2'
type Action =
  | { kind: 'dispatch', caller: 1 | 2, key: Key, expectedRevision: number }
  | { kind: 'queued', key: Key }
  | { kind: 'consumed', key: Key, turn: Turn, at: 9 | 10 | 11 }
  | { kind: 'accepted', key: Key, turn: Turn }
  | { kind: 'deadline' | 'timeout' }
type Receipt = {
  key: Key, missed: boolean
  phase: 'ready' | 'held' | 'unknown' | 'queued' | 'consumed' | 'accepted' | 'ping-unknown' | 'pinged'
  turn?: Turn
}
type Authority = { allowed: boolean, target: Key, revision: number, preview: Preview, hold?: boolean }
type Transition = { receipt: Receipt, effect: 'none' | 'missed' | 'dispatch' | 'ping' }
const original: Receipt = { key: intended, phase: 'ready', missed: false }
const authority: Authority = { allowed: true, target: intended, revision: 1, preview: message }
const send: Action = { kind: 'dispatch', caller: 1, key: intended, expectedRevision: 1 }
const readBy = 10
const read: Action = { kind: 'consumed', key: intended, turn: 't1', at: 9 }
const sibling: Key = { ...intended, attempt: 'Y', session: 'replacement' }
const exact = (a: Key, b: Key) => (Object.keys(a) as (keyof Key)[]).every(key => a[key] === b[key])

// Receipt is authority-private state. Callers must use status for disclosure.
export function step(receipt: Receipt, action: Action, current: Authority): Transition {
  const unchanged = { receipt, effect: 'none' } as const
  if (!current.allowed || action.kind === 'timeout') return unchanged
  if (action.kind === 'deadline') {
    if (receipt.missed || receipt.turn) return unchanged
    return { receipt: { ...receipt, missed: true }, effect: 'missed' }
  }
  if (!('key' in action) || !exact(receipt.key, action.key)) return unchanged
  if (action.kind === 'dispatch') {
    if (receipt.phase !== 'ready') return unchanged
    const stale = current.revision !== action.expectedRevision || !exact(receipt.key, current.target)
    const policy = decide(current.preview)
    if (stale || current.hold || policy === 'quiet' || policy === 'unsupported') {
      return { receipt: { ...receipt, phase: 'held' }, effect: 'none' }
    }
    if (policy === 'ping') return { receipt: { ...receipt, phase: 'ping-unknown' }, effect: 'ping' }
    return { receipt: { ...receipt, phase: 'unknown' }, effect: 'dispatch' }
  }
  if (action.kind === 'queued' && receipt.phase === 'ping-unknown') {
    return { receipt: { ...receipt, phase: 'pinged' }, effect: 'none' }
  }
  if (action.kind === 'queued' && receipt.phase === 'unknown') {
    return { receipt: { ...receipt, phase: 'queued' }, effect: 'none' }
  }
  if (action.kind === 'consumed' && (receipt.phase === 'unknown' || receipt.phase === 'queued')) {
    const late = !receipt.missed && action.at > readBy
    return {
      receipt: { ...receipt, phase: 'consumed', turn: action.turn, missed: receipt.missed || late },
      effect: late ? 'missed' : 'none',
    }
  }
  if (action.kind === 'accepted' && receipt.phase === 'consumed' && receipt.turn === action.turn) {
    return { receipt: { ...receipt, phase: 'accepted' }, effect: 'none' }
  }
  return unchanged
}

// The operation ID is independent of the preferred transport and content.
// A changed digest or transport must resolve the already pinned operation.
// The authority separately prevents substituting a new session or attempt.
function recipientKey(k: Key) {
  return JSON.stringify([k.source, k.channel, k.message, k.recipient, k.account, k.session, k.attempt])
}

function recover(store: ReadonlyMap<string, Receipt>, key: Key, allowed: boolean) {
  if (!allowed) return 'denied'
  const original = store.get(recipientKey(key))
  if (!original) return 'unknown'
  if (!exact(original.key, { ...key, route: original.key.route })) return 'conflict'
  return original.phase
}

function status(receipt: Receipt, key: Key, allowed: boolean) {
  return allowed && exact(receipt.key, key) ? receipt.phase : 'denied'
}

test('BO-50 · an unknown native send remains on its original route. A late turn preserves its missed deadline.', () => {
  const issued = step(original, send, authority)
  assert.equal(issued.effect, 'dispatch')
  const lost = step(issued.receipt, { kind: 'timeout' }, authority).receipt
  assert.equal(status(lost, intended, true), 'unknown')
  assert.equal(status(lost, { ...intended, account: 'B' }, true), 'denied')
  assert.equal(status(lost, intended, false), 'denied')
  const muted = { ...authority, revision: 2, preview: { ...message, mode: 'mute' } } as const
  assert.equal(step(lost, { ...send, key: { ...intended, route: 'bridge' } }, muted).effect, 'none')
  const queued = step(lost, { kind: 'queued', key: intended }, muted).receipt
  assert.equal(queued.phase, 'queued')
  const late = step(queued, { kind: 'deadline' }, muted)
  assert.equal(late.effect, 'missed')
  assert.equal(step(late.receipt, { kind: 'deadline' }, muted).effect, 'none')
  const consumed = step(late.receipt, { ...read, at: 11 }, muted).receipt
  assert.deepEqual(consumed, { key: intended, phase: 'consumed', turn: 't1', missed: true })
  assert.equal(step(consumed, { kind: 'accepted', key: intended, turn: 't2' }, muted).receipt.phase, 'consumed')
  const accept = { kind: 'accepted', key: intended, turn: 't1' } as const
  const result = step(consumed, accept, muted)
  assert.equal(result.receipt.phase, 'accepted')
  assert.deepEqual(step(result.receipt, accept, muted), result)
})

test('BO-50 · exhaustive two-caller race over mute, replacement, retry, receipt and deadline order', () => {
  const attempts: Action[] = [
    send, { ...send, caller: 2 }, { kind: 'timeout' }, { kind: 'queued', key: intended },
    { kind: 'deadline' }, { ...read, key: sibling }, read, { kind: 'accepted', key: intended, turn: 't1' },
  ]
  const queue = [{ receipt: original, muted: false, replaced: false, dispatches: 0, alerts: 0 }]
  const seen = new Set<string>()
  let cases = 0
  for (const world of queue) {
    const key = JSON.stringify(world)
    if (seen.has(key)) continue
    seen.add(key)
    const { muted, replaced, receipt, dispatches, alerts } = world
    const current: Authority = {
      ...authority, target: replaced ? sibling : intended, revision: muted ? 2 : 1,
      preview: { ...message, mode: muted ? 'mute' : 'sync' },
    }
    queue.push({ ...world, muted: true }, { ...world, replaced: true })
    for (const event of attempts) {
      const outcome = step(receipt, event, current)
      const total = dispatches + Number(outcome.effect === 'dispatch')
      const missed = alerts + Number(outcome.effect === 'missed')
      const next = outcome.receipt
      assert.ok(total <= 1 && missed <= 1)
      if (muted || replaced) assert.equal(total, dispatches)
      if (event.kind === 'dispatch' && !muted && !replaced) assert.equal(total, 1)
      assert.equal(missed === 1, next.missed)
      assert.equal(total === 1, ['unknown', 'queued', 'consumed', 'accepted'].includes(next.phase))
      if (!receipt.turn && next.turn) {
        assert.equal(event, read)
        assert.equal(dispatches, 1)
      }
      if (next.phase === 'accepted' && receipt.phase !== 'accepted') {
        assert.equal(event.kind, 'accepted')
        assert.equal(receipt.turn, 't1')
      }
      queue.push({ ...world, receipt: next, dispatches: total, alerts: missed })
      cases++
    }
  }
  // Four listener worlds × two deadline histories × five ordinary receipt states.
  // Held additionally occurs in the three worlds with a mute or replacement.
  assert.equal(seen.size, 46)
  assert.equal(cases, 368)
})

test('BO-50 · an individual mismatch invalidates dispatch, receipt and disclosure', () => {
  const issued = step(original, send, authority).receipt
  for (const patch of [
    { source: 'direct' }, { route: 'bridge' }, { channel: 'D' }, { recipient: 'peer' }, { message: 'm8' },
    { digest: 'changed' }, { account: 'B' }, { session: 'replacement' }, { attempt: 'Y' },
  ] as const) {
    const wrong = { ...intended, ...patch }
    assert.equal(step(original, { ...send, key: wrong }, authority).effect, 'none')
    assert.equal(step(issued, { ...read, key: wrong }, authority).receipt.phase, 'unknown')
    assert.equal(status(issued, wrong, true), 'denied')
  }
  assert.equal(step(original, send, { ...authority, allowed: false }).effect, 'none')
  assert.equal(step(original, send, { ...authority, revision: 2 }).effect, 'none')
})

test('BO-50 · negative control: checking only the login accepts a sibling turn', () => {
  const issued = step(original, send, authority).receipt
  const accountOnly = (r: Receipt, key: Key) => r.key.account === key.account
  assert.equal(accountOnly(issued, sibling), true)
  assert.equal(step(issued, { ...read, key: sibling }, authority).receipt.phase, 'unknown')
  assert.equal(step(issued, read, authority).receipt.phase, 'consumed')
})

test('BO-50 · mute before dispatch holds the original message, and restoring attention cannot replay it', () => {
  const muted = { ...authority, revision: 2, preview: { ...message, mode: 'mute' } } as const
  const held = step(original, { ...send, expectedRevision: 2 }, muted)
  assert.equal(held.receipt.phase, 'held')
  assert.equal(held.effect, 'none')
  const restored = { ...authority, revision: 3 }
  assert.deepEqual(step(held.receipt, { ...send, expectedRevision: 3 }, restored), held)
  assert.deepEqual(step(held.receipt, { ...read, key: sibling }, restored), held)
})

test('BO-50 · self-adjustment needs opt-in and respects the owner floor across 160 settings', () => {
  for (const mode of modes) for (const target of modes) for (const floor of [...modes, undefined])
    for (const locked of [false, true]) {
      const settings: Settings = {
        mode, revision: 1, held: 0, announced: 0, locked, ...(floor ? { selfMinimum: floor } : {}),
      }
      const channels = { C: settings, D: settings }
      const lower = change(channels, 'C', target, 'self', 1)
      const allowed = !locked && floor && modes.slice(modes.indexOf(floor), modes.indexOf(mode)).includes(target)
      assert.equal(lower.channels.C.mode, allowed ? target : mode)
      assert.equal(lower.channels.C.revision, allowed ? 2 : 1)
      assert.deepEqual(lower.channels.D, settings)
    }
})

test('BO-50 · restoring a second time without new activity cannot replay a notice', () => {
  const held: Settings = { mode: 'async', locked: false, revision: 1, held: 3, announced: 0 }
  const first = change({ C: held, D: held }, 'C', 'sync', 'owner', 1)
  const lowered = change(first.channels, 'C', 'async', 'owner', 2)
  const second = change(lowered.channels, 'C', 'sync', 'owner', 3)
  assert.equal(first.notice, 3)
  assert.equal(second.notice, null)
  assert.equal(second.channels.C.held, 3)
  const more = change(second.channels, 'C', 'async', 'owner', 4).channels
  const arrivals = { ...more, C: { ...more.C, held: 5 } }
  assert.equal(change(arrivals, 'C', 'sync', 'owner', 5).notice, 2)
})

test('BO-50 · trusted consumption time against the pinned deadline survives a delayed clock tick', () => {
  const issued = step(original, send, authority).receipt
  for (const at of [9, 10, 11] as const) {
    const observed = step(issued, { ...read, at }, authority)
    assert.equal(observed.effect, at === 11 ? 'missed' : 'none')
    assert.equal(observed.receipt.missed, at === 11)
    assert.equal(observed.receipt.phase, 'consumed')
    assert.equal(step(observed.receipt, { kind: 'deadline' }, authority).effect, 'none')
  }
})

test('BO-50 · acknowledging a content-free nudge cannot consume or accept the message', () => {
  const p = { ...authority, preview: { ...message, mode: 'async' } } as const
  const nudged = step(original, send, p)
  assert.equal(nudged.effect, 'ping')
  const acknowledged = step(nudged.receipt, { kind: 'queued', key: intended }, p).receipt
  assert.equal(acknowledged.phase, 'pinged')
  assert.equal(step(acknowledged, read, p).receipt.phase, 'pinged')
  assert.equal(step(acknowledged, { kind: 'accepted', key: intended, turn: 't1' }, p).receipt.phase, 'pinged')
  assert.equal(step(acknowledged, send, authority).effect, 'none')
  assert.equal(step(original, send, { ...authority, hold: true }).effect, 'none')
})

test('BO-50 · a fresh bridge cannot mint another delivery after the native sender dies', () => {
  const sent = step(original, send, authority).receipt
  const store = new Map([[recipientKey(intended), sent]])
  const bridge = { ...intended, route: 'bridge' } as const
  assert.equal(recipientKey(bridge), recipientKey(intended))
  assert.equal(recover(store, bridge, true), 'unknown')
  assert.equal(recover(store, { ...bridge, digest: 'changed' }, true), 'conflict')
  assert.equal(recover(store, { ...bridge, account: 'B' }, false), 'denied')
  assert.equal(recover(new Map(), bridge, true), 'unknown')
  store.set(recipientKey(intended), step(sent, read, authority).receipt)
  assert.equal(recover(store, bridge, true), 'consumed')
  assert.equal(step(sent, { ...send, key: bridge }, { ...authority, target: bridge }).effect, 'none')
})
