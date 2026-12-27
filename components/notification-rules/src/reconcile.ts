import { createHash } from 'node:crypto'
import { previewNotice, type Notice, type NoticeFacts, type NoticePreview } from './preview.ts'

/**
 * The admitted alert and withdrawal keys for this notice, in any order. Keys of other notices do no harm.
 * `incomplete`: a receipt for this notice can be missing, or its own send has no answer. A gap that is only about other notices does not count,
 * or one lost reply would silence the device for good. An empty list says that nothing was admitted for this notice.
 */
export type NoticeHistory = readonly string[] | 'incomplete'
/** One effect at most. `retract` asks the device to remove the alert with originalKey, and has its own key. */
export type NoticeDecision = NoticePreview | { effect: 'retract', key: string, originalKey: string }
  | { effect: 'skip', reason: 'already-alerted' | 'never-alerted' | 'already-withdrawn' }

/**
 * Decide what one opening or closure of a Request may still send to one device. This sends and saves nothing.
 * An opening can only alert, and a closure can only withdraw the alert that this pairing really got.
 * Pairing numbers only grow: each new pairing has a greater one, and an old one never comes back.
 * @param event - `needed` when this revision was asked, `closed` when it was answered or replaced. Late and repeated events are fine.
 * @param now - Read after the event. A withdrawal needs access and the same pairing, but no subscription.
 * @param admitted - Save the key before the send and its receipt before the next decision, so that a gap can be told apart for each notice.
 * @returns `refresh_required` when the status is older than the event or a receipt for this notice can be missing. Then nothing may be sent.
 */
export function reconcileNotice(event: 'needed' | 'closed', notice: Notice, now: NoticeFacts, admitted: NoticeHistory): NoticeDecision {
  const facts = { ...now }, closing = event === 'closed'
  if ((event !== 'needed' && !closing) || typeof facts.subscribed !== 'boolean') return 'scope_missing'
  const preview = previewNotice(notice, closing ? { ...facts, subscribed: true } : facts)
  if (typeof preview === 'string') return preview
  if (preview.effect === 'skip') {
    // Only a revision that is over lets a closure go on. Every other reason stops both events.
    if (!closing || (preview.reason !== 'closed' && preview.reason !== 'superseded')) return preview
  } else if (closing) return 'refresh_required' // The status still says open, so it was read before this closure.

  const original = previewNotice(notice, { allowed: true, subscribed: true, bindingGeneration: notice.bindingGeneration, status: 'open', rev: notice.rev })
  if (typeof original === 'string' || original.effect !== 'alert') return 'scope_missing'
  // The key of the first alert, whatever is true now, and the key of its withdrawal.
  const key = createHash('sha256').update(JSON.stringify(['retract', original.key])).digest('hex')
  // Array.from also visits empty places, which every() would skip.
  if (!Array.isArray(admitted) || !Array.from(admitted, (item, i) => Object.hasOwn(admitted, i) && typeof item === 'string' && item !== '').every(Boolean)) return 'refresh_required'
  const alerted = admitted.includes(original.key), withdrawn = admitted.includes(key)
  // A withdrawal without its alert proves a gap.
  if (withdrawn && !alerted) return 'refresh_required'
  if (!closing) return alerted ? { effect: 'skip', reason: 'already-alerted' } : original
  if (!alerted) return { effect: 'skip', reason: 'never-alerted' }
  return withdrawn ? { effect: 'skip', reason: 'already-withdrawn' } : { effect: 'retract', key, originalKey: original.key }
}
