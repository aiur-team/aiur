import { projectActivity } from './selection.ts'

/** The part that the graph needs of one feature, as `projectScope` of Build Order returns it for the current reader. */
export type BuildOrder = {
  revision: string, feature: string, complete: boolean
  tickets: readonly { id: string, title: string, url: string, wave?: number, external: boolean }[]
  links: readonly { kind: string, from: string, to: string }[]
  /** restricted says that something hidden holds the ticket. It never says what. */
  holds: readonly ({ ticket: string, on: string, kind: string } | { ticket: string, restricted: true })[]
}

type Input = Parameters<typeof projectActivity>[0]
type Snapshot = Input['snapshots'][number]
type Closure = NonNullable<Snapshot['tickets'][number]['closure']>
type Stamp = Input['access'][number] & { executor: string, epoch: string, generation: number }
type Page<T> = Stamp & { observedMs: number, coverage: Snapshot['coverage'], data: T }
type Member = { id: string, generation: string }
type Pin = Member & { ref: string, revision: string, work: string | null }
type Authority = Stamp & {
  queue: string, queueRevision: string, feature: string, orderRevision: string, members: readonly Pin[]
}
type TrackerRead = {
  kind: 'ok', ref: string, generation?: string, revision: string, lifecycle: 'Open' | 'Active' | 'Done'
  coverage: { history: string, labels: string, incarnation: string }
  values: Readonly<Record<string, unknown>>, reason?: string, history?: readonly unknown[]
}
type Queue = {
  head: { queue: string, revision: string, order: readonly string[], holds: readonly string[] }
  bindings: readonly { work: string, ref: string, generation: string }[]
}
type Attempt = NonNullable<Snapshot['attempts']>[number] & { executor: string }
type Work = Pick<Snapshot, 'tickets' | 'jobs' | 'unavailable'> & { attempts: readonly Attempt[] }
type Impact = NonNullable<NonNullable<Snapshot['graph']>[number]['impact']>
type Plan = { view: BuildOrder, bindings: readonly (Member & { impact?: Impact })[] }
type Control = Pick<Stamp, 'repository' | 'grant' | 'executor' | 'epoch'> & Pick<Input, 'state' | 'action'>

/**
 * One authorized feature before display filters. Pin current independently of the arriving pages.
 * A grant is scoped to viewer, project and provider instance. Rotate epoch on remount or executor change.
 * Bind queue keys and plan subjects at admission. Never attach a reopened generation at read time.
 * Coverage describes the authorized read. A complete read can include unnamed restricted holds.
 */
export type PlanningRead = {
  current: Authority | null, asOfMs: number, maxAgeMs: number, control?: Control
  activity: Page<Work>
  tracker: Page<readonly TrackerRead[]>, queue: Page<Queue>, order: Page<Plan>
}

const named = (s: unknown) => typeof s === 'string' && !!s.trim() && s.isWellFormed()
const time = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const unavailable = () => ({ kind: 'unavailable' } as const)
const same = (a: Authority, b: Control) => a.repository === b.repository && a.grant === b.grant &&
  a.executor === b.executor && a.epoch === b.epoch

function age(read: PlanningRead, pin: Authority) {
  const { asOfMs, maxAgeMs, activity, tracker, queue, order, control } = read
  const pages = [activity, tracker, queue, order]
  if (!time(asOfMs) || !time(maxAgeMs) || !time(pin.generation) || (control && !same(pin, control)) ||
      ![pin.repository, pin.grant, pin.executor, pin.epoch, pin.revision, pin.queue, pin.queueRevision,
        pin.feature, pin.orderRevision].every(named)) return
  for (const page of pages) {
    if (!same(pin, page) || page.generation !== pin.generation || page.revision !== pin.revision ||
        page.coverage !== 'complete' || !time(page.observedMs) || page.observedMs > asOfMs ||
        asOfMs - page.observedMs > maxAgeMs) return
  }
  return Math.max(...pages.map(page => asOfMs - page.observedMs))
}

function index<T>(items: readonly T[], key: (item: T) => string) {
  if (!Array.isArray(items)) return
  const byKey = new Map<string, T>()
  for (const item of items) {
    const id = key(item)
    if (!named(id) || byKey.has(id)) return
    byKey.set(id, item)
  }
  return byKey
}

type Entry = { event?: unknown, at?: unknown }
const entries = (history: readonly unknown[] | undefined) => (history ?? []).filter((item): item is Entry => typeof item === 'object' && item !== null)
const instant = ({ at }: Entry) => typeof at === 'string' && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(at) ? Date.parse(at) : undefined

function closedAt(history: readonly unknown[] | undefined) {
  const turn = entries(history).findLast(({ event }) => event === 'closed' || event === 'reopened')
  if (turn?.event === 'closed') return instant(turn)
}

// The tracker puts the start that it used into the history. One after this page was read belongs to a later page.
function startsLater(history: readonly unknown[] | undefined, observedMs: number) {
  return entries(history).some(item => {
    if (item.event !== 'launch-confirmed' && item.event !== 'launch-uncertain') return false
    const at = instant(item)
    return !time(at) || at > observedMs
  })
}

function membership(pin: Authority, { data: reads, observedMs }: PlanningRead['tracker']) {
  const members = index(pin.members, row => row.id), tracker = index(reads, row => row.ref)
  if (!members || !tracker || members.size !== tracker.size) return
  const seen = new Set<string>(), byWork = new Map<string, Pin>(), closed = new Map<string, Closure>()
  for (const entry of members.values()) {
    const { ref, work, revision, generation } = entry, row = tracker.get(ref)
    if (!named(revision) || !named(generation) || seen.has(ref) || row?.kind !== 'ok' ||
        row.generation !== generation || row.revision !== revision || row.coverage.incarnation !== 'complete' ||
        row.coverage.labels !== 'complete' || row.coverage.history !== 'complete' ||
        typeof row.values.ready !== 'boolean' || !['Open', 'Active', 'Done'].includes(row.lifecycle)) return
    const launch = row.values.launch
    if ((launch !== 'confirmed' && launch !== 'previous' && launch !== 'none') ||
        (row.lifecycle !== 'Done' && (row.lifecycle === 'Active') !== (launch === 'confirmed')) ||
        (launch !== 'none' && startsLater(row.history, observedMs))) return
    if (row.lifecycle === 'Done') {
      const at = closedAt(row.history)
      if (!time(at) || at > observedMs) return
      closed.set(entry.id, { end: at, status: row.reason === 'not_planned' ? 'not_planned' : 'closed' })
    }
    seen.add(ref)
    if (work === null) continue
    if (!named(work) || byWork.has(work)) return
    byWork.set(work, entry)
  }
  return { members, tracker, byWork, closed }
}
type Membership = NonNullable<ReturnType<typeof membership>>

function positions(pin: Authority, { head, bindings }: Queue, { byWork, tracker }: Membership) {
  const bound = index(bindings, item => item.work)
  if (!bound || head.queue !== pin.queue || head.revision !== pin.queueRevision ||
      !index(head.order, key => key) || !index(head.holds, key => key)) return
  const required = new Set([...head.order, ...head.holds])
  if (required.size !== bound.size) return
  for (const work of required) {
    const entry = byWork.get(work), saved = bound.get(work)
    if (!entry || !saved || entry.ref !== saved.ref || entry.generation !== saved.generation) return
  }
  const rank = new Map<string, number>()
  for (const work of head.order) {
    const { ref, id } = byWork.get(work)!
    if (tracker.get(ref)!.lifecycle === 'Open') rank.set(id, rank.size + 1)
  }
  return { rank, held: new Set(head.holds) }
}

function dependencies(pin: Authority, { members }: Membership, { view, bindings }: Plan) {
  const subjects = index(view.tickets, item => item.id), bound = index(bindings, item => item.id)
  if (view.revision !== pin.orderRevision || view.feature !== pin.feature || typeof view.complete !== 'boolean' ||
      !subjects || !bound || bound.size !== members.size || !members.has(view.feature) ||
      !Array.isArray(view.links) || !Array.isArray(view.holds)) return
  for (const { id, external, wave } of subjects.values()) {
    if (external !== !members.has(id) || (wave !== undefined && !time(wave))) return
  }
  const held = new Map<string, 'outside' | 'unmet'>()
  for (const hold of view.holds) {
    if (!members.has(hold.ticket)) return
    if ('restricted' in hold) {
      if (hold.restricted !== true || view.complete) return
      held.set(hold.ticket, 'outside')
    } else {
      if (!named(hold.on) || (hold.kind !== 'check' && hold.kind !== 'gate') ||
          (hold.kind === 'check' && !subjects.has(hold.on))) return
      if (hold.kind === 'check' && !members.has(hold.on)) held.set(hold.ticket, 'outside')
      else if (!held.has(hold.ticket)) held.set(hold.ticket, 'unmet')
    }
  }
  const links = new Map<string, string[]>()
  for (const { kind, from, to } of view.links) {
    if (!subjects.has(from) || !subjects.has(to)) return
    if (kind !== 'depends_on' || !members.has(from) || !members.has(to)) continue
    if (!links.has(from)) links.set(from, [])
    links.get(from)!.push(to)
  }
  const graph: NonNullable<Snapshot['graph']>[number][] = []
  for (const { id, generation } of members.values()) {
    const binding = bound.get(id), subject = subjects.get(id)
    if (binding?.generation !== generation || !subject || subject.external) return
    const dependency = held.get(id) ?? 'clear'
    // The owner revision and the board revision are independent pins in a single authorized read.
    const impact = binding.impact
    graph.push({ repository: pin.repository, grant: pin.grant, revision: pin.revision, id, generation, dependency,
      ...(impact?.revision === view.revision && impact.authorized === true &&
        { impact: { count: impact.count, authorized: true, revision: pin.revision } }) })
  }
  return { graph, subjects, links }
}

function activity(read: PlanningRead, pin: Authority, scope: Membership, ageMs: number,
  queue: NonNullable<ReturnType<typeof positions>>, order: NonNullable<ReturnType<typeof dependencies>>) {
  const { jobs, attempts, tickets, unavailable: missing } = read.activity.data
  const items = index(tickets, ticket => ticket.id)
  if (!items || items.size !== scope.members.size || missing?.length ||
      !Array.isArray(jobs) || jobs.length || !Array.isArray(attempts)) return

  for (const attempt of attempts) {
    if (attempt.executor !== pin.executor || attempt.repository !== pin.repository ||
        attempt.grant !== pin.grant || attempt.revision !== pin.revision || attempt.kind !== 'ticket' ||
        scope.members.get(attempt.id)?.generation !== attempt.generation ||
        typeof attempt.stalled !== 'boolean' || (attempt.provider !== null && !named(attempt.provider))) return
  }

  const safe = (items: Snapshot['tickets'][number]['pauses']) => items.map(({ reason, step }) => {
    if (!named(reason) || (step !== undefined && !named(step))) throw new TypeError('Incomplete activity cause')
    return { reason, step }
  })
  const work = []
  for (const ticket of tickets) {
    const entry = scope.members.get(ticket.id)
    if (!entry || entry.generation !== ticket.generation || !named(ticket.title) ||
        !Array.isArray(ticket.pauses) || !Array.isArray(ticket.blockers)) return
    const source = scope.tracker.get(entry.ref)!
    if (source.lifecycle !== ticket.lifecycle || source.values.title !== ticket.title) return
    const { id, generation, title, epic, feature, lane, lifecycle, repository, identity, pauses, blockers } = ticket
    if (identity !== undefined && (identity.repository !== pin.repository || identity.grant !== pin.grant ||
        identity.kind !== 'ticket' || identity.id !== id || identity.generation !== generation)) return
    if ([epic, feature, lane].some(value => value !== undefined && !named(value))) return
    const planning = { position: queue.rank.get(id) ?? null, pickup: source.values.ready === true }
    work.push({ id, generation, title, epic, feature, lane, lifecycle, repository, pauses: safe(pauses),
      blockers: safe(blockers), closure: scope.closed.get(id), planning, queueHeld: entry.work !== null && queue.held.has(entry.work) })
  }
  const { asOfMs, maxAgeMs } = read
  const frame = { repository: pin.repository, grant: pin.grant, revision: pin.revision }
  return { access: [frame], asOfMs, maxAgeMs,
    snapshots: [{ ...frame, coverage: 'complete', observedMs: asOfMs - ageMs, jobs, tickets: work,
      attempts: attempts.map(({ id, generation, stalled, provider }) => ({ ...frame, id, generation, stalled, provider, kind: 'ticket' })),
      graph: order.graph }] } satisfies Input
}

function join(read: PlanningRead, pin: Authority) {
  const ageMs = age(read, pin)
  if (ageMs === undefined) return
  const scope = membership(pin, read.tracker)
  if (!scope) return
  const queue = positions(pin, read.queue.data, scope)
  const order = dependencies(pin, scope, read.order.data)
  if (!order || !queue) return
  const input = activity(read, pin, scope, ageMs, queue, order)
  if (!input) return
  const result = projectActivity({ ...input, state: read.control?.state, action: read.control?.action })
  if (result.complete) return { result, input, scope, queue, order, ageMs }
}

/**
 * Supply the activity views with one authorized feature, before display filters.
 * Pass even an empty result to update on every change of access. No tracker payloads or queue keys.
 */
export function planningInput(read: PlanningRead): Pick<Input, 'access' | 'snapshots' | 'asOfMs' | 'maxAgeMs'> {
  const empty = { access: [], snapshots: [], asOfMs: 0, maxAgeMs: 0 }
  try {
    return read.current ? join(read, read.current)?.input ?? empty : empty
  } catch {
    return empty
  }
}

function project(read: PlanningRead, pin: Authority) {
  const joined = join(read, pin)
  if (!joined) return unavailable()
  const { result, scope, queue, order, ageMs } = joined

  const visible = new Set(result.rows.map(row => row.identity.id))
  const rows = result.rows.map((row, i) => {
    const id = row.identity.id, entry = scope.members.get(id)!
    const tracker = scope.tracker.get(entry.ref)!
    const pickup = tracker.values.ready === true
    const qpos = queue.rank.get(id) ?? null
    const sec: 'now' | 'hist' | 'plan' | 'nq' = row.lifecycle === 'Active' ? 'now' : row.lifecycle === 'Done' ? 'hist' :
      row.planning!.section
    const cue = sec === 'plan' && (qpos !== null || row.queueHeld || row.blocked) ?
      { held: row.queueHeld ? 'Queue hold' : null, waitAny: row.blocked === true } : null
    const ord = row.end === undefined ? qpos ?? queue.rank.size + i + 1 : -row.end
    return { ...row, id, sec, pickup, qpos, cue, ord,
      deps: (order.links.get(id) ?? []).filter(key => visible.has(key)),
      wave: read.order.data.view.complete ? order.subjects.get(id)!.wave : undefined }
  })
  const sections = {
    plan: rows.filter(row => row.sec === 'plan').sort((a, b) => a.ord - b.ord),
    nq: rows.filter(row => row.sec === 'nq'), now: rows.filter(row => row.sec === 'now'),
    hist: rows.filter(row => row.sec === 'hist').sort((a, b) => a.ord - b.ord),
  }
  return { kind: 'ready', epoch: pin.epoch, generation: pin.generation, ageMs, state: result.state,
    orderRevision: pin.orderRevision, orderComplete: read.order.data.view.complete,
    queueRevision: pin.queueRevision, sections } as const
}

/**
 * Project already authorized ticket reads for one board. No I/O, edits, claims or dispatch authority.
 * @param read - Current pin, owner pages and optional same-view controls. Times are milliseconds.
 * @returns Section rows with rank before filtering. On unavailable the caller must clear the entire view.
 */
export function projectPlanning(read: PlanningRead) {
  try {
    return read.current ? project(read, read.current) : unavailable()
  } catch {
    return unavailable()
  }
}
