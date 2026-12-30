import { createHash } from 'node:crypto'
import type { OutcomeStep, PromiseSet } from './acceptance.ts'
import { decide } from './decide.ts'
import type { TicketJournal } from './reconcile.ts'

type Request = OutcomeStep & { attempt: string, actor: string }
type Audience = { recipient: string, destination: string }
type Binding = PromiseSet['steps'][number] & Audience & { attempt: string, claimGeneration: string }
type Ticket = Pick<TicketJournal, 'scope' | 'ref' | 'generation'>

/**
 * The complete list of saved outcome links at this ticket revision. Bind the attempt and audience before launch.
 * Retain unsettled, withdrawn and replaced links to check the original destination across retries.
 * Join the current attempt report from Runner and the work owners. Use null for an unavailable report or
 * unconfirmed stop. Null progress, branch and claim generation in a complete report mean confirmed absence.
 * Use the work key as the step ID and give only opaque references visible to the authorized reader.
 */
export type PromiseJournal = TicketJournal & {
  promises: readonly Binding[]
  report: Ticket & { attempt: string, revision: string, claimGeneration: string | null, stop: 'interrupted' | 'spending' | null,
    progress: string | null, branch: string | null } | null
}

/** Read permission for this actor and exact step. Notification needs a separate permission for its original destination. */
export type PromiseGrant = Request & Audience & { revision: string, expiresAtMs: number, notify: boolean }

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const reference = (value: unknown) => text(value) ? value : null
const sameTicket = (a: Ticket, b: Ticket) => a.scope === b.scope && a.ref === b.ref && a.generation === b.generation
const sameStep = (a: Request, b: OutcomeStep & { attempt: string }) => sameTicket(a, b) && a.outcome === b.outcome &&
  a.version === b.version && a.workKey === b.workKey && a.attempt === b.attempt

function authorizedBinding(input: Request, current: PromiseJournal, grant: PromiseGrant) {
  const { scope, ref, generation, actor, attempt, outcome, workKey, version } = input
  const { revision, atMs, evidence, promises } = current
  if (![scope, ref, generation, actor, attempt, outcome, workKey, revision].every(text) ||
      !Number.isSafeInteger(version) || version < 1 || !sameTicket(input, current) || current.attempt !== attempt ||
      !sameStep(input, grant) || grant.actor !== actor || grant.revision !== revision || evidence.granted !== true ||
      !Number.isSafeInteger(atMs) || atMs < 0 || !Number.isSafeInteger(grant.expiresAtMs) || atMs >= grant.expiresAtMs) return
  const matches = promises.filter(row => sameStep(input, row))
  if (matches.length !== 1 || matches[0].status !== 'active') return
  const { recipient, destination } = matches[0]
  if (!text(recipient) || !text(destination) || recipient !== grant.recipient || destination !== grant.destination) return
  for (const row of promises) {
    if (!sameTicket(row, input)) continue
    if (row.attempt === attempt && row.recipient === recipient && row.destination !== destination) return
    if (row.status !== 'active' || row.outcome !== outcome) continue
    if (row.version !== version || (row.workKey === workKey && row.attempt !== attempt)) return
  }
  return matches[0]
}

function gap(current: PromiseJournal, binding: Binding, complete: boolean) {
  const { evidence: e, report, publishedHead } = current
  if (!report) return 'attempt'
  if (!sameTicket(current, report) || report.attempt !== current.attempt || report.revision !== current.revision) return 'stale'
  if (e.confirmedLaunch !== true || e.attempt !== 'stopped' ||
      (report.stop !== 'interrupted' && report.stop !== 'spending')) return 'attempt'
  const known = e.owner === 'free' ? report.claimGeneration === null :
    e.owner === 'self' && report.claimGeneration === binding.claimGeneration
  if (!known || !text(binding.claimGeneration) || e.competingOffer !== false) return 'claim'
  if (!complete || e.complete !== true || !e.steps.some(step => step.id === binding.workKey) ||
      Array.from(e.children).some(child => typeof child !== 'boolean') ||
      [report.progress, report.branch, publishedHead].some(id => id !== null && !text(id))) return 'coverage'
  if (e.closed !== false || e.proof !== null || e.prs.some(pr => pr.state === 'merged')) return 'settlement'
  if (new Set(e.prs.map(pr => pr.id)).size !== e.prs.length ||
      e.prs.some(pr => pr.head !== publishedHead || !['checks', 'review', 'readyForReview'].includes(pr.state))) return 'pull'
}

/**
 * Read one promise under current authority. Keep the journal and grants pinned through disclosure.
 * Ticket-wide gaps and this step's unknown prerequisites hold recovery. Other steps' prerequisites do not.
 * @returns No details when withheld. Unresolved work stays held. A queue entry describes work left
 * for the recipient. Neither it nor the stable notice reference changes the ticket or starts a worker.
 */
export function recoverPromise(input: Request, current: PromiseJournal, grant: PromiseGrant | null) {
  const binding = grant && authorizedBinding(input, current, grant)
  if (!binding) return { status: 'withheld' } as const
  const { evidence, report } = current
  const { scope, ref, generation, attempt, recipient, destination } = binding
  const prs = evidence.prs.filter(pr => [pr?.id, pr?.head, pr?.base].every(text))
  // Keep every ID for decide's identity check. This projection is only for the selected read, never for dispatch.
  const steps = Array.from(evidence.steps, step => step?.id === binding.workKey ? step :
    { id: reference(step?.id) ?? '', prerequisiteCoverage: 'complete' as const, prerequisites: [] })
  const complete = evidence.complete === true && prs.length === evidence.prs.length
  const checked = { ...current, evidence: { ...evidence, steps, prs, complete } }
  const { phase, pauses, blockers, coverage } = decide(checked)
  const reason = gap(checked, binding, coverage.complete)
  const facts = reason === 'stale' ? null : report
  const progress = reference(facts?.progress), branch = reference(facts?.branch), publishedHead = reference(current.publishedHead)
  const pulls = prs.map(({ id, head, base }) => ({ id, head, base }))
  const applies = ({ step }: { step?: string }) => step === undefined || step === binding.workKey
  const paused = pauses.some(applies), blocked = blockers.some(applies), spending = facts?.stop === 'spending'
  const retained = pulls.length ? 'pull' : branch || publishedHead ? 'branch' : progress ? 'progress' : null
  const disposition = ['none', 'queued', 'running', 'waiting', 'stopped'].includes(evidence.attempt) ? evidence.attempt : 'unknown'
  const view = { phase, attempt, disposition, paused, blocked, spending, progress, branch, publishedHead, pulls }
  if (reason) return { ...view, status: 'unresolved', reason, held: true, work: retained ?? 'unknown' } as const
  // One interruption can affect several promises of the same recipient. Neither the reader nor a new revision creates a new message.
  const messageId = createHash('sha256').update(JSON.stringify(['interrupted', scope, ref, generation, attempt, recipient])).digest('hex')
  return { ...view, status: 'interrupted', held: paused || blocked || spending, work: retained ?? 'queued',
    ...(grant.notify === true && { notice: { messageId, recipient, destination } }) } as const
}
