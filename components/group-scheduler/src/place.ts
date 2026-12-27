type Binding = { host: string, instance: string, boot: string }
  | { service: string, tenantRef: string, projectRef: string, connectionRevision: string }
type Pin = { gateway: string, binding: Binding, optionId?: string }
type Target = Pin & { optionId: string }
type Route = Target & {
  funded: boolean | null, fit: 'yes' | 'no' | 'unknown', reason?: string, parentGrant?: string
}
type Limit = { id: string, sampleId: string, remaining: number | null }

/** A scoped work key, ticket eligibility and current authorization and operation fit on each exact option. */
export type Task = {
  work: string, initiative: string, urgency: number, order: number, eligible: boolean | null
  requires: readonly string[], routes: readonly Route[], reason?: string, pin?: Pin, parentGrant?: string
}

/** One destination option. Slots belong to the shared session budget. Additional limits count starts. */
export type Host = Target & {
  budget: string, sampleId: string, observedMs: number, validUntilMs: number
  slots: number | null, priority?: number, capabilities: readonly string[], limits?: readonly Limit[]
}

type Input = {
  revision: string, atMs: number, tasks: readonly Task[], offers: readonly Host[]
  impact?: { revision: string, counts: ReadonlyMap<string, number> }
  rankWork(tasks: readonly Task[], impact?: ReadonlyMap<string, number>): Task | 'incomplete-service'
  rankHosts(task: Task, hosts: readonly Host[]): Host
}
type Reason = { work: string, target?: Target, reason: string, detail?: string }
type Result = { excluded: Reason[] } & (
  | { hold: 'invalid' | 'none-eligible' | 'incomplete-service', work?: never }
  | (Target & { work: string, revision: string, sampleId: string, debits: string[], hold?: never })
)

const whole = (n: number) => Number.isSafeInteger(n) && n >= 0
const named = (s: string) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()
const optional = (s?: string) => s === undefined || named(s)
const known = (v: unknown) => v === null || typeof v === 'boolean'
const strings = (list: readonly string[]) => Array.isArray(list) && [...list].every(named)
const object = (v: unknown) => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype

function validPin(t: Pin) {
  if (!object(t) || !named(t.gateway) || !optional(t.optionId) || !object(t.binding)) return false
  const b = t.binding
  return 'host' in b ? !('service' in b) && named(b.host) && named(b.instance) && named(b.boot)
    : named(b.service) && named(b.tenantRef) && named(b.projectRef) && named(b.connectionRevision)
}

const target = (t: Target) => validPin(t) && named(t.optionId)

// A new boot or connection revision cannot coexist with an old observation of the same route.
function identity({ gateway, binding, optionId }: Target) {
  return JSON.stringify([gateway, 'host' in binding ? binding.instance : null, optionId])
}

function matches(a: Pin, b: Target) {
  const x = a.binding, y = b.binding
  if (a.gateway !== b.gateway || a.optionId !== undefined && a.optionId !== b.optionId) return false
  if ('host' in x) return 'host' in y && x.host === y.host && x.instance === y.instance && x.boot === y.boot
  return 'service' in y && x.service === y.service && x.tenantRef === y.tenantRef &&
    x.projectRef === y.projectRef && x.connectionRevision === y.connectionRevision
}

function validTask(t: Task) {
  return object(t) && named(t.work) && named(t.initiative) && whole(t.urgency) && whole(t.order) &&
    known(t.eligible) && optional(t.reason) && optional(t.parentGrant) && strings(t.requires) &&
    (t.pin === undefined || validPin(t.pin)) && Array.isArray(t.routes) &&
    [...t.routes].every(r => target(r) && known(r.funded) && ['yes', 'no', 'unknown'].includes(r.fit) &&
      optional(r.reason) && optional(r.parentGrant)) &&
    new Set(t.routes.map(identity)).size === t.routes.length
}

function validHost(h: Host) {
  return target(h) && named(h.budget) && named(h.sampleId) && whole(h.observedMs) && whole(h.validUntilMs) &&
    (h.priority === undefined || whole(h.priority)) && (h.slots === null || whole(h.slots)) && strings(h.capabilities) &&
    (h.limits === undefined || Array.isArray(h.limits) && [...h.limits].every(l => object(l) &&
      named(l.id) && named(l.sampleId) && (l.remaining === null || whole(l.remaining))))
}

function limits(host: Host) {
  return [{ id: host.budget, sampleId: host.sampleId, remaining: host.slots }, ...(host.limits ?? [])]
}

function current(host: Host, atMs: number) {
  return host.observedMs <= atMs && atMs < host.validUntilMs
}

function conflicts(offers: readonly Host[], atMs: number) {
  const seen = new Map<string, Limit>(), disputed = new Set<string>()
  for (const host of offers) {
    if (!current(host, atMs)) continue
    for (const limit of limits(host)) {
      const first = seen.get(limit.id)
      if (first && (first.sampleId !== limit.sampleId || first.remaining !== limit.remaining)) disputed.add(limit.id)
      seen.set(limit.id, limit)
    }
  }
  return disputed
}

function check(task: Task, host: Host, route: Route | undefined, atMs: number, disputed: Set<string>) {
  const reasons: { reason: string, detail?: string }[] = []
  if (task.pin && !matches(task.pin, host)) reasons.push({ reason: 'pinned elsewhere' })
  if (!current(host, atMs)) reasons.push({ reason: 'stale' })
  for (const cap of new Set(task.requires.toSorted())) {
    if (!host.capabilities.includes(cap)) reasons.push({ reason: 'missing capability', detail: cap })
  }
  if (route?.funded !== true) reasons.push({ reason: route?.funded === false ? 'not funded' : 'funding unknown' })
  if (route && route.fit !== 'yes') {
    reasons.push({ reason: route.fit === 'no' ? 'does not fit' : 'fit unknown', ...(route.reason && { detail: route.reason }) })
  }
  if (task.parentGrant !== route?.parentGrant) reasons.push({ reason: 'parent grant mismatch' })
  const debits = new Map(limits(host).map(limit => [limit.id, limit.remaining]))
  if (task.parentGrant) debits.delete(host.budget)
  const ids = [...debits.keys()].sort()
  for (const id of ids) {
    if (disputed.has(id)) reasons.push({ reason: 'conflicting limit', detail: id })
    else if (!debits.get(id)) reasons.push({ reason: debits.get(id) === 0 ? 'full' : 'capacity unknown', detail: id })
  }
  return { reasons, debits: ids }
}

function impactFor(tasks: readonly Task[], { revision, impact }: Input) {
  if (!impact || impact.revision !== revision) return
  const counts = new Map<string, number>()
  for (const task of tasks) {
    const count = impact.counts.get(task.work)
    if (count === undefined || !whole(count)) return
    counts.set(task.work, count)
  }
  return counts
}

type Pair = { host: Host, route: Route, debits: string[] }
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

// Resolve the rankers' choices by identity against private copies. Sorting their input in place
// or changing a displayed field cannot substitute different work or an unverified destination.
function rank(ready: Map<Task, Pair[]>, input: Input) {
  const eligible = [...ready.keys()]
  const group = eligible.filter(t => t.urgency === eligible[0].urgency)
  const tasks = structuredClone(group)
  const picked = input.rankWork([...tasks], impactFor(group, input))
  if (picked === 'incomplete-service') return picked
  const task = group[tasks.indexOf(picked)]
  const pairs = ready.get(task)
  if (!pairs) return
  const hosts = structuredClone(pairs.map(p => p.host))
  const selection = input.rankHosts(structuredClone(task), [...hosts])
  const pair = pairs[hosts.indexOf(selection)]
  if (pair) return { work: task.work, host: pair.host, debits: pair.debits }
}

/**
 * Preview one option without granting capacity, reserving funds or starting a worker.
 * @param input - One authorized snapshot. Use a common atMs and exclusive validUntilMs. Funding,
 * fit and any live parent grant must be checked by their owners for this work and binding.
 * Rankers pick a supplied element. Work ranking sees only the highest eligible urgency, in queue
 * order, with current release counts only if complete. Host ranking sees only matching options.
 * @returns The exact choice with unique provisional debits or a hold, plus independent exclusions.
 * Recheck the decision and all grants before dispatch.
 */
export function place(input: Input): Result {
  const invalid: Result = { hold: 'invalid', excluded: [] }
  if (!object(input) || !named(input.revision) || !whole(input.atMs) ||
      !Array.isArray(input.tasks) || !Array.isArray(input.offers) ||
      typeof input.rankWork !== 'function' || typeof input.rankHosts !== 'function') return invalid
  const tasks: Task[] = [...input.tasks], offers: Host[] = [...input.offers]
  if (!tasks.every(validTask) || !offers.every(validHost) ||
      new Set(offers.map(identity)).size !== offers.length || new Set(tasks.map(t => t.work)).size !== tasks.length) return invalid
  const disputed = conflicts(offers, input.atMs)
  const excluded: Reason[] = []
  const ready = new Map<Task, Pair[]>()
  offers.sort((a, b) => compare(identity(a), identity(b)))
  tasks.sort((a, b) => b.urgency - a.urgency || a.order - b.order || compare(a.work, b.work))
  for (const task of tasks) {
    const { work } = task
    if (task.eligible !== true) {
      excluded.push({ work, reason: task.eligible === false ? 'not eligible' : 'eligibility unknown',
        ...(task.reason && { detail: task.reason }) })
    }
    if (!offers.length) excluded.push({ work, reason: 'no offers' })
    const pairs: Pair[] = []
    for (const host of offers) {
      const { gateway, binding, optionId } = host
      const route = task.routes.find(candidate => matches(candidate, host))
      const { reasons, debits } = check(task, host, route, input.atMs, disputed)
      for (const cause of reasons) excluded.push({ work, target: { gateway, binding, optionId }, ...cause })
      if (route && !reasons.length) pairs.push({ host, route, debits })
    }
    if (task.eligible === true && pairs.length) ready.set({ ...task, routes: pairs.map(p => p.route) }, pairs)
  }
  if (!ready.size) return { hold: 'none-eligible', excluded }
  const choice = rank(ready, input)
  if (!choice) return invalid
  if (choice === 'incomplete-service') return { hold: choice, excluded }
  const { gateway, binding, optionId, sampleId } = choice.host
  return { work: choice.work, gateway, binding, optionId, revision: input.revision, sampleId, debits: choice.debits, excluded }
}
