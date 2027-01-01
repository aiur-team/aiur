import { isDeepStrictEqual } from 'node:util'
import { decide, endKey, type Snapshot } from './decide.ts'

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
  claimGeneration: string, repoId?: string, wait?: string, findings: string[]
}

/**
 * Current tracker, Runner and code host facts for one incarnation. A contribution identifies
 * the PR's own changes excluding merges of the base. Keep the original receipts and notifications
 * across restarts. A notification proposes work to its owner and never starts a worker.
 */
export type TicketJournal = Omit<Snapshot, 'evidence'> & {
  /** Stable code host repository ID. Required when saving and receiving an independent review request. */
  repoId?: string
  evidence: Omit<Snapshot['evidence'], 'prs'> & { prs: readonly Evidence[] }
  attempt: string | null, publishedHead: string | null
  wait?: { id: string, attempt: string, claimGeneration: string }
  holds: NonNullable<Snapshot['holds']>
  receipts: Map<string, Receipt>, notifications: Map<string, Notice>
}

type Grant = Target & {
  actions: readonly (Control['kind'] | Notice['kind'] | 'start')[], claimGeneration?: string, repoId?: string, expiresAtMs: number
}

/**
 * The findings saved for this exact repair wait, oldest first. It says nothing about an earlier wait, or that one was sent, read or fixed.
 * An empty list means that no notice is saved for this wait. `current` is what the evidence names now for the pull request of the notice, saved or not.
 * It can be handled already, or belong to an older head.
 */
type Recorded = { findings: string[], notification?: string, current?: string }

// Undefined means not available, and never that there is no finding: another writer or claim, a moved pull request or a damaged record.
function recorded({ attempt, wait, publishedHead, notifications, evidence, ...ticket }: TicketJournal, { actor, claimGeneration }: Grant): Recorded | undefined {
  if (!wait || !text(wait.id) || !text(attempt) || wait.attempt !== attempt || wait.claimGeneration !== claimGeneration || !(notifications instanceof Map)) return
  const notification = repairKey(ticket, attempt, wait.id), notice = notifications.get(notification)
  if (!notifications.has(notification)) return { findings: [] }
  if (notice?.kind !== 'repair' || notice.wait !== wait.id || notice.attempt !== attempt || notice.writer !== actor || notice.claimGeneration !== claimGeneration ||
      !notice.pull || !Array.isArray(notice.findings) || !notice.findings.length || !Array.from(notice.findings).every(text)) return
  const pulls = evidence.prs.filter(pr => pr.id === notice.pull.id), [pr] = pulls
  if (pulls.length !== 1 || publishedHead !== notice.pull.head || pr.head !== notice.pull.head || pr.base !== notice.pull.base) return
  return { notification, findings: [...new Set(notice.findings)], ...(pr.finding && { current: pr.finding.revision }) }
}

function project(current: TicketJournal, grant: Grant) {
  const { phase, delivered, coverage, pauses, blockers, runnable, orphaned } = decide(current)
  const held = [...pauses, ...blockers].some(cause => cause.step === undefined), repair = recorded(current, grant)
  return { phase, delivered, coverage, pauses, blockers, held, runnable,
    attempt: current.attempt, disposition: current.evidence.attempt, publishedHead: current.publishedHead,
    wait: current.wait, holds: current.holds,
    orphaned, ...(repair && { repair }) }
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
  const { action, key, runnable, pauses, blockers, coverage } = decide({ ...current, evidence: { ...evidence, prs: [pr] } })
  if ((action !== 'requestReview' && action !== 'repair') || !key || !grant.actions.includes(action)) return
  const f = pr.finding
  if (f && (typeof f.handled !== 'boolean' || typeof f.actionable !== 'boolean')) return
  if (action === 'requestReview' && (current.repoId !== undefined || grant.repoId !== undefined)) {
    // A changed contribution can fix just one of several findings. Only Workflow settles the round.
    if (!text(current.repoId) || current.repoId !== grant.repoId || !coverage.complete || (f !== undefined &&
        (!f || ![f.head, f.base, f.revision].every(text) || (f.actionable && !f.handled)))) return
  }
  return { action, attempt, key, pr, pull, f, runnable, pauses, blockers }
}

function reviewNotice(repoId: string | undefined, pull: Revision, attempt: string, writer: string, claimGeneration: string): Notice {
  return { kind: 'requestReview', pull, attempt, writer, claimGeneration, findings: [],
    ...(repoId === undefined ? {} : { repoId }) }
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
    const notice = reviewNotice(current.repoId, pull, attempt, actor, claimGeneration)
    if (current.notifications.has(key)) return isDeepStrictEqual(current.notifications.get(key), notice)
      ? { status: 'recovered', notification: key } : locked
    current.notifications.set(key, notice)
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

function repairKey(ticket: Pick<Snapshot, 'scope' | 'ref' | 'generation'>, attempt: string, wait: string) {
  return JSON.stringify([ticket.scope, ticket.ref, ticket.generation, 'repair', attempt, wait])
}

function authorized(input: Target, current: TicketJournal, grant: Grant | null): grant is Grant {
  return !!grant && sameTicket(input, current) && sameTicket(input, grant) && grant.actor === input.actor &&
    Array.isArray(grant.actions) && Number.isSafeInteger(current.atMs) && current.atMs >= 0 &&
    Number.isSafeInteger(grant.expiresAtMs) && current.atMs < grant.expiresAtMs
}

/** Workflow's current receipt for a complete round. The opaque key names its single destination run. */
export type ReviewHandoff = Pick<Snapshot, 'scope' | 'ref' | 'generation'> & {
  repoId: string, claimGeneration: string, definition: string, step: string, pull: Revision,
  round: number, notification: string, writer: string, reviewer: string, key: string
}

/** Independently authenticated permission to read this exact round as the named reviewer. */
export type ReviewGrant = {
  actor: string, role: 'review', readOnly: true, expiresAtMs: number, handoff: ReviewHandoff
}

// A saved notice cannot fill gaps in the controls reloaded at admission.
function readableControls({ holds, deferrals = [], evidence }: TicketJournal) {
  const natural = (n: number) => Number.isSafeInteger(n) && n >= 0
  const named = (hold: NonNullable<typeof holds.block>) =>
    text(hold?.version) && text(hold.actor) && text(hold.reason)
  if (typeof holds !== 'object' || Array.isArray(holds)) return false
  const { pause, block, timed } = holds
  if ((pause !== undefined && !named(pause)) || (block !== undefined && !named(block)) ||
      (timed !== undefined && (!named(timed) || !natural(timed.untilMs) || typeof timed.ownerExited !== 'boolean'))) return false
  if (!Array.isArray(deferrals) || !Array.from(deferrals).every(hold =>
    named(hold) && (hold.step === undefined || text(hold.step)) && natural(hold.reviewAtMs) &&
    endKey(hold.end) && natural(hold.priority?.rank) && text(hold.priority.decision))) return false
  return Array.from(evidence.steps).every(step => {
    if (!text(step?.id) || (step.paused !== undefined && !text(step.paused)) ||
        (step.deferred !== undefined && !text(step.deferred)) ||
        (step.deferredUntilMs !== undefined && (!step.deferred || !natural(step.deferredUntilMs)))) return false
    const { requests = [] } = step
    return Array.isArray(requests) && Array.from(requests).every(q =>
      text(q?.id) && typeof q.required === 'boolean' && typeof q.answered === 'boolean')
  })
}

/**
 * Recheck under the destination lock. Supply the current writer claim and a separate read-only grant.
 * An unreadable request or deferral withholds review. A valid hold on another step stays local.
 * @param handoff - Read afresh from Workflow. Supply null for a held, stale or incomplete round.
 * @param requested - The original request, including the saved Ticket notification key.
 * @returns The one Workflow run key or null. This check never reserves, starts or transfers ownership.
 */
export function reviewerKey(current: TicketJournal, writer: Grant | null, grant: ReviewGrant | null,
  handoff: ReviewHandoff | null, requested: ReviewHandoff): string | null {
  if (!current?.holds || !(current.notifications instanceof Map) ||
      !handoff || !grant || grant.role !== 'review' || grant.readOnly !== true ||
      grant.actor !== handoff.reviewer || handoff.writer === handoff.reviewer ||
      !Number.isSafeInteger(grant.expiresAtMs) || current.atMs >= grant.expiresAtMs ||
      !isDeepStrictEqual(handoff, requested) || !isDeepStrictEqual(handoff, grant.handoff)) return null
  const { scope, ref, generation, repoId, claimGeneration, definition, step, round, notification, key, pull } = handoff
  if (![scope, ref, generation, repoId, claimGeneration, definition, step, notification, key,
    handoff.writer, handoff.reviewer, current.revision].every(text) ||
      !Number.isSafeInteger(round) || round < 1 || current.repoId !== repoId) return null
  const { evidence: e, wait, attempt } = current
  const input = { kind: 'wake', scope, ref, generation, actor: handoff.writer, claimGeneration, pull, attempt } as const
  if (!authorized(input, current, writer) || e?.complete !== true || e.closed !== false ||
      e.owner !== 'self' || e.granted !== true || e.competingOffer !== false || e.proof !== null ||
      ![e.prs, e.children, e.steps, e.labels].every(Array.isArray) ||
      !Array.from(e.prs).every(pr => text(pr?.id)) || !readableControls(current) ||
      !Array.from(e.labels).every(text) ||
      !Array.from(e.children).every(child => typeof child === 'boolean') ||
      (e.attempt !== 'stopped' && !(e.attempt === 'waiting' && wait)) ||
      (wait && (!text(wait.id) || wait.attempt !== attempt || wait.claimGeneration !== claimGeneration))) return null
  const checked = inspect(current, input, writer)
  if (checked?.action !== 'requestReview' || checked.key !== notification ||
      [...checked.pauses, ...checked.blockers].some(hold => hold.step === step)) return null
  const expected = reviewNotice(repoId, checked.pull, checked.attempt, handoff.writer, claimGeneration)
  return isDeepStrictEqual(current.notifications.get(notification), expected) ? key : null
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
  const view = project(current, grant)
  const e = current.evidence
  if (!text(next) || !text(current.revision) || next === current.revision || e.closed !== false ||
      e.granted !== true || e.complete !== true || !['free', 'self', 'other'].includes(e.owner) ||
      !['none', 'queued', 'running', 'waiting', 'stopped'].includes(e.attempt) ||
      e.children.some(child => typeof child !== 'boolean')) return { status: 'withheld', view }
  if (input.kind === 'wake') {
    if (view.held) return { status: 'withheld', view }
    const answer = proposal(current, input, grant)
    // The answer that saves a finding shows it, too.
    return { ...answer, view: project(current, grant) }
  }
  const answer = control(current, input, grant, next)
  return { ...answer, view: project(current, grant) }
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
