import { isDeepStrictEqual } from 'node:util'
import { request, type Authority } from '../request/request-service/open.ts'

/** The step a decision blocks in one approved run. */
export type Gate = { project: string, run: string, definition: string, step: string }

/** Link from the saved gate to the exact card and choices used for that revision. */
export type ReviewLink = {
  request_id: string, revision: number, evidenceHash: string, reviewer: string,
} & ({ approvingChoice: string, changesChoices: readonly string[] } | { optionsHash: string })

type Snapshot = Gate & { version: number, stopped?: boolean, grant: string, ref: string, review?: ReviewLink }
type Missing = 'forbidden' | 'unavailable'
type Notice = { project: string, origin: string, topic: string, ref: string }
type Verdict = 'pending' | 'approved' | 'needs_changes'
type Display = { step: string, review: { request_id: string, revision: number, verdict: Verdict } }

/** The host binds both reads to one viewer and project. Serialize the reads with any change of grant. */
export interface GateReader {
  /** Load the current authorized workflow gate. Include its opaque notification reference and grant revision. */
  current(): Snapshot | Missing
  requests: Authority & { readonly project: string }
}

const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function verdict(link: ReviewLink, gate: Gate, requests: Authority): Verdict | Missing {
  const { request_id, revision, evidenceHash, reviewer } = link
  if (![request_id, evidenceHash, reviewer].every(text) || !Number.isSafeInteger(revision) || revision < 1) return 'unavailable'
  // A historical read by pinned revision could resurrect a superseded approval.
  const card = request.read(requests, request_id)
  if (typeof card === 'string') return card
  if (card.request_id !== request_id || card.revision !== revision || card.evidenceHash !== evidenceHash ||
      card.blocking !== true || card.requiredEffect?.step !== gate.step ||
      ![card.responder.user, card.responder.executor].includes(reviewer)) return 'unavailable'
  if ('optionsHash' in link) {
    if ('approvingChoice' in link || 'changesChoices' in link || !card.review ||
        !text(link.optionsHash) || link.optionsHash !== card.optionsHash) return 'unavailable'
    const saved = card.reviewCommand
    if (!saved) return 'pending'
    if (saved.responder !== reviewer) return 'unavailable'
    if (saved.review.verdict === 'revise') return 'needs_changes'
    return saved.review.verdict === 'approve' && saved.review.likes.length && !saved.review.reviewAgain
      ? 'approved' : 'pending'
  }
  const { approvingChoice, changesChoices } = link
  if (card.review || !Array.isArray(changesChoices) || changesChoices.includes(approvingChoice) ||
      ![approvingChoice, ...changesChoices].every(choice => text(choice) && card.options.includes(choice))) return 'unavailable'
  const { command } = card
  if (command === undefined) return 'pending'
  if (command.responder !== reviewer || !text(command.command_id) || !text(command.receipt)) return 'unavailable'
  if (command.choice === approvingChoice) return 'approved'
  return changesChoices.includes(command.choice) ? 'needs_changes' : 'unavailable'
}

/**
 * Project one gate for a snapshot or a workflow/gate-review notice. Retain an opaque gate ref in the
 * journal and re-read on delivery, including replay. Only the current card ID, revision and verdict leave
 * the owner. The result is for display and never releases the step.
 */
export function readGateReview(input: Gate, owner: GateReader, notice?: Notice): Display | Missing {
  try {
    const { project, run, definition, step } = input
    const gate = structuredClone(owner.current())
    if (typeof gate === 'string') return gate === 'forbidden' ? gate : 'unavailable'
    const { review, grant, ref, version } = gate
    const { requests } = owner
    if (!review || (gate.stopped !== undefined && gate.stopped !== false) ||
        ![project, run, definition, step, grant, ref].every(text) ||
        !Number.isSafeInteger(version) || version < 0 || gate.run !== run || gate.definition !== definition ||
        gate.step !== step || gate.project !== project || requests.project !== project) return 'unavailable'
    if (notice !== undefined && (notice.project !== project || notice.origin !== 'workflow' ||
        notice.topic !== 'gate-review' || notice.ref !== ref)) return 'unavailable'

    const result = verdict(review, gate, requests)
    if (result === 'forbidden' || result === 'unavailable') return result
    const latest = owner.current()
    if (typeof latest === 'string') return latest === 'forbidden' ? latest : 'unavailable'
    if (requests.project !== project || !isDeepStrictEqual(gate, latest)) return 'unavailable'
    return { step, review: { request_id: review.request_id, revision: review.revision, verdict: result } }
  } catch {
    return 'unavailable'
  }
}
