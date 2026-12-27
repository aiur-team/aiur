import { isDeepStrictEqual } from 'node:util'
import { decide, type Snapshot } from './decide.ts'

type Ticket = Pick<Snapshot, 'scope' | 'ref' | 'generation' | 'revision'>
type Writer = { holder: string, claimGeneration: string }
type Pull = Snapshot['evidence']['prs'][number]
type Member = Pick<Pull, 'id' | 'base' | 'head'> & { commit: string }

/** A verified decision for the exact scope and incarnation, including every required child revision. */
export type TerminalProof = Ticket & { id: string } & (
  | { kind: 'merged', target: string, members: readonly Member[], children: readonly Ticket[] }
  | { kind: 'noChange', children: readonly Ticket[] }
  | { kind: 'cancelled' }
)

/** Bind one operation key to the original proof, tracker revision and independent claim generation. */
export type CloseIntent = Ticket & Writer & { key: string, proof: TerminalProof }

type Receipt = { intent: CloseIntent, revision: string }

/**
 * Fresh facts from the tracker, claim authority and proof owner. Use null for missing evidence.
 * Count unpublished required edits even when their worker is offline. Track post-landing checks
 * separately from ticket acceptance and include protected ticket controls in held.
 */
export type CloseRecord = Ticket & {
  atMs: number, conditional: boolean, target: string, held: boolean | null,
  accepted: boolean | null, unpublished: boolean | null, postLanding: 'passed' | 'failed' | 'unverified'
  grant: (Ticket & Writer & { expiresAtMs: number, action: 'close' | 'cancel' }) | null
  evidence: Omit<Snapshot['evidence'], 'children' | 'proof' | 'prs'> & {
    children: readonly (Ticket & { closed: boolean | null, delivered: boolean | null })[]
    proof: TerminalProof | null
    prs: readonly (Pull & { commit?: string })[]
  }
  receipt?: Receipt
}

/** Authenticate each call independently. Never translate a conditional change to a blind write. */
export interface CloseStore {
  /** Read the current ticket and its committed receipt, or null when unavailable. */
  read(ticket: Ticket): CloseRecord | null
  /** Call apply once synchronously under the lock with a fresh revision. Commit before returning. */
  transact(ticket: Ticket, apply: (current: CloseRecord, nextRevision: string) => void): void
}

type Result =
  | { status: 'Done', delivered: boolean, receipt: Receipt, postLanding: CloseRecord['postLanding'] }
  | { status: 'withheld' | 'uncertain', delivered: null }

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function matches(expected: Ticket, current: Ticket) {
  return expected.ref === current.ref && expected.scope === current.scope &&
    expected.generation === current.generation && expected.revision === current.revision
}

function read(tracker: CloseStore, ticket: Ticket): CloseRecord | null {
  const current = tracker.read({ ...ticket })
  if (current instanceof Promise) void current.catch(() => {})
  return current && !('then' in current) ? current : null
}

function childrenMatch(parent: Ticket, expected: readonly Ticket[], observed: CloseRecord['evidence']['children']) {
  if (expected.length !== observed.length) return false
  const key = (t: Ticket) => JSON.stringify([t.scope, t.ref])
  const byTicket = new Map(observed.map(c => [key(c), c]))
  for (const child of expected) {
    if (![child.scope, child.ref, child.generation, child.revision].every(text)) return false
    if (key(child) === key(parent)) return false
    const actual = byTicket.get(key(child))
    if (!actual || !matches(child, actual) || actual.closed !== true || actual.delivered !== true) return false
    byTicket.delete(key(child))
  }
  return true
}

function landed(members: readonly Member[], pulls: CloseRecord['evidence']['prs']) {
  if (!members.length || members.length !== pulls.length) return false
  const byId = new Map(pulls.map(pr => [pr.id, pr]))
  for (const member of members) {
    const { id, head, base, commit } = member
    if (![id, head, base, commit].every(text)) return false
    const pr = byId.get(id)
    if (!pr || pr.state !== 'merged' || pr.head !== head || pr.base !== base || pr.commit !== commit) return false
    byId.delete(id)
  }
  return true
}

function supported(proof: TerminalProof, current: CloseRecord) {
  const { evidence, target } = current
  if (!isDeepStrictEqual(proof, evidence.proof) || evidence.complete !== true) return false
  if (proof.kind === 'cancelled') return true
  if (current.accepted !== true || current.unpublished !== false || current.held !== false ||
      (evidence.attempt !== 'none' && evidence.attempt !== 'stopped') ||
      !childrenMatch(current, proof.children, evidence.children)) return false
  if (proof.kind === 'merged') {
    if (!text(target) || proof.target !== target || !landed(proof.members, evidence.prs)) return false
  } else if (proof.kind !== 'noChange' || evidence.prs.length) return false
  const view = decide({ ...current, evidence: { ...evidence, proof: proof.kind,
    children: evidence.children.map(child => child.delivered) } })
  return evidence.closed ? view.delivered === true && !view.pauses.length && !view.blockers.length : view.action === 'close'
}

function authorized(intent: CloseIntent, current: CloseRecord) {
  const { grant, atMs, evidence } = current
  return current.conditional === true && matches(intent, current) && !current.receipt &&
    evidence.closed === false && evidence.granted === true && grant !== null && matches(intent, grant) &&
    grant.holder === intent.holder && grant.claimGeneration === intent.claimGeneration &&
    Number.isSafeInteger(atMs) && atMs >= 0 && Number.isSafeInteger(grant.expiresAtMs) &&
    grant.expiresAtMs > atMs && grant.action === (intent.proof.kind === 'cancelled' ? 'cancel' : 'close') &&
    evidence.owner === 'self' && ['none', 'queued', 'running', 'waiting', 'stopped'].includes(evidence.attempt) &&
    supported(intent.proof, current)
}

function confirm(intent: CloseIntent, current: CloseRecord | null, proposedRevision?: string): Result {
  const receipt = current?.receipt
  if (!current || current.evidence.closed !== true || !receipt || !isDeepStrictEqual(receipt.intent, intent) ||
      !text(receipt.revision) || receipt.revision === intent.revision ||
      (proposedRevision !== undefined && receipt.revision !== proposedRevision) ||
      !matches({ ...intent, revision: receipt.revision }, current) || !supported(intent.proof, current))
    return { status: 'uncertain', delivered: null }
  return { status: 'Done', delivered: intent.proof.kind !== 'cancelled', receipt: structuredClone(receipt),
    postLanding: current.postLanding }
}

/** Apply at most one conditional closure. Report delivery only after matching tracker readback. */
export function closeIfCurrent(request: CloseIntent, tracker: CloseStore): Result {
  const withheld = { status: 'withheld', delivered: null } as const
  const uncertain = { status: 'uncertain', delivered: null } as const
  try {
    const intent = structuredClone(request)
    const { scope, ref, generation, revision, holder, claimGeneration, key, proof } = intent
    const ticket = { scope, ref, generation, revision }
    if (![scope, ref, generation, revision, holder, claimGeneration, key, proof?.id].every(text) ||
        !matches(ticket, proof)) return withheld
    const before = read(tracker, ticket)
    if (!before || before.evidence.closed) return confirm(intent, before)
    if (!authorized(intent, before)) return withheld
    const { atMs } = before
    let open = true
    let proposedRevision: string | undefined
    let reply: unknown
    try {
      reply = tracker.transact({ ...ticket }, (current, next) => {
        if (!open) return
        open = false
        if (!text(next) || next === revision || current.atMs < atMs || !authorized(intent, current)) return
        current.evidence.closed = true
        current.revision = next
        current.receipt = { intent: structuredClone(intent), revision: next }
        proposedRevision = next
      })
    } catch {
      // A transport failure can follow a successful commit. Only readback can settle it.
    } finally {
      open = false
    }
    if (reply instanceof Promise) void reply.catch(() => {})
    if (reply !== undefined || !proposedRevision) return uncertain
    return confirm(intent, read(tracker, ticket), proposedRevision)
  } catch {
    return uncertain
  }
}
