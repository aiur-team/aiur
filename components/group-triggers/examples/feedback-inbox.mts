// Save every finding before the sweep is acknowledged, then reconcile each open one alone. An old finding that stays held
// then stops no later one. Real: Tickets, Triggers and one SQLite file. The host supplies the facts, the booking and the send.
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { reconcileTicket } from '../../group-tickets/src/reconcile.ts'
import type { Observation } from '../../repository-mirror/observe.ts'
import { mayDispatchRepair, reviewPass, type ReviewHost, type ReviewLedger, type ReviewSignal, type ReviewSnapshot } from '../review.ts'

type Repair = Extract<ReviewSignal, { kind: 'repair' }>
type Receipt = { key: string, attempt: string }
/** One saved change. The signal keeps its first notice, head and wait, so a retry is never sent somewhere else. */
type Finding = { change: Observation, signal?: Repair, receipt?: Receipt }
/** The key is the event ID from the sweep. It contains the repository and its scope, and it is also the finding's revision. */
export type Inbox = { findings: Map<string, Finding>, ledger: ReviewLedger }

export type Host<S extends Inbox> = Pick<ReviewHost, 'admit' | 'lookup' | 'booksRepairOnce'> & {
  /** Fresh facts with this finding on its pull request, at the head where it was written. Keep the saved notifications map. */
  facts(state: S, id: string): ReviewSnapshot
  /** Send at most once, and only if allowed. Save that in `state`. Return what is known about the message. */
  send(state: S, id: string, receipt: Receipt, allowed: boolean): string
  /** What is proven about a message that was sent, or undefined. */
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
    /** For `deliver` of the sweep. True means saved, not sent. Other content under a known ID is refused. */
    receive: (id: string, input: Observation) => change(({ findings }) => {
      const known = findings.get(id)
      if (!known) findings.set(id, { change: input })
      return !known || isDeepStrictEqual(known.change, input)
    }),
  }
}

/** Findings without proof that the writer read them. A newer head or a newer finding is no such proof. */
export function unresolved<S extends Inbox>(state: S, host: Host<S>) {
  return [...state.findings.keys()].filter(id => host.delivery(state, id) !== 'consumed')
}

/** Give each open finding one try, in the order of arrival. The host must run this after every sweep and after a restart. */
export async function reconcileFindings<S extends Inbox>(inbox: ReturnType<typeof openInbox<S>>, host: Host<S>) {
  const lines: { id: string, status: string }[] = []
  for (const id of unresolved(inbox.read(), host)) {
    // A fault with one finding is reported. It must not stop the next one.
    try { lines.push({ id, status: await attempt(id, inbox, host) }) } catch (error) { lines.push({ id, status: String(error) }) }
  }
  return lines
}

async function attempt<S extends Inbox>(id: string, { change }: ReturnType<typeof openInbox<S>>, host: Host<S>) {
  const signal = change(state => {
    const row = state.findings.get(id)!
    return row.signal ??= offer(id, row.change, host.facts(state, id))
  })
  if (!signal) return 'withheld'
  const { admit, lookup, booksRepairOnce } = host
  const result = await reviewPass(signal, {
    transact: (_, apply) => change(state => apply(state.ledger, host.facts(state, id))), admit, lookup, booksRepairOnce,
  })
  const receipt = 'receipt' in result && result.receipt
  if (!receipt) return result.status
  return change(state => {
    state.findings.get(id)!.receipt = receipt
    // The writer reads the findings of one repair in turn. Another repair has its own wait and is independent.
    const unread = [...state.findings].some(([other, row]) => other !== id && row.receipt?.key === receipt.key &&
      ![undefined, 'consumed'].includes(host.delivery(state, other)))
    return host.send(state, id, receipt, !unread && mayDispatchRepair(signal, receipt, host.facts(state, id), state.ledger))
  })
}

// Tickets decides if the parked writer may get this finding, on the head where it was written.
function offer(id: string, change: Observation, { ticket, writer }: ReviewSnapshot): Repair | undefined {
  const pr = ticket.evidence.prs.find(({ finding }) => finding?.revision === id), found = pr?.finding
  const { scope, ref, generation, attempt, wait } = ticket
  if (!writer?.claimGeneration || !attempt || !wait || !found?.step || found.head !== change.head) return
  const { actor, claimGeneration } = writer
  const wake = { kind: 'wake' as const, pull: { id: pr!.id, head: found.head, base: found.base }, attempt, wait: wait.id, finding: id }
  const { notification } = reconcileTicket({ scope, ref, generation, actor, claimGeneration, ...wake },
    { transact: (_, apply) => apply(ticket, writer, ticket.revision + '+') })
  if (!notification) return
  return { repoId: change.repoId, scope, ref, generation, ...wake, kind: 'repair', step: found.step, notification, origin: 'inbox', signalId: id }
}
