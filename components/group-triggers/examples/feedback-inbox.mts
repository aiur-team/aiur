// Save every finding before the sweep is acknowledged, then reconcile each open one alone. An old finding without an
// issued message then stops no later one. Real: Tickets, Triggers and one SQLite file. The host supplies the facts, the booking and the outbox.
// Tickets keeps one repair notice per wait. So a later finding on a new head also needs a new wait, or it stays withheld.
// Only for one writer attempt. After a message to another attempt everything is held, because only Runner can prove its stop.
import { DatabaseSync } from 'node:sqlite'
import { deserialize, serialize } from 'node:v8'
import { reconcileTicket } from '../../group-tickets/src/reconcile.ts'
import { observe, type Observation } from '../../repository-mirror/observe.ts'
import { mayDispatchRepair, reviewPass, type ReviewHost, type ReviewLedger, type ReviewSignal, type ReviewSnapshot } from '../review.ts'

type Repair = Extract<ReviewSignal, { kind: 'repair' }>
type Receipt = { key: string, attempt: string }
/** One saved change. The signal keeps its first notice, head and wait, so a retry is never sent somewhere else. */
type Finding = { change: Observation, signal?: Repair, receipt?: Receipt }
/** The key is the event ID from the sweep. It contains the repository and its scope, and it is also the finding's revision. */
export type Inbox = { findings: Map<string, Finding>, ledger: ReviewLedger }

/** Limit the time of `admit` and `lookup`, because a pass waits for them. See `ReviewHost` for a stop before the booking. */
export type Host<S extends Inbox> = Pick<ReviewHost, 'lookup' | 'booksRepairOnce'> & {
  /** As in `ReviewHost`, but give `recheck` the state that is read under the lock that books. */
  admit(order: Parameters<ReviewHost['admit']>[0], recheck: (state: S) => boolean): ReturnType<ReviewHost['admit']>
  /**
   * Fresh facts with this finding on its pull request, at the head where it was written. Keep the saved notifications map.
   * A webhook can leave that head out. Then ask the source for it, and never take the current head instead.
   * A replaced revision, a deleted comment and a handled one are not actionable.
   */
  facts(state: S, id: string): ReviewSnapshot
  /**
   * Put at most one message in an outbox in `state`, and only if allowed. Return what is known about it.
   * This runs before the commit, so send nothing here. Before the later submission, check `mayDispatchRepair` and the holds
   * again under the delivery lock, because the head can move in between.
   */
  enqueue(state: S, id: string, receipt: Receipt, allowed: boolean): string
  /** What is proven about the message, or undefined only with proof that it was never issued. A refused submission needs that proof too. */
  delivery(state: S, id: string): string | undefined
}

/** One connection to the host's file. Every change reads and saves the whole state, which suits an example. */
export function openInbox<S extends Inbox>(file: string, first: S) {
  const db = new DatabaseSync(file, { timeout: 5000 })
  db.exec('CREATE TABLE IF NOT EXISTS inbox (id INTEGER PRIMARY KEY CHECK (id = 1), state BLOB NOT NULL) STRICT')
  db.prepare('INSERT OR IGNORE INTO inbox VALUES (1, ?)').run(serialize(first))
  const read = (): S => deserialize(db.prepare('SELECT state FROM inbox').get()!.state as Uint8Array)
  function change<T>(edit: (state: S) => T): T {
    db.exec('BEGIN IMMEDIATE')
    try {
      const state = read(), answer = edit(state)
      db.prepare('UPDATE inbox SET state = ?').run(serialize(state))
      db.exec('COMMIT')
      return answer
    } finally { if (db.isTransaction) db.exec('ROLLBACK') }
  }
  return {
    read, change, close: () => db.close(),
    /**
     * For `deliver` of the sweep, with findings only. True means saved, not sent. A webhook and a sweep can report the same
     * event with other details. Contradicting content for the same object is refused. The sweep then shows it as undelivered,
     * and every later event waits behind it for a person.
     */
    receive: (id: string, input: Observation) => change(({ findings }) => {
      const known = findings.get(id)
      if (!known) findings.set(id, { change: input })
      return !known || repeats(input, known.change)
    }),
  }
}

function repeats(input: Observation, known: Observation) {
  const seen = observe(input, () => known)
  return typeof seen !== 'string' && seen.action === 'duplicate'
}

/** Findings without proof that the writer read them. A newer head or a newer finding is no such proof. */
export function unresolved<S extends Inbox>(state: S, host: Host<S>) {
  return [...state.findings.keys()].filter(id => host.delivery(state, id) !== 'consumed')
}

/** Give each open finding one try, in the order of arrival. The host must run this after every sweep and after a restart. */
export async function reconcileFindings<S extends Inbox>(inbox: ReturnType<typeof openInbox<S>>, host: Host<S>) {
  const lines: { id: string, status: string }[] = []
  for (const id of inbox.read().findings.keys()) {
    // A fault with one finding is reported, and the next one still gets its try.
    try {
      if (host.delivery(inbox.read(), id) !== 'consumed') lines.push({ id, status: await attempt(id, inbox, host) })
    } catch (error) { lines.push({ id, status: String(error) }) }
  }
  return lines
}

async function attempt<S extends Inbox>(id: string, { change }: ReturnType<typeof openInbox<S>>, host: Host<S>) {
  const signal = change(state => {
    const row = state.findings.get(id)!, view = host.facts(state, id)
    if (row.signal) return row.signal
    // Try it on a copy first. Tickets binds a saved notice to this wait, and the writer can park anew while the finding is held.
    const draft = offer(id, row.change, structuredClone(view))
    if (!draft) return 'withheld'
    return awaits(state, id, draft, host) ? 'held' : row.signal = offer(id, row.change, view)!
  })
  if (typeof signal === 'string') return signal
  const result = await reviewPass(signal, {
    transact: (_, apply) => change(state => apply(state.ledger, host.facts(state, id))),
    admit: (order, recheck) => host.admit(order, state => {
      // An error here would leave the booking in doubt for good. Nothing is booked yet, so refuse and let the next pass try again.
      try { return !awaits(state, id, signal, host) && recheck(host.facts(state, id)) } catch { return false }
    }),
    lookup: key => host.lookup(key), booksRepairOnce: host.booksRepairOnce,
  })
  const receipt = 'receipt' in result && result.receipt
  if (!receipt) return result.status
  return change(state => {
    state.findings.get(id)!.receipt = receipt
    // The writer reads the findings of one repair in turn.
    const unread = [...state.findings].some(([other, row]) => other !== id && row.receipt?.key === receipt.key &&
      ![undefined, 'consumed'].includes(host.delivery(state, other)))
    return host.enqueue(state, id, receipt, !unread && !awaits(state, id, signal, host) && mayDispatchRepair(signal, receipt, host.facts(state, id), state.ledger))
  })
}

// "Earlier messages" in REVIEW.md: a new wait names a new repair, but it does not prove that the writer got the last message.
function awaits<S extends Inbox>(state: S, id: string, { repoId, scope, ref, generation, pull, attempt, notification }: Repair, host: Host<S>) {
  return [...state.findings].some(([other, { signal: s }]) => {
    if (other === id || !s || s.notification === notification || s.repoId !== repoId || s.scope !== scope || s.ref !== ref ||
        s.generation !== generation || s.pull.id !== pull.id) return false
    const known = host.delivery(state, other)
    return known !== undefined && (s.attempt !== attempt || !['delivered', 'consumed'].includes(known))
  })
}

// Tickets decides if the parked writer may get this finding, on the head where it was written.
function offer(id: string, change: Observation, { ticket, writer }: ReviewSnapshot): Repair | undefined {
  const pr = ticket.evidence.prs.find(({ finding }) => finding?.revision === id), found = pr?.finding
  const { scope, ref, generation, attempt, wait } = ticket
  if (!writer?.claimGeneration || !attempt || !wait || !found?.step || found.head !== (change.head ?? found.head) || change.deleted) return
  const { actor, claimGeneration } = writer
  const wake = { kind: 'wake' as const, pull: { id: pr!.id, head: found.head, base: found.base }, attempt, wait: wait.id, finding: id }
  const { notification } = reconcileTicket({ scope, ref, generation, actor, claimGeneration, ...wake },
    { transact: (_, apply) => apply(ticket, writer, ticket.revision + '+') })
  if (!notification) return
  return { repoId: change.repoId, scope, ref, generation, ...wake, kind: 'repair', step: found.step, notification, origin: 'inbox', signalId: id }
}
