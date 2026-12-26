const efforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const
type Effort = typeof efforts[number]
type Route = {
  id: string, host: string, provider: string, transport: string, model: string,
  family: string | null, account: string, billing: 'subscription' | 'api' | 'credits', billingRef: string,
}
type Candidate = {
  route: Route, granted: boolean, funding: 'funded' | 'exhausted' | 'unknown',
  operations: readonly string[], efforts: readonly Effort[], blocked?: 'unavailable' | 'authentication' | 'unknown',
  surplus?: { fresh: boolean, resetInMs: number },
}
type Request = {
  host: string, operation: string, minimum: Effort, candidates: readonly Candidate[], pin?: Partial<Route>,
  retry?: { route: Route, effort: Effort }, writerFamily?: string | null, paidRoutes?: readonly Route[],
  routePriority?: readonly string[], allocation?: 'ordered' | 'smart', ceiling?: Effort, policy?: Policy,
}
type Exclusion = { id: string, reason: string }
type Decision =
  | { status: 'chosen', route: Route, effort: Effort, reason: 'ordered' | 'expiring', excluded: Exclusion[], intent?: Intent }
  | { status: 'hold', reason: string, excluded: Exclusion[] }

type Level = '1' | '2' | '3' | '4' | '5'
type Settings = { model?: string, effort?: Effort }
type Tags = Settings & { complexity?: Level }
type Table = { revision: string, levels: Partial<Record<Level, Settings>> }
type Release = { provider: string, alias: string, id: string, channel: 'stable' | 'supported' | 'preview' | 'retired' }
type Policy = {
  decisionRef: string, gateway: Table, repository: Table,
  ticket: { revision: string, tags: readonly string[], authorized: readonly (keyof Tags)[] },
  override?: Settings & { revision: string, current: boolean, authorized: readonly (keyof Settings)[] },
  catalog: { revision: string, fresh: boolean, releases: readonly Release[] },
}
type Origin = Tags & { source: 'gateway' | 'repository' | 'ticket' | 'override', revision: string }
type Intent = {
  requested: string, model: string, provider: string, effort: Effort,
  sources: Origin[], catalogRevision: string, decisionRef: string,
}

const fields = ['id', 'host', 'provider', 'transport', 'model', 'family', 'account', 'billing', 'billingRef'] as const
const named = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

function plain(value: unknown) {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function readTags({ tags, authorized }: Policy['ticket']): Tags | undefined {
  if (!Array.isArray(tags) || !Array.isArray(authorized)) return
  const values = new Map<string, string>()
  for (const tag of tags) {
    if (typeof tag !== 'string') return
    const [key, ...rest] = tag.split(':')
    if (key !== 'complexity' && key !== 'model' && key !== 'effort') continue
    const value = rest.join(':')
    if (!authorized.includes(key) || !named(value)) return
    if (values.has(key) && values.get(key) !== value) return
    if (key === 'complexity' && !/^[1-5]$/.test(value)) return
    if (key === 'model' && value === 'latest') return
    if (key === 'effort' && !efforts.some(effort => effort === value)) return
    values.set(key, value)
  }
  return Object.fromEntries(values)
}

function releaseFor(requested: string, catalog: Policy['catalog']) {
  if (requested === 'latest') return
  const alias = requested.replace(/:latest$/, '')
  const exact = catalog.releases.filter(row => row.id === requested)
  if (exact.length) {
    if (catalog.releases.some(row => row.alias === requested)) return
    const [row] = exact
    if (exact.length === 1 && alias === requested && (row.channel === 'stable' || row.channel === 'supported')) return row
    return
  }
  if (!alias || catalog.fresh !== true) return
  const current = catalog.releases.filter(row => row.alias === alias && row.channel === 'stable')
  if (current.length === 1 && catalog.releases.filter(row => row.id === current[0].id).length === 1) return current[0]
}

function resolveModel(policy: Policy): Intent | string {
  if (!plain(policy)) return 'invalid policy'
  const { ticket, catalog, override, decisionRef } = policy
  if (!plain(ticket) || !plain(catalog) || !Array.isArray(catalog.releases) ||
      !catalog.releases.every(plain)) return 'invalid policy'
  if (!named(decisionRef) || !named(catalog.revision) || !named(ticket.revision)) return 'missing revision'
  const tags = readTags(ticket)
  if (!tags) return 'invalid ticket tags'
  const sources: Origin[] = []
  for (const source of ['gateway', 'repository'] as const) {
    if (!plain(policy[source]) || !plain(policy[source].levels)) return 'invalid settings'
    const { levels, revision } = policy[source]
    if (!named(revision)) return 'missing revision'
    if (tags.complexity && Object.hasOwn(levels, tags.complexity)) {
      const settings = levels[tags.complexity]
      if (!settings || !plain(settings)) return 'invalid settings'
      const { model, effort } = settings
      sources.push({ source, revision, ...(model !== undefined && { model }), ...(effort !== undefined && { effort }) })
    }
  }
  sources.push({ source: 'ticket', revision: ticket.revision, ...tags })
  if (override !== undefined) {
    if (!plain(override) || override.current !== true || !named(override.revision)) return 'stale override'
    if (!Array.isArray(override.authorized)) return 'unauthorized override'
    const origin: Origin = { source: 'override', revision: override.revision }
    if (override.model !== undefined) {
      if (!override.authorized.includes('model')) return 'unauthorized override'
      origin.model = override.model
    }
    if (override.effort !== undefined) {
      if (!override.authorized.includes('effort')) return 'unauthorized override'
      origin.effort = override.effort
    }
    sources.push(origin)
  }
  const requested = sources.findLast(row => row.model !== undefined)?.model
  const effort = sources.findLast(row => row.effort !== undefined)?.effort
  if (!named(requested) || !effort || !efforts.includes(effort)) return 'missing model or effort'
  const release = releaseFor(requested, catalog)
  if (!release) return 'unresolved release'
  return { requested, model: release.id, provider: release.provider, effort, sources, catalogRevision: catalog.revision, decisionRef }
}

function validBinding(route: Partial<Route>, partial = false) {
  if (!plain(route)) return false
  if (Object.keys(route).some(key => !fields.some(field => field === key))) return false
  return fields.every(key => {
    if (!Object.hasOwn(route, key)) return partial
    const value = route[key]
    if (key === 'family' && value === null) return !partial
    if (!named(value)) return false
    if (key === 'billing') return ['subscription', 'api', 'credits'].includes(value)
    if (key === 'model') return value !== 'latest' && !value.endsWith(':latest')
    return true
  })
}

function matches(route: Route, pin: Partial<Route>) {
  return fields.every(key => !Object.hasOwn(pin, key) || route[key] === pin[key])
}

function sameReport(left: Candidate, right: Candidate) {
  const same = (a: readonly string[], b: readonly string[]) =>
    Array.isArray(a) && Array.isArray(b) && a.every(value => b.includes(value)) && b.every(value => a.includes(value))
  return left.granted === right.granted && left.funding === right.funding && left.blocked === right.blocked &&
    same(left.operations, right.operations) && same(left.efforts, right.efforts) && reset(left) === reset(right)
}

function register(candidates: readonly Candidate[], excluded: Exclusion[]) {
  const registry = new Map<string, Candidate>()
  for (const item of candidates) {
    const route = item?.route
    if (!plain(item) || !validBinding(route)) {
      excluded.push({ id: named(route?.id) ? route.id : '', reason: 'invalid' })
      continue
    }
    const previous = registry.get(route.id)
    if (!previous) registry.set(route.id, item)
    else if (!matches(previous.route, route)) excluded.push({ id: route.id, reason: 'conflict' })
    else if (!sameReport(previous, item)) registry.set(route.id, { ...previous, blocked: 'unknown' })
  }
  return registry
}

function exclusion(item: Candidate, request: Request, effort: Effort, intent?: Intent) {
  const { route } = item
  if (request.routePriority && !request.routePriority.includes(route.id)) return 'not listed'
  if (request.pin && !matches(route, request.pin)) return 'pin'
  if (request.retry && !matches(route, request.retry.route)) return 'retry'
  if (intent && (route.model !== intent.model || route.provider !== intent.provider)) return 'model'
  if (route.host !== request.host) return 'host'
  if (!Object.hasOwn(item, 'granted') || item.granted !== true) return 'grant'
  if (route.billing !== 'subscription') {
    const paid = request.paidRoutes
    if (!Array.isArray(paid) || !paid.some(binding => validBinding(binding) && matches(route, binding))) return 'payer'
  }
  if (item.blocked === 'unavailable' || item.blocked === 'authentication') return item.blocked
  if (item.blocked !== undefined) return 'unknown'
  if (item.funding !== 'funded') return item.funding === 'exhausted' ? 'exhausted' : 'unknown'
  if (!Array.isArray(item.operations) || !item.operations.includes(request.operation)) return 'operation'
  if (!Array.isArray(item.efforts) || !item.efforts.includes(effort)) return 'effort'
  if (request.writerFamily !== undefined &&
      (!named(request.writerFamily) || !route.family || route.family === request.writerFamily)) return 'family'
}

function reset(item: Candidate) {
  const { surplus } = item
  return item.route.billing === 'subscription' && surplus?.fresh === true &&
    Number.isFinite(surplus.resetInMs) && surplus.resetInMs > 0 ? surplus.resetInMs : Infinity
}

/**
 * Preview a route without launching or reserving. Pass the original admission as retry.
 * @param request - Supply current facts for each exact binding. The host verifies the account,
 * canonical family, supported operations and funding for the requested effort. Supply surplus
 * forecasts with milliseconds until reset only for interchangeable subscriptions. Paid routes
 * require an independent approval for the full route, including account and billing reference.
 * Keep those approvals separate from candidate reports. Omit pin when unrestricted.
 * Policy snapshots carry authorized fields and a decision reference for the verified scope and revisions.
 * A current override means the caller checked the delegation, actor, role, attempt and expiry.
 * @returns The exact proposal or a hold, with one reason for each exclusion. Recheck before launch.
 */
export function chooseProvider(request: Request): Decision {
  const excluded: Exclusion[] = []
  const hold = (reason: string): Decision => ({ status: 'hold', reason, excluded })
  if (!plain(request) || !Array.isArray(request.candidates)) return hold('invalid request')
  const { candidates, routePriority, allocation, pin, minimum, retry } = request
  if (!named(request.host) || !named(request.operation) || !efforts.includes(minimum)) return hold('invalid request')
  if (allocation !== undefined && allocation !== 'ordered' && allocation !== 'smart') return hold('allocation')
  if (pin !== undefined && (!validBinding(pin, true) || !Object.keys(pin).length)) return hold('pin')
  const intent = request.policy === undefined ? undefined : resolveModel(request.policy)
  if (typeof intent === 'string') return hold(intent)
  const effort = intent?.effort ?? minimum
  if (efforts.indexOf(effort) < efforts.indexOf(minimum) ||
      (request.ceiling !== undefined && efforts.indexOf(effort) > efforts.indexOf(request.ceiling))) return hold('effort')
  if (retry !== undefined && (!retry || !validBinding(retry.route) || retry.effort !== effort)) return hold('retry')
  const registry = register(candidates, excluded)
  if (routePriority !== undefined && (!Array.isArray(routePriority) || new Set(routePriority).size !== routePriority.length ||
      routePriority.some(id => !registry.has(id)))) return hold('priority')

  const eligible: Candidate[] = []
  for (const item of registry.values()) {
    const reason = exclusion(item, request, effort, intent)
    if (reason) excluded.push({ id: item.route.id, reason })
    else eligible.push(item)
  }
  if (!eligible.length) return hold('no eligible route')
  if (routePriority) eligible.sort((a, b) => routePriority.indexOf(a.route.id) - routePriority.indexOf(b.route.id))
  if (allocation === 'smart') eligible.sort((a, b) => reset(a) - reset(b))
  const first = eligible[0]
  const reason = allocation === 'smart' && reset(first) < Infinity ? 'expiring' : 'ordered'
  return { status: 'chosen', route: { ...first.route }, effort, reason, excluded, ...(intent && { intent }) }
}
