// implementation/components/BO-50.md · integration/KHALA.md · launch/PROGRESS.md
// #9251–9254. The idle wake oracle is pinned to V0 9fa063c5, src/priv/listener_spec/v1/wake.v1.json.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-50',
  scope: 'Two callers race to notify one assigned worker. Track queue, delivery, consumption and acceptance across a lost acknowledgement, settings change, sibling replacement and contradictory outcomes.',
  assumptions: [
    'The authority authenticates the actor, resolves actual capabilities and serializes settings and recipient intent at the effect. The shared record outlives the sender.',
    'The channel authority counts distinct held arrivals and supplies a monotone read position. Unread holds are the suffix after that position. A scope and revision claim retires the offer before dispatch. The owner supplies opt-in, floor and lock independently of the worker.',
    'Current send permission gates dispatch. Queue, deadline and turn facts come from trusted internal observers even if the sender can no longer send or read. Missed is an internal record, not a public alert.',
    'Source, channel, immutable message version ID and recipient identify a direction within one authenticated origin. The owner queues an immutable original target before dispatch. Its account, session, attempt, digest and route are separate from the current assignment. The authority serializes the direction index and its receipt together.',
    'Only a complete authoritative lookup can establish first issuance. Missing receipt or uncertain lookup cannot. Trusted replies identify the actual consuming turn. Out-of-order acceptance needs replay after the matching turn.',
    'The worker explicitly acknowledges a task separately. A trusted clock supplies an immutable read deadline at tick 10. Consumption carries the observed turn time, and a deadline event means no matching turn was confirmed by that tick.',
    'Delivery and final facts come from the authenticated original endpoint or turn observer. Their times are already inside the issued interval. Replaying the same turn preserves that time. Recheck the deadline after a contradiction.',
  ],
  invariants: [
    'A channel edit requires a matching nonnegative safe integer revision with a safe successor. The last safe offer can still be claimed by its own revision.',
    'Only an eligible, current listener can wake. Chat and event settings remain separate. Chat self-reduction requires opt-in within the owner floor. Event changes need a separate grant within the owner ceiling. Restoration offers unread items once. Quiet cancels only unclaimed offers.',
    'At most one dispatch per direction across attempts and logins. An obsolete preview or a missing adapter cannot consume an eligible retry. Only a fresh, authorized dispatch can use a recovered capability. An intentional hold stays quiet. A timeout, sibling or second route cannot redirect it. Only authorized readers see status.',
    'Only an issued body can reach delivered. An endpoint receipt needs no prior queue echo and cannot dispatch, prove a read or satisfy the read deadline. Only a matching turn supports separate acceptance.',
    'Failed or superseded delivery survives queue echoes. Conflicting final outcomes, turns or consumption times leave a durable conflict with no attributed turn, acceptance or new send.',
    'Endpoint evidence with no matching issuance prevents a replacement even while access is denied. Two different task acceptances on a proven turn invalidate the task alone.',
  ],
  progress: 'An eligible dispatch can be reconciled by key after a restart. Without matching evidence it stays unresolved. Report an overdue direction once.',
  exclusions: [
    'Revision and notice transitions model Chat channels. Check run and inherited watch revisions at the settings authority.',
    'The race explores one direction. Recovery varies the target and tests a second direction. Manual reads, concurrent storage, provider identity, real turn delivery, separate task completion and public alerts need boundary tests.',
    'A real owner grant, a durable notice and a complete hold history require the backing authority. Pending-only stores cannot distinguish replacements after a first restoration.',
    'The ordered pairs use two terminal failures and two turns at ticks 9, 10 and 11. Validate timestamps, authentication, batch ingestion and any external response to a revised receipt at the caller.',
  ],
  tickets: {
    'V1-50-A': 'Compare the pinned wake cases with verified primitives and explain unsupported attention without escalation.',
    'V1-50-B': 'Condition one channel change on actor, revision and owner lock. Restore one held count without replaying bodies.',
    'V1-50-C': 'Dispatch once to the intended attempt. Distinguish held, unknown, queued, delivered and consumed. Retain failure, supersession and contradictory evidence without retrying.',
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
  if (event === 'off' || (!event && p.mode === 'mute')) return 'quiet'
  if (!adapter.proven || target === 'pull') return 'unsupported'
  if (event) {
    if (event === 'queued') return adapter.queue ? 'queue' : 'unsupported'
    if (!adapter.wake || (target === 'active' && !adapter.queue)) return 'unsupported'
    return target === 'idle' ? 'wake' : 'next-turn'
  }
  if (sender === 'unknown') return 'quiet'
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
    assert.equal(decide({ ...message, mode, adapter: { ...supported, proven: false } }), mode === 'mute' ? 'quiet' : 'unsupported')
  }
})

type Attention = NonNullable<Preview['event']>
type Grant = { locked: boolean, limit?: Attention, selfMinimum?: Mode }

function canSetEvent(grant: Grant, requested: Attention) {
  if (grant.locked || !grant.limit) return false
  const allowed: Record<Attention, Attention[]> = {
    off: ['off'], queued: ['off', 'queued'], immediate: ['off', 'queued', 'immediate'],
  }
  return allowed[grant.limit].includes(requested)
}

test('BO-50 · a self change needs an event grant even when the owner permits every chat mode', () => {
  const levels = ['off', 'queued', 'immediate'] as const
  for (const selfMinimum of [undefined, ...modes]) for (const locked of [false, true]) {
    for (const limit of [undefined, ...levels]) for (const requested of levels) {
      const allowed = !locked && limit !== undefined && levels.indexOf(requested) <= levels.indexOf(limit)
      assert.equal(canSetEvent({ locked, limit, selfMinimum }, requested), allowed)
    }
  }
  const chatOnly: Grant = { locked: false, selfMinimum: 'mute' }
  const inheritChatAsEvent = (grant: Grant) => !!grant.selfMinimum || canSetEvent(grant, 'off')
  assert.notEqual(inheritChatAsEvent(chatOnly), canSetEvent(chatOnly, 'off'))
})

type Channel = 'C' | 'D'
// Cumulative counters for one channel. A notice advances only the announcement
// cursor. It cannot remove unread messages or prove consumption.
type Settings = {
  mode: Mode, locked: boolean, revision: number, held: number, announced: number
  readThrough?: number
  offered?: { revision: number, from: number }
  selfMinimum?: Mode
}
type Channels = Record<Channel, Settings>

function validRevision(revision: number) {
  return Number.isSafeInteger(revision) && revision >= 0
}

function claimNotice(channels: Channels, channel: Channel, revision: number): Channels {
  const current = channels[channel]
  if (!validRevision(revision) || current.offered?.revision !== revision) return channels
  return { ...channels, [channel]: { ...current, offered: undefined } }
}

function change(channels: Channels, channel: Channel, mode: Mode, actor: 'owner' | 'self' | 'sibling', revision: number) {
  const prev = channels[channel]
  const refuse = actor === 'sibling' || revision !== prev.revision ||
    !validRevision(revision) || revision === Number.MAX_SAFE_INTEGER ||
    (actor === 'self' && (prev.locked || !prev.selfMinimum ||
      modes.indexOf(mode) < modes.indexOf(prev.selfMinimum) || modes.indexOf(mode) > modes.indexOf(prev.mode)))
  if (refuse || prev.mode === mode) return { channels, notice: null }
  const next = revision + 1
  const restored = modes.indexOf(prev.mode) < 2 && modes.indexOf(mode) >= 2
  const from = Math.max(prev.readThrough ?? 0, prev.announced)
  const unseen = prev.held - from
  const closing = modes.indexOf(mode) < 2
  const prior = closing && prev.offered ? prev.offered.from : prev.announced
  const offered = restored && unseen > 0 ? { revision: next, from } : prev.offered
  return {
    channels: { ...channels, [channel]: {
      ...prev, mode, revision: next, announced: restored ? prev.held : prior,
      offered: closing ? undefined : offered,
    } },
    notice: restored && unseen > 0 ? unseen : null,
  }
}

test('BO-50 · an invalid or exhausted revision cannot open or cancel a notice', () => {
  const last = Number.MAX_SAFE_INTEGER
  for (const revision of [-1, 0.5, NaN, Infinity, last, last + 1]) {
    const held: Settings = { mode: 'async', locked: false, revision, held: 1, announced: 0 }
    const open: Settings = { ...held, mode: 'sync', announced: 1, offered: { revision: 1, from: 0 } }
    const channels = { C: held, D: open }
    for (const [channel, mode] of [['C', 'sync'], ['D', 'mute']] as const) {
      const result = change(channels, channel, mode, 'owner', revision)
      assert.equal(result.channels, channels)
      assert.equal(result.notice, null)
    }
  }
})

test('BO-50 · a stale claim cannot retire a replacement at the last safe revision', () => {
  for (const revision of [0, Number.MAX_SAFE_INTEGER - 3]) {
    const held: Settings = { mode: 'async', locked: false, revision, held: 1, announced: 0 }
    const first = change({ C: held, D: held }, 'C', 'sync', 'owner', revision)
    assert.equal(first.notice, 1)
    const old = revision + 1
    assert.equal(first.channels.C.offered?.revision, old)
    const stillOpen = change(first.channels, 'C', 'steer', 'owner', old)
    assert.equal(stillOpen.channels.C.offered?.revision, old)
    assert.equal(claimNotice(stillOpen.channels, 'C', old).C.offered, undefined)

    const quiet = change(first.channels, 'C', 'mute', 'owner', old)
    const more = { ...quiet.channels, C: { ...quiet.channels.C, held: 2 } }
    const replacement = change(more, 'C', 'sync', 'owner', revision + 2)
    assert.equal(replacement.notice, 2)
    assert.equal(replacement.channels.C.offered?.revision, revision + 3)
    assert.equal(claimNotice(replacement.channels, 'C', old), replacement.channels)
    const claimed = claimNotice(replacement.channels, 'C', revision + 3)
    assert.equal(claimed.C.offered, undefined)
    assert.equal(claimed.C.announced, 2)
    assert.equal(claimed.D, held)
  }
})

test('BO-50 · a rounded revision cannot identify an offer even on an exact match', () => {
  const revision = Number.MAX_SAFE_INTEGER + 1
  const item: Settings = {
    mode: 'sync', locked: false, revision, held: 1, announced: 1, offered: { revision, from: 0 },
  }
  const channels = { C: item, D: item }
  assert.equal(claimNotice(channels, 'C', revision + 1), channels)
})

test('BO-50 · restoration skips already-read and previously announced holds independently', () => {
  for (let held = 0; held <= 5; held++) {
    const ids = Array.from({ length: held }, (_, i) => i + 1)
    for (let readThrough = 0; readThrough <= held; readThrough++) for (let announced = 0; announced <= held; announced++) {
      const item: Settings = { mode: 'async', locked: false, revision: 1, held, announced, readThrough }
      const result = change({ C: item, D: item }, 'C', 'sync', 'owner', 1)
      const unseen = ids.filter(id => id > announced && id > readThrough)
      assert.equal(result.notice, unseen.length || null)
      assert.equal(result.channels.C.announced, held)
      assert.equal(result.channels.C.readThrough, readThrough)
    }
  }
})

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
type FinalFact = { key: Key, at: 9 | 10 | 11 } & (
  | { kind: 'failed' | 'superseded' }
  | { kind: 'consumed', turn: Turn }
)
type Action =
  | { kind: 'dispatch', caller: 1 | 2, key: Key, expectedRevision: number }
  | { kind: 'queued' | 'delivered', key: Key }
  | FinalFact
  | { kind: 'accepted', key: Key, turn: Turn, task?: 'A' | 'B' }
  | { kind: 'deadline' | 'timeout' }
type Receipt = {
  key: Key, missed: boolean
  phase: 'ready' | 'held' | 'unknown' | 'queued' | 'delivered' | FinalFact['kind'] | 'conflict' | 'accepted' | 'ping-unknown' | 'pinged'
  turn?: Turn
  task?: 'A' | 'B' | 'disputed'
  consumedAt?: FinalFact['at']
}
type Authority = {
  allowed: boolean, origin: Key, target: Key, revision: number, preview: Preview, hold?: boolean
  priorEvidence?: Key
}
type Transition = { receipt: Receipt, effect: 'none' | 'missed' | 'dispatch' | 'ping' }
const original: Receipt = { key: intended, phase: 'ready', missed: false }
const authority: Authority = { allowed: true, origin: intended, target: intended, revision: 1, preview: message }
const send = { kind: 'dispatch', caller: 1, key: intended, expectedRevision: 1 } satisfies Action
const readBy = 10
const endpoint = { kind: 'delivered', key: intended } satisfies Action
const read = { kind: 'consumed', key: intended, turn: 't1', at: 9 } satisfies Action
const sibling: Key = { ...intended, attempt: 'Y', session: 'replacement' }
const exact = (a: Key, b: Key) => (Object.keys(a) as (keyof Key)[]).every(key => a[key] === b[key])

// Receipt is authority-private state. Callers must use status for disclosure.
export function step(receipt: Receipt, action: Action, current: Authority): Transition {
  const unchanged = { receipt, effect: 'none' } as const
  if (action.kind === 'timeout') return unchanged
  if (action.kind === 'deadline') {
    if (receipt.missed || receipt.turn) return unchanged
    return { receipt: { ...receipt, missed: true }, effect: 'missed' }
  }
  if (!('key' in action) || !exact(receipt.key, action.key)) return unchanged
  if (action.kind === 'dispatch') {
    if (!current.allowed || receipt.phase !== 'ready' || !exact(receipt.key, current.origin)) return unchanged
    const policy = decide(current.preview)
    // The current target or an intentional suppression can retire this notice.
    // A stale preview alone cannot spend a dispatch or permanently freeze the key.
    if (!exact(receipt.key, current.target) || current.hold || policy === 'quiet') {
      return { receipt: { ...receipt, phase: 'held' }, effect: 'none' }
    }
    if (current.revision !== action.expectedRevision) return unchanged
    if (policy === 'unsupported') return unchanged
    if (policy === 'ping') return { receipt: { ...receipt, phase: 'ping-unknown' }, effect: 'ping' }
    return { receipt: { ...receipt, phase: 'unknown' }, effect: 'dispatch' }
  }
  if (action.kind === 'queued' && receipt.phase === 'ping-unknown') {
    return { receipt: { ...receipt, phase: 'pinged' }, effect: 'none' }
  }
  if (action.kind === 'queued' && receipt.phase === 'unknown') {
    return { receipt: { ...receipt, phase: 'queued' }, effect: 'none' }
  }
  if (action.kind === 'delivered' && (receipt.phase === 'unknown' || receipt.phase === 'queued')) {
    return { receipt: { ...receipt, phase: 'delivered' }, effect: 'none' }
  }
  if (action.kind === 'consumed' || action.kind === 'failed' || action.kind === 'superseded') {
    if (receipt.phase === 'unknown' || receipt.phase === 'queued' || receipt.phase === 'delivered') {
      if (action.kind !== 'consumed') return { receipt: { ...receipt, phase: action.kind }, effect: 'none' }
      const late = !receipt.missed && action.at > readBy
      return {
        receipt: { ...receipt, phase: 'consumed', turn: action.turn, consumedAt: action.at, missed: receipt.missed || late },
        effect: late ? 'missed' : 'none',
      }
    }
    const prior = receipt.phase === 'accepted' ? 'consumed' : receipt.phase
    if (prior === 'consumed' || prior === 'failed' || prior === 'superseded') {
      const duplicate = prior === action.kind && (action.kind !== 'consumed' ||
        (action.turn === receipt.turn && action.at === receipt.consumedAt))
      if (!duplicate) return { receipt: { key: receipt.key, phase: 'conflict', missed: receipt.missed }, effect: 'none' }
    }
  }
  if (action.kind === 'accepted' && receipt.turn === action.turn) {
    const task = action.task ?? 'A'
    if (receipt.task && receipt.task !== task) {
      return { receipt: { ...receipt, phase: 'consumed', task: 'disputed' }, effect: 'none' }
    }
    return { receipt: { ...receipt, phase: 'accepted', task }, effect: 'none' }
  }
  return unchanged
}

// BO-50.md:115–124,190 and launch/PROGRESS.md:86–90. A stable direction
// prevents a replacement login from presenting the same message as new.
// A more specific key correlates receipts with exactly one delivery attempt.
function directionKey(k: Key) {
  return JSON.stringify([k.source, k.channel, k.message, k.recipient])
}

function recipientKey(k: Key) {
  return JSON.stringify([k.source, k.channel, k.message, k.recipient, k.account, k.session, k.attempt])
}

type Journal = { directions: ReadonlyMap<string, Key>, receipts: ReadonlyMap<string, Receipt> }
type Lookup = 'authoritative' | 'reconcile' | 'uncertain'
type Apply = (journal: Journal, key: Key, action: Action, current: Authority, lookup: Lookup) =>
  { journal: Journal, effect: Transition['effect'] }
const empty: Journal = { directions: new Map(), receipts: new Map() }

// One serialized owner transition. Never expose this private journal to a caller.
// Only dispatch can create an issuance. Evidence alone can prevent one.
function durable(index: typeof directionKey): Apply {
  return (journal, key, action, current, lookup) => {
    const unchanged = { journal, effect: 'none' } as const
    if (lookup === 'uncertain' || ('key' in action && !exact(action.key, key))) return unchanged
    const direction = index(key)
    const pin = journal.directions.get(direction)
    const slot = recipientKey(key)
    const saved = journal.receipts.get(slot)
    if (current.priorEvidence && direction === index(current.priorEvidence) &&
        (pin ? exact(pin, key) && saved?.phase === 'ready' : !saved && exact(current.origin, key))) {
      const conflict: Receipt = { key, phase: 'conflict', missed: saved?.missed ?? false }
      return { effect: 'none', journal: {
        directions: new Map(journal.directions).set(direction, key),
        receipts: new Map(journal.receipts).set(slot, conflict),
      } }
    }
    if (action.kind === 'dispatch' && lookup !== 'authoritative') return unchanged
    if (pin) {
      if (!exact(pin, key) || !saved || !exact(pin, saved.key)) return unchanged
    } else if (lookup !== 'authoritative' || saved || action.kind !== 'dispatch' ||
        !current.allowed || !exact(current.origin, key)) return unchanged
    const { receipt, effect } = step(saved ?? { key, phase: 'ready', missed: false }, action, current)
    return {
      journal: {
        directions: pin ? journal.directions : new Map(journal.directions).set(direction, key),
        receipts: new Map(journal.receipts).set(slot, receipt),
      },
      effect,
    }
  }
}
export const record = durable(directionKey)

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
  assert.deepEqual(consumed, { key: intended, phase: 'consumed', turn: 't1', consumedAt: 11, missed: true })
  assert.equal(step(consumed, { kind: 'accepted', key: intended, turn: 't2' }, muted).receipt.phase, 'consumed')
  const accept = { kind: 'accepted', key: intended, turn: 't1' } as const
  const result = step(consumed, accept, muted)
  assert.equal(result.receipt.phase, 'accepted')
  assert.deepEqual(step(result.receipt, accept, muted), result)
})

test('BO-50 · exhaustive two-caller race over mute, replacement, retry, receipt and deadline order', () => {
  const attempts: Action[] = [
    send, { ...send, caller: 2 }, { kind: 'timeout' }, { kind: 'queued', key: intended },
    endpoint, { ...endpoint, key: sibling }, { kind: 'deadline' },
    { ...read, key: sibling }, read, { kind: 'accepted', key: intended, turn: 't1' },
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
      assert.equal(total === 1, ['unknown', 'queued', 'delivered', 'consumed', 'accepted'].includes(next.phase))
      if (event.kind === 'delivered') {
        const arrives = event === endpoint && ['unknown', 'queued'].includes(receipt.phase)
        assert.equal(outcome.effect, 'none')
        assert.deepEqual(next, arrives ? { ...receipt, phase: 'delivered' } : receipt)
      }
      if (receipt.phase === 'delivered' && event.kind === 'queued') assert.deepEqual(next, receipt)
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
  // Four listener worlds × two deadline histories × six ordinary receipt states.
  // Held additionally occurs in the three worlds with a mute or replacement.
  assert.equal(seen.size, 54)
  assert.equal(cases, 540)
})

test('BO-50 · an individual mismatch invalidates dispatch, receipt and disclosure', () => {
  const issued = step(original, send, authority).receipt
  for (const patch of [
    { source: 'direct' }, { route: 'bridge' }, { channel: 'D' }, { recipient: 'peer' }, { message: 'm8' },
    { digest: 'changed' }, { account: 'B' }, { session: 'replacement' }, { attempt: 'Y' },
  ] as const) {
    const wrong = { ...intended, ...patch }
    assert.equal(step(original, { ...send, key: wrong }, authority).effect, 'none')
    assert.equal(step(issued, { ...endpoint, key: wrong }, authority).receipt, issued)
    assert.equal(step(issued, { ...read, key: wrong }, authority).receipt.phase, 'unknown')
    assert.equal(status(issued, wrong, true), 'denied')
  }
  assert.equal(step(original, send, { ...authority, allowed: false }).effect, 'none')
  assert.equal(step(original, send, { ...authority, revision: 2 }).effect, 'none')
})

function endpointOracle(transition: typeof step) {
  const issued = transition(original, send, authority).receipt
  const queue = { kind: 'queued', key: intended } as const
  const queued = transition(issued, queue, authority).receipt
  assert.equal(queued.phase, 'queued', 'queue claimed endpoint delivery')
  const revoked = { ...authority, allowed: false, target: sibling }
  const delivered = transition(queued, endpoint, revoked)
  assert.equal(delivered.effect, 'none', 'observing delivery dispatched')
  assert.deepEqual(delivered.receipt, { ...original, phase: 'delivered' }, 'endpoint must prove only arrival')
  assert.deepEqual(transition(issued, endpoint, revoked), delivered, 'lost queue echo blocked delivery')
  assert.equal(status(delivered.receipt, intended, false), 'denied')
  assert.deepEqual(transition(delivered.receipt, queue, authority), delivered, 'queue erased delivery')
  assert.deepEqual(transition(delivered.receipt, { kind: 'accepted', key: intended, turn: 't1' }, authority), delivered)
  const due = transition(delivered.receipt, { kind: 'deadline' }, revoked)
  assert.equal(due.effect, 'missed', 'delivery excused a missed read')
  assert.deepEqual(transition(due.receipt, { ...read, at: 11 }, revoked), {
    receipt: { ...original, phase: 'consumed', missed: true, turn: 't1', consumedAt: 11 }, effect: 'none',
  })
}

test('BO-50 · delivery confirms arrival without sending, reading or accepting a task', () => {
  endpointOracle(step)
  const queuedOnly: typeof step = (r, a, g) => step(r, a.kind === 'delivered' ? { ...a, kind: 'queued' } : a, g)
  const credit: typeof step = (r, a, g) => step(r, a.kind === 'delivered' ? read : a, g)
  const resend: typeof step = (r, a, g) => a.kind === 'delivered' ? { ...step(r, a, g), effect: 'dispatch' } : step(r, a, g)
  assert.throws(() => endpointOracle(queuedOnly), /endpoint must prove only arrival/)
  assert.throws(() => endpointOracle(credit), /endpoint must prove only arrival/)
  assert.throws(() => endpointOracle(resend), /observing delivery dispatched/)
})

function receiptOracle(transition: typeof step) {
  const issued = transition(original, send, authority).receipt
  const siblingRead = transition(issued, { ...read, key: sibling }, authority)
  assert.equal(siblingRead.receipt.phase, 'unknown', 'sibling turn was counted')
  assert.equal(transition(issued, read, authority).receipt.phase, 'consumed')
  const revoked = { ...authority, allowed: false }
  assert.equal(transition(original, send, revoked).effect, 'none')
  const due = transition(issued, { kind: 'deadline' }, revoked)
  assert.equal(due.effect, 'missed', 'permission loss erased the deadline')
  const observed = transition(due.receipt, { ...read, at: 11 }, revoked)
  assert.equal(observed.receipt.phase, 'consumed', 'permission loss erased a real turn')
  assert.equal(observed.receipt.missed, true)
  assert.equal(observed.effect, 'none')
  assert.equal(status(observed.receipt, intended, false), 'denied')
  const onTime = transition(issued, read, revoked)
  assert.equal(onTime.receipt.phase, 'consumed')
  assert.equal(transition(onTime.receipt, { kind: 'deadline' }, revoked).effect, 'none')
  const raised: Authority = { ...authority, revision: 2, preview: { ...message, mode: 'steer' } }
  const stale = transition(original, send, raised)
  assert.equal(stale.effect, 'none')
  const retry = transition(stale.receipt, { ...send, expectedRevision: 2 }, raised)
  assert.equal(retry.effect, 'dispatch', 'stale preview froze an eligible retry')
  assert.equal(transition(retry.receipt, { ...send, expectedRevision: 2 }, raised).effect, 'none')
}

test('BO-50 · one receipt oracle rejects account-only, stale-hold and evidence-loss variants', () => {
  receiptOracle(step)
  const accountOnly: typeof step = (r, a, g) => step(r,
    a.kind === 'consumed' && a.key.account === r.key.account ? { ...a, key: r.key } : a, g)
  const staleHold: typeof step = (r, a, g) => a.kind === 'dispatch' && a.expectedRevision !== g.revision
    ? { receipt: { ...r, phase: 'held' }, effect: 'none' } : step(r, a, g)
  const dropDeadline: typeof step = (r, a, g) => !g.allowed && a.kind === 'deadline'
    ? { receipt: r, effect: 'none' } : step(r, a, g)
  const dropTurn: typeof step = (r, a, g) => !g.allowed && a.kind === 'consumed'
    ? { receipt: r, effect: 'none' } : step(r, a, g)
  assert.throws(() => receiptOracle(accountOnly), /sibling turn was counted/)
  assert.throws(() => receiptOracle(staleHold), /stale preview froze an eligible retry/)
  assert.throws(() => receiptOracle(dropDeadline), /permission loss erased the deadline/)
  assert.throws(() => receiptOracle(dropTurn), /permission loss erased a real turn/)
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

test('BO-50 · cancelled before dispatch and claimed before dispatch have different restorations', () => {
  const item: Settings = { mode: 'async', locked: false, revision: 1, held: 3, announced: 0 }
  const opened = change({ C: item, D: item }, 'C', 'sync', 'owner', 1)
  for (const claimed of [false, true]) {
    const current = claimed ? claimNotice(opened.channels, 'C', 2) : opened.channels
    const quiet = change(current, 'C', 'mute', 'owner', 2)
    assert.equal(claimNotice(quiet.channels, 'C', 2), quiet.channels)
    const extra = { ...quiet.channels, C: { ...quiet.channels.C, held: 5, readThrough: 1 } }
    const next = change(extra, 'C', 'sync', 'owner', 3)
    assert.equal(next.notice, claimed ? 2 : 4)
    assert.equal(claimNotice(next.channels, 'C', 2), next.channels)
    assert.equal(next.channels.D, item)
  }
})

test('BO-50 · restoring a second time without new activity cannot replay a notice', () => {
  const held: Settings = { mode: 'async', locked: false, revision: 1, held: 3, announced: 0 }
  const first = change({ C: held, D: held }, 'C', 'sync', 'owner', 1)
  const lowered = change(claimNotice(first.channels, 'C', 2), 'C', 'async', 'owner', 2)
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
  for (const before of [nudged.receipt, acknowledged]) {
    assert.deepEqual(step(before, endpoint, p), { receipt: before, effect: 'none' })
  }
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

// Independent fixture table. Columns are human broadcast, agent broadcast,
// addressed human and addressed agent. Capability masks cover all 32 hosts.
// components/message-delivery/policy.ts:36–64 and integration/KHALA.md:106–126.
function policyOracle(policy: typeof decide) {
  const idle = {
    mute: ['quiet', 'quiet', 'quiet', 'quiet'], async: ['quiet', 'quiet', 'ping', 'ping'],
    sync: ['wake', 'quiet', 'wake', 'wake'], steer: ['wake', 'wake', 'wake', 'wake'],
  } as const
  const active = {
    mute: ['quiet', 'quiet', 'quiet', 'quiet'], async: ['quiet', 'quiet', 'quiet', 'quiet'],
    sync: ['queue', 'queue', 'queue', 'queue'], steer: ['steer', 'steer', 'steer', 'steer'],
  } as const
  const primitives = { quiet: 0, ping: 1, wake: 2, queue: 4, steer: 8, 'next-turn': 6 } as const
  let checked = 0
  for (let mask = 0; mask < 32; mask++) {
    const adapter = {
      ping: !!(mask & 1), wake: !!(mask & 2), queue: !!(mask & 4), steer: !!(mask & 8), proven: !!(mask & 16),
    }
    for (const target of ['active', 'idle', 'pull'] as const) for (const mode of modes)
      for (const sender of ['human', 'agent', 'unknown'] as const) for (const addressed of [false, true])
        for (const event of [undefined, 'off', 'queued', 'immediate'] as const) {
          const p: Preview = { target, mode, sender, addressed, adapter, ...(event ? { event } : {}) }
          const column = Number(sender === 'agent') + 2 * Number(addressed)
          const effective = mode === 'steer' && !(mask & 8) ? 'sync' : mode
          const chat = sender === 'unknown' ? 'quiet' : (target === 'active' ? active : idle)[effective][column]
          const notices = { off: 'quiet', queued: 'queue', immediate: target === 'idle' ? 'wake' : 'next-turn' } as const
          const action = event ? notices[event] : chat
          const required = primitives[action]
          const disabled = event === 'off' || (mode === 'mute' && event === undefined)
          const expected = disabled ? 'quiet' : target === 'pull' || mask < 16 || (required & mask) !== required ? 'unsupported' : action
          assert.equal(policy(p), expected, [target, event ?? 'chat', mode, 'requires', expected, 'mask', mask].join(' '))
          checked++
        }
  }
  assert.equal(checked, 9216)
}

test('BO-50 · all chat and event host combinations. The same table rejects six active or missing-adapter variants', () => {
  policyOracle(decide)
  const activeChat = (p: Preview) => p.target === 'active' && !p.event && p.adapter.proven
  const forced: typeof decide = p => activeChat(p) && p.mode === 'sync' ? 'steer' : decide(p)
  const fallthrough: typeof decide = p => activeChat(p) ? decide({ ...p, target: 'idle' }) : decide(p)
  const pingBusy: typeof decide = p => activeChat(p) && p.mode === 'async' && p.addressed && p.adapter.ping ? 'ping' : decide(p)
  const allowMissing = (cap: 'wake' | 'queue'): typeof decide => p => decide({ ...p, adapter: { ...p.adapter, [cap]: true } })
  const forceImmediate: typeof decide = p => p.target === 'active' && p.event === 'immediate' && p.adapter.proven ? 'next-turn' : decide(p)
  assert.throws(() => policyOracle(forced), /active chat sync requires unsupported/)
  assert.throws(() => policyOracle(fallthrough), /active chat async requires quiet/)
  assert.throws(() => policyOracle(pingBusy), /active chat async requires quiet/)
  assert.throws(() => policyOracle(allowMissing('wake')), /idle immediate mute requires unsupported/)
  assert.throws(() => policyOracle(allowMissing('queue')), /active queued mute requires unsupported/)
  assert.throws(() => policyOracle(forceImmediate), /active immediate mute requires unsupported/)
})

function directionOracle(apply: Apply) {
  const first = apply(empty, intended, send, authority, 'authoritative')
  assert.equal(first.effect, 'dispatch')
  const lost = apply(first.journal, intended, { kind: 'timeout' }, authority, 'reconcile').journal
  const stale = { ...authority, target: sibling }
  const acceptance = { kind: 'accepted', key: intended, turn: 't1' } as const
  const premature = apply(lost, intended, acceptance, stale, 'reconcile').journal
  assert.equal(recover(premature.receipts, intended, true), 'unknown')
  const arrived = apply(structuredClone(premature), intended, endpoint, stale, 'reconcile')
  assert.equal(arrived.effect, 'none', 'endpoint reconciliation sent another message')
  assert.equal(recover(arrived.journal.receipts, intended, true), 'delivered')
  assert.equal(recover(arrived.journal.receipts, intended, false), 'denied')
  const seen = apply(arrived.journal, intended, read, stale, 'reconcile').journal
  assert.equal(recover(seen.receipts, intended, true), 'consumed')
  const done = apply(seen, intended, acceptance, stale, 'reconcile').journal
  assert.equal(recover(done.receipts, intended, true), 'accepted')

  // Even a fully authorized *current* Y cannot replay X's direction.
  let tried = 0
  for (const journal of [lost, arrived.journal, seen, done]) for (const account of ['A', 'B'] as const)
    for (const session of ['original', 'replacement'] as const) for (const attempt of ['X', 'Y'] as const)
      for (const route of ['native', 'bridge'] as const) for (const digest of ['original', 'changed'] as const) {
        const key = { ...intended, account, session, attempt, route, digest }
        const retried = apply(journal, key, { ...send, key, caller: 2 }, { ...authority, origin: key, target: key }, 'authoritative')
        assert.equal(retried.effect, 'none', 'replacement minted a second direction')
        assert.deepEqual(retried.journal, journal, 'retry rewrote the original direction')
        tried++
      }
  assert.equal(tried, 128)
  for (const lookup of ['uncertain', 'reconcile'] as const)
    assert.equal(apply(empty, intended, send, authority, lookup).effect, 'none', 'absence was inferred')
  const gap = { ...lost, receipts: new Map<string, Receipt>() }
  assert.equal(apply(gap, intended, send, authority, 'authoritative').effect, 'none', 'missing receipt was retried')
  const next = { ...sibling, message: 'm8' } as const
  const fresh = apply(done, next, { ...send, key: next }, { ...stale, origin: next, target: next }, 'authoritative')
  assert.equal(fresh.effect, 'dispatch', 'new message was stranded')
  assert.equal(fresh.journal.directions.size, 2)
  assert.equal(recover(fresh.journal.receipts, intended, true), 'accepted')
  assert.equal(recover(fresh.journal.receipts, next, true), 'unknown')
}

test('BO-50 · one direction survives a lost reply and 128 recipient substitutions. Genuine new work still starts.', () => {
  directionOracle(record)
  const retryMissing: Apply = (j, k, a, g, l) =>
    record(j.receipts.size ? j : empty, k, a, g, l)
  const assumeFresh: Apply = (j, k, a, g) => record(j, k, a, g, 'authoritative')
  assert.throws(() => directionOracle(durable(recipientKey)), /replacement minted a second direction/)
  assert.throws(() => directionOracle(retryMissing), /missing receipt was retried/)
  assert.throws(() => directionOracle(assumeFresh), /absence was inferred/)
})

function admissionOracle(apply: Apply) {
  const newer = { ...authority, revision: 2 }
  const ready = apply(empty, intended, send, newer, 'authoritative')
  assert.equal(ready.effect, 'none')
  const retry = { ...send, expectedRevision: 2 }
  const readOnly = apply(ready.journal, intended, retry, newer, 'reconcile')
  assert.equal(readOnly.effect, 'none', 'reconciliation dispatched the first body')
  assert.equal(apply(readOnly.journal, intended, retry, newer, 'authoritative').effect, 'dispatch')

  // integration/reviews/40-52.md:370. The origin's m7 names X. That fact
  // outlives the settings preview, even if Y has already taken X's place.
  const after = { ...newer, target: sibling, preview: { ...message, mode: 'mute' } } as const
  const restored = { ...authority, target: sibling }
  const redirect = { ...send, key: sibling }
  const fromOld = apply(empty, intended, retry, after, 'authoritative')
  assert.equal(fromOld.effect, 'none')
  assert.equal(recover(fromOld.journal.receipts, intended, true), 'held', 'original attempt was forgotten')
  assert.equal(apply(fromOld.journal, sibling, redirect, restored, 'authoritative').effect, 'none')
  assert.equal(apply(empty, sibling, redirect, restored, 'authoritative').effect, 'none', 'stale dispatch replaced the original attempt')
}

test('BO-50 · first dispatch needs fresh authority. A replacement cannot claim an earlier queued direction.', () => {
  admissionOracle(record)
  const trustRead: Apply = (j, k, a, g, l) => record(j, k, a, g, l === 'reconcile' ? 'authoritative' : l)
  const latestOnly: Apply = (j, k, a, g, l) => record(j, k, a, { ...g, origin: g.target }, l)
  assert.throws(() => admissionOracle(trustRead), /reconciliation dispatched the first body/)
  assert.throws(() => admissionOracle(latestOnly), /original attempt was forgotten/)
})

test('BO-50 · a first decision cannot invent or repair a direction with incomplete authority', () => {
  const orphan: Journal = { ...empty, receipts: new Map([[recipientKey(intended), original]]) }
  for (const [journal, action, current] of [
    [empty, { ...send, key: sibling }, authority],
    [empty, read, authority],
    [empty, endpoint, authority],
    [empty, send, { ...authority, allowed: false }],
    [empty, send, { ...authority, origin: sibling }],
    [orphan, send, authority],
  ] as const) {
    const result = record(journal, intended, action, current, 'authoritative')
    assert.equal(result.effect, 'none')
    assert.equal(result.journal, journal)
  }
})

test('BO-50 · an unavailable adapter can recover only on a fresh decision for the original target', () => {
  const missing = { ...authority, preview: { ...message, adapter: { ...supported, wake: false } } }
  const pending = record(empty, intended, send, missing, 'authoritative')
  assert.equal(pending.effect, 'none')
  assert.equal(recover(pending.journal.receipts, intended, true), 'ready')
  const refresh = { ...authority, revision: 2 }
  const retry = { ...send, expectedRevision: 2 }
  assert.equal(record(pending.journal, intended, send, refresh, 'authoritative').effect, 'none')
  assert.equal(record(pending.journal, intended, retry, refresh, 'reconcile').effect, 'none')
  const issued = record(pending.journal, intended, retry, refresh, 'authoritative')
  assert.equal(issued.effect, 'dispatch')
  assert.equal(record(issued.journal, intended, retry, refresh, 'authoritative').effect, 'none')
  const held = record(pending.journal, intended, retry, { ...refresh, hold: true }, 'authoritative')
  assert.equal(record(held.journal, intended, retry, refresh, 'authoritative').effect, 'none')
})

test('BO-50 · an unchanged setting is inert, restoring from mute announces the new count once', () => {
  const muted: Settings = { mode: 'mute', selfMinimum: 'mute', locked: false, revision: 1, held: 4, announced: 1 }
  const channels = { C: muted, D: muted }
  assert.equal(change(channels, 'C', 'mute', 'self', 1).channels, channels)
  const restore = change(channels, 'C', 'sync', 'owner', 1)
  assert.equal(restore.notice, 3)
  assert.equal(restore.channels.C.announced, 4)
  assert.equal(change(restore.channels, 'C', 'sync', 'owner', 2).notice, null)
})

// The eight final facts distinguish outcomes by meaning, not by their order in the journal.
function finalFacts(key: Key): FinalFact[] {
  const facts: FinalFact[] = [{ kind: 'failed', key, at: 9 }, { kind: 'superseded', key, at: 10 }]
  for (const turn of ['t1', 't2'] as const) for (const at of [9, 10, 11] as const) {
    facts.push({ kind: 'consumed', key, turn, at })
  }
  return facts
}

test('BO-50 · 2,048 ordered pairs through restart, queue and delivery echoes, acceptance and deadline', () => {
  const receipts = [[], ['queued'], ['delivered'], ['queued', 'delivered']] as const
  let cases = 0, conflicts = 0
  for (const route of ['native', 'bridge'] as const) {
    const key = { ...intended, route }
    const allowed = { ...authority, origin: key, target: key }
    const replaced = { ...allowed, allowed: false, target: sibling }
    const facts = finalFacts(key)
    for (const [i, first] of facts.entries()) for (const [j, second] of facts.entries()) {
      for (const trace of receipts) for (const overdue of [false, true]) for (const accepted of [false, true]) {
        const issued = record(empty, key, { ...send, key }, allowed, 'authoritative')
        assert.equal(issued.effect, 'dispatch')
        let journal = issued.journal, misses = 0
        function observe(event: Action) {
          const seen = record(journal, key, event, replaced, 'reconcile')
          assert.ok(seen.effect === 'none' || seen.effect === 'missed')
          if (seen.effect === 'missed') misses++
          journal = seen.journal
          return journal.receipts.get(recipientKey(key))!
        }
        for (const kind of trace) assert.equal(observe({ kind, key }).phase, kind)
        if (overdue) observe({ kind: 'deadline' })
        assert.equal(observe(first).phase, first.kind)
        const turn = first.kind === 'consumed' ? first.turn : undefined
        if (accepted) observe({ kind: 'accepted', key, turn: turn ?? 't1' })
        journal = structuredClone(journal)
        const final = observe(second)
        const expected = i !== j ? 'conflict' : turn && accepted ? 'accepted' : first.kind
        assert.equal(final.phase, expected)
        assert.equal(final.turn, i === j ? turn : undefined)
        assert.equal(status(final, key, false), 'denied')
        assert.equal(recover(journal.receipts, key, true), expected)
        assert.deepEqual(observe({ kind: 'queued', key }), final)
        assert.deepEqual(observe({ kind: 'delivered', key }), final)
        assert.deepEqual(observe({ kind: 'timeout' }), final)
        assert.deepEqual(observe(first), final)
        assert.equal(record(journal, key, { ...send, key, caller: 2 }, allowed, 'authoritative').effect, 'none')
        const due = observe({ kind: 'deadline' })
        assert.deepEqual(observe({ kind: 'deadline' }), due)
        const late = overdue || i !== j || !turn || first.at > readBy
        assert.equal(misses, Number(late))
        assert.equal(due.missed, late)
        cases++
        if (final.phase === 'conflict') conflicts++
      }
    }
  }
  assert.deepEqual([cases, conflicts], [2048, 1792])
})

function terminalOracle(transition: typeof step) {
  const issued = transition(original, send, authority).receipt
  const ping = transition(original, send, { ...authority, preview: { ...message, mode: 'async' } }).receipt
  const held = transition(original, send, { ...authority, hold: true }).receipt
  const accepted = transition(transition(issued, read, authority).receipt,
    { kind: 'accepted', key: intended, turn: 't1' }, authority).receipt
  assert.equal(accepted.phase, 'accepted')
  for (const kind of ['failed', 'superseded'] as const) {
    const fact = { kind, key: intended, at: 9 } as const
    for (const before of [original, ping, held]) assert.deepEqual(transition(before, fact, authority).receipt, before)
    for (const key of [sibling, { ...intended, route: 'bridge' }, { ...intended, digest: 'changed' }] as const) {
      assert.equal(transition(issued, { ...fact, key }, authority).receipt.phase, 'unknown', 'unrelated terminal counted')
    }
    const final = transition(issued, fact, authority).receipt
    assert.equal(final.phase, kind, 'known failure was lost')
    assert.equal(transition(final, send, authority).effect, 'none', 'terminal replay dispatched')
    const disputed = transition(accepted, fact, authority).receipt
    assert.equal(disputed.phase, 'conflict', 'first outcome won')
    assert.equal(disputed.turn, undefined, 'conflict exposed a turn')
    assert.equal(transition(disputed, read, authority).receipt.phase, 'conflict')
  }
}

test('BO-50 · reject lost terminal facts, first-wins, cross-attempt and automatic retry variants', () => {
  terminalOracle(step)
  const lose: typeof step = (r, a, g) => a.kind === 'failed' ? { receipt: r, effect: 'none' } : step(r, a, g)
  const first: typeof step = (r, a, g) => r.phase === 'accepted' ? { receipt: r, effect: 'none' } : step(r, a, g)
  const cross: typeof step = (r, a, g) => step(r, a.kind === 'superseded' ? { ...a, key: r.key } : a, g)
  const retry: typeof step = (r, a, g) => step(r.phase === 'failed' && a.kind === 'dispatch' ? original : r, a, g)
  assert.throws(() => terminalOracle(lose), /known failure was lost/)
  assert.throws(() => terminalOracle(first), /first outcome won/)
  assert.throws(() => terminalOracle(cross), /unrelated terminal counted/)
  assert.throws(() => terminalOracle(retry), /terminal replay dispatched/)
})

test('BO-50 · endpoint history survives missing issuance, a read lock and a change of login', () => {
  const pending = record(empty, intended, send, { ...authority, revision: 2 }, 'authoritative').journal
  for (const start of [empty, pending]) for (const priorEvidence of [
    intended, sibling, { ...intended, account: 'B' }, { ...intended, route: 'bridge' },
    { ...intended, digest: 'changed' }, { ...intended, message: 'm8' },
    { ...intended, source: 'direct' }, { ...intended, recipient: 'peer' }, { ...intended, channel: 'D' },
  ] as const) for (const allowed of [true, false]) {
    const seen = record(start, intended, { kind: 'timeout' }, { ...authority, priorEvidence, allowed }, 'reconcile')
    assert.equal(seen.effect, 'none')
    const retry = record(seen.journal, intended, send, authority, 'authoritative')
    const sameMessage = priorEvidence.source === 'room' && priorEvidence.recipient === 'agent' &&
      priorEvidence.channel === 'C' && priorEvidence.message === 'm7'
    assert.equal(retry.effect, sameMessage ? 'none' : 'dispatch')
    assert.equal(recover(retry.journal.receipts, intended, true), sameMessage ? 'conflict' : 'unknown')
    assert.equal(recover(retry.journal.receipts, intended, false), 'denied')
  }
})

test('BO-50 · conflicting tasks never disprove the consuming turn or silently pick the latest task', () => {
  const issued = step(original, send, authority).receipt
  const consumed = step(issued, read, authority).receipt
  for (const task of ['A', 'B'] as const) {
    const first = { kind: 'accepted', turn: 't1', key: intended, task } as const
    const accepted = step(consumed, first, authority).receipt
    const disputed = step(accepted, { ...first, task: task === 'A' ? 'B' : 'A' }, authority).receipt
    assert.equal(accepted.task, task)
    assert.deepEqual(disputed, { ...consumed, task: 'disputed' })
    assert.deepEqual(step(disputed, first, authority).receipt, disputed)
    assert.equal(step(disputed, send, authority).effect, 'none')
  }
})
