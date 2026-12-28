import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Observation } from './observe.ts'
import { record } from './sweep.ts'

type Scope = Pick<Observation, 'repoId' | 'scope' | 'visibility'>
type Delivery = { bytes: Uint8Array, signature: string, event: string, delivery: string }
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const numeric = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0

/**
 * Verify the original GitHub issue_comment bytes at the selected hook, then save one comment
 * revision. Supply the scoped key from the trusted host. Headers alone prove neither identity
 * nor authority. Edits use the same object ID and timestamp convention as the poll reader.
 */
export function receiveComment(db: DatabaseSync, scope: Scope, key: Uint8Array, input: Delivery) {
  const { delivery, event, signature } = input
  if ([scope.scope, scope.visibility].some(id => typeof id !== 'string' || !id.trim() || !id.isWellFormed())) return 'denied'
  if (event !== 'issue_comment' || typeof delivery !== 'string' || !guid.test(delivery) ||
      typeof signature !== 'string' || !/^sha256=[0-9a-f]{64}$/.test(signature) ||
      !(key instanceof Uint8Array) || !key.length || !(input.bytes instanceof Uint8Array)) return 'denied'
  const bytes = Uint8Array.from(input.bytes)
  const expected = createHmac('sha256', key).update(bytes).digest()
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) return 'denied'
  let data
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return 'denied'
  }
  const { comment, repository, action, issue } = data ?? {}
  if ((action !== 'created' && action !== 'edited') || !numeric(issue?.id) || !numeric(repository?.id) ||
      String(repository.id) !== scope.repoId || !numeric(comment?.id) || typeof comment.body !== 'string' ||
      typeof comment.updated_at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(comment.updated_at) ||
      !Number.isFinite(Date.parse(comment.updated_at)) ||
      new Date(comment.updated_at).toISOString() !== comment.updated_at.slice(0, -1) + '.000Z') return 'denied'

  const digest = createHash('sha256').update(bytes).digest('hex')
  const normalizedHash = createHash('sha256').update(comment.body).digest('hex')
  return record(db, { repoId: scope.repoId, scope: scope.scope, visibility: scope.visibility,
    kind: 'comment', objectId: String(comment.id), version: comment.updated_at, normalizedHash, source: 'hook' },
  { id: delivery.toLowerCase(), digest })
}
