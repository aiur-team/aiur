import { isDeepStrictEqual as same } from 'node:util'
import { read, type Page } from '../src/tracker.ts'

type Request = Parameters<typeof read>[0]
type Ticket = Extract<Awaited<ReturnType<typeof read>>, { kind: 'ok' }>
type Edit = { nativeId: string, label: string, expectedRevision: string }
/** One installed adapter, bound to one account. An adapter without `removeControl` is read-only. */
export type Adapter = {
  fetchPage(request: Request): Promise<Page | null>
  removeControl?(edit: Edit): Promise<{ kind: 'changed', receipt: string, revision: string } | { kind: 'unsupported' | 'stale' | 'uncertain' }>
  /** Look up an accepted edit at the destination. Nothing found proves nothing. */
  receipt?(edit: Edit): Promise<string | undefined>
}
/** A removal of one control label, or a new ticket that came from the inspected one. */
export type Change = { do: 'remove label', label: string } | { do: 'create', title: string }
type Operation = { account: string, request: Request, revision: string, change: Change, edit?: Edit, state: 'sent' | 'changed' | 'stale' | 'moved' | 'proposal', receipt?: string }
type SavedPage = { account: string, project: string, snapshot: string, number: number, observedAtMs: number, rows: readonly Ticket[], more: boolean }
/** Records that every host shares and that outlive a restart. */
export type Records = { operations: Record<string, Operation>, pages: SavedPage[] }
export type Desk = {
  account(): string
  /** Whether this account may still read the project. This must not ask the tracker. */
  granted(account: string, project: string): boolean
  adapter(provider: string, account: string): Adapter | undefined
  /** Run one change of the shared records at a time, and save it before returning. */
  transact<T>(change: (records: Records) => T): T
}
export type Inspection = { kind: 'ok', account: string, request: Request, ticket: Ticket }
/** `moved` means that the label changed since then. It does not say who did it. */
export type Outcome = { kind: 'changed' | 'moved' | 'stale' | 'uncertain' | 'proposal', key: string, target: string, receipt?: string } |
  { kind: 'conflict' | 'other account' | 'inaccessible' | 'unknown' }

/** Read one ticket live for a decision. A saved dashboard page is never used here. */
export async function inspectTarget(desk: Desk, request: Request): Promise<Inspection | { kind: 'not installed' | 'inaccessible' | 'unmapped' | 'other account' }> {
  const account = desk.account(), asked = structuredClone(request), adapter = desk.adapter(asked.provider, account)
  if (!adapter) return { kind: 'not installed' }
  const ticket = await read(asked, adapter.fetchPage)
  if (desk.account() !== account) return { kind: 'other account' }
  return ticket.kind === 'ok' ? { kind: 'ok', account, request: asked, ticket } : { kind: ticket.kind }
}

// The newest event of this label, or null if it was never set. Undefined means that a part of the history is missing.
function lastLabel(ticket: Ticket, label: string) {
  if (ticket.coverage.history !== 'complete') return undefined
  const events = (ticket.history ?? []) as { id: string, event: string, label?: string }[]
  return events.findLast(({ label: name }) => name?.toLowerCase() === label.toLowerCase()) ?? null
}
const targetOf = ({ request: { provider, instance, project, nativeId } }: Operation) => JSON.stringify([provider, instance, project, nativeId])
const outcome = (key: string, saved: Operation): Outcome =>
  ({ kind: saved.state === 'sent' ? 'uncertain' : saved.state, key, target: targetOf(saved), ...(saved.receipt && { receipt: saved.receipt }) })

/**
 * Find out what became of an operation, from any host. It never sends anything.
 * @param key - The key that was saved before the edit left the first host.
 */
export async function recoverUpdate(desk: Desk, key: string): Promise<Outcome> {
  const saved = desk.transact(({ operations }) => Object.hasOwn(operations, key) ? structuredClone(operations[key]) : undefined)
  if (!saved) return { kind: 'unknown' }
  if (desk.account() !== saved.account) return { kind: 'other account' }
  const now = await inspectTarget(desk, saved.request)
  if (now.kind !== 'ok') return { kind: now.kind === 'other account' ? now.kind : 'inaccessible' }
  if (saved.state !== 'sent' || !saved.edit) return outcome(key, saved)
  const receipt = await desk.adapter(saved.request.provider, saved.account)?.receipt?.(saved.edit).catch(() => undefined)
  const last = lastLabel(now.ticket, saved.edit.label)
  const state = receipt ? 'changed' : last && last.id !== saved.edit.expectedRevision ? 'moved' : 'sent'
  return desk.transact(({ operations }) => {
    // The first host can have saved its answer in the meantime.
    if (operations[key].state === 'sent') operations[key] = { ...operations[key], state, ...(receipt && { receipt }) }
    return outcome(key, operations[key])
  })
}

/**
 * Apply one change to the inspected ticket, or keep it as a proposal if the tracker cannot do it safely.
 * @param key - A stable name for this operation. Another host needs it to find the result.
 */
export async function updateTarget(desk: Desk, seen: Inspection, change: Change, key: string): Promise<Outcome> {
  if (!key.trim()) throw new TypeError('Name the operation')
  const { account, request, ticket: { ref, revision } } = seen, wanted = structuredClone({ account, request, revision, change })
  if (desk.account() !== account) return { kind: 'other account' }
  const known = ({ operations }: Records) => {
    if (!Object.hasOwn(operations, key)) return undefined
    const { account, request, revision, change } = operations[key]
    return same({ account, request, revision, change }, wanted) ? 'same' : 'conflict'
  }
  const earlier = desk.transact(known)
  if (earlier) return earlier === 'same' ? recoverUpdate(desk, key) : { kind: 'conflict' }

  const now = await inspectTarget(desk, request), target = ref
  if (now.kind !== 'ok') return { kind: now.kind === 'other account' ? now.kind : 'inaccessible' }
  if (now.ticket.ref !== ref || now.ticket.revision !== revision) return { kind: 'stale', key, target }
  const adapter = desk.adapter(request.provider, account), label = change.do === 'remove label' ? change.label : undefined
  let edit: Edit | undefined
  if (label !== undefined && adapter?.removeControl && now.ticket.capabilities.includes('remove-control-label')) {
    const last = lastLabel(now.ticket, label)
    if (last === undefined) return { kind: 'unknown' }
    if (last?.event !== 'labeled') return { kind: 'stale', key, target }
    edit = { nativeId: request.nativeId, label, expectedRevision: last.id }
  }
  // Save the intent before the edit leaves. The adapter remembers a lost reply only in its own process.
  const next = desk.transact(records => {
    const raced = known(records)
    if (raced) return raced
    const twin = edit && Object.entries(records.operations).find(([, other]) => other.state === 'sent' && targetOf(other) === ref && same(other.edit, edit))
    if (twin) return outcome(twin[0], twin[1])
    records.operations[key] = { ...wanted, ...(edit && { edit }), state: edit ? 'sent' : 'proposal' }
    return edit ? 'send' : outcome(key, records.operations[key])
  })
  if (typeof next === 'object') return next
  if (next !== 'send') return next === 'same' ? recoverUpdate(desk, key) : { kind: 'conflict' }
  const result = await adapter!.removeControl!(edit!).catch(() => ({ kind: 'uncertain' as const }))
  return desk.transact(({ operations }) => {
    // The adapter answers "unsupported" before it sends anything.
    if (result.kind !== 'uncertain') operations[key] = { ...operations[key], state: result.kind === 'unsupported' ? 'proposal' : result.kind, ...('receipt' in result && { receipt: result.receipt }) }
    return outcome(key, operations[key])
  })
}

/**
 * Show one saved dashboard page. This never asks the tracker, whatever is missing.
 * @param cursor - The `next` value of an earlier page. Access is checked again for each page.
 * @returns Rows with the time of the original reading.
 */
export function viewPage(desk: Desk, viewer: { account: string, project: string }, cursor?: string) {
  const { account, project } = viewer, denied = { kind: 'denied' } as const
  if (!desk.granted(account, project)) return denied
  let at: { account?: unknown, project?: unknown, snapshot?: unknown, number?: unknown } | null = null
  if (cursor !== undefined) {
    try { at = JSON.parse(cursor) } catch { return denied }
    if (at?.account !== account || at.project !== project) return denied
  }
  const page = desk.transact(({ pages }) => {
    const own = pages.filter(one => one.account === account && one.project === project)
    const snapshot = at ? at.snapshot : own.reduce<SavedPage | undefined>((newest, one) => newest && newest.observedAtMs >= one.observedAtMs ? newest : one, undefined)?.snapshot
    return structuredClone(own.find(one => one.snapshot === snapshot && one.number === (at ? at.number : 1)))
  })
  if (!page) return { kind: 'unavailable' } as const
  const { rows, observedAtMs, snapshot, number, more } = page
  return { kind: 'ok', rows, observedAtMs, next: more ? JSON.stringify({ account, project, snapshot, number: number + 1 }) : undefined } as const
}
