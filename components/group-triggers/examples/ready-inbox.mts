// Save every ready pull request before the sweep is acknowledged, then give each one its own review pass. So a withdrawn
// pull request stops no later one. Real: Triggers and the SQLite file of feedback-inbox.mts, with one ledger for reviews and repairs.
// The host supplies the facts and the booking. A receipt proves a booking only, so check `mayDispatchReview` again before a reviewer starts.
import { observe, type Observation } from '../../repository-mirror/observe.ts'
import { reviewPass, type ReviewHost, type ReviewSignal, type ReviewSnapshot } from '../review.ts'
import type { Inbox, openInbox } from './feedback-inbox.mts'

/** `ready` keeps each pull request event of the sweep under its event ID, in the order of the sweep. It is a hint and never a right to start. */
export type ReadyInbox = Inbox & { ready: Map<string, Observation> }
type Store<S extends ReadyInbox> = ReturnType<typeof openInbox<S>>

/** Limit the time of `admit` and `lookup`, because a pass waits for them. */
export type ReadyHost<S extends ReadyInbox> = Pick<ReviewHost, 'lookup'> & {
  /** As in `ReviewHost`, but give `recheck` the state that is read under the lock that books. */
  admit(order: Parameters<ReviewHost['admit']>[0], recheck: (state: S) => boolean): ReturnType<ReviewHost['admit']>
  /** Fresh facts of the ticket that owns this pull request, for the current round. Set `complete` to false if any page is missing. */
  facts(state: S, pull: string): ReviewSnapshot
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

type Line = { id: string, pull: string, status: string, receipt?: { key: string, attempt: string } }

/** Give each saved event one pass. The host must run this after every sweep and after a restart. */
export async function reconcileReady<S extends ReadyInbox>(inbox: Store<S>, host: ReadyHost<S>) {
  const lines: Line[] = []
  for (const [id, { objectId: pull }] of inbox.read().ready) {
    // A fault with one pull request is reported, and the next one still gets its pass.
    try { lines.push({ id, pull, ...await attempt(id, inbox, host) }) } catch (error) { lines.push({ id, pull, status: String(error) }) }
  }
  return lines
}

async function attempt<S extends ReadyInbox>(id: string, { read, change }: Store<S>, host: ReadyHost<S>) {
  const facts = (state: S) => host.facts(state, state.ready.get(id)!.objectId)
  const state = read(), signal = offer(state, id, facts(state))
  const result = typeof signal === 'string' ? { status: signal } : await reviewPass(signal, {
    transact: (_, apply) => change(state => apply(state.ledger, facts(state))),
    admit: (order, recheck) => host.admit(order, state => {
      // An error here would leave the booking in doubt for good. This call has booked nothing, so the next pass can try again.
      try { return newest(state, id) && recheck(facts(state)) } catch { return false }
    }),
    lookup: key => host.lookup(key),
  })
  // A booking without an answer stays in doubt, also after the pull request was withdrawn or got a new head.
  return 'receipt' in result || !inDoubt(read(), id) ? result : { status: 'pending' }
}

const origin = 'ready inbox'
const inDoubt = ({ ledger }: ReadyInbox, id: string) => [...ledger.observations.values()].some(({ signal, key }) =>
  signal.origin === origin && signal.signalId === id && ledger.receipts.get(key)?.receipt === null)
const newest = ({ ready }: ReadyInbox, id: string) =>
  [...ready].findLast(([, { objectId }]) => objectId === ready.get(id)!.objectId)![0] === id

// The facts decide about the review. The event only has to be the last one about the same pull request and head.
function offer(state: ReadyInbox, id: string, { complete, review }: ReviewSnapshot): ReviewSignal | string {
  const { repoId, objectId, head, draft, open, deleted } = state.ready.get(id)!, target = review?.current?.target
  if (!newest(state, id)) return 'superseded'
  if (draft || deleted || open === false) return 'not ready'
  if (complete !== true || !target || !head || target.repoId !== repoId || target.pull.id !== objectId) return 'incomplete'
  if (target.pull.head !== head) return 'another head'
  const { scope, ref, generation, pull, round } = target
  return { kind: 'review', repoId, scope, ref, generation, pull, round, origin, signalId: id }
}
