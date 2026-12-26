import { decide, type Snapshot } from './decide.ts'

type Control = 'pause' | 'resume' | 'block' | 'unblock'
// revision identifies this hold. A later pause gets a new one, so an old release cannot match it.
export type Hold = {
  revision: number, kind: 'pause' | 'block', reason: string, actor: string
  untilMs?: number, holder?: string // Only a timed hold ends by itself.
}
// Protected controls, kept apart from raw labels, prerequisites and Requests.
export type Controls = {
  generation: string, revision: number, holds: Hold[]
  receipts: Record<string, { input: string, revision: number }>
  notices: Record<string, 'sent' | 'done'>
}
export type Notice = {
  key: string, action: 'requestReview' | 'repair'
  pr: string, base: string, head: string, finding?: string
}

export interface Ports {
  // False if this ticket's controls cannot be changed conditionally.
  conditional: boolean
  // One durable, serialized record for each ticket, shared by every host. Save all changes or throw.
  // permits checks the authenticated actor inside the same write. Null means unknown.
  transact<T>(ref: string, change: (state: Controls, permits: (actor: string, control: Control) => boolean | null) => T): Promise<T>
  // Current evidence with the control record it was read with. exited lists holders confirmed to have stopped.
  read(ref: string): Promise<{ snapshot: Snapshot, controls: Pick<Controls, 'generation' | 'revision' | 'holds'>, exited: readonly string[] } | null>
  // Tell the reviewer or the parked writer. Refuse if the PR changed. Never start a worker here.
  notify(notice: Notice): Promise<'done' | 'refused'>
  // True only if a notice with this key is confirmed.
  notified(key: string): Promise<boolean>
}
type Ticket = { ref: string, generation: string }
export type Request = Ticket & (
  // An event only asks for a fresh look. Its own content proves nothing.
  | { kind: 'wake' }
  | { kind: 'control', control: 'pause' | 'block', op: string, actor: string, reason: string, untilMs?: number, holder?: string }
  | { kind: 'control', control: 'resume' | 'unblock', op: string, actor: string, hold: number })
type View = {
  decision: ReturnType<typeof decide>
  holds: (Hold & { orphaned: boolean })[]
  unresolved: { pr: string, head: string, finding: string }[]
}
export type Reconciled =
  | { kind: 'applied', control: Control, hold: number, revision: number }
  | { kind: 'denied' | 'conflict' | 'unsupported' | 'stale' | 'unknown' | 'uncertain', reason: string, view?: View }
  // proposed names a start, attach or close that another owner may perform.
  | { kind: 'notified' | 'already' | 'proposed' | 'none', reason: string, view: View }

const no = (kind: 'denied' | 'conflict' | 'unsupported' | 'stale' | 'unknown' | 'uncertain', reason: string) => ({ kind, reason }) as const

async function control(request: Extract<Request, { kind: 'control' }>, ports: Ports): Promise<Reconciled> {
  const { ref, generation, op, actor, control } = request
  const release = control === 'resume' || control === 'unblock'
  const wanted = control === 'pause' || control === 'resume' ? 'pause' : 'block'
  if (!op?.trim() || !actor?.trim() || ('reason' in request && !request.reason.trim())) return no('conflict', 'Incomplete control request')
  if (ports.conditional !== true) return no('unsupported', 'Use the native control. This ticket has no protected record')
  const input = JSON.stringify([generation, control, actor, ...('hold' in request ? [request.hold] : [request.reason, request.untilMs, request.holder])])
  try {
    return await ports.transact(ref, (state, permits): Reconciled => {
      const allowed = permits(actor, control)
      if (allowed !== true) return allowed === false ? no('denied', 'This actor may not ' + control) : no('unknown', 'Authority is unknown')
      const prior = Object.hasOwn(state.receipts, op) ? state.receipts[op] : undefined
      const applied = (revision: number) => ({ kind: 'applied', control, revision, hold: 'hold' in request ? request.hold : revision }) as const
      // A replay returns history. It cannot restore or clear a hold again.
      if (prior) return prior.input === input ? applied(prior.revision) : no('conflict', 'This key belongs to another request')
      if (state.generation !== generation) return no('stale', 'The ticket was reopened or replaced')
      if (release && !state.holds.some(hold => hold.revision === ('hold' in request && request.hold) && hold.kind === wanted))
        return no('stale', 'No current ' + wanted + ' has this revision')
      const revision = ++state.revision
      if ('hold' in request) state.holds = state.holds.filter(hold => hold.revision !== request.hold)
      else state.holds.push({ revision, kind: wanted, actor, reason: request.reason,
        ...(request.untilMs !== undefined && { untilMs: request.untilMs }), ...(request.holder && { holder: request.holder }) })
      state.receipts[op] = { input, revision }
      return applied(revision)
    })
  } catch { return no('uncertain', 'Retry with the same key') }
}

async function recover({ ref, generation }: Ticket, ports: Ports): Promise<Reconciled> {
  const now = await ports.read(ref).catch(() => null)
  if (!now) return no('unknown', 'Cannot read the current ticket')
  const { snapshot, controls, exited } = now
  if (snapshot.ref !== ref || snapshot.generation !== generation || controls.generation !== generation)
    return no('stale', 'This event belongs to an earlier ticket generation')

  // Time ends only its own hold. An exited holder is flagged, never cleared.
  const holds = controls.holds.filter(hold => hold.untilMs === undefined || snapshot.atMs < hold.untilMs)
    .map(hold => ({ ...hold, orphaned: hold.untilMs !== undefined && hold.holder !== undefined && exited.includes(hold.holder) }))
  const decision = decide(snapshot)
  // Only a new head can answer a finding. A new base leaves it open.
  const unresolved = snapshot.evidence.prs.flatMap(({ id, head, state, finding: f }) =>
    state !== 'merged' && f?.actionable && !f.handled && f.head === head ? [{ pr: id, head, finding: f.revision }] : [])
  const view = { decision, holds, unresolved }
  const { action, key } = decision
  if (holds.length) return { kind: 'none', reason: 'ticket held', view }
  if (!key || (action !== 'requestReview' && action !== 'repair'))
    return { kind: action === 'none' ? 'none' : 'proposed', reason: decision.reason, view }

  const settle = async (outcome: 'done' | 'refused') => ports.transact(ref, state => {
    if (outcome === 'done') state.notices[key] = 'done'
    else delete state.notices[key]
  })
  const uncertain = { ...no('uncertain', 'The notice may have been sent. Look again, never send it twice'), view }
  try {
    // Save the key before sending. A hold or reopening since the read makes this decision stale.
    const saved = await ports.transact(ref, state => {
      if (state.generation !== generation || state.revision !== controls.revision) return 'stale'
      const known = Object.hasOwn(state.notices, key) ? state.notices[key] : 'new'
      if (known === 'new') state.notices[key] = 'sent'
      return known
    })
    if (saved === 'stale') return { ...no('stale', 'The ticket controls changed. Read again'), view }
    if (saved === 'done') return { kind: 'already', reason: decision.reason, view }
    if (saved === 'sent') {
      if (await ports.notified(key) !== true) return uncertain
      await settle('done')
      return { kind: 'already', reason: decision.reason, view }
    }
    // decide's key names the exact PR, base, head and finding.
    const [, , , , pr, base, head, finding] = JSON.parse(key) as string[]
    const outcome = await ports.notify({ key, action, pr, base, head, ...(finding !== undefined && { finding }) })
    if (outcome !== 'done' && outcome !== 'refused') return uncertain
    await settle(outcome)
    return outcome === 'done' ? { kind: 'notified', reason: decision.reason, view } : { ...no('stale', 'The PR changed. Read again'), view }
  } catch { return uncertain }
}

// Reconcile one ticket from current records. It changes a control or sends one notice.
// It never starts, cancels or replaces a worker.
export async function reconcileTicket(request: Request, ports: Ports): Promise<Reconciled> {
  if (!request.ref || !request.generation) return no('conflict', 'Incomplete ticket identity')
  return request.kind === 'control' ? control(request, ports) : recover(request, ports)
}
