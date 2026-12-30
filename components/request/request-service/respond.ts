import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { exact, intact, normalize, type Review, type ReviewCommand } from './review.ts'
import type { Project } from './open.ts'
import { missingAnswer, snapshot, submissionKey } from './submission.ts'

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
  /** Authenticated project. Required when submitting a review. */
  readonly project?: string
  transact<T>(permission: 'request:respond',
    decide: (project: Project, responder: Responder) => T): T | 'forbidden' | 'unavailable'
}

/** Include the hash of the exact review the creator saw. */
export type ReviewResponse = Omit<Response, 'choice'> & { optionsHash: string, review: Review }
/** A saved whole review, without any implied choice. */
export type RecordedReview = ReviewCommand & Pick<Response, 'request_id' | 'revision'>

type Refusal = 'forbidden' | 'unavailable' | 'stale' | 'conflict' | 'invalid'
const fields = ['key', 'request_id', 'revision']
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim()

function submit(authority: ResponseAuthority, input: Response, deck: false): Command | Refusal
function submit(authority: ResponseAuthority, input: ReviewResponse, deck: true): RecordedReview | Refusal
function submit(authority: ResponseAuthority, draft: Response | ReviewResponse, deck: boolean) {
  const input = snapshot(draft)
  const keys = deck ? [...fields, 'review', 'optionsHash'] : [...fields, 'choice']
  if (!input || !exact(input, keys) || !keys.every(k => Object.hasOwn(input, k))) return 'invalid'
  const { request_id, revision, key } = input
  if (!text(request_id) || !text(key) || !Number.isSafeInteger(revision) || revision < 1 ||
      ('choice' in input ? !text(input.choice) : !text(input.optionsHash))) return 'invalid'

  return authority.transact('request:respond', (project, responder): Command | RecordedReview | Refusal => {
    const history = project.history.get(request_id), entry = history?.[revision - 1]
    const allowed = (entry ?? history?.at(-1))?.input.responder
    if (!history || !allowed) return 'unavailable'
    const retryKey = submissionKey(allowed, responder, key)
    if (!retryKey) return 'forbidden'
    const original = project.receipts.get(retryKey)
    if (original && (original.request_id !== request_id || original.revision !== revision)) return 'conflict'
    if (!original && project.gaps.length) return 'unavailable'
    if (!entry || (!original && revision !== history.length)) return original ? 'conflict' : 'stale'
    if (entry.input.request_id !== request_id || entry.input.revision !== revision) return 'unavailable'
    if (missingAnswer(project, entry)) return 'unavailable'
    if (!original && (entry.command || entry.reviewCommand)) return 'conflict'

    const receipt = { request_id, revision, receipt: original?.receipt ?? randomUUID() }
    const record = () => ({ command_id: randomUUID(), responder: responder.id, receipt: receipt.receipt })
    let saved: ReviewCommand | NonNullable<typeof entry.command>
    if ('review' in input) {
      if (!entry.input.review) return 'invalid'
      if (!intact(authority.project, entry)) return 'unavailable'
      if (entry.optionsHash !== input.optionsHash) return original ? 'conflict' : 'stale'
      const review = normalize(entry.input.review, input.review)
      if (!review) return 'invalid'
      const prior = entry.reviewCommand
      if (original) {
        return prior && prior.receipt === original.receipt && prior.responder === responder.id &&
          isDeepStrictEqual(prior.review, review) ? structuredClone({ ...prior, request_id, revision }) : 'conflict'
      }
      saved = entry.reviewCommand = { ...record(), optionsHash: entry.optionsHash, review }
    } else {
      if (entry.input.review !== undefined || entry.reviewCommand) return 'invalid'
      const prior = entry.command
      if (original) {
        return prior && prior.receipt === original.receipt && prior.choice === input.choice &&
          prior.responder === responder.id ? { ...prior, request_id, revision } : 'conflict'
      }
      if (!entry.input.options.includes(input.choice)) return 'invalid'
      saved = entry.command = { ...record(), choice: input.choice }
    }
    project.receipts.set(retryKey, receipt)
    project.notifications.set(receipt.receipt, { ...receipt })
    return structuredClone({ ...saved, request_id, revision })
  })
}

/** Record one authorized answer or recover the same receipt on an exact retry. */
export const request = {
  /** Answer a scalar question. */
  respond: (authority: ResponseAuthority, input: Response) => submit(authority, input, false),
  /** Submit all ratings and any explicit verdict as a single Command. */
  review: (authority: ResponseAuthority, input: ReviewResponse) => submit(authority, input, true),
}
