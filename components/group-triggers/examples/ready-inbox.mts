// Save every ready pull request before the sweep is acknowledged, then give each one its own review pass. So a withdrawn
// pull request stops no later one. Real: Triggers and the SQLite file of feedback-inbox.mts, with one ledger for reviews and repairs.
// The host supplies the facts and the booking. Workflow counts another base or reviewer as another review, also at the same head, so the
// destination must not let two of them run together. A receipt proves a booking only, so check `mayDispatchReview` again before a reviewer starts.
import { observe, type Observation } from '../../repository-mirror/observe.ts'
import { reviewPass, type ReviewHost, type ReviewSignal, type ReviewSnapshot } from '../review.ts'
import type { Inbox, openInbox } from './feedback-inbox.mts'

/**
 * `ready` keeps each pull request event of the sweep under its event ID, in the order of the sweep. It is a hint and never a right to start.
 * A file that only had findings needs an empty `ready` once.
 */
export type ReadyInbox = Inbox & { ready: Map<string, Observation> }
type Store<S extends ReadyInbox> = ReturnType<typeof openInbox<S>>

/** Limit the time of `admit` and `lookup`, because a pass waits for them. */
export type ReadyHost<S extends ReadyInbox> = Pick<ReviewHost, 'lookup'> & {
  /** As in `ReviewHost`, but give `recheck` the state that is read under the lock that books. */
  admit(order: Parameters<ReviewHost['admit']>[0], recheck: (state: S) => boolean): ReturnType<ReviewHost['admit']>
  /** Fresh facts of the ticket that owns this pull request, for the current round. Set `complete` to false if any page is missing. */
  facts(state: S, pull: Observation): ReviewSnapshot
}

/**
 * For `deliver` of the sweep, with pull requests only. True means saved, not reviewed. Contradicting content for the
 * same event is refused. The sweep then shows it as undelivered, and every later event waits behind it for a person.
 */
export function receiveReady<S extends ReadyInbox>(inbox: Store<S>, id: string, input: Observation) {
  if (input.kind !== 'pullRequest') return false
  return inbox.change(({ ready }) => {
    const known = ready.get(id)
    if (!known) ready.set(id, input)
    const seen = known && observe(input, () => known)
    return !seen || (typeof seen !== 'string' && seen.action === 'duplicate')
  })
}

type Receipt = { key: string, attempt: string }
/** With a receipt comes its signal. `mayDispatchReview` needs both. `pending` is a booking in doubt, and a person must settle it if it stays. */
type Line = { id: string, pull: string, status: string, signal?: ReviewSignal, receipt?: Receipt }

/** Give each saved event one pass. The host must run this after every sweep and after a restart. Old events are never removed here. */
export async function reconcileReady<S extends ReadyInbox>(inbox: Store<S>, host: ReadyHost<S>) {
  const lines: Line[] = []
  for (const [id, { objectId: pull }] of inbox.read().ready) {
    // A fault with one pull request is reported, and the next one still gets its pass.
    try { lines.push({ id, pull, ...await attempt(id, inbox, host) }) } catch (error) { lines.push({ id, pull, status: String(error) }) }
  }
  return lines
}

async function attempt<S extends ReadyInbox>(id: string, inbox: Store<S>, host: ReadyHost<S>) {
  const facts = (state: S) => host.facts(state, state.ready.get(id)!)
  // First settle an older booking at this head, also if the head is old or the pull request was withdrawn. A later round needs that receipt.
  if (!await settled(id, inbox, host)) return { status: 'pending' }
  const state = inbox.read(), signal = offer(state, id, facts(state))
  if (typeof signal === 'string') return { status: signal }
  const result = await reviewPass(signal, {
    transact: (_, apply) => inbox.change(state => apply(state.ledger, facts(state))),
    admit: (order, recheck) => host.admit(order, state => {
      // An error here would leave the booking in doubt for good. This call has booked nothing, so the next pass can try again.
      // Another process can have asked for another review at this head since the check above.
      try { return newest(state, id) && inDoubt(state, id).every(key => key === order.key) && recheck(facts(state)) } catch { return false }
    }),
    lookup: key => host.lookup(key),
  })
  return 'receipt' in result ? { ...result, signal } : result
}

const origin = 'ready inbox'
/** Bookings without an answer for the pull request and head of this event, also when an earlier event asked for them. */
function inDoubt({ ledger, ready }: ReadyInbox, id: string) {
  const { repoId, objectId, head } = ready.get(id)!
  return [...ledger.observations.values()].filter(({ signal: s, key }) => s.origin === origin && s.repoId === repoId &&
    s.pull.id === objectId && s.pull.head === head && ledger.receipts.get(key)?.receipt === null).map(({ key }) => key)
}

async function settled<S extends ReadyInbox>(id: string, { read, change }: Store<S>, host: ReadyHost<S>) {
  for (const key of inDoubt(read(), id)) {
    const found = await host.lookup(key).catch(() => null)
    if (found?.key !== key || !found.attempt?.trim()) return false
    change(({ ledger }) => { ledger.receipts.get(key)!.receipt ??= { key, attempt: found.attempt } })
  }
  return true
}

function newest({ ready }: ReadyInbox, id: string) {
  const { repoId, scope, objectId } = ready.get(id)!
  return [...ready].findLast(([, other]) => other.repoId === repoId && other.scope === scope && other.objectId === objectId)![0] === id
}

// The facts decide about the review. The event only has to be the last one about the same pull request and head.
function offer(state: ReadyInbox, id: string, { complete, review }: ReviewSnapshot): ReviewSignal | string {
  const { repoId, objectId, head, draft, open, deleted } = state.ready.get(id)!, target = review?.current?.target
  if (!newest(state, id)) return 'superseded'
  if (draft || deleted || open === false) return 'not ready'
  // An event without a head waits for a later one, because the head of the facts can be another.
  if (complete !== true || !target || !head || target.repoId !== repoId || target.pull.id !== objectId) return 'incomplete'
  if (target.pull.head !== head) return 'another head'
  const { scope, ref, generation, pull, round, definition, step } = target
  // Triggers ties a signal to its first facts, also after a refusal. So other facts need another signal, and a repeat keeps its own.
  return { kind: 'review', repoId, scope, ref, generation, pull, round, origin, signalId: JSON.stringify([id, ref, generation, round, pull.base, definition, step]) }
}
