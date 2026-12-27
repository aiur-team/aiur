import { isDeepStrictEqual } from 'node:util'
import { decide, type Snapshot } from './decide.ts'

type Target = Pick<Snapshot, 'scope' | 'ref' | 'generation'> & { actor: string }
type Pull = Snapshot['evidence']['prs'][number]
type Revision = Pick<Pull, 'id' | 'base' | 'head'>
type Evidence = Pull & {
  contribution: string | null
  finding?: NonNullable<Pull['finding']> & { contribution: string | null }
}
type Wake = Target & {
  kind: 'wake', attempt: string | null, claimGeneration: string
  pull?: Revision, finding?: string, wait?: string
}
type Control = Target & { key: string, revision: string } & (
  | { kind: 'pause' | 'block', reason: string }
  | { kind: 'resume' | 'unblock', target: string }
)

/** A wake names the original attempt. A release names the exact version of one protected hold. */
export type TicketIntent = Wake | Control

type Receipt = { intent: Control, version: string }
type Notice = {
  kind: 'requestReview' | 'repair', pull: Revision, attempt: string, writer: string,
  claimGeneration: string, wait?: string, findings: string[]
}

/**
 * Current tracker, Runner and code host facts for one incarnation. A contribution identifies
 * the PR's own changes excluding merges of the base. Keep the original receipts and notifications
 * across restarts. A notification proposes work to its owner and never starts a worker.
 */
export type TicketJournal = Omit<Snapshot, 'evidence'> & {
  evidence: Omit<Snapshot['evidence'], 'prs'> & { prs: readonly Evidence[] }
  attempt: string | null, publishedHead: string | null
  wait?: { id: string, attempt: string, claimGeneration: string }
  holds: NonNullable<Snapshot['holds']>
  receipts: Map<string, Receipt>, notifications: Map<string, Notice>
}

type Grant = Target & {
  actions: readonly (Control['kind'] | Notice['kind'] | 'start')[], claimGeneration?: string, expiresAtMs: number
}

function project(current: TicketJournal) {
  const { phase, delivered, coverage, pauses, blockers, runnable, orphaned } = decide(current)
  const held = [...pauses, ...blockers].some(cause => cause.step === undefined)
  return { phase, delivered, coverage, pauses, blockers, held, runnable,
    attempt: current.attempt, disposition: current.evidence.attempt, publishedHead: current.publishedHead,
    wait: current.wait, holds: current.holds,
    orphaned }
}

type Result = {
  status: 'applied' | 'recovered' | 'withheld' | 'uncertain'
  view?: ReturnType<typeof project>, receipt?: Receipt, notification?: string
}

/** Serialize the current facts, authenticated grant and update. Sample atMs under the lock. */
export interface ReconcileAuthority {
  /** Apply once synchronously. Return that decision after commit. Give a never-used revision within this generation or null if unsupported. */
  transact(target: Target, apply: (current: TicketJournal, grant: Grant | null,
    nextRevision: string | null) => Result): Result
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function sameTicket(a: Target, b: Pick<Snapshot, 'scope' | 'ref' | 'generation'>) {
  return a.scope === b.scope && a.ref === b.ref && a.generation === b.generation
}

function control(current: TicketJournal, input: Control, grant: Grant, next: string): Result {
  const { kind, key, actor, revision } = input
  const locked = { status: 'withheld' } as const
  if (!text(key) || !grant.actions.includes(kind)) return locked
  const known = current.receipts.get(key)
  if (known) return isDeepStrictEqual(known.intent, input) ? { status: 'recovered', receipt: known } : locked
  if (revision !== current.revision) return locked
  // Repeated content can have the same hash. A delayed resume must never identify a later pause.
  for (const prior of current.receipts.values())
    if (prior.version === next || prior.intent.revision === next) return locked
  if (Object.values(current.holds).some(hold => hold?.version === next)) return locked
  switch (kind) {
    case 'pause':
    case 'block':
      if (!text(input.reason) || 'target' in input) return locked
      current.holds[kind] = { actor, reason: input.reason, version: next }
      break
    case 'resume':
    case 'unblock': {
      const slot = kind === 'resume' ? 'pause' : 'block'
      if (!text(input.target) || 'reason' in input || current.holds[slot]?.version !== input.target) return locked
      delete current.holds[slot]
      break
    }
    default: return locked
  }
  current.revision = next
  const receipt = { intent: input, version: next }
  current.receipts.set(key, receipt)
  return { status: 'applied', receipt }
}

function inspect(current: TicketJournal, input: Wake, grant: Grant) {
  const { attempt, evidence, publishedHead } = current
  const { pull: requested, claimGeneration } = input
  if (!requested || !text(attempt) || attempt !== input.attempt || !text(claimGeneration) ||
      evidence.confirmedLaunch !== true || !['running', 'waiting', 'stopped'].includes(evidence.attempt) ||
      grant.claimGeneration !== claimGeneration || publishedHead !== requested.head ||
      ![requested.id, requested.head, requested.base].every(text)) return
  const pull = { id: requested.id, head: requested.head, base: requested.base }
  const matches = evidence.prs.filter(pr => pr.id === pull.id)
  const pr = matches[0]
  if (matches.length !== 1 || pr.head !== pull.head || pr.base !== pull.base) return
  const { action, key, runnable, pauses, blockers } = decide({ ...current, evidence: { ...evidence, prs: [pr] } })
  if ((action !== 'requestReview' && action !== 'repair') || !key || !grant.actions.includes(action)) return
  const f = pr.finding
  if (f && (typeof f.handled !== 'boolean' || typeof f.actionable !== 'boolean')) return
  return { action, attempt, key, pr, pull, f, runnable, pauses, blockers }
}

function proposal(current: TicketJournal, input: Wake, grant: Grant): Result {
  const checked = inspect(current, input, grant)
  const locked = { status: 'withheld' } as const
  if (!checked) return locked
  const { actor, claimGeneration } = input
  const { action, attempt, key, pr, pull, f, runnable, pauses, blockers } = checked
  if (action === 'requestReview') {
    if (input.finding !== undefined || input.wait !== undefined) return locked
    // A merge of the base can move the head while leaving the rejected patch intact.
    if (f?.actionable && !f.handled &&
        (!text(f.contribution) || !text(pr.contribution) || f.contribution === pr.contribution)) return locked
    const history = current.notifications.get(key)
    if (history) return history.writer === actor && history.attempt === attempt &&
      history.claimGeneration === claimGeneration ? { status: 'recovered', notification: key } : locked
    current.notifications.set(key, { kind: action, pull, attempt, writer: actor, claimGeneration, findings: [] })
    return { status: 'applied', notification: key }
  }
  const wait = current.wait
  // Finished steps leave the list. A hold requires positive evidence of an independent step.
  if (!wait || !text(wait.id) || wait.id !== input.wait || wait.attempt !== attempt ||
      wait.claimGeneration !== claimGeneration || !f || !text(f.revision) ||
      (input.finding !== undefined && input.finding !== f.revision) ||
      (pauses.length + blockers.length > 0 && (!f.step || !runnable.includes(f.step)))) return locked
  // Every finding for this wait goes to the same writer. Workflow owns resumption.
  const notification = repairKey(current, attempt, wait.id)
  for (const [id, sent] of current.notifications) {
    if (id !== notification && sent.kind === 'repair' && sent.findings.includes(f.revision) &&
        isDeepStrictEqual(sent.pull, pull)) return locked
  }
  const prior = current.notifications.get(notification)
  if (prior) {
    if (prior.writer !== actor || prior.claimGeneration !== claimGeneration ||
        !isDeepStrictEqual(prior.pull, pull)) return locked
    if (!prior.findings.includes(f.revision)) prior.findings.push(f.revision)
    return { status: 'recovered', notification }
  }
  current.notifications.set(notification, { kind: action, pull, attempt, writer: actor, claimGeneration,
    wait: wait.id, findings: [f.revision] })
  return { status: 'applied', notification }
}

function repairKey(ticket: TicketJournal, attempt: string, wait: string) {
  return JSON.stringify([ticket.scope, ticket.ref, ticket.generation, 'repair', attempt, wait])
}

function authorized(input: Target, current: TicketJournal, grant: Grant | null): grant is Grant {
  return !!grant && sameTicket(input, current) && sameTicket(input, grant) && grant.actor === input.actor &&
    Array.isArray(grant.actions) && Number.isSafeInteger(current.atMs) && current.atMs >= 0 &&
    Number.isSafeInteger(grant.expiresAtMs) && current.atMs < grant.expiresAtMs
}

type Turn = { step: string } & (Wake | (Target & { kind: 'start', claimGeneration: string }))

/**
 * Recheck the exact Workflow step against locked ticket and claim facts before offering or
 * admitting a turn. Use the same wait for retries. Workflow and Runner own single admission.
 */
export function mayStartStep(current: TicketJournal, grant: Grant | null, input: Turn): boolean {
  const { scope, ref, generation, actor, step, claimGeneration } = input
  const e = current.evidence
  if (![scope, ref, generation, actor, step, claimGeneration, current.revision].every(text) ||
      !authorized(input, current, grant) || grant.claimGeneration !== claimGeneration ||
      e.complete !== true || e.closed !== false || e.owner !== 'self' || e.granted !== true) return false
  if (input.kind === 'start') {
    const decision = decide(current)
    return current.attempt === null && e.ready === true && e.automatic === true && e.competingOffer === false &&
      e.confirmedLaunch === false && grant.actions.includes('start') &&
      decision.action === 'start' && decision.runnable[0] === step
  }
  if (input.kind !== 'wake') return false
  const checked = inspect(current, input, grant)
  const wait = current.wait
  if (checked?.action !== 'repair' || !checked.runnable.includes(step) ||
      !text(input.finding) || checked.f?.revision !== input.finding || checked.f.step !== step ||
      !wait || !text(wait.id) || wait.id !== input.wait || wait.attempt !== checked.attempt ||
      wait.claimGeneration !== claimGeneration) return false
  const sent = current.notifications.get(repairKey(current, checked.attempt, wait.id))
  return sent?.kind === 'repair' && sent.writer === actor && sent.claimGeneration === claimGeneration &&
    sent.wait === wait.id && sent.attempt === checked.attempt && isDeepStrictEqual(sent.pull, checked.pull) &&
    sent.findings.includes(input.finding)
}

function reconcile(input: TicketIntent, current: TicketJournal, grant: Grant | null, next: string | null): Result {
  if (!authorized(input, current, grant)) return { status: 'withheld' }
  const view = project(current)
  const e = current.evidence
  if (!text(next) || !text(current.revision) || next === current.revision || e.closed !== false ||
      e.granted !== true || e.complete !== true || !['free', 'self', 'other'].includes(e.owner) ||
      !['none', 'queued', 'running', 'waiting', 'stopped'].includes(e.attempt) ||
      e.children.some(child => typeof child !== 'boolean')) return { status: 'withheld', view }
  if (input.kind === 'wake') {
    if (view.held) return { status: 'withheld', view }
    return { ...proposal(current, input, grant), view }
  }
  const answer = control(current, input, grant, next)
  return { ...answer, view: project(current) }
}

/**
 * Reconcile a control or a provider wake against the locked ticket. Only a stored notification
 * requests review or repair. A lost reply is uncertain until an exact retry finds the receipt.
 */
export function reconcileTicket(intent: TicketIntent, authority: ReconcileAuthority): Result {
  const uncertain = { status: 'uncertain' } as const
  try {
    const input = structuredClone(intent)
    const { scope, ref, generation, actor } = input
    if (![scope, ref, generation, actor].every(text)) return { status: 'withheld' }
    let expected: Result | undefined
    let open = true, result: Result
    try {
      result = authority.transact({ scope, ref, generation, actor }, (current, grant, next) => {
        if (!open) return uncertain
        open = false
        const answer = reconcile(input, current, grant, next)
        expected = structuredClone(answer)
        return answer
      })
    } finally {
      open = false
    }
    if (result instanceof Promise) void result.catch(() => {})
    return expected && !('then' in result) && isDeepStrictEqual(result, expected) ? expected : uncertain
  } catch {
    return uncertain
  }
}
