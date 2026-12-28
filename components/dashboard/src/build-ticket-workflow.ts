import type { TicketSlot } from './build-ticket.ts'

/** The current ticket opening, viewer, ticket revision and optional worker. */
export type WorkflowSelection = Readonly<Pick<TicketSlot, 'key' | 'viewer' | 'revision' | 'attempt'>>
type Slot = WorkflowSelection & Pick<TicketSlot, 'current' | 'signal'>

/** An authorized routing key plus the run, definition and snapshot version pinned by the host. */
export type WorkflowTarget = WorkflowSelection & Readonly<{ ticket: string, run: string, definition: string, version: number }>

/** One decision to inspect. This reference grants no authority to respond or release work. */
export type WorkflowReference = Readonly<{ step: string, request_id: string, revision: number }>

/** An unavailable link has neither a review verdict nor a click target. */
export type WorkflowGate = Readonly<{
  step: string
  review: 'unavailable' | Readonly<{
    request_id: string, revision: number, verdict: 'pending' | 'approved' | 'needs_changes'
  }>
}>

/** The BO-19 projection for display. Its revision belongs to the run, independent of ticket and Request revisions. */
export type WorkflowSnapshot = Readonly<{ revision: string, gates: readonly WorkflowGate[] }>

/** The host owns transport and authorization. Never infer the target from an unscoped snapshot body. */
export interface TicketWorkflowHost {
  /** Resolve locally using the full selection. Change the version with the gate set or its decisions. */
  link(selection: WorkflowSelection): WorkflowTarget | null
  /** Read workflow.progress once and identify the target that actually supplied this response. */
  read(target: WorkflowTarget, signal: AbortSignal): Promise<{ target: WorkflowTarget, response: Response }>
}

/** Bound to one ticket slot. Replace the client after a scope or run change. */
export interface TicketWorkflowClient {
  /** Recheck the current viewer and run without a network read. */
  current(): boolean
  /** Refresh on demand. Superseding a pending read or closing the ticket makes it stale. */
  read(): Promise<WorkflowSnapshot | 'unavailable' | 'forbidden' | 'stale'>
  /** Pass the displayed snapshot on click so an earlier render cannot open a later decision. */
  reference(step: string, snapshot?: WorkflowSnapshot): WorkflowReference | null
}

const text = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.isWellFormed()
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

function same(a: WorkflowSelection, b: WorkflowSelection) {
  const { key, viewer } = a
  return key.project === b.key.project && key.repository === b.key.repository && key.ticket === b.key.ticket &&
    key.generation === b.key.generation && a.revision === b.revision && a.attempt === b.attempt &&
    viewer.actor === b.viewer.actor && viewer.account === b.viewer.account && viewer.instance === b.viewer.instance &&
    viewer.grantRevision === b.viewer.grantRevision && viewer.grant === b.viewer.grant
}

function matches(a: WorkflowTarget, b: WorkflowTarget | null) {
  return !!b && same(a, b) && a.ticket === b.ticket && a.run === b.run &&
    a.definition === b.definition && a.version === b.version
}

function select(host: TicketWorkflowHost, slot: Slot) {
  const { key, viewer, revision, attempt } = slot
  if (slot.signal.aborted || !slot.current() || !count(revision) ||
      ![key.project, key.repository, key.ticket, key.generation, viewer.actor, viewer.account, viewer.grantRevision, viewer.grant].every(text) ||
      (attempt !== undefined && !text(attempt)) || (viewer.instance !== undefined && !text(viewer.instance))) return
  const selected = Object.freeze({ key: Object.freeze({ ...key }), viewer: Object.freeze({ ...viewer }), revision, attempt })
  const link = host.link(selected)
  if (!link || !same(selected, link)) return
  const { ticket, run, definition, version } = link
  if (![ticket, run, definition].every(text) || !count(version) || slot.signal.aborted ||
      !slot.current() || !same(selected, slot)) return
  return { selected, target: Object.freeze({ ...selected, ticket, run, definition, version }) }
}

function record(value: unknown, fields: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => fields.includes(key))
}

function gate(row: unknown): WorkflowGate | undefined {
  if (!record(row, ['step', 'review']) || !text(row.step)) return
  const { step, review } = row
  if (review === 'unavailable') return Object.freeze({ step, review })
  if (!record(review, ['request_id', 'revision', 'verdict'])) return
  const { request_id, revision, verdict } = review
  if (!text(request_id) || !count(revision) || !revision ||
      (verdict !== 'pending' && verdict !== 'approved' && verdict !== 'needs_changes')) return
  return Object.freeze({ step, review: Object.freeze({ request_id, revision, verdict }) })
}

function decode(data: unknown, target: WorkflowTarget): WorkflowSnapshot | 'unavailable' | 'stale' {
  if (!record(data, ['revision', 'gates', 'cursor']) || !Array.isArray(data.gates) || !text(data.revision) ||
      (data.cursor !== undefined && !text(data.cursor))) return 'unavailable'
  if (data.revision !== String(target.version)) return 'stale'
  const gates: WorkflowGate[] = [], seen = new Set<string>()
  for (const row of data.gates) {
    const parsed = gate(row)
    if (!parsed || seen.has(parsed.step)) return 'unavailable'
    seen.add(parsed.step)
    gates.push(parsed)
  }
  return Object.freeze({ revision: data.revision, gates: Object.freeze(gates) })
}

/**
 * Bind a ticket's optional Workflow reader. Only read() asks for a snapshot.
 * A refused, outdated or malformed response cannot keep the previous link alive.
 */
export function ticketWorkflow(host: TicketWorkflowHost, slot: Slot): TicketWorkflowClient | null {
  let pinned
  try { pinned = select(host, slot) } catch { return null }
  if (!pinned) return null
  const { selected, target } = pinned, life = slot.signal
  let retired = false, active: AbortController | undefined, shown: WorkflowSnapshot | undefined

  function retire() {
    retired = true
    shown = undefined
    active?.abort()
  }

  function current() {
    const live = () => !retired && !life.aborted && slot.signal === life && slot.current() && same(slot, target)
    try {
      if (live() && matches(target, host.link(selected)) && live()) return true
    } catch { /* A lost scope ends this selection. */ }
    retire()
    return false
  }

  async function read(): ReturnType<TicketWorkflowClient['read']> {
    if (!current()) return 'stale'
    const previous = active, attempt = new AbortController()
    active = attempt
    shown = undefined
    previous?.abort()
    const signal = AbortSignal.any([life, attempt.signal])
    const valid = () => active === attempt && !signal.aborted && current()
    const cancelled = Promise.withResolvers<null>()
    const stop = () => cancelled.resolve(null)
    signal.addEventListener('abort', stop, { once: true })
    try {
      if (!valid()) return 'stale'
      const result = await Promise.race([host.read(target, signal), cancelled.promise])
      if (!result || !valid() || !matches(target, result.target)) return 'stale'
      const { response } = result
      if (response.status === 401 || response.status === 403) { retire(); return 'forbidden' }
      if (response.status === 409) { retire(); return 'stale' }
      if (response.status !== 200 || response.redirected) return 'unavailable'
      const data = await Promise.race([response.json(), cancelled.promise])
      if (!valid() || !matches(target, result.target)) return 'stale'
      const snapshot = decode(data, target)
      if (typeof snapshot === 'string') return snapshot
      shown = snapshot
      return snapshot
    } catch {
      return valid() ? 'unavailable' : 'stale'
    } finally {
      signal.removeEventListener('abort', stop)
      if (active === attempt) active = undefined
    }
  }

  function reference(step: string, snapshot = shown) {
    if (!current() || !snapshot || snapshot !== shown) return null
    const review = snapshot.gates.find(gate => gate.step === step)?.review
    if (!review || review === 'unavailable') return null
    return Object.freeze({ step, request_id: review.request_id, revision: review.revision })
  }

  return { current, read, reference }
}
