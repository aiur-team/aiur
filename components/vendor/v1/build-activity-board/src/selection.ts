type Frame = { repository: string, grant: string, revision: string }
type Member = { id: string, generation: string }
type Identity = Member & { repository: string, grant: string, kind: 'ticket' | 'job' }
type Work = Member & {
  title: string, epic?: string, feature?: string, lane?: string
  repository?: string, identity?: Identity
}
type Cause = { reason: string, step?: string }
type Ticket = Work & {
  lifecycle: 'Open' | 'Active' | 'Done'
  closure?: { end: number, status: 'closed' | 'not_planned' }
  planning?: { position: number | null, pickup: boolean }
  queueHeld?: boolean
  pauses: readonly Cause[]
  blockers: readonly Cause[]
}
type Dependency = Frame & Member & {
  dependency: 'clear' | 'unmet' | 'outside' | 'incomplete'
  impact?: { revision: string, authorized: boolean, count: number }
}
type Attempt = Frame & Identity & { stalled: boolean, provider: string | null }
type Snapshot = Frame & {
  observedMs: number | null, coverage: 'complete' | 'partial'
  tickets: readonly Ticket[], jobs?: readonly Work[]
  graph?: readonly Dependency[], attempts?: readonly Attempt[]
  unavailable?: readonly ('tickets' | 'jobs' | 'graph' | 'attempts')[]
}
type Scope = {
  epic?: string, feature?: string, lane?: string, lifecycle?: Ticket['lifecycle']
  paused?: boolean, blocked?: boolean, queueHeld?: boolean, held?: boolean, stalled?: boolean
}
type View = 'list' | 'timeline' | 'kanban' | 'graph'
type State = { view: View, scope: Scope, selected: Identity | null }
type Action =
  | { type: 'select', identity: Identity | null }
  | { type: 'filter', scope: Scope }
  | { type: 'view', view: View }
  | { type: 'restore', saved: unknown }
type Input = {
  access: readonly Frame[], snapshots: readonly Snapshot[], asOfMs: number, maxAgeMs: number
  state?: Partial<State>, action?: Action
}

const named = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function current(frame: Frame, item: Frame) {
  return frame.repository === item.repository && frame.grant === item.grant && frame.revision === item.revision
}

const identityFields = ['repository', 'kind', 'id', 'generation', 'grant'] as const

function sameIdentity(value: unknown, expected: Identity) {
  return record(value) && identityFields.every(name => Object.hasOwn(value, name) && value[name] === expected[name])
}

function key(kind: Identity['kind'], { id, generation }: Member) {
  return JSON.stringify([kind, id, generation])
}

function status(frame: Frame, page: Snapshot | undefined, { asOfMs, maxAgeMs }: Input) {
  const reasons: string[] = []
  let ageMs: number | null = null
  const observed = page?.observedMs
  if (!page) reasons.push('unavailable snapshot')
  else if (!Number.isSafeInteger(asOfMs) || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0) reasons.push('invalid clock')
  else if (observed == null || !Number.isSafeInteger(observed) || observed < 0) reasons.push('missing sample')
  else if (observed > asOfMs) reasons.push('clock skew')
  else {
    ageMs = asOfMs - observed
    if (ageMs > maxAgeMs) reasons.push('stale sample')
  }
  if (page && page.coverage !== 'complete') reasons.push('partial coverage')
  if (page) for (const section of ['tickets', 'jobs', 'graph', 'attempts'] as const) {
    if (!Array.isArray(page[section]) || page.unavailable?.includes(section)) reasons.push(section + ' unavailable')
  }
  const freshness: 'stale' | 'unknown' | 'fresh' =
    ageMs !== null && ageMs > maxAgeMs ? 'stale' : reasons.length ? 'unknown' : 'fresh'
  return { repository: frame.repository, revision: frame.revision, ageMs, freshness, reasons }
}

function causes(items: readonly Cause[]) {
  return items.map(({ reason, step }) => step === undefined ? { reason } : { reason, step })
}

function list<T>(section: readonly T[] | undefined): readonly T[] {
  return Array.isArray(section) ? section : []
}

function evidence(page: Snapshot) {
  const graph = new Map<string, Dependency | undefined>()
  const attempts = new Map<string, Pick<Attempt, 'stalled' | 'provider'>>()
  if (!page.unavailable?.includes('graph')) {
    for (const edge of list(page.graph)) {
      if (!current(page, edge)) continue
      const ref = key('ticket', edge)
      const known = ['clear', 'unmet', 'outside', 'incomplete'].includes(edge.dependency)
      graph.set(ref, graph.has(ref) || !known ? undefined : edge)
    }
  }
  if (!page.unavailable?.includes('attempts')) {
    for (const attempt of list(page.attempts)) {
      if (!current(page, attempt)) continue
      const ref = key(attempt.kind, attempt), prior = attempts.get(ref)
      const provider = named(attempt.provider) && (!prior || prior.provider === attempt.provider) ? attempt.provider : null
      attempts.set(ref, { stalled: prior?.stalled === true || attempt.stalled, provider })
    }
  }

  return { graph, attempts }
}

function plan(ticket?: Ticket) {
  if (ticket?.lifecycle !== 'Open' || !ticket.planning) return
  const { position, pickup } = ticket.planning
  if (typeof pickup !== 'boolean' || (position !== null && (!Number.isSafeInteger(position) || position < 1))) return
  return { position, pickup, section: position !== null || pickup ? 'plan' as const : 'nq' as const }
}

function closure(ticket: Ticket | undefined, asOfMs: number) {
  if (ticket?.lifecycle !== 'Done' || !ticket.closure) return
  const { end, status } = ticket.closure
  if (status !== 'closed' && status !== 'not_planned') return
  if (Number.isSafeInteger(end) && end >= 0 && end <= asOfMs && Number.isFinite(new Date(end).valueOf())) {
    return { end, status }
  }
}

function assemble(page: Snapshot, fresh: boolean, asOfMs: number) {
  const { graph, attempts } = evidence(page)
  const members = [
    ...list(page.tickets).map(item => ({ kind: 'ticket', item, ticket: item } as const)),
    ...list(page.jobs).map(item => ({ kind: 'job', item, ticket: undefined } as const)),
  ]
  const seen = new Map<string, string>()
  const rows = []
  for (const { kind, item, ticket } of members) {
    const { id, generation, title, epic, feature, lane } = item
    if (!named(id) || !named(generation)) return
    const ref = key(kind, item)
    const identity: Identity = { repository: page.repository, grant: page.grant, kind, id, generation }
    if (item.repository !== undefined && item.repository !== page.repository) return
    if (item.identity !== undefined && !sameIdentity(item.identity, identity)) return
    const edge = graph.get(ref), attempt = attempts.get(ref)
    const dependency = ticket ? edge?.dependency ?? 'incomplete' : null
    const pauses = causes(ticket?.pauses ?? []), blockers = causes(ticket?.blockers ?? [])
    const knownBlock = blockers.length > 0 || dependency === 'unmet' || dependency === 'outside'
    const blocked = ticket && !knownBlock && (!fresh || dependency === 'incomplete') ? null : knownBlock
    const impact = edge?.impact
    const showImpact = fresh && impact?.authorized === true && impact.revision === page.revision &&
      Number.isSafeInteger(impact.count) && impact.count >= 0 && dependency !== 'incomplete'
    const planning = fresh && plan(ticket)
    const row = {
      identity, title, epic, feature, lane, lifecycle: ticket?.lifecycle ?? null,
      paused: pauses.length > 0, pauses, blocked, blockers, dependency,
      stalled: attempt?.stalled ?? null, provider: attempt?.provider ?? null,
      ...(planning && { planning }),
      ...(fresh && closure(ticket, asOfMs)),
      ...(fresh && ticket?.queueHeld === true && { queueHeld: true as const }),
      ...(showImpact && { impact: impact.count }),
    }
    const previous = seen.get(ref)
    const description = JSON.stringify(row)
    if (previous && previous !== description) return
    if (!previous) rows.push(row)
    seen.set(ref, description)
  }
  return rows
}

type Row = NonNullable<ReturnType<typeof assemble>>[number]

function matches(row: Row, scope: Scope) {
  return (!scope.epic || scope.epic === row.epic) && (!scope.feature || scope.feature === row.feature) &&
    (!scope.lane || scope.lane === row.lane) && (!scope.lifecycle || scope.lifecycle === row.lifecycle) &&
    (!scope.paused || row.paused) && (!scope.blocked || row.blocked === true) &&
    (!scope.queueHeld || row.queueHeld === true) &&
    (!scope.held || row.queueHeld === true || row.paused || row.blocked === true) && (!scope.stalled || row.stalled === true)
}

function validScope(scope: unknown): scope is Scope {
  if (!record(scope)) return false
  return Object.entries(scope).every(([name, value]) => {
    if (name === 'epic' || name === 'feature' || name === 'lane') return named(value)
    if (name === 'lifecycle') return value === 'Open' || value === 'Active' || value === 'Done'
    return ['blocked', 'queueHeld', 'held', 'paused', 'stalled'].includes(name) && typeof value === 'boolean'
  })
}

function reduce(rows: Row[], state: State, action?: Action): State {
  function selection(value: unknown, scope: Scope) {
    if (!record(value)) return null
    return rows.find(row => sameIdentity(value, row.identity) && matches(row, scope))?.identity ?? null
  }

  const here = { ...state, selected: selection(state.selected, state.scope) }
  if (!action) return here
  switch (action.type) {
    case 'filter': return { ...here, scope: action.scope, selected: selection(here.selected, action.scope) }
    case 'view': return { ...here, view: action.view }
    case 'select': {
      const selected = selection(action.identity, here.scope)
      return selected || action.identity === null ? { ...here, selected } : here
    }
    case 'restore': {
      const { saved } = action
      if (!record(saved) || !validScope(saved.scope)) return here
      const { view, scope } = saved
      if (view !== 'list' && view !== 'kanban' && view !== 'timeline' && view !== 'graph') return here
      const selected = selection(saved.selected, scope)
      return selected || saved.selected === null ? { view, scope, selected } : here
    }
  }
}

/**
 * Project authorized work and round-trip the Dashboard's selection without tracker reads.
 * @param input - The host supplies each current grant generation and revision separately from
 * its authorized owner snapshots. Use nonsecret grant IDs, safe causes and one dependency
 * summary per ticket. Supply empty arrays for known empty sections. Source sample time, observation cutoff and age limit use milliseconds.
 * Optional tracker closure times are milliseconds. A closed ticket makes no claim about a merge.
 * @returns Visible rows, source freshness and serializable state. A null blocked flag means
 * unknown dependency evidence. Restore a link via the restore action to keep the current view
 * on failure. Only fresh, complete sources set complete. Rows never authorize work.
 */
export function projectActivity(input: Input) {
  const { access, snapshots } = input
  const all: Row[] = []
  const frames = new Map<string, Frame>()
  const ambiguous = new Set<string>()
  for (const frame of access) {
    const prior = frames.get(frame.repository)
    if (![frame.repository, frame.grant, frame.revision].every(named) || (prior && !current(prior, frame))) {
      ambiguous.add(frame.repository)
    }
    frames.set(frame.repository, frame)
  }
  const sources = [...frames.values()].map(frame => {
    const pages = ambiguous.has(frame.repository) ? [] : snapshots.filter(item => current(frame, item))
    const page = pages.length === 1 ? pages[0] : undefined
    const source = status(frame, page, input)
    if (!page) return source
    const rows = assemble(page, source.freshness === 'fresh', input.asOfMs)
    if (!rows) return { ...source, freshness: 'unknown' as const, reasons: [...source.reasons, 'ambiguous identity'] }
    all.push(...rows)
    return source
  })
  const { view = 'list', selected = null, scope = {} } = input.state ?? {}
  const next = reduce(all, { view, selected, scope }, input.action)
  const rows = all.filter(row => matches(row, next.scope)).map(row => ({ ...row, selected: row.identity === next.selected }))
  const state = { view: next.view, scope: { ...next.scope }, selected: next.selected && { ...next.selected } }
  return { rows, sources, state, complete: sources.length > 0 && sources.every(source => source.freshness === 'fresh') }
}
