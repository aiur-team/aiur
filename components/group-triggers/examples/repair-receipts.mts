// Save what the endpoint proves about each repair message, and only then decide which findings are still open. A late read
// then stays a read, also if the endpoint shows nothing later. Real: Message Delivery and the inbox with its SQLite file.
// It books and sends nothing of its own. The existing pass may then send the next finding that is due, but it never wakes the writer twice for one repair.
import { isDeepStrictEqual } from 'node:util'
import { deliver, readReceipt, type DeliveryState, type Direction, type Observation } from '../../message-delivery/receipts.ts'
import { openInbox, reconcileFindings, unresolved, type Host, type Inbox } from './feedback-inbox.mts'

type Saved = NonNullable<DeliveryState['saved']>
type Accepted = Extract<Observation, { kind: 'accepted' }>
/**
 * The inbox with the one saved delivery of each finding. `enqueue` of the host saves it with `keep`, together with the message. A record must stay as long as its finding, or the message is sent again.
 * Keep a finding and its message until the wait of its repair is over, or a later finding can wake the writer again.
 * `early` holds what a turn accepted before its read was proven. Message Delivery does not keep that. It proves no read, no wake and no finished task. An older file does not have it. Remove it together with the message.
 */
export type Receipts = Inbox & { messages: Map<string, Saved>, early?: Map<string, readonly Accepted[]> }
/** A plain object, because its methods are copied. */
export type ReceiptHost<S extends Receipts> = Omit<Host<S>, 'delivery'> & {
  /**
   * The same state that the host gives to `deliver` when it sends, at the present time. `target` is a fresh reading of exactly the destination
   * in `current`. Use `pull` if nobody knows it. A message that was sent or read is no such reading.
   */
  now(state: S, id: string): Omit<DeliveryState, 'lookup' | 'saved' | 'observations'>
  /** Ask the endpoint about this message, with all that it knows under its ID. `deliver` decides which facts belong to this attempt. An empty list means that it knows nothing now. Use null or an error if it did not answer. Limit its time. */
  observe(key: Direction): Promise<readonly Observation[] | null>
}
/** `saved` means that this look added a fact that can change what happens next, an early acceptance or an earlier delivery time. `unanswered` shows only what was known before. After `failed` the save is in doubt, so look again. It needs a person if it stays. */
export type Look = { id: string, look: 'saved' | 'nothing new' | 'unanswered' | 'failed', receipt: ReturnType<typeof readReceipt> }

const view = (saved: Saved, { nowMs, readUntilMs, origin }: ReturnType<ReceiptHost<Receipts>['now']>) =>
  readReceipt(saved.key, { lookup: 'existing', saved, origin, nowMs, readUntilMs, observations: [] })

/** The facts that decide what may happen next. `missed` is not one of them, because time alone also changes it. */
const known = ({ status: { receipt, acceptedTask, ...more }, issued }: Saved) => [receipt, acceptedTask, 'taskConflict' in more, issued]

/**
 * Save what `deliver` decided only if it has a new fact. A look or a repeated send after the deadline would else record a miss,
 * and a later proof of a read in time never clears that. Use it in `enqueue` too, because each pass tries an unread finding again.
 * @returns True if it was saved.
 */
export function keep({ messages }: Receipts, id: string, save: Saved | undefined) {
  const saved = messages.get(id)
  if (!save) return false
  if (!saved || !isDeepStrictEqual(known(save), known(saved))) messages.set(id, save)
  // An earlier delivery changes only its own time. A new miss beside it would come from the clock.
  else if (save.deliveredAtMs !== saved.deliveredAtMs) messages.set(id, { ...saved, deliveredAtMs: save.deliveredAtMs })
  else return false
  return true
}

/** Hold each acceptance for exactly this direction until the read of a turn is saved. Then `deliver` has used it, or it belongs to another turn. */
function holdEarly(state: Receipts, id: string, answer: readonly Observation[]) {
  const { key, status } = state.messages.get(id)!, before = state.early?.get(id) ?? [], held = [...before]
  if (status.turn || status.receipt === 'conflict') {
    state.early?.delete(id)
    return false
  }
  for (const fact of answer) {
    if (fact.kind !== 'accepted' || !Object.entries(key).every(([name, value]) => fact.key[name as keyof Direction] === value)) continue
    const { turn, task } = fact
    if (![turn, task].every(name => typeof name === 'string' && name.trim())) continue
    if (!held.some(other => other.turn === turn && other.task === task)) held.push({ key, kind: 'accepted', turn, task })
  }
  if (held.length === before.length) return false
  ;(state.early ??= new Map()).set(id, held)
  return true
}

/**
 * Save the evidence for every saved message, each in its own transaction. Repeat it after a lost reply: the same evidence changes nothing.
 * Any new fact short of a read, such as `queued` or `delivered`, also records the miss if it is first seen after the deadline. An early acceptance or an earlier delivery time does not.
 */
export async function saveReceipts<S extends Receipts>(inbox: ReturnType<typeof openInbox<S>>, host: ReceiptHost<S>) {
  const looks: Look[] = []
  for (const [id, { key }] of inbox.read().messages) {
    let answer: Awaited<ReturnType<typeof host.observe>> = null
    try { answer = await host.observe(key) } catch { /* The same as no answer. */ }
    // A fault with one message is reported, and the next one is still saved.
    try { looks.push(inbox.change((state): Look => {
      const saved = state.messages.get(id)!, now = host.now(state, id)
      if (!answer) return { id, look: 'unanswered', receipt: view(saved, now) }
      // A damaged record, an unreadable fact or wrong settings stay `failed`. Then nothing is saved, also if another fact in the answer was good.
      let look: Look['look'] = 'failed'
      deliver({ ...saved.key, settingsRevision: now.settings.revision, operation: 'reconcile' }, { transact(_, __, decide) {
        const { save, result } = decide({ ...now, lookup: 'existing', saved, observations: answer.concat(state.early?.get(id) ?? []) })
        if (result !== 'unavailable') look = [keep(state, id, save), holdEarly(state, id, answer)].includes(true) ? 'saved' : 'nothing new'
        return result
      } })
      return { id, look, receipt: view(state.messages.get(id)!, now) }
    })) } catch { looks.push({ id, look: 'failed', receipt: 'unavailable' }) }
  }
  return looks
}

/**
 * What is saved about the message of this finding, or undefined if it was never issued. Use it as `delivery` of the inbox.
 * After `readUntilMs` also a saved read is `locked`. Its finding is open again and holds the later ones until the host renews the right to read.
 */
export function savedDelivery<S extends Receipts>(state: S, id: string, host: Pick<ReceiptHost<S>, 'now'>) {
  const saved = state.messages.get(id)
  if (!saved) return
  const read = view(saved, host.now(state, id)), receipt = typeof read === 'string' ? read : read.receipt
  // A hold and a saved preview were never issued, so nothing waits for their reader. Any other record without its issuance is damaged.
  const { issued, status } = saved, unsent = !issued && 'wake' in status && !status.wake && ['held', 'unknown'].includes(status.receipt)
  return unsent && receipt !== 'consumed' ? undefined : receipt
}

type Issued = NonNullable<Saved['issued']>['action']
const wakes = (action?: Issued) => action === 'wake' || action === 'ping'
const destination = ['source', 'channel', 'recipient', 'account', 'session', 'targetAttempt', 'route'] as const
const sameDestination = (earlier: readonly Saved[], key: Direction | null) => earlier.every(other => destination.every(name => key?.[name] === other.key[name]))

const repair = ['repoId', 'scope', 'ref', 'generation', 'attempt', 'wait'] as const
/** The other messages of this repair that already woke the writer. */
const wokenAt = ({ messages, findings }: Receipts, id: string, work: { [name in typeof repair[number]]?: string | null }) => [...messages]
  .filter(([other, { issued }]) => other !== id && wakes(issued?.action) && repair.every(name => findings.get(other)?.signal?.[name] === work[name]))
  .map(([, saved]) => saved)

/**
 * One repair wakes its writer once, also after a proven read. A later finding goes only to the destination of that wake, and only while it is active.
 * It waits before Tickets saves a notice for it, because that notice binds it to this wait, and a new wait may wake again. It is checked again in the transaction
 * that saves the message. If the writer went idle between the two, the finding waits for it, and after a new wait it stays open for a person.
 * The same is true at once if the writer is active but gets only pings: Message Delivery saves the later finding as held, and that is final.
 */
function wakeOnce<S extends Receipts>(host: ReceiptHost<S>): Pick<Host<S>, 'facts' | 'enqueue'> {
  const mayFollow = (state: S, id: string, earlier: readonly Saved[]) => {
    const { current, target } = host.now(state, id)
    return target === 'active' && sameDestination(earlier, current)
  }
  return {
    facts(state, id) {
      const view = host.facts(state, id), { signal, change: { repoId } } = state.findings.get(id)!
      if (signal) return view
      const earlier = wokenAt(state, id, { ...view.ticket, repoId, wait: view.ticket.wait?.id })
      // While one of them is unread, the inbox holds this finding anyway. After that, no writer is free for it unless it is active.
      const read = earlier.length > 0 && earlier.every(({ status }) => status.receipt === 'consumed')
      return read && !mayFollow(state, id, earlier) ? { ...view, writer: null } : view
    },
    enqueue(state, id, receipt, allowed) {
      const earlier = wokenAt(state, id, state.findings.get(id)!.signal!)
      if (!earlier.length || state.messages.get(id)?.issued) return host.enqueue(state, id, receipt, allowed)
      const status = host.enqueue(state, id, receipt, allowed && mayFollow(state, id, earlier)), saved = state.messages.get(id)
      // The host reads the activity again when it sends. If that reading differs, an error undoes everything that it saved.
      if (saved?.issued && (wakes(saved.issued.action) || !sameDestination(earlier, saved.key))) throw Error('this repair already woke its writer')
      return status
    },
  }
}

/** One pass: save the evidence, read it again, then give each finding that is still open its try. A `conflict` needs a person, and no later finding passes it. */
export async function settleFindings<S extends Receipts>(inbox: ReturnType<typeof openInbox<S>>, host: ReceiptHost<S>) {
  const looks = await saveReceipts(inbox, host), full: Host<S> = { ...host, ...wakeOnce(host), delivery(state, id) {
    // Without an answer of the host the finding stays open, and a later one still waits for it.
    try { return savedDelivery(state, id, host) } catch { return 'unavailable' }
  } }
  return { looks, tried: await reconcileFindings(inbox, full), open: unresolved(inbox.read(), full) }
}
