import { isDeepStrictEqual } from 'node:util'
import { previewMode, type Preview } from './policy.ts'

/** One immutable, addressed version at its origin. The message body stays there. */
export type Direction = Readonly<{
  source: string, channel: string, messageId: string, digest: string, recipient: string
  account: string, session: string, targetAttempt: string, route: string
  addressed: boolean, fromAgent: boolean
}>

/**
 * Authenticated endpoint or turn evidence. atMs is the event time, not the time of the lookup.
 * pulled reports a message that the turn fetched from its origin itself. received is the digest that the witness computed over
 * the text in the input of that exact turn. A tool call, a page that was disclosed, a preview or a cursor is no such witness.
 */
export type Observation = { key: Direction } & (
  | { kind: 'queued' }
  | { kind: 'delivered', atMs: number }
  | { kind: 'failed' | 'superseded', atMs: number }
  | { kind: 'consumed', turn: string, atMs: number }
  | { kind: 'pulled', turn: string, atMs: number, received: string }
  | { kind: 'accepted', turn: string, task: string }
)

type Submission = Direction & { settingsRevision: number, operation: 'dispatch' | 'reconcile' }
type Policy = ReturnType<typeof previewMode>
type Action = Exclude<Policy['action'], 'none'>
type Status = Omit<Policy, 'action'> & {
  receipt: 'held' | 'queued' | 'delivered' | 'consumed' | 'unknown' | 'failed' | 'superseded'
  turn?: string
  acceptedTask?: string
  taskConflict?: true
  attention?: Preview['attention']
  missed: boolean
}
type Result = Status | 'locked' | 'stale' | 'unavailable' | 'conflict'
type Record = {
  key: Direction, readByMs: number
  status: Status | { receipt: 'conflict', missed: boolean, turn?: never, acceptedTask?: never }
  issued?: { action: Action, atMs: number }
  /** When the hold was decided. Older records lack it, so no read can settle them. */
  heldAtMs?: number
  deliveredAtMs?: number
  consumedAtMs?: number
}

/**
 * The authority supplies the original intent, assignment, access to that exact direction and trusted time.
 * Only a complete lookup can establish first issuance. Read deadlines and access expiries are independent.
 */
export interface DeliveryState {
  lookup: 'first' | 'existing' | 'unknown'
  saved?: Record
  origin: Direction
  current: Direction | null
  nowMs: number
  readByMs: number
  readUntilMs?: number
  sendUntilMs?: number
  hold: boolean
  settings: Preview['settings']
  /** Resolve the recipient's event watch or run under the lock. Only a verified chat uses null. */
  event: { attention: NonNullable<Preview['attention']>, revision: number } | null
  target: Preview['target'] | 'stopped'
  adapter: Preview['adapter']
  observations: readonly Observation[]
}

type Step = { result: Result, save?: Record, dispatch?: Action }

/** Durable journal for one authenticated origin. Keep access and settings current through dispatch. */
export interface DeliveryStore {
  /**
   * Decide once synchronously under the direction lock. Return the exact result after commit.
   * Persist save before submitting dispatch once on the pinned route under the same
   * guard. A ping carries no content. A lost reply must leave the issued record intact for reconciliation.
   * A caller can die after that save and before the send. `dispatch` is never returned again, so the message stays unknown.
   * A host may then, while the work is still allowed under the same guard, hand the saved direction, unchanged, only to an
   * endpoint that accepts each direction once, in one transaction that also checks that it can still arrive. Otherwise it
   * stays unknown for its owner. Silence proves nothing.
   */
  transact(key: string, request: Direction, decide: (current: DeliveryState) => Step): Result
}

const time = (ms: number | undefined): ms is number =>
  typeof ms === 'number' && Number.isSafeInteger(ms) && ms >= 0
const text = (id: string) => typeof id === 'string' && id.trim().length > 0
const directionId = ({ source, channel, messageId, recipient }: Direction) =>
  JSON.stringify([source, channel, messageId, recipient])
const same = (a: Direction, b: Direction) => directionId(a) === directionId(b) && a.digest === b.digest &&
  a.account === b.account && a.session === b.session && a.targetAttempt === b.targetAttempt &&
  a.route === b.route && a.addressed === b.addressed && a.fromAgent === b.fromAgent

function valid(direction: Direction) {
  const { source, channel, messageId, digest, recipient, account, session, targetAttempt, route, addressed, fromAgent } = direction
  return [source, channel, messageId, digest, recipient, account, session, targetAttempt, route].every(text) &&
    typeof addressed === 'boolean' && typeof fromAgent === 'boolean'
}

/** The time since which only a read by the turn itself can deliver this message. A ping or a hold carries no body. */
const quietSince = ({ issued, heldAtMs }: Record) => !issued ? heldAtMs : issued.action === 'ping' ? issued.atMs : undefined

/** The first proven full read. A saved one stays. Two turns at its exact time prove neither. */
function firstRead(saved: Record, { nowMs, observations }: Pick<DeliveryState, 'nowMs' | 'observations'>) {
  const { key, consumedAtMs, status } = saved, since = quietSince(saved)
  if (since === undefined) return
  const reads: { turn: string, atMs: number }[] = []
  for (const fact of observations) {
    if (fact.kind === 'pulled' && same(key, fact.key) && fact.received === key.digest && text(fact.turn) &&
        time(fact.atMs) && fact.atMs >= since && fact.atMs <= nowMs) reads.push(fact)
  }
  const first = status.turn && time(consumedAtMs) ? { turn: status.turn, atMs: consumedAtMs } :
    reads.reduce<typeof reads[number] | undefined>((a, b) => a && a.atMs <= b.atMs ? a : b, undefined)
  return first && reads.some(({ turn, atMs }) => atMs === first.atMs && turn !== first.turn) ? 'conflict' : first
}

function observe(saved: Record, state: Pick<DeliveryState, 'nowMs' | 'observations'>): Record {
  const { issued, key, readByMs } = saved
  const status = { ...saved.status }
  const overdue = state.nowMs >= readByMs
  let { consumedAtMs, deliveredAtMs } = saved
  if (status.receipt === 'conflict') return { ...saved, status: { ...status, missed: status.missed || overdue } }
  if (issued && issued.action !== 'ping' && time(issued.atMs) && issued.atMs <= state.nowMs) {
    for (const fact of state.observations) {
      if (!same(key, fact.key)) continue
      if (fact.kind === 'queued' && status.receipt === 'unknown') status.receipt = 'queued'
      if (fact.kind === 'queued' || fact.kind === 'accepted') continue
      if (!time(fact.atMs) || fact.atMs < issued.atMs || fact.atMs > state.nowMs) continue
      if (fact.kind === 'delivered') {
        deliveredAtMs = Math.min(deliveredAtMs ?? fact.atMs, fact.atMs)
        if (status.receipt === 'unknown' || status.receipt === 'queued') status.receipt = 'delivered'
        continue
      }
      if (fact.kind !== 'consumed' && fact.kind !== 'failed' && fact.kind !== 'superseded') continue
      if (fact.kind === 'consumed' && !text(fact.turn)) continue

      // Queue and endpoint receipts can precede any final result. Two incompatible final results prove no turn.
      if (status.receipt !== 'unknown' && status.receipt !== 'queued' && status.receipt !== 'delivered') {
        if (status.receipt !== fact.kind || (fact.kind === 'consumed' &&
            (status.turn !== fact.turn || consumedAtMs !== fact.atMs))) {
          return { key, readByMs, issued, status: { receipt: 'conflict', missed: status.missed || overdue } }
        }
        continue
      }
      status.receipt = fact.kind
      if (fact.kind === 'consumed') {
        status.turn = fact.turn
        consumedAtMs = fact.atMs
        status.missed ||= fact.atMs > readByMs
      }
    }
  }
  const read = firstRead(saved, state)
  if (read === 'conflict') return { key, readByMs, issued, status: { receipt: 'conflict', missed: status.missed || overdue } }
  if (read) {
    status.receipt = 'consumed'
    status.turn = read.turn
    consumedAtMs = read.atMs
    status.missed ||= read.atMs > readByMs
  }
  // A receipt batch can arrive in any order. Resolve its consuming turn before task acceptance.
  if (status.turn && !status.taskConflict) {
    for (const fact of state.observations) {
      if (fact.kind === 'accepted' && status.turn === fact.turn && text(fact.task) && same(key, fact.key)) {
        if (status.acceptedTask && status.acceptedTask !== fact.task) {
          delete status.acceptedTask
          status.taskConflict = true
          break
        }
        status.acceptedTask = fact.task
      }
    }
  }
  status.missed ||= !status.turn && overdue
  return { ...saved, status, consumedAtMs, ...(deliveredAtMs !== undefined && { deliveredAtMs }) }
}

/** Evidence for one authenticated read. No send grant, settings, worker or storage callbacks are required. */
export type ReceiptSnapshot = Pick<DeliveryState, 'lookup' | 'saved' | 'origin' | 'nowMs' | 'readUntilMs' | 'observations'>

/**
 * A saved preview that was never issued, held or read. Only this one can still be sent.
 * A queued message whose issuance was erased looks the same, so the store must keep issued intact.
 */
function openPreview({ issued, heldAtMs, deliveredAtMs, consumedAtMs, status }: Record) {
  return status.receipt === 'unknown' && status.wake === false && typeof status.missed === 'boolean' &&
    [issued, heldAtMs, deliveredAtMs, consumedAtMs, status.turn, status.acceptedTask, status.taskConflict].every(trace => trace === undefined)
}

function complete(saved: Record, nowMs: number) {
  const { issued, readByMs, status, heldAtMs, deliveredAtMs, consumedAtMs } = saved
  if (!time(readByMs) || typeof status.missed !== 'boolean') return false
  if (status.receipt === 'conflict') return true
  if (issued && (!time(issued.atMs) || issued.atMs > nowMs)) return false
  if (status.receipt !== 'consumed' && (status.turn !== undefined || status.acceptedTask !== undefined)) return false
  if (heldAtMs !== undefined && (!time(heldAtMs) || heldAtMs > nowMs)) return false
  if (status.receipt === 'held') return !issued || issued.action === 'ping'
  const since = quietSince(saved)
  if (status.receipt === 'consumed' && since !== undefined)
    return !!status.turn && text(status.turn) && time(consumedAtMs) && consumedAtMs >= since && consumedAtMs <= nowMs
  if (!issued || !['wake', 'queue', 'steer', 'nextTurn'].includes(issued.action)) return false

  if (status.receipt === 'consumed')
    return !!status.turn && text(status.turn) && time(consumedAtMs) && consumedAtMs >= issued.atMs && consumedAtMs <= nowMs
  if (status.receipt === 'delivered')
    return time(deliveredAtMs) && deliveredAtMs >= issued.atMs && deliveredAtMs <= nowMs
  return ['unknown', 'queued', 'failed', 'superseded'].includes(status.receipt)
}

/**
 * Inspect authorized evidence without persisting a reconciliation or issuing any action.
 * @param key - The original direction resolved by the host for the viewer's message handle.
 * @param snapshot - A pinned journal read. Keep the grant current through disclosure.
 * @returns The highest evidenced stage and missed read deadline. Unknown requires an actual issuance.
 */
export function readReceipt(key: Direction, snapshot: ReceiptSnapshot):
  Pick<Status, 'receipt' | 'missed'> | 'locked' | 'conflict' | 'unavailable' {
  try {
    const { readUntilMs, nowMs, saved, origin, lookup, observations } = snapshot
    if (!time(nowMs) || !time(readUntilMs) || nowMs >= readUntilMs || !valid(key) || !same(origin, key)) return 'locked'
    if (lookup !== 'existing' || !saved || !Array.isArray(observations)) return 'unavailable'
    if (!same(saved.key, key)) return 'locked'
    if (!complete(saved, nowMs)) return 'unavailable'
    const { receipt, missed } = observe(saved, { nowMs, observations }).status
    return receipt === 'conflict' ? 'conflict' : { receipt, missed }
  } catch {
    return 'unavailable'
  }
}

function decide(key: Direction, revision: number, operation: Submission['operation'], state: DeliveryState): Step {
  const { lookup, saved, settings, current, target, nowMs, readUntilMs, sendUntilMs } = state
  if (!time(nowMs) || (lookup !== 'first' && lookup !== 'existing') ||
      (lookup === 'existing') !== !!saved) return { result: 'unavailable' }
  const read = time(readUntilMs) && nowMs < readUntilMs
  // Never fill a gap in a saved record from the present state.
  if (saved && (!saved.key || !time(saved.readByMs))) return { result: read ? 'unavailable' : 'locked' }
  if (!same(saved?.key ?? state.origin, key)) return { result: read ? 'conflict' : 'locked' }
  const readByMs = saved?.readByMs ?? state.readByMs
  if (!time(readByMs)) return { result: 'unavailable' }
  // An incomplete receipt can never justify another dispatch or supply a read.
  if (saved && !openPreview(saved) && !complete(saved, nowMs))
    return { result: read ? 'unavailable' : 'locked' }
  const prior = saved && observe(saved, state)
  // A hold, a proven read or a conflict is final for sending. Only an unissued preview is still open.
  const settled = !!prior && (!!prior.issued || prior.status.receipt !== 'unknown')
  // Missing issuance history cannot justify a second send, even after a change of session or access.
  // A read by the turn itself comes from the origin and says nothing about an earlier send.
  if (!settled && state.observations.some(fact => fact.kind !== 'pulled' && directionId(key) === directionId(fact.key))) {
    return { result: read ? 'conflict' : 'locked', save: { key, readByMs,
      status: { receipt: 'conflict', missed: prior?.status.missed || nowMs >= readByMs } } }
  }
  if (!read) return { result: 'locked', save: prior }
  if (prior?.status.receipt === 'conflict') return { result: 'conflict', save: prior }
  if (settled) return { result: prior.status, save: prior }
  if (operation === 'reconcile') {
    return { result: prior?.status ?? 'unavailable', save: prior }
  }
  if (!time(sendUntilMs) || nowMs >= sendUntilMs) return { result: 'locked', save: prior }
  if (!same(state.origin, key) || !time(settings.revision) || settings.channel !== key.channel ||
      settings.listener !== key.recipient || typeof state.hold !== 'boolean') return { result: 'unavailable', save: prior }

  const { event } = state
  if (event !== null && (!event || !time(event.revision) || !['off', 'queued', 'immediate'].includes(event.attention)))
    return { result: 'unavailable', save: prior }
  const currentRevision = event?.revision ?? settings.revision
  const { action, ...preview } = previewMode({
    settings: { ...settings, revision: currentRevision }, attention: event?.attention,
    channel: key.channel, listener: key.recipient, actor: 'self', requested: settings.mode,
    addressed: key.addressed, fromAgent: key.fromAgent, target: target === 'stopped' ? 'pull' : target,
    adapter: state.adapter,
  })
  const status: Status = {
    ...preview, ...(event && { attention: event.attention }), receipt: 'unknown', wake: false, missed: prior?.status.missed ?? nowMs >= readByMs,
  }
  const save: Record = { key, readByMs, status }
  const replaced = !current || !same(key, current)
  if (replaced || state.hold || preview.reason === 'quiet' ||
      preview.reason === 'explicit read' || preview.reason === 'agent broadcast') {
    status.receipt = 'held'
    save.heldAtMs = nowMs
    if (replaced) status.reason = 'assignment changed'
    else if (state.hold) status.reason = 'held by owner'
    return { result: status, save }
  }
  if (revision !== currentRevision) return { result: 'stale', save }
  if (target === 'stopped') status.reason = 'listener stopped'
  if (action === 'none') return { result: 'unavailable', save }

  status.wake = preview.wake
  if (action === 'ping') status.receipt = 'held'
  save.issued = { action, atMs: nowMs }
  return { result: status, save, dispatch: action }
}

/**
 * Submit once or reconcile without sending. A new dispatch stays unknown until an authenticated
 * observation arrives. A held or pinged message can still be consumed by a proven full read.
 * Failed or superseded attempts stay final. Contradictory evidence returns
 * conflict without attributing a turn. A replay reports the original wake without issuing another.
 */
export function deliver(input: Submission, store: DeliveryStore): Result {
  const { source, channel, messageId, digest, recipient, account, session, targetAttempt, route,
    addressed, fromAgent, settingsRevision, operation } = input
  const key = Object.freeze({ source, channel, messageId, digest, recipient, account, session, targetAttempt,
    route, addressed, fromAgent })
  if (!valid(key) || !time(settingsRevision) || (operation !== 'dispatch' && operation !== 'reconcile')) return 'conflict'
  const direction = directionId(key)
  let open = true, expected: Result | undefined
  try {
    const result = store.transact(direction, key, state => {
      if (!open) return { result: 'unavailable' }
      open = false
      const answer = decide(key, settingsRevision, operation, state)
      expected = structuredClone(answer.result)
      return answer
    })
    if (result instanceof Promise) void result.catch(() => {})
    return expected && isDeepStrictEqual(result, expected) ? expected : 'unavailable'
  } catch {
    return 'unavailable'
  } finally {
    open = false
  }
}
