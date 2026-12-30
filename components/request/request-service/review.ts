import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Question } from './open.ts'

/** Ordered alternatives for one blocking review. Labels and evidence belong to this exact revision. */
export type Deck = {
  mode: 'single' | 'multiple'
  cards: readonly { id: string, label: string }[]
}

/** One complete answer. Empty ratings deliberately select nothing. Only an explicit verdict can approve. */
export type Review = {
  likes: readonly { id: string, note?: string }[]
  dislikes: readonly { id: string, reason?: string }[]
  primary?: string
  notes?: string
  reviewAgain: boolean
  verdict?: 'approve' | 'revise'
}

/** Read back the saved judgment without exposing the caller's retry key. */
export type ReviewCommand = {
  command_id: string, responder: string, receipt: string, optionsHash: string, review: Review
}

/** @internal Only JSON records with the supported fields may affect a review. */
export const exact = (value: unknown, fields: readonly string[]) =>
  !!value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(k => fields.includes(k))

const text = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.isWellFormed()

/** @internal Bind the visible choices to the authenticated project and original request. */
export function reviewHash(project: string | undefined, input: Question) {
  const { review, request_id, revision, evidenceHash, blocking, requiredEffect, options, responder } = input
  if (!text(project) || !text(request_id) || !text(evidenceHash) || !text(input.question) ||
      !Number.isSafeInteger(revision) || revision < 1 || !text(responder?.user) ||
      (responder.executor !== undefined && !text(responder.executor)) || blocking !== true ||
      !text(requiredEffect?.step) || !text(requiredEffect.reason) || input.provisionalOption !== undefined ||
      !Array.isArray(options) || options.length || !review || !exact(review, ['mode', 'cards']) ||
      (review.mode !== 'single' && review.mode !== 'multiple') || !Array.isArray(review.cards) || !review.cards.length) return
  const seen = new Set<string>()
  for (const card of review.cards) {
    if (!exact(card, ['id', 'label']) || !text(card.id) || !text(card.label) || seen.has(card.id)) return
    seen.add(card.id)
  }
  const scope = [project, request_id, revision, input.question, evidenceHash, responder.user, responder.executor,
    requiredEffect.step, requiredEffect.reason, review.mode, review.cards.map(c => [c.id, c.label])]
  return createHash('sha256').update(JSON.stringify(scope)).digest('hex')
}

/** @internal Use card order for retries. A primary belongs to the positive set and is never inferred. */
export function normalize(deck: Deck, input: Review): Review | undefined {
  if (!exact(input, ['likes', 'dislikes', 'primary', 'notes', 'reviewAgain', 'verdict'])) return
  const { likes, dislikes, primary, notes, reviewAgain, verdict } = input
  if (!Array.isArray(likes) || !Array.isArray(dislikes) || typeof reviewAgain !== 'boolean' ||
      (notes !== undefined && !text(notes)) || (primary !== undefined && !text(primary)) ||
      (verdict !== undefined && verdict !== 'approve' && verdict !== 'revise')) return

  const index = new Map(deck.cards.map(({ id }, i) => [id, i]))
  const rated = new Set<string>()
  for (const item of likes) {
    if (!exact(item, ['id', 'note']) || !index.has(item.id) || rated.has(item.id) ||
        (item.note !== undefined && !text(item.note))) return
    rated.add(item.id)
  }
  if (primary !== undefined && !rated.has(primary)) return
  if (deck.mode === 'single' && likes.length && primary === undefined) return
  if (verdict === 'approve' && (!likes.length || reviewAgain)) return
  for (const item of dislikes) {
    if (!exact(item, ['id', 'reason']) || !index.has(item.id) || rated.has(item.id) ||
        (item.reason !== undefined && !text(item.reason))) return
    rated.add(item.id)
  }
  const order = (a: { id: string }, b: { id: string }) => index.get(a.id)! - index.get(b.id)!
  return {
    likes: likes.map(({ id, note }) => note === undefined ? { id } : { id, note }).sort(order),
    dislikes: dislikes.map(({ id, reason }) => reason === undefined ? { id } : { id, reason }).sort(order),
    ...(primary !== undefined && { primary }), ...(notes !== undefined && { notes }), reviewAgain,
    ...(verdict !== undefined && { verdict }),
  }
}

/** @internal Refuse a malformed or stale command even when the caller only wants a display. */
export function intact(project: string | undefined, entry: {
  input: Question, optionsHash: string, reviewCommand?: ReviewCommand, command?: unknown
}) {
  const { input, command, reviewCommand: saved, optionsHash } = entry
  if (!input.review || command !== undefined || !text(optionsHash) || reviewHash(project, input) !== optionsHash) return false
  if (saved === undefined) return true
  return !!saved && exact(saved, ['command_id', 'responder', 'receipt', 'optionsHash', 'review']) &&
    text(saved.command_id) && text(saved.receipt) && text(saved.responder) &&
    [input.responder.user, input.responder.executor].includes(saved.responder) && saved.optionsHash === optionsHash &&
    !!saved.review && isDeepStrictEqual(saved.review, normalize(input.review, saved.review))
}
