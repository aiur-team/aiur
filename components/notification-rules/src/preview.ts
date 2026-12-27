import { createHash } from 'node:crypto'

/** One alert that would be sent: this revision of a Request, to one device of one person in the pairing that it was made for. */
export type Notice = { project: string, recipient: string, device: string, bindingGeneration: number, request: string, rev: number }
/**
 * What is true now, read by the sender for exactly this project, person, device and Request.
 * allowed is the person's current access to the project. subscribed is an explicit choice for this device and project, and gives no access.
 * bindingGeneration is null when the device is not paired any more. rev and status belong to the latest known revision.
 */
export type NoticeFacts = { allowed: boolean, subscribed: boolean, bindingGeneration: number | null, status: 'open' | 'closed' | 'unknown', rev: number | null }
/** `scope_missing`: a name, number or permission was not given. `refresh_required`: read the Request and the pairing again before a decision. */
export type NoticePreview = { effect: 'alert', key: string } | 'scope_missing' | 'refresh_required'
  | { effect: 'skip', reason: 'no-access' | 'not-paired' | 'other-pairing' | 'not-subscribed' | 'superseded' | 'closed' }

const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''
const count = (value: unknown, least: number): value is number => Number.isSafeInteger(value) && Number(value) >= least

/**
 * Say whether one device may get the alert for one Request now, and why not. This sends and saves nothing.
 * It does not know whether the alert was sent before. Send each key at most once, and ask again directly before the send.
 * @returns For an alert its key, which is the same at every repeat and different for each project, person, pairing, Request and revision.
 * The key is a digest without names, but somebody who guesses all the names can check the guess.
 */
export function previewNotice(notice: Notice, now: NoticeFacts): NoticePreview {
  const { project, recipient, device, bindingGeneration, request, rev } = notice ?? {}, { allowed, subscribed, bindingGeneration: paired, status, rev: latest } = now ?? {}
  const skip = (reason: Extract<NoticePreview, { effect: 'skip' }>['reason']) => ({ effect: 'skip', reason }) as const
  if (![project, recipient, device, request].every(text) || !count(bindingGeneration, 0) || !count(rev, 1) || typeof allowed !== 'boolean' || typeof subscribed !== 'boolean') return 'scope_missing'

  if (!allowed) return skip('no-access')
  if (paired === null) return skip('not-paired')
  // Pairings and revisions only grow. A smaller number was read before this notice was made.
  if (!count(paired, bindingGeneration)) return 'refresh_required'
  if (paired > bindingGeneration) return skip('other-pairing')
  if ((status !== 'open' && status !== 'closed') || !count(latest, rev)) return 'refresh_required'
  if (!subscribed) return skip('not-subscribed')
  if (latest > rev) return skip('superseded')
  if (status === 'closed') return skip('closed')
  return { effect: 'alert', key: createHash('sha256').update(JSON.stringify(['alert', project, recipient, device, bindingGeneration, request, rev])).digest('hex') }
}
