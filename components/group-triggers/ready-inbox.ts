// Save every ready pull request before the sweep is acknowledged, then give each one its own review pass. So a withdrawn
// pull request stops no later one. The host supplies the store, the comparison of its Repository Mirror, the facts and the booking.
// Workflow counts another base or reviewer as another review, also at the same head, so the destination must not let two of them
// run together. A receipt proves a booking only, so check `mayDispatchReview` again before a reviewer starts.
import { reviewPass, type ReviewHost, type ReviewLedger, type ReviewSignal, type ReviewSnapshot } from './review.ts'

/** What is used here of one change that a sweep reports. The store keeps the whole change. */
export type ReadyPull = {
  kind: string, repoId: string, scope: string, objectId: string
  head?: string, draft?: boolean, open?: boolean, deleted?: boolean
}

/**
 * `ready` keeps each pull request event of the sweep under its event ID, in the order of the sweep. It is a hint and never a right to start.
 * The ledger can be the one that also holds repairs.
 */
export type ReadyInbox<P extends ReadyPull = ReadyPull> = { ready: Map<string, P>, ledger: ReviewLedger }

/**
 * `read` returns a copy. `change` holds the lock of the store and saves the events and the ledger in one transaction
 * before it returns, or nothing if the edit throws.
 */
export type ReadyStore<S> = { read(): S, change<T>(edit: (state: S) => T): T }

/** Limit the time of `admit` and `lookup`, because a pass waits for them. */
export type ReadyHost<S extends ReadyInbox> = Pick<ReviewHost, 'lookup'> & {
  /**
   * As in `ReviewHost`, but give `recheck` the state that is read under the lock that books. Save `signal` with the booking
   * for the later dispatch check. Do not search the ledger for it, because several signals can have the same `order.key`.
   */
  admit(order: Parameters<ReviewHost['admit']>[0], recheck: (state: S) => boolean, signal: ReviewSignal): ReturnType<ReviewHost['admit']>
  /** Fresh facts of the ticket that owns this pull request, for the current round. Set `complete` to false if any page is missing. */
  facts(state: S, pull: ReadyPull): ReviewSnapshot
}

/**
 * For `deliver` of the sweep, with pull requests only. True means saved, not reviewed. `repeats` tells if both inputs are the same
 * revision with the same content. Other content for the same event is refused. The sweep then shows it as undelivered, and every
 * later event waits behind it for a person.
 */
export function receiveReady<P extends ReadyPull>(inbox: ReadyStore<ReadyInbox<P>>, id: string, input: P, repeats: (input: P, known: P) => boolean) {
  if (input.kind !== 'pullRequest') return false
  return inbox.change(({ ready }) => {
    const known = ready.get(id)
    if (!known) ready.set(id, input)
    return !known || repeats(input, known)
  })
}

type Receipt = { key: string, attempt: string }
/** With a receipt comes its signal. `mayDispatchReview` needs both. `pending` is a booking in doubt, and a person must settle it if it stays. */
type Line = { id: string, pull: string, status: string, signal?: ReviewSignal, receipt?: Receipt }

/** Give each saved event one pass. The host must run this after every sweep and after a restart. Old events are never removed here. */
export async function reconcileReady<S extends ReadyInbox>(inbox: ReadyStore<S>, host: ReadyHost<S>) {
  const lines: Line[] = []
  for (const [id, { objectId: pull }] of inbox.read().ready) {
    // A fault with one pull request is reported, and the next one still gets its pass.
    try { lines.push({ id, pull, ...await attempt(id, inbox, host) }) } catch (error) { lines.push({ id, pull, status: String(error) }) }
  }
  return lines
}

async function attempt<S extends ReadyInbox>(id: string, inbox: ReadyStore<S>, host: ReadyHost<S>) {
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
    }, signal),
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

async function settled<S extends ReadyInbox>(id: string, inbox: ReadyStore<S>, host: ReadyHost<S>) {
  for (const key of inDoubt(inbox.read(), id)) {
    const found = await host.lookup(key).catch(() => null)
    if (found?.key !== key || !found.attempt?.trim()) return false
    inbox.change(({ ledger }) => { ledger.receipts.get(key)!.receipt ??= { key, attempt: found.attempt } })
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
