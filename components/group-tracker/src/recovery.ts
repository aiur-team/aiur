import { isDeepStrictEqual as same } from 'node:util'
import { read, type Page } from './tracker.ts'
import type { ChangeResult, HistoryItem } from './github.ts'
import { currentGrant, type Grant, type SavedPage, type Viewer } from './pages.ts'
/** @internal Expose the public page operations documented in pages.ts through the recovery entry. */
export { savePage, viewPage, type Grant, type SavedPage, type Viewer } from './pages.ts'

type Request = Parameters<typeof read>[0]
type Ticket = Extract<Awaited<ReturnType<typeof read>>, { kind: 'ok' }>
/** Remove one control at its observed application, or propose a new ticket. */
export type Change = { do: 'remove label', label: string } | { do: 'create', title: string }
/** The original grant, ticket incarnation and operation key accompany the conditional label event ID. */
export type ControlIntent = Viewer & {
  grant: Grant, key: string, nativeId: string, generation: string, revision: string, label: string, expectedRevision: string
}
/** A single installed adapter. Its transport must check current authority at the destination. */
export type Adapter = {
  fetchPage(request: Request, current: () => boolean): Promise<Page | null>
  /** Only offer this for a conditional operation. Check current immediately before sending. */
  removeControl?(edit: ControlIntent, current: () => boolean): Promise<ChangeResult>
  /** Return original evidence, including the exact intent the destination accepted. */
  receipt?(edit: ControlIntent): Promise<{ edit: ControlIntent, receipt: string } | undefined>
}
type Input = {
  account: string, grant: Grant, request: Request, revision: string, generation?: string, change: Change
}
type Operation = Input & {
  edit?: ControlIntent, state: 'sent' | 'changed' | 'stale' | 'moved' | 'proposal', receipt?: string
}
/** One journal for all hosts and grants, initially an empty map and an empty array. */
export type Records = { operations: Map<string, Operation>, pages: (SavedPage & { next?: string })[] }
/** Trusted caller bindings. A local process cache cannot coordinate independent writers. */
export type Desk = {
  /** The currently authenticated account. */
  account(): string
  /** Current local read grant for this exact project. Return undefined on revocation or uncertainty. */
  grant(account: string, project: string, provider: string, instance: string): Grant | undefined
  /** Bind this caller's authorized transport. A missing adapter gives no access. */
  adapter(provider: string, account: string, instance: string, project: string): Adapter | undefined
  /** Serialize decisions, durably save before returning and roll back on throw. Never hold a lock across a remote call. */
  transact<T>(change: (records: Records) => T): T
}
/** A live read bound to the authenticated grant and ticket that supplied its revision. */
export type Inspection = { kind: 'ok', account: string, grant: Grant, request: Request, ticket: Ticket }
/** Only changed confirms this write. Moved means the label changed, without attributing it to this caller. */
export type Outcome = { kind: 'changed' | 'moved' | 'stale' | 'uncertain' | 'proposal', key: string, target: string, receipt?: string } |
  { kind: 'conflict' | 'busy' | 'other account' | 'inaccessible' | 'unknown' }

function denied(desk: Desk, { account, grant, request }: Pick<Input, 'account' | 'grant' | 'request'>) {
  if (desk.account() !== account) return { kind: 'other account' } as const
  if (grant === undefined || currentGrant(desk, { ...request, account }) !== grant) return { kind: 'inaccessible' } as const
}

/** Read one ticket live for a decision. A saved dashboard page is never substituted here. */
export async function inspectTarget(desk: Desk, request: Request): Promise<Inspection |
  { kind: 'not installed' | 'inaccessible' | 'unmapped' | 'other account' }> {
  const account = desk.account(), asked = structuredClone(request)
  const { provider, instance, project } = asked
  const adapter = desk.adapter(provider, account, instance, project)
  if (!adapter) return { kind: 'not installed' }
  const grant = currentGrant(desk, { account, provider, instance, project })
  if (grant === undefined) return { kind: 'inaccessible' }
  const bound = { account, grant, request: asked }
  const ticket = await read(asked, query => adapter.fetchPage(query, () => !denied(desk, bound)))
  return denied(desk, bound) ?? (ticket.kind === 'ok' ? { kind: 'ok', ...bound, ticket } : { kind: ticket.kind })
}

function labelEvents(ticket: Ticket, label: string) {
  if (ticket.coverage.history !== 'complete') return
  const history = (ticket.history ?? []) as HistoryItem[]
  return history.filter(item => (item.event === 'labeled' || item.event === 'unlabeled') &&
    item.label?.toLowerCase() === label.toLowerCase())
}

function targetOf({ provider, instance, project, nativeId }: Pick<Request, 'provider' | 'instance' | 'project' | 'nativeId'>) {
  return JSON.stringify([provider, instance, project, nativeId])
}
function outcome(key: string, saved: Operation): Outcome {
  return { kind: saved.state === 'sent' ? 'uncertain' : saved.state, key, target: targetOf(saved.request),
    ...(saved.receipt && { receipt: saved.receipt }) }
}

// A late acknowledgement may identify a previously unattributed change. It can never replace a confirmed answer.
function settle(desk: Desk, edit: ControlIntent, state: Operation['state'], receipt?: string): Outcome {
  return desk.transact(({ operations }) => {
    const latest = operations.get(edit.key)
    if (!latest || !same(latest.edit, edit)) return { kind: 'unknown' }
    if (latest.state === 'sent' || (latest.state === 'moved' && state === 'changed')) {
      latest.state = state
      if (receipt) latest.receipt = receipt
    }
    return outcome(edit.key, latest)
  })
}

/**
 * Resolve the original edit from any host without sending a mutation.
 * @param key - The stable operation key saved before transmission.
 */
export async function recoverUpdate(desk: Desk, key: string): Promise<Outcome> {
  const saved = desk.transact(({ operations }) => structuredClone(operations.get(key)))
  if (!saved) return { kind: 'unknown' }
  const refusal = denied(desk, saved)
  if (refusal) return refusal
  const { account, request, edit } = saved
  const { provider, instance, project } = request
  const adapter = desk.adapter(provider, account, instance, project)
  const pending = edit && (saved.state === 'sent' || saved.state === 'moved')
  let proof
  if (pending && adapter?.receipt) {
    try { proof = await adapter.receipt(structuredClone(edit)) }
    catch { /* A missing receipt cannot establish whether the label changed. */ }
  }
  const revoked = denied(desk, saved)
  if (revoked) return revoked
  // Keep exact receipts before a fallible read, but disclose them only for the same grant and incarnation.
  const proven = edit && proof && same(proof.edit, edit) && typeof proof.receipt === 'string' && proof.receipt.trim()
    ? settle(desk, edit, 'changed', proof.receipt) : undefined
  const interrupted = proven && denied(desk, saved)
  if (interrupted) return interrupted
  const now = await inspectTarget(desk, request)
  const blocked = denied(desk, saved)
  if (blocked) return blocked
  if (now.kind !== 'ok') return { kind: 'inaccessible' }
  if (now.ticket.generation !== saved.generation) {
    if (!now.ticket.generation && edit) return { kind: 'uncertain', key, target: now.ticket.ref }
    return { kind: 'stale', key, target: now.ticket.ref }
  }
  if (proven) return proven
  if (!pending) return outcome(key, saved)
  const history = labelEvents(now.ticket, edit.label)
  const moved = history?.some(item => item.id === edit.expectedRevision && item.event === 'labeled') &&
    history.at(-1)?.id !== edit.expectedRevision
  const settled = settle(desk, edit, moved ? 'moved' : 'sent')
  return denied(desk, saved) ?? settled
}

// A second key or a replacement grant must not bypass the barrier on the same label application.
function duplicate(records: Records, edit: ControlIntent) {
  for (const [key, other] of records.operations) {
    const prior = other.edit
    if (!prior || other.state === 'stale' || other.state === 'proposal') continue
    if (targetOf(prior) === targetOf(edit) && prior.expectedRevision === edit.expectedRevision &&
        prior.label.toLowerCase() === edit.label.toLowerCase()) {
      if (prior.account !== edit.account || prior.grant !== edit.grant || prior.generation !== edit.generation)
        return { kind: 'busy' } as const
      return outcome(key, other)
    }
  }
}

/**
 * Submit one conditional removal from a live inspection, or keep a proposal when the adapter cannot guard it.
 * @param key - Reuse this key for the same decision on every host. An uncertain result never authorizes a retry.
 */
export async function updateTarget(desk: Desk, seen: Inspection, change: Change, key: string): Promise<Outcome> {
  if (!key.trim()) throw new TypeError('Name the operation')
  const { account, grant, request, ticket } = structuredClone(seen)
  const { revision, generation, ref: target } = ticket
  const wanted: Input = { account, grant, request, revision, generation, change: structuredClone(change) }
  const refusal = denied(desk, wanted)
  if (refusal) return refusal
  const before = wanted.change.do === 'remove label' ? labelEvents(ticket, wanted.change.label) : undefined
  const original = before?.at(-1)
  function known({ operations }: Records) {
    const saved = operations.get(key)
    if (!saved) return
    const { account, grant, request, revision, generation, change, edit } = saved
    if (account === wanted.account && grant !== wanted.grant) return { kind: 'inaccessible' } as const
    if (edit && (original?.event !== 'labeled' || original.id !== edit.expectedRevision)) return { kind: 'conflict' } as const
    return same({ account, grant, request, revision, generation, change }, wanted) ? 'same' : { kind: 'conflict' } as const
  }
  const earlier = desk.transact(known)
  if (earlier) return earlier === 'same' ? recoverUpdate(desk, key) : earlier
  const now = await inspectTarget(desk, request)
  const blocked = denied(desk, wanted)
  if (blocked) return blocked
  if (now.kind !== 'ok') return { kind: 'inaccessible' }
  const stale = { kind: 'stale', key, target } as const
  if (now.ticket.ref !== target || now.ticket.revision !== revision) return stale
  if (now.ticket.generation !== generation)
    return !generation || !now.ticket.generation ? { kind: 'unknown' } : stale
  const { provider, instance, project, nativeId } = request
  const adapter = desk.adapter(provider, account, instance, project)
  let edit: ControlIntent | undefined
  if (wanted.change.do === 'remove label' && adapter?.removeControl && now.ticket.capabilities.includes('remove-control-label')) {
    const { label } = wanted.change
    const history = labelEvents(now.ticket, label)
    if (!generation || !before || !history) return { kind: 'unknown' }
    const last = history.at(-1)
    if (last?.event !== 'labeled' || original?.event !== 'labeled' || last.id !== original.id) return stale
    edit = { key, account, grant, provider, instance, project, nativeId, generation, revision, label, expectedRevision: last.id }
  }
  const next = desk.transact(records => {
    const stop = denied(desk, wanted) ?? known(records) ?? (edit && duplicate(records, edit))
    if (stop) return stop
    const saved: Operation = { ...wanted, edit, state: edit ? 'sent' : 'proposal' }
    records.operations.set(key, saved)
    return edit ? 'send' : outcome(key, saved)
  })
  const revoked = denied(desk, wanted)
  if (revoked) {
    // Only the worker granted this send can know the transport was never invoked.
    if (next === 'send' && edit) settle(desk, edit, 'stale')
    return revoked
  }
  if (next === 'same') return recoverUpdate(desk, key)
  if (next !== 'send') return next
  if (!edit || !adapter?.removeControl) return { kind: 'unknown' }
  let result: ChangeResult
  try { result = await adapter.removeControl(structuredClone(edit), () => !denied(desk, wanted)) }
  catch { result = { kind: 'uncertain' } }
  const state = result.kind === 'unsupported' ? 'proposal' : result.kind === 'uncertain' ? 'sent' : result.kind
  const done = settle(desk, edit, state, result.kind === 'changed' ? result.receipt : undefined)
  // The issue may have reopened during transmission. Save the answer before validating its incarnation.
  return denied(desk, wanted) ?? (done.kind === 'changed' ? recoverUpdate(desk, key) : done)
}
