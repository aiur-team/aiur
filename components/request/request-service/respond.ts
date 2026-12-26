import { randomUUID } from 'node:crypto'
import type { Project } from './open.ts'

/** One choice tied to the revision the responder saw. Reuse the same key for an exact retry. */
export type Response = { request_id: string, revision: number, choice: string, key: string }
/** Recorded choice with the responder and receipt. It does not confirm that downstream work ran. */
export type Command = {
  command_id: string, request_id: string, revision: number, choice: string, responder: string, receipt: string
}
/** Identity and delegation established by the host from the authenticated caller. */
export type Responder = { kind: 'user', id: string } | { kind: 'executor', id: string, delegated: boolean }

/** Use the request writer to check current delegation and commit the response and notification together. */
export interface ResponseAuthority {
  transact<T>(permission: 'request:respond',
    decide: (project: Project, responder: Responder) => T): T | 'forbidden' | 'unavailable'
}

const fields = ['choice', 'key', 'request_id', 'revision']

function respond(authority: ResponseAuthority, input: Response) {
  // Refuse extra fields. A recommendation or a wider approval must not be dropped silently.
  if (typeof input !== 'object' || input === null || Object.keys(input).sort().join() !== fields.join()) return 'invalid'
  const { request_id, revision, choice, key } = input
  if (![request_id, choice, key].every(value => typeof value === 'string' && value.trim()) ||
      !Number.isSafeInteger(revision) || revision < 1) return 'invalid'

  return authority.transact('request:respond', (project, responder): Command | 'forbidden' | 'unavailable' | 'stale' | 'conflict' | 'invalid' => {
    const history = project.history.get(request_id), entry = history?.[revision - 1]
    const allowed = (entry ?? history?.at(-1))?.input.responder
    if (!history || !allowed) return 'unavailable'
    // Checked before a retry too, so a revoked Executor cannot recover the receipt.
    const authorized = responder.kind === 'user' ? responder.id === allowed.user
      : responder.kind === 'executor' && responder.delegated === true && responder.id === allowed.executor
    if (!authorized) return 'forbidden'
    if (!entry) return 'stale'

    const retryKey = JSON.stringify(['respond', responder.kind, responder.id, key])
    const original = project.receipts.get(retryKey), prior = entry.command
    if (original) {
      return prior && prior.receipt === original.receipt && prior.choice === choice
        ? { ...prior, request_id, revision } : 'conflict'
    }
    if (project.gaps.length) return 'unavailable'
    if (revision !== history.length) return 'stale'
    if (prior) return 'conflict'
    if (!entry.input.options.includes(choice)) return 'invalid'

    const receipt = { request_id, revision, receipt: randomUUID() }
    entry.command = { command_id: randomUUID(), choice, responder: responder.id, receipt: receipt.receipt }
    project.receipts.set(retryKey, receipt)
    project.notifications.set(receipt.receipt, { ...receipt })
    return { ...entry.command, request_id, revision }
  })
}

/** Record one authorized choice for the current revision or recover its receipt on an exact retry. */
export const request = { respond }
