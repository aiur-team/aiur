/** One gateway instance and boot that may report about one project. */
export type FleetSource = { project: string, gateway: string }
/** What the owner of the work said last. A waiting item needs no worker. */
export type FleetActivity = { kind: 'pending' | 'running' | 'complete' } | { kind: 'waiting', reason: string, next: string }
/** One worker attempt, with the gateway that owns it also when another one mirrors it. */
export type FleetChild = { attempt: string, gateway: string, role: string, observedMs: number, stopAckMs: number | null }
/** The capacity that a host reported. It reserves nothing. */
export type FleetCapacity = { budget: string, sessionCeiling: number, buildFull: boolean, observedMs: number }
/** One report about one ticket. The claim has its own time. Its generation is decimal text, because a number would lose digits. */
export type FleetItem = {
  work: string, activity: FleetActivity, deadlineMs: number | null, child: FleetChild | null
  claim: { generation: string, owner: string | null, observedMs: number } | null
}
/** A fact with the time when its owner saw it. */
export type Dated<T> = { value: T, observedMs: number }
/**
 * What is saved for one source. connected says whether it answered last time, complete whether items holds everything.
 * requested is the policy revision that the project asked for, applied the one that this gateway confirmed. null means unknown, never zero.
 */
export type FleetReport = {
  connected: boolean, complete: boolean, observedMs: number, items: readonly FleetItem[], capacity: FleetCapacity | null
  requested: Dated<string> | null, applied: Dated<string> | null, usage: Dated<readonly { unit: string, amount: number }[]> | null
}

/** Who reported, when, and whether it is connected. ageMs is null for a time in the future. */
export type FleetEvidence = { gateway: string, connected: boolean, observedMs: number, ageMs: number | null, fresh: boolean }
/** One ticket of one project. source is the chosen progress report. claims lists every report and decides no owner. */
export type FleetRow = {
  project: string, work: string, source: FleetEvidence, activity: FleetActivity, deadlineMs: number | null, sources: FleetEvidence[]
  children: FleetChild[], conflictingChildren: string[], claims: { generation: string, owner: string | null, sources: FleetEvidence[] }[]
}
/** The answer of the Rust policy. empty lists only projects that every source reported as empty. */
export type FleetTable = {
  rows: FleetRow[], empty: string[], missing: FleetSource[], partial: boolean
  capacity: { budget: string, reading: Omit<FleetCapacity, 'budget'> & { ageMs: number } | null }[]
}
type Aged<T> = Dated<T> & { ageMs: number | null }

/** Last saved contact for one permitted source. Missing means no usable observation, never an idle gateway. */
export type FleetContact = FleetSource & (
  | { state: 'missing', observedMs: null, ageMs: null, fresh: false, complete: null }
  | { state: 'connected' | 'disconnected', observedMs: number, ageMs: number | null, fresh: boolean, complete: boolean }
)

/** Contact at one instant. A refused project may be unknown or outside this reader's grant. */
export type FleetContacts = { asOfMs: number, refused: string[], contacts: FleetContact[] }

/**
 * How much of one visible project the reports cover. unknown is a gap that this project does not explain alone,
 * such as a shared budget on which two projects disagree. Only complete clears a warning. No entry means unknown.
 */
export type FleetCoverage = { project: string, state: 'complete' | 'partial' | 'unknown' }

/** A dated view for one reader. refused names requested projects that this reader cannot see, or that do not exist. */
export type FleetView = FleetTable & {
  asOfMs: number, refused: string[]
  contacts?: FleetContact[], coverage?: FleetCoverage[]
  sources: (FleetSource & { requested: Aged<string> | null, applied: Aged<string> | null, usage: Aged<readonly { unit: string, amount: number }[]> | null })[]
}

/** One page for the binding. */
export type FleetPage = Pick<FleetReport, 'connected' | 'complete' | 'observedMs' | 'items' | 'capacity'> & { source: FleetSource }
/** What the host supplies. No function here may start a refresh at a gateway or at a provider. */
export interface FleetHost {
  /** Every source that this caller may see at this moment. Read the current grants for each call. */
  permitted(caller: string): readonly FleetSource[]
  /** The report that is saved for one source, or null. */
  saved(source: FleetSource, signal: AbortSignal): Promise<FleetReport | null>
  now(): number
  /** The prebuilt `fleet` of the aiur-fleet-view crate, or null when it is not installed. It answers at once with a `FleetTable`. */
  binding: { fleet(scope: readonly FleetSource[], peers: readonly FleetPage[], asOfMs: number, staleMs: number): unknown } | null
}

type Query = { projects: readonly string[], staleMs: number }
type Header = Pick<FleetReport, 'connected' | 'complete' | 'observedMs'>
type Reader<T> = Pick<FleetHost, 'permitted' | 'now'> & {
  saved(source: FleetSource, signal: AbortSignal): Promise<T | null>
}
type Seen<T> = { source: FleetSource, report: T | null }
type Refusal = 'denied' | 'invalid-scope' | 'unavailable'

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const id = ({ project, gateway }: FleetSource) => JSON.stringify([project, gateway])

// Each reader below copies the known fields or throws. So a field that nobody declared never reaches a view.
function must<T>(value: unknown, is: (value: unknown) => value is T): T {
  if (!is(value)) throw TypeError('unexpected fleet data')
  return value
}
const flag = (value: unknown) => must(value, (value): value is boolean => typeof value === 'boolean')
const maybe = <A, B>(value: A | null, read: (value: A) => B) => value === null ? null : read(value)
// Array.from also visits empty places, so a lost entry is an error and not a shorter list.
const list = <A, B>(value: readonly A[], read: (value: A) => B) => Array.from(must(value, (value): value is readonly A[] => Array.isArray(value)), value => read(value))
const name = (value: string) => must(value, text), time = (value: number) => must(value, count)
const place = ({ project, gateway }: FleetSource) => ({ project: name(project), gateway: name(gateway) })

function activity(value: FleetActivity): FleetActivity {
  if (value.kind === 'waiting') return { kind: 'waiting', reason: name(value.reason), next: name(value.next) }
  return { kind: must(value.kind, (kind): kind is 'pending' | 'running' | 'complete' => ['pending', 'running', 'complete'].includes(kind as string)) }
}
const child = ({ attempt, gateway, role, observedMs, stopAckMs }: FleetChild): FleetChild =>
  ({ attempt: name(attempt), gateway: name(gateway), role: name(role), observedMs: time(observedMs), stopAckMs: maybe(stopAckMs, time) })
const reading = ({ sessionCeiling, buildFull, observedMs }: Omit<FleetCapacity, 'budget'>) =>
  ({ sessionCeiling: time(sessionCeiling), buildFull: flag(buildFull), observedMs: time(observedMs) })
const dated = <A, B>({ value, observedMs }: Dated<A>, read: (value: A) => B) => ({ value: read(value), observedMs: time(observedMs) })
// An invalid generation or a blank holder stays visible as text. The policy decides what it means.
const raw = (value: string) => must(value, (value): value is string => typeof value === 'string')

function header(saved: Header): Header {
  return { connected: flag(saved.connected), complete: flag(saved.complete), observedMs: time(saved.observedMs) }
}

function report(saved: FleetReport): FleetReport {
  return {
    ...header(saved),
    items: list(saved.items, item => ({
      work: name(item.work), activity: activity(item.activity), deadlineMs: maybe(item.deadlineMs, time), child: maybe(item.child, child),
      claim: maybe(item.claim, claim => ({ generation: raw(claim.generation), owner: maybe(claim.owner, raw), observedMs: time(claim.observedMs) })),
    })),
    capacity: maybe(saved.capacity, value => ({ budget: name(value.budget), ...reading(value) })),
    requested: maybe(saved.requested, value => dated(value, name)), applied: maybe(saved.applied, value => dated(value, name)),
    usage: maybe(saved.usage, value => dated(value, amounts => list(amounts, ({ unit, amount }) => ({ unit: name(unit), amount: must(amount, (n): n is number => Number.isFinite(n) && Number(n) >= 0) })))),
  }
}

const age = (observedMs: number, asOfMs: number) => observedMs <= asOfMs ? asOfMs - observedMs : null
const current = (connected: boolean, ageMs: number | null, staleMs: number) =>
  connected && ageMs !== null && ageMs <= staleMs

function contact({ source, report }: Seen<Header>, asOfMs: number, staleMs: number): FleetContact {
  if (!report) return { ...source, state: 'missing', observedMs: null, ageMs: null, fresh: false, complete: null }
  const { connected, complete, observedMs } = report, ageMs = age(observedMs, asOfMs)
  return { ...source, state: connected ? 'connected' : 'disconnected', observedMs, ageMs, complete, fresh: current(connected, ageMs, staleMs) }
}

/**
 * Copy the answer of the binding. A source outside the scope, a wrong age or a wrong type makes all of it unusable.
 * lost names the sources without contact. An answer that forgets one of them would show it as idle.
 */
function table(answer: FleetTable, { scope, lost, asOfMs, staleMs }: { scope: readonly FleetSource[], lost: readonly FleetSource[], asOfMs: number, staleMs: number }): FleetTable {
  const allowed = new Set(scope.map(id)), projects = new Set(scope.map(source => source.project))
  const inside = (source: FleetSource) => { if (!allowed.has(id(source))) throw TypeError('source outside the scope'); return source }
  const project = (value: string) => must(value, (value): value is string => projects.has(value as string))
  const evidence = (of: string) => ({ gateway, connected, observedMs, ageMs, fresh }: FleetEvidence): FleetEvidence => {
    inside({ project: of, gateway })
    if (ageMs !== age(observedMs, asOfMs) || fresh !== current(connected, ageMs, staleMs)) throw TypeError('unexpected age')
    return { gateway, connected: flag(connected), observedMs: time(observedMs), ageMs, fresh }
  }
  const missing = list(answer.missing, source => inside(place(source)))
  if (missing.map(id).sort().join() !== lost.map(id).sort().join() || (lost.length > 0 && answer.partial !== true)) throw TypeError('incomplete coverage')
  return {
    rows: list(answer.rows, row => ({
      project: name(row.project), work: name(row.work), source: evidence(row.project)(row.source), activity: activity(row.activity), deadlineMs: maybe(row.deadlineMs, time),
      sources: list(row.sources, evidence(row.project)), children: list(row.children, value => { inside({ project: row.project, gateway: value.gateway }); return child(value) }),
      conflictingChildren: list(row.conflictingChildren, name),
      claims: list(row.claims, claim => ({ generation: raw(claim.generation), owner: maybe(claim.owner, raw), sources: list(claim.sources, evidence(row.project)) })),
    })),
    empty: list(answer.empty, project), missing, partial: flag(answer.partial),
    capacity: list(answer.capacity, ({ budget, reading: value }) => ({ budget: name(budget), reading: maybe(value, value => ({ ...reading(value), ageMs: must(value.ageMs, (ms): ms is number => ms !== null && ms === age(value.observedMs, asOfMs)) })) })),
  }
}

/**
 * Say for each project whether a partial answer is about it. alone is the policy's answer about that project, from the same reports and time.
 * Two projects can disagree about one budget and each still look complete alone. So a budget that lost its reading counts for everyone who reported it.
 */
function coverage(whole: FleetTable, scope: readonly FleetSource[], alone: (project: string) => FleetTable): FleetCoverage[] {
  const projects = [...new Set(scope.map(source => source.project))]
  const all = (state: FleetCoverage['state']) => projects.map(project => ({ project, state }))
  if (!whole.partial || projects.length < 2) return all(whole.partial ? 'partial' : 'complete')
  const lost = new Set(whole.capacity.filter(({ reading }) => !reading).map(({ budget }) => budget))
  let explained = false
  const states = projects.map((project): FleetCoverage => {
    try {
      const own = alone(project), shared = own.capacity.some(({ budget }) => lost.has(budget))
      explained ||= own.partial || shared
      return { project, state: own.partial ? 'partial' : shared ? 'unknown' : 'complete' }
    } catch { return { project, state: 'unknown' } }
  })
  return explained ? states : all('unknown')
}

/** Stop waiting when the caller aborts. An unreadable report leaves only this source unknown. */
async function saved<T>(source: FleetSource, host: Reader<T>, signal: AbortSignal, copy: (value: T) => T): Promise<T | null> {
  if (signal.aborted) return null
  const { promise: ended, resolve } = Promise.withResolvers<null>(), end = () => resolve(null)
  signal.addEventListener('abort', end, { once: true })
  try {
    return maybe(await Promise.race([host.saved({ ...source }, signal), ended]), copy)
  } catch { return null } finally { signal.removeEventListener('abort', end) }
}

async function readGranted<T extends Header, R>(request: Query, caller: string, host: Reader<T>, signal: AbortSignal, view: {
  ready?: () => boolean
  copy: (value: T) => T
  render: (summary: FleetContacts, seen: Seen<T>[], staleMs: number) => R
}): Promise<R | Refusal> {
  const { projects: asked, staleMs } = request, projects = Array.isArray(asked) ? [...new Set<string>(asked)] : []
  if (!projects.length || !projects.every(text) || !count(staleMs) || !text(caller)) return 'invalid-scope'
  const permitted = () => {
    try { return new Map(list(host.permitted(caller), place).filter(source => projects.includes(source.project)).map(source => [id(source), source])) } catch { return new Map<string, FleetSource>() }
  }

  const before = permitted()
  if (!before.size) return 'denied'
  if (view.ready && !view.ready()) return 'unavailable'
  const reports = new Map(await Promise.all([...before].map(async ([key, source]) => [key, await saved(source, host, signal, view.copy)] as const)))
  try {
    const asOfMs = time(host.now())
    // Keep the grant check and the projection in the same turn.
    // A gateway that joined meanwhile was never read, so it is missing and its project cannot count as empty.
    const seen = [...permitted()].map(([key, source]) => ({ source, report: reports.get(key) ?? null }))
    if (!seen.length) return 'denied'
    const refused = projects.filter(project => !seen.some(row => row.source.project === project))
    const contacts = seen.map(row => contact(row, asOfMs, staleMs))
    return view.render({ asOfMs, refused, contacts }, seen, staleMs)
  } catch { return 'unavailable' }
}

/**
 * Show each permitted gateway's last saved contact, including those with no tickets.
 * @param request - Project IDs and the maximum fresh age in milliseconds, inclusive.
 * @param caller - Identity established by the host.
 * @param host - Read saved headers only. No fleet binding or peer calls are needed.
 * @param signal - Stop waiting and mark unfinished reads missing.
 * @returns A dated list or a refusal. Future dates have unknown age. Freshness says nothing about capacity.
 */
export function readFleetContacts(request: Query, caller: string, host: Reader<Header>, signal: AbortSignal): Promise<FleetContacts | Refusal> {
  return readGranted(request, caller, host, signal, { copy: header, render: summary => summary })
}

/**
 * Show the saved reports of all permitted gateways as one dated table. It reads only, asks no gateway, and changes no claim.
 * The Rust policy groups the reports. Every claim report stays with its own source and time, and no owner is chosen here.
 * @param request - The projects to show, and the highest age in milliseconds that still counts as fresh.
 * @param caller - Who the host proved, never a name from the request.
 * @param host - Saved reports, current source grants and the trusted fleet binding.
 * @param signal - Ends the waiting for saved reports. A source without an answer by then is missing, and the others are still shown.
 * @returns `denied` when the caller can see none of the projects. `unavailable` without a binding or with an answer that does not fit.
 * A partial table of several projects asks the local binding once more for each project, and reads no report again.
 */
export function readFleet(request: Query, caller: string, host: FleetHost, signal: AbortSignal): Promise<FleetView | Refusal> {
  return readGranted(request, caller, host, signal, {
    ready: () => !!host.binding,
    copy: report,
    render(summary, seen, staleMs) {
      const { asOfMs, refused } = summary
      const scope = seen.map(row => row.source)
      const aged = <T>(fact: Dated<T> | undefined | null) => fact ? { ...fact, ageMs: age(fact.observedMs, asOfMs) } : null
      const pages = seen.flatMap(({ source, report }) => {
        if (!report) return []
        const { connected, complete, observedMs, items, capacity } = report
        return [{ source, connected, complete, observedMs, items, capacity }]
      })
      const lost = seen.filter(({ report }) => !report?.connected).map(({ source }) => source)
      const ask = (part: (source: FleetSource) => boolean) => {
        const own = scope.filter(part), reply = host.binding?.fleet(own, pages.filter(page => part(page.source)), asOfMs, staleMs)
        return table(reply as FleetTable, { scope: own, asOfMs, staleMs, lost: lost.filter(part) })
      }
      const answer = ask(() => true)
      return {
        ...answer, ...summary, partial: answer.partial || refused.length > 0,
        coverage: coverage(answer, scope, project => ask(source => source.project === project)),
        sources: seen.map(({ source, report }) => ({
          ...source, requested: aged(report?.requested), applied: aged(report?.applied), usage: aged(report?.usage),
        })),
      }
    },
  })
}
