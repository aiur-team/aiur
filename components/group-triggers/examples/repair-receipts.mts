// Save what the endpoint proves about each repair message, and only then decide which findings are still open. A late read
// then stays a read, also if the endpoint shows nothing later. Real: Message Delivery and the inbox with its SQLite file.
// It books and sends nothing of its own. The existing pass may then send the next finding that is due.
import { isDeepStrictEqual } from 'node:util'
import { deliver, readReceipt, type DeliveryState, type Direction, type Observation } from '../../message-delivery/receipts.ts'
import { openInbox, reconcileFindings, unresolved, type Host, type Inbox } from './feedback-inbox.mts'

type Saved = NonNullable<DeliveryState['saved']>
/** The inbox with the one saved delivery of each finding. `enqueue` of the host saves it with `keep`, together with the message. */
export type Receipts = Inbox & { messages: Map<string, Saved> }
export type ReceiptHost<S extends Receipts> = Omit<Host<S>, 'delivery'> & {
  /** The same state that the host gives to `deliver` when it sends, at the present time. */
  now(state: S, id: string): Omit<DeliveryState, 'lookup' | 'saved' | 'observations'>
  /** Ask the endpoint about this message, with all that it knows under its ID. `deliver` decides which facts belong to this attempt. An empty list means that it knows nothing now. Use null or an error if it did not answer. Limit its time. */
  observe(key: Direction): Promise<readonly Observation[] | null>
}
/** `saved` means that this look added a fact. Every other line is only a view, and `unanswered` says that even the view is old. */
export type Look = { id: string, look: 'saved' | 'nothing new' | 'unanswered', receipt: ReturnType<typeof readReceipt> }

const view = (saved: Saved, { nowMs, readUntilMs, origin }: ReturnType<ReceiptHost<Receipts>['now']>) =>
  readReceipt(saved.key, { lookup: 'existing', saved, origin, nowMs, readUntilMs, observations: [] })

/** What is known about the message, without the deadline. Time alone also changes `missed`. */
const known = ({ status: { receipt, turn, acceptedTask, ...more }, issued, deliveredAtMs, consumedAtMs }: Saved) =>
  [receipt, turn, acceptedTask, 'taskConflict' in more, issued, deliveredAtMs, consumedAtMs]

/**
 * Save what `deliver` decided only if it has a new fact. A look or a repeated send after the deadline would else record a miss,
 * and a later proof of a read in time never clears that. Use it in `enqueue` too, because each pass tries an unread finding again.
 * @returns True if it was saved.
 */
export function keep({ messages }: Receipts, id: string, save: Saved | undefined) {
  const saved = messages.get(id)
  if (!save || (saved && isDeepStrictEqual(known(save), known(saved)))) return false
  messages.set(id, save)
  return true
}

/**
 * Save the evidence for every saved message, each in its own transaction. Repeat it after a lost reply: the same evidence changes nothing.
 * A delivery that is first seen after the deadline is a new fact, so it also records the miss.
 */
export async function saveReceipts<S extends Receipts>(inbox: ReturnType<typeof openInbox<S>>, host: ReceiptHost<S>) {
  const looks: Look[] = []
  for (const [id, { key }] of inbox.read().messages) {
    const answer = await host.observe(key).catch(() => null)
    looks.push(inbox.change((state): Look => {
      const saved = state.messages.get(id)!, now = host.now(state, id)
      if (!answer) return { id, look: 'unanswered', receipt: view(saved, now) }
      let look: Look['look'] = 'nothing new'
      deliver({ ...saved.key, settingsRevision: now.settings.revision, operation: 'reconcile' }, { transact(_, __, decide) {
        const { save, result } = decide({ ...now, lookup: 'existing', saved, observations: answer })
        if (keep(state, id, save)) look = 'saved'
        return result
      } })
      return { id, look, receipt: view(state.messages.get(id)!, now) }
    }))
  }
  return looks
}

/** What is saved about the message of this finding, or undefined if it was never issued. Use it as `delivery` of the inbox. */
export function savedDelivery<S extends Receipts>(state: S, id: string, host: Pick<ReceiptHost<S>, 'now'>) {
  const saved = state.messages.get(id)
  if (!saved) return
  const read = view(saved, host.now(state, id)), receipt = typeof read === 'string' ? read : read.receipt
  // A hold and a saved preview were never issued, so nothing waits for their reader. Any other record without its issuance is damaged.
  const { issued, status } = saved, unsent = !issued && 'wake' in status && !status.wake && ['held', 'unknown'].includes(status.receipt)
  return unsent && receipt !== 'consumed' ? undefined : receipt
}

/** One pass: save the evidence, read it again, then give each finding that is still open its try. A `conflict` needs a person, and no later finding passes it. */
export async function settleFindings<S extends Receipts>(inbox: ReturnType<typeof openInbox<S>>, host: ReceiptHost<S>) {
  const looks = await saveReceipts(inbox, host), full: Host<S> = { ...host, delivery: (state, id) => savedDelivery(state, id, host) }
  return { looks, tried: await reconcileFindings(inbox, full), open: unresolved(inbox.read(), full) }
}
