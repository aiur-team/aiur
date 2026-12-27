import { advanceTurn, type Draft, type Turn, type VerifiedActor } from './turn.ts'

type Owner = Turn['owner']
type Pending = Extract<Turn, { phase: 'pending' }>
type Response = Readonly<{ request_id: string, revision: number, choice: string, key: string }>
type Command = Readonly<{
  command_id: string, request_id: string, revision: number, choice: string, responder: string, receipt: string
}>

/** Owner-authenticated proof. A visible winner without the matching responder and key is insufficient. */
export type ReceiptProof = Readonly<{
  owner: Owner, key: string, submission: 'matched' | 'unknown', command: Command
}>

type Reply = ReceiptProof | 'forbidden' | 'unavailable' | 'invalid' | 'conflict' | 'stale' | null

/** One private, durable turn. The host authenticates the actor independently on each access. */
export interface TurnHost {
  /** Supply fresh authority. Attest a gesture only for this exact client confirmation. */
  actor(): VerifiedActor
  /** Read the current immutable snapshot of the same turn, including any unresolved intent. */
  load(): Promise<Turn>
  /** Atomically compare every field and durably replace the editing turn once. Never reuse a version. */
  save(expected: Turn, pending: Pending): Promise<boolean>
  service?: {
    /** Invoke request.respond once in the original scope. Check current permission at commit. */
    respond(owner: Owner, response: Response): Promise<Reply>
    /** Read only. Attest a match only from a scoped owner receipt for the actor, key and payload. */
    lookup(owner: Owner, response: Response): Promise<Reply>
  }
}

type Result = 'unknown' | 'offline' | 'stale' | 'denied' | 'ambiguous' | 'conflict'
  | { status: 'accepted', command: Command }
  | { status: 'conflict', winner: Pick<Command, 'command_id' | 'choice'> }

const named = (s: unknown) => typeof s === 'string' && s.trim().length > 0
const same = (a: Owner, b: Owner) => a.account === b.account && a.project === b.project && a.actor === b.actor

function allowed(actor: VerifiedActor, owner: Owner) {
  return actor.permitted === true && actor.origin === 'client' && actor.serviceAvailable === true && same(actor, owner)
}

function unchanged(stored: Turn, pending: Pending) {
  if (stored.phase !== 'pending' || stored.operationId !== pending.operationId || !same(stored.owner, pending.owner)) return false
  const a = stored.draft, b = pending.draft
  return a.turnId === b.turnId && a.version === b.version && a.text === b.text && a.target === b.target &&
    a.requestId === b.requestId && a.requestRev === b.requestRev && a.choice === b.choice && a.evidenceHash === b.evidenceHash
}

function responseFor(state: Pending): Response | undefined {
  const { account, project, actor } = state.owner
  const { turnId, version, text, target, requestId, requestRev, choice, evidenceHash } = state.draft
  const key = state.operationId
  if (![account, project, actor, turnId, text, target, evidenceHash].every(named) || !Number.isSafeInteger(version) ||
      version < 1 || !requestId || !named(requestId) || !choice || !named(choice) || requestRev === undefined ||
      !Number.isSafeInteger(requestRev) || requestRev < 1 ||
      key !== JSON.stringify(['voice', account, project, actor, turnId, version])) return
  return Object.freeze({ request_id: requestId, revision: requestRev, choice, key })
}

function resolve(reply: Reply, owner: Owner, response: Response): Result {
  if (!reply || typeof reply !== 'object') return 'unknown'
  const { submission, key, owner: scope } = reply
  if (submission !== 'matched' || !same(scope, owner) || !named(key)) return 'unknown'
  const { command_id, receipt, request_id, revision, choice, responder } = reply.command
  if (response.request_id !== request_id || response.revision !== revision || owner.actor !== responder ||
      ![command_id, receipt, choice].every(named)) return 'unknown'
  if (key !== response.key) {
    if (response.choice !== choice) return { status: 'conflict', winner: { command_id, choice } }
    return 'unknown'
  }
  if (response.choice !== choice) return 'unknown'
  return { status: 'accepted', command: { command_id, request_id, revision, choice, responder, receipt } }
}

/**
 * Confirm the current draft once, or recover an already saved submission without issuing another response.
 * @param event - Exact reviewed client draft or an explicit read of the unresolved intent.
 * @param host - Serialized turn storage and the authenticated Request owner. Owner calls must have a deadline.
 * @returns An acceptance receipt only, never a claim of execution. Keep unknown intents pending.
 * A conflict requires fresh review. Missing service before confirmation leaves the text editable.
 */
export async function submitConfirmedTurn(event: { kind: 'confirm', draft: Draft } | { kind: 'recover' }, host: TurnHost):
  Promise<Result> {
  try {
    const review = event.kind === 'confirm' ? { ...event.draft } : undefined
    const initial = { ...host.actor() }
    if (!initial.permitted || initial.origin !== 'client') return review ? 'denied' : 'unknown'
    const state = await host.load()
    if (!same(initial, state.owner)) return review ? 'denied' : 'unknown'
    const service = host.service
    if (!service || typeof service.lookup !== 'function' || (review && typeof service.respond !== 'function') ||
        !allowed(initial, state.owner)) return state.phase === 'pending' ? 'unknown' : 'offline'

    let pending: Pending
    if (review) {
      const next = advanceTurn(state, { kind: 'confirm', draft: review }, initial)
      if (typeof next === 'string') return next
      if (next.effect !== 'submit' || !allowed(host.actor(), next.state.owner)) return 'denied'
      pending = next.state
      if (await host.save(state, pending) !== true) return 'unknown'
      if (!unchanged(await host.load(), pending)) return 'unknown'
    } else {
      if (event.kind !== 'recover' || state.phase !== 'pending') return 'stale'
      pending = { ...state, owner: { ...state.owner }, draft: { ...state.draft } }
    }

    const { account, project, actor } = pending.owner
    const owner = Object.freeze({ account, project, actor })
    const response = responseFor(pending)
    if (!response || !allowed(host.actor(), owner)) return 'unknown'
    if (review) {
      let reply: Reply
      try {
        reply = await service.respond(owner, response)
      } catch {
        reply = null
      }
      if (!unchanged(await host.load(), pending) || !allowed(host.actor(), owner)) return 'unknown'
      if (reply === 'conflict' || reply === 'stale') return 'conflict'
      if (reply === 'forbidden' || reply === 'invalid') return 'unknown'
      if (reply && reply !== 'unavailable') return resolve(reply, owner, response)
    }
    const proof = await service.lookup(owner, response)
    if (!unchanged(await host.load(), pending) || !allowed(host.actor(), owner)) return 'unknown'
    return resolve(proof, owner, response)
  } catch {
    return 'unknown'
  }
}
