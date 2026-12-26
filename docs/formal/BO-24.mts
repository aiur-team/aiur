import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-24.md, launch/MODEL-REGISTRY.md, integration/reviews/14-26.md,
// integration/methods.json (V1-24-A). No code of this owner is merged yet.
// Domain: choice: two routes in four conditions and two in two, eight pins, two efforts, three allocations, five saved orders, credits on or off, one writer family or none.
// Intent: every list of up to three from eight ticket tags, four repository settings, three overrides, two floors, a fresh or stale catalog.
// Health: every history of up to four from eleven events. Boost: two required windows with 0 to 4 units, no reading, or missing. Dispatch: two jobs with two tries and one, 2 or 3 units,
// job 1 pinned to its first account, one end of the approval and one new approval, one deadline, one new login, one new release and seven reports from the provider.
export const contract = {
  owner: 'BO-24',
  scope: 'Which registered model, account and payer a job uses, at which effort, and whether the accepted route is the one that was chosen and funded.',
  assumptions: [
    'The host proved the real account behind each login name, and gives each login change a new generation.',
    'Funding, capability and catalog facts come from their owners with their age. The caller proved who set each tag and override, and reports health events in the order in which they happened.',
    'BO-25 reserves the units in one step. A refusal from the provider is proof that nothing runs for the try that it names.',
  ],
  invariants: [
    'One route must match the whole pin. Parts of two routes never satisfy it. A new preview and a retry keep the pin.',
    'The payer never changes silently. Credits need their own approval.',
    'Effort never goes below the requested minimum. It goes above only with fresh surplus in every window that the policy names. A window without a reading stops it.',
    'A failed attempt or a failed meter never blocks an account and never changes a quota. A rejected login blocks each name of that account. A verified login frees only itself, so another name waits for its own check.',
    'Work starts only on a report of the funded provider, account, model and effort, for the current try, while the route is approved, the login is the same and time is left.',
    'Units come back only when nothing was sent, or when the provider proves that nothing runs for the current try. A late refusal of an older try frees nothing.',
  ],
  progress: 'If one route satisfies every rule, choose returns it. A job that waits, with a try, the approval, time, one free unit and a login inside its pin, can preview, reserve, send and run in '
    + 'every reachable state. With no free unit it waits.',
  exclusions: [
    'Whether a real provider reports the true account and effort (live check for each provider).',
    'How much allowance is left (BO-23), protected shares (BO-29) and the stored reservation (BO-25).',
    'What each effort level costs, and whether two models are equally good for a task.',
    'A route that is revoked after the work started. BO-01 stops workers.',
  ],
  tickets: {
    'V1-24-A': 'register, resolve, choose and decide: one exact binding for each ID, each field from its own layer, and one whole route or a hold with every reason.',
    'V1-24-B': 'health: attempt, account and window are separate. A login that changed makes an old preview useless (step, reserve).',
    'V1-24-C': 'boost and decide: every window must be fresh and still cover what others hold.',
    'V1-24-D': 'step: two jobs race for one boost. Wrong, late or missing acknowledgements start nothing.',
  },
} as const

const efforts = ['low', 'medium', 'high'] as const
export type Effort = typeof efforts[number]
export type Route = { id: string, host: string, transport: string, model: string, family: string | null, account: string, payer: string }
// Names come from outside. constructor or __proto__ must not find what every object inherits.
const own = <T,>(table: Readonly<Record<string, T>> | undefined, name: string, inherited = false): T | undefined => table && (inherited || Object.hasOwn(table, name)) ? table[name] : undefined
const fields = ['id', 'host', 'transport', 'model', 'family', 'account', 'payer'] as const
/** Adds a route. An ID never gets another meaning. */
export function register(routes: readonly Route[], route: Route) {
  if (fields.some(field => field !== 'family' && !route[field])) return 'invalid'
  const old = routes.find(item => item.id === route.id)
  if (!old) return [...routes, route]
  return fields.every(field => old[field] === route[field]) ? routes : 'conflict'
}

export type Condition = 'ready' | 'revoked' | 'exhausted' | 'unknown'
export type Choice = {
  routes: readonly Route[], most: Readonly<Record<string, Effort>>, condition: Readonly<Record<string, Condition>>, pin: Partial<Route>, minimum: Effort
  order?: readonly string[], credits: boolean, writer?: string
  // Hour at which measured surplus expires. Only Smart uses it.
  smart?: Readonly<Record<string, { resetAt: number, fresh: boolean }>>
}
type Reason = 'not listed' | 'pin' | 'unknown' | 'revoked' | 'exhausted' | 'payer' | 'effort' | 'family'
export type WeakerChoice = `skip ${Reason}` | `skip the pinned ${Exclude<keyof Route, 'family'>}` | 'pin parts from two routes' | 'empty list allows all' | 'stale surplus counts'
  | 'inherited names count' | 'any condition is ready' | 'any minimum'
/** Returns one whole route, or no route and the reason for each one. */
export function choose(c: Choice, weaker?: WeakerChoice): { route: string | null, excluded: Record<string, string> } | 'invalid' {
  const order = c.order?.length === 0 && weaker === 'empty list allows all' ? undefined : c.order
  const ids = c.routes.map(route => route.id), pinned = Object.entries(c.pin) as [keyof Route, string][]
  if (new Set(ids).size < ids.length || pinned.some(([, value]) => !value) || (order && (new Set(order).size < order.length || order.some(id => !ids.includes(id))))) return 'invalid'
  if (!efforts.includes(c.minimum) && weaker !== 'any minimum') return 'invalid'
  const excluded = new Map<string, string>(), left: Route[] = []
  for (const route of c.routes) {
    const has = ([key, value]: [keyof Route, string]) => route[key] === value || weaker === 'skip the pinned ' + key
    const mixed = weaker === 'pin parts from two routes' && pinned.some(has) && pinned.every(([key, value]) => c.routes.some(other => other[key] === value))
    const condition = own(c.condition, route.id, weaker === 'inherited names count')
    const unknown = weaker === 'any condition is ready' || weaker === 'inherited names count' ? !condition || condition === 'unknown' : !['ready', 'revoked', 'exhausted'].includes(condition!)
    const reasons: [Reason, boolean][] = [
      ['not listed', !!order && !order.includes(route.id)], ['pin', !pinned.every(has) && !mixed],
      ['revoked', condition === 'revoked'], ['exhausted', condition === 'exhausted'], ['unknown', unknown],
      ['payer', route.payer.startsWith('credits') && !c.credits], ['effort', efforts.indexOf(own(c.most, route.id)!) < efforts.indexOf(c.minimum)],
      ['family', !!c.writer && (route.family === null || route.family === c.writer)],
    ]
    const reason = reasons.find(([name, wrong]) => wrong && weaker !== 'skip ' + name)?.[0]
    if (reason) excluded.set(route.id, reason)
    else left.push(route)
  }
  if (order) left.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  const expires = ({ id, payer }: Route) => {
    const surplus = own(c.smart, id)
    return surplus && Number.isFinite(surplus.resetAt) && (surplus.fresh || weaker === 'stale surplus counts') && !payer.startsWith('credits') ? surplus.resetAt : Infinity
  }
  // Sorting keeps the saved order for equal resets.
  left.sort((a, b) => expires(a) === expires(b) ? 0 : expires(a) - expires(b))
  return { route: left[0]?.id ?? null, excluded: Object.fromEntries(excluded) }
}

const table: readonly Route[] = [
  { id: 'r1', host: 'h1', transport: 'headless', model: 'M', family: 'claude', account: 'A', payer: 'plan A' },
  { id: 'r2', host: 'h1', transport: 'headless', model: 'M', family: 'claude', account: 'A', payer: 'credits A' },
  { id: 'r3', host: 'h2', transport: 'headless', model: 'M', family: 'claude', account: 'B', payer: 'plan B' },
  { id: 'r4', host: 'h1', transport: 'app', model: 'N', family: 'gpt', account: 'A', payer: 'plan A' },
]
const most = { r1: 'medium', r2: 'high', r3: 'high', r4: 'high' } as const, ready = { r1: 'ready', r2: 'ready', r3: 'ready', r4: 'ready' } as const
const base: Choice = { routes: table, most, condition: ready, pin: {}, minimum: 'medium', credits: false }
// Written from the promises: lay the pin over the route and see that nothing changes. It never calls choose.
function wrongChoice(c: Choice, result: ReturnType<typeof choose>) {
  if (result === 'invalid') return 'no answer'
  const usable = (r: Route) => JSON.stringify({ ...r, ...c.pin }) === JSON.stringify(r) && c.condition[r.id] === 'ready' && (c.credits || r.payer !== 'credits A') &&
    (c.minimum !== 'high' || r.id !== 'r1') && (!c.writer || (r.family ?? c.writer) !== c.writer) && (!c.order || c.order.includes(r.id))
  const good = c.routes.filter(usable), taken = c.routes.find(r => r.id === result.route)
  if (taken && !good.includes(taken)) return 'route that is not allowed'
  if (!taken && good.length) return 'needless hold'
  if (c.routes.some(r => good.includes(r) === Object.hasOwn(result.excluded, r.id))) return 'exclusion not explained'
  if (!taken) return
  const soon = good.filter(r => c.smart?.[r.id]?.fresh && r.payer !== 'credits A'), first = Math.min(...soon.map(r => c.smart![r.id].resetAt))
  const rivals = soon.length ? soon.filter(r => c.smart![r.id].resetAt === first) : good
  const best = (c.order ?? c.routes.map(r => r.id)).find(id => rivals.some(r => r.id === id))
  if (best !== taken.id) return 'wrong order'
}
const conditions: Condition[] = ['ready', 'unknown', 'exhausted', 'revoked']
const pins: Partial<Route>[] = [{}, { id: 'r1' }, { account: 'A', model: 'M' }, { account: 'A', model: 'N' }, { account: 'B', model: 'N' }, { model: 'M', payer: 'plan A' }, { host: 'h1' },
  { transport: 'app' }]
const orders = [undefined, [], ['r4', 'r3', 'r2', 'r1'], ['r2', 'r4', 'r1', 'r3'], ['r3', 'r1']]
const smarts = [undefined, ...[true, false].map(fresh => ({ r1: { resetAt: 9, fresh: true }, r3: { resetAt: 5, fresh }, r4: { resetAt: 5, fresh }, r2: { resetAt: 1, fresh: true } }))]
function* choices(): Generator<Choice> {
  for (let n = 0; n < 64; n++) {
    const condition = Object.fromEntries(table.map((route, i) => [route.id, conditions[[n & 3, n >> 5 & 1, n >> 2 & 3, n >> 4 & 1][i]]]))
    for (const pin of pins) for (const order of orders) for (const smart of smarts) for (const minimum of ['medium', 'high'] as const) for (const credits of [false,
      true]) for (const writer of [undefined, 'claude'])
      yield { routes: table, most, condition, pin, minimum, credits, ...(order && { order }), ...(smart && { smart }), ...(writer && { writer }) }
  }
}

type Settings = { model?: string, effort?: Effort }
export type Intent = { gateway: Settings, repository: Settings, tags: readonly string[], override?: Settings & { current: boolean }, floor: Effort,
  catalog: { fresh: boolean, stable: Readonly<Record<string, readonly string[]>> } }
/** Takes the model and the effort each from its own layer, or says what is unclear. */
export function resolve(i: Intent, weaker?: 'last tag wins' | 'a model tag resets the effort' | 'inherited names count' | 'level means complexity'): { model: string, effort: Effort } | string {
  const ticket: { level?: string, model?: string, effort?: string } = {}
  for (const tag of i.tags) {
    const [name, ...rest] = tag.split(':'), value = rest.join(':'), key = name === 'complexity' || (name === 'level' && weaker === 'level means complexity') ? 'level' : name
    // A tag called level belongs to somebody else.
    if ((key === 'level' && key === name && weaker !== 'level means complexity') || (key !== 'level' && key !== 'model' && key !== 'effort')) continue
    if ((key === 'level' && !/^[1-5]$/.test(value)) || (key === 'effort' && !(efforts as readonly string[]).includes(value)) || !value) return 'bad tag'
    if (ticket[key] !== undefined && ticket[key] !== value && weaker !== 'last tag wins') return 'conflicting tags'
    ticket[key] = value
  }
  if (i.override && !i.override.current) return 'old override'
  // The table in the settings applies to five-point work here.
  const project = ticket.level === '5' ? { ...i.gateway, ...i.repository } : {}
  const model = i.override?.model ?? ticket.model ?? project.model
  const effort = i.override?.effort ?? ticket.effort as Effort | undefined ?? (weaker === 'a model tag resets the effort' && ticket.model ? 'low' : project.effort)
  if (!model || !effort || !efforts.includes(i.floor)) return 'missing field'
  if (efforts.indexOf(effort) < efforts.indexOf(i.floor)) return 'below the floor'
  // A family name needs one fresh stable release. An exact release stays exact.
  const releases = own(i.catalog.stable, model.replace(/:latest$/, ''), weaker === 'inherited names count')
  if (!releases) return Object.values(i.catalog.stable).flat().includes(model) ? { model, effort } : 'unknown model'
  return i.catalog.fresh && releases.length === 1 ? { model: releases[0], effort } : 'no current release'
}

/** The whole decision before a reservation. It spends nothing. */
export function decide(c: Choice, raise: { on: boolean, cost: number, windows: readonly Window[], required: readonly string[] }) {
  const result = choose(c), route = result !== 'invalid' && c.routes.find(item => item.id === result.route)
  if (result === 'invalid' || !route) return { hold: result === 'invalid' ? 'invalid' : result.excluded }
  const higher = boost(raise.windows, raise.cost, raise.on, c.minimum !== 'high' && own(c.most, route.id) === 'high', raise.required)
  return { route: route.id, account: route.account, model: route.model, payer: route.payer, effort: higher.raise ? 'high' : c.minimum, excluded: result.excluded, because: higher.because }
}

export type HealthEvent = { is: 'timeout', attempt: string } | { is: 'meter failed' | 'direct call worked' | 'login rejected' | 'login verified', login: string }
  | { is: 'limited' | 'reset', login: string, window: 'short' | 'week' }
export type Health = { failed: readonly string[], blocked: readonly string[], limited: readonly string[], meter: 'known' | 'unknown', quota: number }
const accountOf: Readonly<Record<string, string>> = { q1: 'Q', q2: 'Q', r1: 'R' }
export type WeakerHealth = 'block the name only' | 'a timeout blocks the account' | 'success clears everything' | 'a limit is for all windows' | 'a failure costs quota' | 'an unknown login is healthy'
  | 'one good login clears the others'
/** Adds one event to what is known about attempts, accounts and windows. */
export function health(h: Health, e: HealthEvent, weaker?: WeakerHealth): Health {
  if ('login' in e && !own(accountOf, e.login)) throw new TypeError('unknown account')
  if (e.is === 'timeout') return { ...h, failed: [...h.failed, e.attempt], ...(weaker === 'a timeout blocks the account' && { blocked: [...h.blocked, 'q1', 'q2'] }),
    ...(weaker === 'a failure costs quota' && { quota: h.quota - 1 }) }
  const without = (list: readonly string[], ...items: string[]) => list.filter(old => !items.includes(old))
  // A limit belongs to the account. A saved login can be bad for a reason of its own, so blocks are kept for each name.
  const name = accountOf[e.login], names = weaker === 'block the name only' ? [e.login] : Object.keys(accountOf).filter(login => accountOf[login] === name)
  switch (e.is) {
    case 'meter failed': return { ...h, meter: 'unknown' }
    case 'direct call worked': return weaker === 'success clears everything' ? { ...h, failed: [], blocked: without(h.blocked, ...names) } : h
    case 'login rejected': return { ...h, blocked: [...without(h.blocked, ...names), ...names] }
    case 'login verified': return { ...h, blocked: without(h.blocked, ...(weaker === 'one good login clears the others' ? names : [e.login])) }
    case 'limited': return { ...h, limited: [...h.limited, ...(weaker === 'a limit is for all windows' ? ['short', 'week'] : [e.window]).map(window => name + ' ' + window)] }
    case 'reset': return { ...h, limited: without(h.limited, name + ' ' + e.window) }
  }
}
/** Says why a login cannot run in this window. */
export function blockedBy(h: Health, login: string, window: string, weaker?: WeakerHealth) {
  if (!own(accountOf, login) && weaker !== 'an unknown login is healthy') return 'unknown'
  return h.blocked.includes(login) ? 'login' : h.limited.includes(accountOf[login] + ' ' + window) ? 'limit' : null
}

type Window = { name: string, left?: number, held: number, protected: number, fresh: boolean }
/** Allows a higher effort only if every window that the policy requires has a reading and can pay for it. */
export function boost(windows: readonly Window[], cost: number, on: boolean, supported: boolean, required: readonly string[], weaker?: 'one window is enough' | 'a stale forecast counts'
  | 'ignore protected shares'
  | 'only the windows that are there') {
  if (!on || !supported || !windows.length || !required.length || new Set(windows.map(w => w.name)).size < windows.length || !(cost > 0)) return { raise: false, because: [on ? 'effort' : 'off'] }
  const missing = weaker === 'only the windows that are there' ? [] : required.filter(name => !windows.some(w => w.name === name))
  const because = [...missing, ...windows.filter(w => w.left === undefined || !(w.held >= 0) || !(w.protected >= 0) || (!w.fresh && weaker !== 'a stale forecast counts')
    || !(w.left - w.held - (weaker === 'ignore protected shares' ? 0 : w.protected) >= cost)).map(w => w.name)]
  return { raise: weaker === 'one window is enough' ? because.length < required.length : !because.length, because }
}

// Dispatch. High costs two units and medium, the minimum, costs one.
type Plan = { effort: Effort, login: number, catalog: number, grant: number, payer: 'plan' | 'credits' }
type Job = { at: 'idle' | 'previewed' | 'reserved' | 'sent' | 'quarantined' | 'running', tries: number, plan: Plan | null, workers: number }
// The approval has a generation. In generation 1 there is none. Generation 2 is a new approval and does not revive an old choice.
export type State = { free: number, login: number, catalog: number, grant: 0 | 1 | 2, late: boolean, jobs: readonly [Job, Job] }
type Id = 0 | 1
export type Action = { do: 'preview' | 'reserve' | 'send' | 'recover', job: Id } | { do: 'refused', job: Id, try: number } | { do: 'ack', job: Id, try: number, report: Report }
  | { do: 'revoke' | 'approve again' | 'time ends' | 'change login' | 'new release' }
// What the provider says it runs. A field that it leaves out is unknown.
type Report = { provider?: string, login?: number, model?: string, effort?: Effort }
type Change = 'revoke' | 'the deadline' | 'a login change' | 'a new release'
export type Weaker = `accept any ${keyof Report}` | `${'reserve' | 'send' | 'start'} after ${Change}` | 'accept a late try' | 'accept a late refusal' | 'a new approval revives the choice' |
  'free on a wrong reply' | 'a retry forgets the pin' |
  'lower the minimum' | 'pay with credits' | 'reserve without a check'
// The login that each job is pinned to. The second job may use any.
const pinned = [0, null] as const
const idle: Job = { at: 'idle', tries: 0, plan: null, workers: 0 }
/** The state before the first action. */
export const start = (free: number): State => ({ free, login: 0, catalog: 0, grant: 0, late: false, jobs: [idle, idle] })
const price = (plan: Plan) => plan.payer === 'credits' ? 0 : efforts.indexOf(plan.effort)
/** One action. Undefined means that it cannot happen in this state. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change?: Partial<State>) => ({ state: change ? { ...s, ...change } : s, answer })
  if (!('job' in a)) {
    if ((a.do === 'revoke' && s.grant) || (a.do === 'approve again' && s.grant !== 1)) return
    const change = ({ revoke: { grant: 1 }, 'approve again': { grant: 2 }, 'time ends': { late: true }, 'change login': { login: 1 }, 'new release': { catalog: 1 } } as const)[a.do]
    return Object.entries(change).every(([key, value]) => s[key as keyof State] === value) ? undefined : to('done', change)
  }
  const job = s.jobs[a.job], { plan } = job
  // An attempt that was reserved keeps its release. Everything else is checked again before each effect.
  const current = (effect: 'reserve' | 'send' | 'start', old: Plan) => {
    const changes: [Change, boolean][] = [['revoke', s.grant === 1 || (old.grant !== s.grant && weaker !== 'a new approval revives the choice')], ['the deadline', s.late], ['a login change',
      old.login !== s.login],
      ['a new release', effect === 'reserve' && old.catalog !== s.catalog]]
    return changes.every(([name, happened]) => !happened || weaker === `${effect} after ${name}`)
  }
  const save = (answer: string, change: Partial<Job>, free = s.free) => to(answer, { free, jobs: s.jobs.map((old, i) => i === a.job ? { ...old, ...change } : old) as unknown as [Job, Job] })
  switch (a.do) {
    case 'preview': {
      if (!['idle', 'previewed'].includes(job.at)) return to('no change')
      const pin = weaker === 'a retry forgets the pin' && job.tries ? null : pinned[a.job]
      if (s.grant === 1 || s.late || (pin !== null && pin !== s.login)) return save('hold', { at: 'idle', plan: null })
      const next = (effort: Effort, payer: Plan['payer'] = 'plan') => save('preview ' + effort, { at: 'previewed', plan: { effort, login: s.login, catalog: s.catalog, grant: s.grant, payer } })
      if (s.free >= 2) return next('high')
      if (s.free === 1) return next('medium')
      return weaker === 'lower the minimum' ? next('low') : weaker === 'pay with credits' ? next('medium', 'credits') : save('wait', { at: 'idle', plan: null })
    }
    case 'reserve': {
      if (job.at !== 'previewed' || !plan) return to('no change')
      if (job.tries === 2 - a.job) return to('no tries left')
      if (!current('reserve', plan)) return save('preview again', { at: 'idle', plan: null })
      if (price(plan) > s.free && weaker !== 'reserve without a check') return save('preview again', { at: 'idle', plan: null })
      return save('reserved', { at: 'reserved', tries: job.tries + 1 }, s.free - price(plan))
    }
    case 'send':
      if (job.at !== 'reserved' || !plan) return to('no change')
      // Nothing was sent yet, so the units can come back.
      if (!current('send', plan)) return save('hold', { at: 'idle', plan: null }, s.free + price(plan))
      return save('sent', { at: 'sent' })
    case 'ack': {
      if (a.try !== job.tries && weaker !== 'accept a late try') return to('ignored')
      if (job.at !== 'sent' || !plan) return to('ignored')
      const funded: Required<Report> = { provider: 'claude', login: plan.login, model: 'M', effort: plan.effort }
      const right = (['provider', 'login', 'model', 'effort'] as const).every(key => a.report[key] === funded[key] || weaker === 'accept any ' + key) && current('start', plan)
      if (right) return save('started', { at: 'running', workers: job.workers + 1 })
      return weaker === 'free on a wrong reply' ? save('hold', { at: 'idle', plan: null }, s.free + price(plan)) : save('quarantined', { at: 'quarantined' })
    }
    case 'refused':
      if (a.try !== job.tries && weaker !== 'accept a late refusal') return to('ignored')
      return ['sent', 'quarantined'].includes(job.at) && plan ? save('released', { at: 'idle', plan: null }, s.free + price(plan)) : to('no change')
    // A restart reads the saved attempt. A newer release does not change it.
    case 'recover': return to(plan && job.tries && job.at !== 'previewed' ? job.at + ' ' + plan.effort + ' release ' + plan.catalog : 'nothing')
  }
}
// Written from the promises about money and workers. It never calls step.
function broken(before: State, a: Action, after: State, units: number) {
  const holds = (s: State) => s.jobs.map(job => job.plan && !['idle', 'previewed'].includes(job.at) ? { low: 0, medium: 1, high: 2 }[job.plan.effort] : 0)
  if (holds(after)[0] + holds(after)[1] > units) return 'spent more than there is'
  if (after.jobs.some(job => job.plan?.effort === 'low')) return 'below the minimum'
  if (after.jobs.some(job => job.plan?.payer === 'credits')) return 'silent change of payer'
  for (const i of [0, 1] as const) {
    const was = before.jobs[i], now = after.jobs[i]
    if (holds(after)[i] < holds(before)[i] && a.do !== 'refused' && was.at !== 'reserved') return 'units back without proof'
    if (a.do === 'refused' && was !== now && holds(after)[i] < holds(before)[i] && a.try !== was.tries) return 'units back on a late refusal'
    const effect = was.at === 'previewed' && now.at === 'reserved' ? 'reserved' : was.at === 'reserved' && now.at === 'sent' ? 'sent' : now.workers > was.workers ? 'started' : ''
    if (effect && !i && was.plan?.login !== 0) return effect + ' outside the pin'
    if (effect && before.grant === 1) return effect + ' without approval'
    if (effect && was.plan?.grant !== before.grant) return effect + ' on an ended approval'
    if (effect && before.late) return effect + ' too late'
    if (effect && was.plan?.login !== before.login) return effect + ' on an old login'
    if (effect === 'reserved' && was.plan?.catalog !== before.catalog) return 'reserved an old release'
    if (now.workers > 1) return 'started twice'
    if (now.workers === was.workers) continue
    if (a.do !== 'ack' || !was.plan) return 'started without a report'
    const { provider, login, model, effort } = a.report
    if (provider + ' ' + model !== 'claude M' || login !== was.plan.login || effort !== was.plan.effort) return 'started something else'
    if (a.try !== was.tries) return 'started by a late reply'
  }
}
const jobs = [0, 1] as const
const exact = (effort: Effort, login = 0): Report => ({ provider: 'claude', login, model: 'M', effort })
const reports: Report[] = [exact('high'), exact('medium'), exact('high', 1), exact('medium', 1), { ...exact('high'), model: 'N' }, { ...exact('high'), provider: 'other' },
  { ...exact('high'), effort: undefined }]
const actions: Action[] = [{ do: 'revoke' }, { do: 'approve again' }, { do: 'time ends' }, { do: 'change login' }, { do: 'new release' }, ...jobs.flatMap((job): Action[] => [
  ...(['preview', 'reserve', 'send', 'recover'] as const).map(name => ({ do: name, job })), ...(job ? [1] : [1, 2]).map(n => ({ do: 'refused' as const, job, try: n })),
  ...(job ? [1] : [1, 2]).flatMap(n => reports.map(report => ({ do: 'ack' as const, job, try: n, report }))),
])]
const places = ['idle', 'previewed', 'reserved', 'sent', 'quarantined', 'running']
const keyOf = (s: State) => `${s.free}${s.login}${s.catalog}${s.grant}${+s.late}` + s.jobs.map(({ at, tries, plan,
  workers }) => `/${places.indexOf(at)}${tries}${workers}${plan ? plan.effort[0] + plan.login + plan.catalog + plan.grant + plan.payer[0] : ''}`).join('')
function explore(weaker?: Weaker, stopAt?: string, units = 3) {
  const queue = [start(units)], seen = new Set([keyOf(queue[0])]), answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    // Every promise here is about a change.
    if (next.state === before) continue
    const fault = broken(before, action, next.state, units)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { reached: queue, states: seen.size, steps, answers, found: [...found] }
    if (fault) continue
    const key = keyOf(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { reached: queue, states: seen.size, steps, answers, found: [...found].sort() }
}
function run(units: number, path: Action[], weaker?: Weaker) {
  let state = start(units)
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const job = (name: 'preview' | 'reserve' | 'send' | 'recover', id: Id = 0): Action => ({ do: name, job: id })
const refused = (n: number, id: Id = 0): Action => ({ do: 'refused', job: id, try: n })
const ack = (effort: Effort | undefined, { job = 0, try: n = 1, ...change }: { job?: Id, try?: number } & Report = {}): Action => ({ do: 'ack', job, try: n,
  report: { provider: 'claude', login: 0, model: 'M', effort, ...change } })
const sent = [job('preview'), job('reserve'), job('send')]
const settings = { gateway: { model: 'claude-fable:latest', effort: 'medium' }, repository: { effort: 'high' }, floor: 'low',
  catalog: { fresh: true, stable: { 'claude-fable': ['claude-fable-5'], 'claude-opus': ['claude-opus-4-8'] } } } as const

test('BO-24 allowed: a saved order, Smart surplus, one changed field and one boosted job', () => {
  assert.deepEqual(choose({ ...base, order: ['r1', 'r3'] }), { route: 'r1', excluded: { r2: 'not listed', r4: 'not listed' } })
  assert.equal((choose({ ...base, order: ['r1', 'r3'], smart: smarts[1] }) as { route: string }).route, 'r3')
  assert.equal((choose({ ...base, minimum: 'high', pin: { model: 'M' } }) as { route: string }).route, 'r3')
  assert.deepEqual(resolve({ ...settings, tags: ['complexity:5', 'model:claude-opus', 'bug'] }), { model: 'claude-opus-4-8', effort: 'high' })
  assert.deepEqual(resolve({ ...settings, tags: ['complexity:5'], override: { effort: 'medium', current: true } }), { model: 'claude-fable-5', effort: 'medium' })
  const week = { name: 'week', left: 10, held: 0, protected: 0, fresh: true }
  const { route, payer, effort } = decide({ ...base, order: ['r3'] }, { on: true, cost: 2, windows: [week], required: ['week'] }) as { route: string, payer: string, effort: string }
  assert.deepEqual([route, payer, effort], ['r3', 'plan B', 'high'])
  assert.deepEqual(run(3, [...sent, ack('high'), job('preview', 1), job('reserve', 1), job('send', 1), ack('medium', { job: 1 })]).answers.slice(3),
    ['started', 'preview medium', 'reserved', 'sent', 'started'])
})

test('BO-24 refused: a rebound ID, a pin made of two routes, unclear tags and the wrong account', () => {
  const again = Object.fromEntries(Object.entries(table[0]).reverse()) as Route
  assert.equal(register(table, again), table)
  assert.deepEqual([register(table, { ...table[0], payer: 'credits A' }), register(table, { ...table[0], payer: '' })], ['conflict', 'invalid'])
  assert.deepEqual(choose({ ...base, routes: [table[3], table[2]], pin: { account: 'A', model: 'M' } }), { route: null, excluded: { r4: 'pin', r3: 'pin' } })
  assert.equal((choose({ ...base, minimum: 'high', pin: { account: 'A', model: 'M' } }) as { route: null }).route, null)
  assert.deepEqual([choose({ ...base, order: ['r1', 'r1'] }), choose({ ...base, order: ['r9'] })], ['invalid', 'invalid'])
  // A reviewer whose family is unknown cannot prove that it differs from the writer.
  assert.deepEqual(choose({ ...base, routes: [{ ...table[3], family: null }], writer: 'claude' }), { route: null, excluded: { r4: 'family' } })
  assert.equal(resolve({ ...settings, tags: ['complexity:2', 'complexity:5'] }), 'conflicting tags')
  for (const tag of ['effort:huge', 'model:', 'complexity:9']) assert.equal(resolve({ ...settings, tags: [tag] }), 'bad tag')
  assert.equal(choose({ ...base, routes: [table[0], table[0]] }), 'invalid')
  // The whole decision holds with a reason, and it never raises a model that has no higher effort.
  const surplus = { on: true, cost: 2, windows: [{ name: 'week', left: 10, held: 0, protected: 0, fresh: true }], required: ['week'] }
  assert.deepEqual(decide({ ...base, order: ['r9'] }, surplus), { hold: 'invalid' })
  assert.deepEqual(decide({ ...base, routes: [table[1]] }, surplus), { hold: { r2: 'payer' } })
  assert.equal((decide({ ...base, order: ['r1'] }, surplus) as { effort: string }).effort, 'medium')
  for (const reply of [ack('high', { login: 1 }), ack('medium'), ack(undefined), ack('high', { model: 'N' }), ack('high', { provider: 'other' })]) assert.equal(run(3,
    [...sent, reply]).answers.at(-1), 'quarantined')
  for (const change of ['revoke', 'time ends', 'change login'] as const) {
    assert.equal(run(3, [...sent, { do: change }, ack('high')]).answers.at(-1), 'quarantined')
    assert.deepEqual(run(3, [...sent.slice(0, 2), { do: change }, job('send')]).answers.at(-1), 'hold')
  }
})

test('BO-24 recovery: the loser previews again, a late reply starts nothing, and a lost reply keeps the first release', () => {
  const lost: Action[] = [job('preview', 1), ...sent, job('reserve', 1), job('preview', 1)]
  assert.deepEqual(run(3, lost).answers.slice(-2), ['preview again', 'preview medium'])
  assert.deepEqual(run(2, [...lost.slice(0, -1), { do: 'revoke' }, job('preview', 1), ack('high')]).answers.slice(-2), ['hold', 'quarantined'])
  assert.equal(run(3, [...sent, { do: 'new release' }, job('recover')]).answers.at(-1), 'sent high release 0')
  const { answers, state } = run(3, [...sent, ack('high', { login: 1 }), refused(1), ...sent, ack('high'), ack('high', { try: 2 })])
  // The other job has its own record.
  assert.equal(run(3, [...sent, job('recover', 1)]).answers.at(-1), 'nothing')
  assert.deepEqual([answers.slice(-2), state.jobs[0].workers, state.free], [['ignored', 'started'], 1, 1])
})

test('BO-24 bounded: every choice between four routes', () => {
  let count = 0, chosen = 0
  const reasons = new Set<string>()
  for (const choice of choices()) {
    const result = choose(choice)
    assert.equal(wrongChoice(choice, result), undefined, JSON.stringify(choice))
    if (result === 'invalid') continue
    count++
    if (result.route) chosen++
    for (const reason of Object.values(result.excluded)) reasons.add(reason)
    // With a saved order, the order of the rows means nothing.
    if (choice.order && count % 7 === 0) assert.equal((choose({ ...choice, routes: [...table].reverse() }) as { route: string | null }).route, result.route)
  }
  assert.deepEqual([count, chosen], [61_440, 12_213])
  assert.deepEqual([...reasons].sort(), ['effort', 'exhausted', 'family', 'not listed', 'payer', 'pin', 'revoked', 'unknown'])
})

function upTo<T>(items: readonly T[], length: number) {
  const all: T[][] = [[]]
  for (let from = 0, n = 0; n < length; n++) for (const end = all.length; from < end; from++) for (const item of items) all.push([...all[from], item])
  return all
}
test('BO-24 bounded: every short list of tags, in every order', () => {
  const tagLists = upTo(['complexity:5', 'complexity:2', 'complexity:0', 'level:5', 'model:claude-opus', 'model:claude-opus-4-8', 'effort:medium', 'effort:high'], 3)
  const outcomes: Record<string, number> = {}
  for (const tags of tagLists) for (const repository of [{}, { model: 'claude-fable' }, { effort: 'high' as const }, { model: 'claude-fable', effort: 'high' as const }])
    for (const override of [undefined, { effort: 'medium' as const, current: true }, { effort: 'medium' as const, current: false }]) for (const floor of ['low',
      'high'] as const) for (const fresh of [true, false]) {
      const intent: Intent = { gateway: { effort: 'medium' }, repository, tags, ...(override && { override }), floor, catalog: { fresh, stable: settings.catalog.stable } }
      const result = resolve(intent), name = typeof result === 'string' ? result : 'resolved'
      outcomes[name] = (outcomes[name] ?? 0) + 1
      const sorted = resolve({ ...intent, tags: [...new Set(tags)].sort() })
      if (name === 'resolved' || typeof sorted !== 'string') assert.deepEqual(result, sorted)
      if (typeof result === 'string') continue
      // Each kind of tag speaks with one voice, and the closest layer that names a field wins.
      for (const kind of ['complexity', 'model', 'effort']) assert.ok(new Set(tags.filter(tag => tag.startsWith(kind))).size < 2)
      const effort = override ? 'medium' : tags.find(tag => tag.startsWith('effort'))?.slice(7) ?? ('effort' in repository ? 'high' : 'medium')
      if (!tags.includes('complexity:5')) assert.ok(tags.some(tag => tag.startsWith('model')) && (override || tags.some(tag => tag.startsWith('effort'))))
      assert.deepEqual(result, { model: tags.some(tag => tag.startsWith('model')) ? 'claude-opus-4-8' : 'claude-fable-5', effort })
      assert.ok(!tags.includes('complexity:0') && !(floor === 'high' && effort === 'medium') && override?.current !== false && (fresh || tags.includes('model:claude-opus-4-8')))
    }
  assert.deepEqual(outcomes, {
    'bad tag': 8592, 'conflicting tags': 5760, 'old override': 4576, 'missing field': 3504, 'below the floor': 2218, 'no current release': 955, resolved: 2475,
  })
  // A model tag keeps the effort of the project, and two tags never settle by their order.
  const opus: Intent = { ...settings, tags: ['complexity:5', 'model:claude-opus'] }
  assert.deepEqual([resolve(opus), resolve(opus, 'a model tag resets the effort')], [{ model: 'claude-opus-4-8', effort: 'high' }, { model: 'claude-opus-4-8', effort: 'low' }])
  const other: Intent = { ...settings, tags: ['level:5'] }
  assert.deepEqual([resolve(other), resolve(other, 'level means complexity')], ['missing field', { model: 'claude-fable-5', effort: 'high' }])
  const strange: Intent = { ...settings, tags: ['model:constructor', 'effort:high'] }
  assert.deepEqual([resolve(strange), resolve(strange, 'inherited names count'), resolve({ ...strange, floor: 'huge' as Effort })], ['unknown model', { model: undefined, effort: 'high' }, 'missing field'])
  const two = ['model:claude-opus-4-8', 'effort:high', 'effort:medium']
  assert.notDeepEqual(resolve({ ...settings, tags: two }, 'last tag wins'), resolve({ ...settings, tags: two.toReversed() }, 'last tag wins'))
})

const events: HealthEvent[] = [{ is: 'timeout', attempt: 't1' }, { is: 'meter failed', login: 'q1' }, { is: 'direct call worked', login: 'q1' }, { is: 'login rejected', login: 'q1' },
  { is: 'login rejected', login: 'q2' },
  { is: 'login verified', login: 'q2' }, { is: 'limited', login: 'q1', window: 'short' }, { is: 'limited', login: 'q2', window: 'week' }, { is: 'reset', login: 'q1', window: 'short' },
    { is: 'login rejected', login: 'r1' }, { is: 'limited', login: 'r1', window: 'short' }]
const healthy: Health = { failed: [], blocked: [], limited: [], meter: 'known', quota: 9 }
// Judged on the history alone: no rejection on the account since this login was verified itself, and the last word about each window.
function wrongHealth(history: readonly HealthEvent[], h: Health, weaker?: WeakerHealth) {
  if (['q9', 'constructor'].some(login => blockedBy(h, login, 'short', weaker) === null)) return 'unknown login may run'
  if (h.quota !== 9) return 'quota changed'
  if (h.failed.length !== history.filter(e => e.is === 'timeout').length) return 'attempt outcome lost'
  if ((h.meter === 'unknown') !== history.some(e => e.is === 'meter failed')) return 'meter'
  for (const [login, account] of Object.entries(accountOf)) for (const window of ['short', 'week']) {
    const about = history.filter(e => 'login' in e && e.login[0] === account.toLowerCase())
    const login_ = about.findLastIndex(e => e.is === 'login rejected') > about.findLastIndex(e => e.is === 'login verified' && e.login === login)
    const limit = about.findLast(e => 'window' in e && e.window === window)?.is === 'limited'
    if (blockedBy(h, login, window) !== (login_ ? 'login' : limit ? 'limit' : null)) return 'wrong block'
  }
}
test('BO-24 bounded: every history of up to four failures and recoveries', () => {
  const histories = upTo(events, 4), seen = new Set<string | null>()
  const all = (weaker?: WeakerHealth) => new Set<string | undefined>(histories.map(history => {
    const h = history.reduce((old, event) => health(old, event, weaker), healthy)
    if (!weaker) seen.add(blockedBy(h, 'q1', 'short'))
    return wrongHealth(history, h, weaker)
  }))
  assert.deepEqual([...all()], [undefined])
  assert.deepEqual([histories.length, seen.size], [16_105, 3])
  // q1 was rejected. A good q2 says nothing about the login that is saved as q1.
  const after = (...list: HealthEvent[]) => { const h = list.reduce((old, event) => health(old, event), healthy); return ['q1', 'q2', 'r1'].map(login => blockedBy(h, login, 'short')) }
  const [bad, goodQ2, goodQ1]: HealthEvent[] = [{ is: 'login rejected', login: 'q1' }, { is: 'login verified', login: 'q2' }, { is: 'login verified', login: 'q1' }]
  assert.deepEqual([after(bad), after(bad, goodQ2), after(bad, goodQ2, goodQ1), after(goodQ2, bad)], [['login', 'login', null], ['login', null, null], [null, null, null], ['login', 'login', null]])
  for (const login of ['nobody', 'constructor']) assert.throws(() => health(healthy, { is: 'login rejected', login }), TypeError)
  const expected: Record<WeakerHealth, string> = { 'block the name only': 'wrong block', 'a timeout blocks the account': 'wrong block', 'success clears everything': 'attempt outcome lost',
    'a limit is for all windows': 'wrong block', 'a failure costs quota': 'quota changed', 'an unknown login is healthy': 'unknown login may run',
    'one good login clears the others': 'wrong block' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(all(weaker as WeakerHealth).has(fault), weaker)
})

const both = ['short', 'week']
function boosts(weaker?: Parameters<typeof boost>[5]) {
  const windows = both.map(name => [null, ...[undefined, 0, 1, 2, 3, 4].flatMap(left => [0, 1, 2].flatMap(held => [0,
    1].flatMap(share => [true, false].map((fresh): Window => ({ name, ...(left !== undefined && { left }), held, protected: share, fresh })))))])
  let count = 0, raised = 0, harm = 0
  for (const a of windows[0]) for (const b of windows[1]) for (const on of [true, false]) for (const supported of [true, false]) {
    count++
    const { raise, because } = boost([a, b].filter(w => w !== null), 2, on, supported, both, weaker)
    // After the extra two units, everybody who was promised units must still get them.
    const paid = [a, b].every(w => w && w.fresh && Array.from({ length: w.left ?? 0 }).slice(2).length >= w.held + w.protected && (w.left ?? 0) >= 2)
    if (raise) raised++
    if (raise && !(on && supported && paid)) harm++
    if (!weaker) assert.deepEqual([raise, !because.length], Array(2).fill(on && supported && paid))
  }
  return [count, raised, harm]
}
test('BO-24 bounded: a higher effort needs both windows', () => {
  assert.deepEqual(boosts(), [21_316, 81, 0])
  for (const weaker of ['one window is enough', 'a stale forecast counts', 'ignore protected shares', 'only the windows that are there'] as const) assert.ok(boosts(weaker)[2], weaker)
  const short = { name: 'short', left: 10, held: 0, protected: 0, fresh: false }, week = { ...short, name: 'week', fresh: true }
  assert.deepEqual(boost([short, week], 2, true, true, both), { raise: false, because: ['short'] })
  assert.equal(boost([{ ...week, left: 4, held: 2, protected: 1 }], 2, true, true, ['week']).raise, false)
  assert.deepEqual([boost([{ ...week, held: -9 }], 12, true, true, ['week']).raise, boost([{ ...week, protected: NaN }], 1, true, true, ['week']).raise], [false, false])
  assert.deepEqual([boost([], 2, true, true, both).raise, boost([week], 0, true, true, ['week']).raise, boost([week, week], 2, true, true, ['week']).raise, boost([week], 2, true, true, []).raise],
    [false, false, false, false])
  // The policy needs a reading of the short window too, and nobody sent one.
  assert.deepEqual([boost([week], 2, true, true, both), boost([week], 2, true, true, both, 'only the windows that are there').raise], [{ raise: false, because: ['short'] }, true])
})

test('BO-24 bounded: every reachable state of two jobs that want one boost', () => {
  const { states, steps, answers, found } = explore(), tight = explore(undefined, undefined, 2)
  assert.deepEqual([found, tight.found], [[], []])
  assert.deepEqual([states, steps, tight.states, tight.steps], [19_848, 666_482, 6_128, 206_084])
  assert.ok(tight.answers.has('preview wait'))
  // Progress, from every reachable state.
  let ran = 0
  for (const from of tight.reached) for (const id of jobs) {
    const { at, tries } = from.jobs[id]
    if (!['idle', 'previewed'].includes(at) || tries === 2 - id || from.grant === 1 || from.late || !from.free || (!id && from.login)) continue
    let state = from
    for (const name of ['preview', 'reserve', 'send'] as const) state = step(state, job(name, id))!.state
    const { login, effort } = state.jobs[id].plan!
    assert.equal(step(state, { do: 'ack', job: id, try: tries + 1, report: exact(effort, login) })!.answer, 'started')
    ran++
  }
  assert.equal(ran, 525)
  for (const outcome of ['preview preview high', 'preview preview medium', 'preview hold', 'reserve reserved', 'reserve preview again', 'send sent', 'send hold', 'ack started', 'ack quarantined',
    'ack ignored', 'refused released',
    'recover sent high release 0', 'recover nothing']) assert.ok(answers.has(outcome), outcome)
})

test('BO-24 negative control: each weaker choice and each weaker dispatch breaks its promise', () => {
  const choicesNow: WeakerChoice[] = ['pin parts from two routes', 'empty list allows all', 'stale surplus counts', 'inherited names count', 'any condition is ready',
    ...(['not listed', 'pin', 'unknown', 'revoked', 'exhausted', 'payer', 'effort', 'family'] as const).map(name => `skip ${name}` as const),
    ...(['id', 'host', 'transport', 'model', 'account', 'payer'] as const).map(name => `skip the pinned ${name}` as const)]
  // Names that every object inherits, a new word for the condition, and an effort that nobody defined.
  const named = (id: string, change: Partial<Choice> = {}): Choice => ({ ...base, routes: [{ ...table[0], id }], most: Object.fromEntries([[id, 'high']]), ...change })
  const odd = [...['constructor', '__proto__'].map(id => named(id)), named('r1', { condition: { r1: 'paused' as Condition } }), named('r1', { condition: {} })]
  for (const choice of odd) assert.deepEqual([wrongChoice(choice, choose(choice)), Object.values((choose(choice) as { excluded: object }).excluded)], [undefined, ['unknown']])
  for (const id of ['constructor', '__proto__']) assert.equal((choose(named(id, { condition: Object.fromEntries([[id, 'ready']]) })) as { route: string }).route, id)
  const noMinimum: Choice = { ...base, minimum: 'huge' as Effort }
  assert.deepEqual([choose(noMinimum), choose({ ...base, most: {} }), choose({ ...base, smart: { r3: { resetAt: NaN, fresh: true } } })],
    ['invalid', { route: null, excluded: { r1: 'effort', r2: 'payer', r3: 'effort', r4: 'effort' } }, { route: 'r1', excluded: { r2: 'payer' } }])
  assert.notEqual(choose(noMinimum, 'any minimum'), 'invalid')
  const all = [...odd, ...choices()]
  for (const weaker of choicesNow) assert.ok(all.some(choice => wrongChoice(choice, choose(choice, weaker))), weaker)
  const expected = {
    'accept any provider': 'started something else', 'accept any login': 'started something else', 'accept any model': 'started something else', 'accept any effort': 'started something else',
    'accept a late try': 'started by a late reply', 'accept a late refusal': 'units back on a late refusal', 'a new approval revives the choice': 'sent on an ended approval',
    'a retry forgets the pin': 'reserved outside the pin',
      'free on a wrong reply': 'units back without proof', 'lower the minimum': 'below the minimum', 'pay with credits': 'silent change of payer',
      'reserve without a check': 'spent more than there is',
    'reserve after a new release': 'reserved an old release', 'reserve after revoke': 'reserved without approval', 'reserve after the deadline': 'reserved too late',
      'reserve after a login change': 'reserved on an old login',
    'send after revoke': 'sent without approval', 'send after the deadline': 'sent too late', 'send after a login change': 'sent on an old login',
    'start after revoke': 'started without approval', 'start after the deadline': 'started too late', 'start after a login change': 'started on an old login',
  } satisfies Partial<Record<Weaker, string>>
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault, 2).found.includes(fault), weaker)
  // The first try was refused, the second one runs somewhere. The same refusal arrives again.
  const twice = [...sent, refused(1), ...sent, refused(1)]
  assert.deepEqual([run(3, twice), run(3, twice, 'accept a late refusal')].map(({ state, answers }) => [answers.at(-1), state.free]), [['ignored', 1], ['released', 3]])
  // The first job is pinned to account A. After the switch to B its next preview holds, also on the second try.
  const moved: Action[] = [job('preview'), job('reserve'), { do: 'change login' }, job('send'), job('preview')]
  assert.deepEqual([run(3, moved).answers.slice(-2), run(3, moved, 'a retry forgets the pin').answers.at(-1)], [['hold', 'hold'], 'preview high'])
  assert.equal(run(3, [{ do: 'change login' }, job('preview', 1)]).answers.at(-1), 'preview high')
  // A new approval needs a new choice.
  assert.equal(run(3, [job('preview'), job('reserve'), { do: 'revoke' }, { do: 'approve again' }, job('send')]).answers.at(-1), 'hold')
  // A repeat changes nothing, and a report for a try that never happened is ignored.
  assert.deepEqual(run(3, [job('send'), job('reserve'), refused(0), ...sent, ...sent, ack('high', { try: 2 })]).answers, ['no change', 'no change', 'no change', 'preview high', 'reserved', 'sent',
    'no change', 'no change', 'no change', 'ignored'])
  // The login changed after the reservation. Account A paid, account B would do the work.
  const swap = [...sent, ack('high', { login: 1 })]
  assert.deepEqual([run(3, swap).state.jobs[0].workers, run(3, swap, 'accept any login').state.jobs[0].workers], [0, 1])
})
