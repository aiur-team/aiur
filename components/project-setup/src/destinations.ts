import { inspectGateway, type Binding, type Enrolled, type GatewayHost, type Inspection } from '../../group-gateway/src/client.ts'

/** Machine Gateway's host, with the current gateway IDs of its trusted registry. Never fill them from a platform tool, a cache or a guess. */
export type DestinationHost = GatewayHost & { registered(): readonly string[] }
/** The project and the one operation that the owner wants to run there. */
export type Work = { project: string, need: { operation: string, major: number } }
/**
 * `unknown-target` means not enrolled, or not any more. `ambiguous` means that the registry holds this ID or this machine twice.
 * `unreachable` means enrolled without an answer in time. `wrong-target` means that another machine answered. `unfit` means that no option can take the work now.
 * `unknown` means that nobody can tell. Only `ready` can be selected.
 */
export type DestinationState = 'ready' | 'unfit' | 'draining' | 'stale' | 'ambiguous' | 'unknown' | Extract<Awaited<ReturnType<typeof inspectGateway>>, string>
/** One dated row, with the work it was read for. options lists the fitting option IDs. binding is null when the current identity is not proven. */
export type ListedDestination = Work & { gateway: string, state: DestinationState, binding: Binding | null, revision: string | null, ageMs: number | null, options: string[] }
/** What the owner chose, as Machine Gateway confirmed it. No permission and no reservation: the receiver decides again at the start. */
export type SelectedDestination = { state: 'ready', gateway: string, project: string, binding: Binding, revision: string, optionId: string, validUntilMs: number }

type Seen = Awaited<ReturnType<typeof inspectGateway>> | 'ambiguous' | 'unknown'
/** One finished answer. pin is what was enrolled when the question was asked, or null when nobody could read it. */
type Look = { gateway: string, pin: string | null, seen: Seen }

const fitting = ({ options }: Inspection) => options.filter(({ fit }) => fit === 'yes').map(({ optionId }) => optionId)

function stateOf(seen: Inspection): DestinationState {
  if (seen.gap !== null) return 'unknown'
  if (!seen.fresh) return 'stale'
  if (seen.draining) return 'draining'
  if (fitting(seen).length) return 'ready'
  return seen.options.every(({ fit }) => fit === 'no') ? 'unfit' : 'unknown'
}

const identity = (seen: Enrolled) => seen.kind === 'local' ? [seen.host, seen.instance] : [seen.service, seen.tenantRef, seen.projectRef, seen.connectionRevision]
const keyOf = (pin: Enrolled) => JSON.stringify([pin.kind, ...identity(pin)])
const same = (a: Binding, b: Binding | null) => b !== null && keyOf(a) === keyOf(b) && (a.kind !== 'local' || (b.kind === 'local' && a.boot === b.boot))

/** The pinned machine or connection, undefined when there is none. A damaged entry is null: it can match no other entry and cannot be used itself. */
function pinned(gateway: string, host: DestinationHost) {
  try {
    const pin = host.directory(gateway)
    return pin && keyOf(pin)
  } catch { return null }
}

// Without an answer about the scope, the machine's name stays private as well.
function permitted(gateway: string, project: string, host: DestinationHost) {
  try { return host.permits(gateway, project) } catch { return false }
}

// The caller can edit its own objects while a machine answers.
const copyWork = ({ project, need: { operation, major } }: Work): Work => ({ project, need: { operation, major } })

/** Whether Machine Gateway may be asked about this entry, or its answer be shown, at this moment. */
function admit(gateway: string, project: string, registered: readonly string[], host: DestinationHost) {
  if (!registered.includes(gateway)) return { refused: 'unknown-target' as const }
  // Before the duplicate check, so that a conflict never reveals a machine outside the reader's scope.
  if (!permitted(gateway, project, host)) return { refused: 'denied' as const }
  const pin = pinned(gateway, host)
  if (pin === undefined) return { refused: 'unknown-target' as const }
  const entries = registered.filter(id => id === gateway || (pin !== null && pinned(id, host) === pin))
  return entries.length > 1 ? { refused: 'ambiguous' as const } : { pin }
}

/** Machine Gateway checks the directory before it sends the project. An old directory entry must not outlive the registration there. */
function current(host: DestinationHost): GatewayHost {
  return {
    directory: id => host.registered().includes(id) ? host.directory(id) : undefined,
    permits: (gateway, project) => host.permits(gateway, project),
    now: () => host.now(), deadlineMs: host.deadlineMs, client: host.client,
  }
}

async function look(gateway: string, { project, need }: Work, host: DestinationHost): Promise<Look> {
  let pin: string | null = null
  try {
    const start = admit(gateway, project, host.registered(), host)
    if (start.refused) return { gateway, pin, seen: start.refused }
    pin = start.pin
    return { gateway, pin, seen: await inspectGateway({ gateway, project, need }, current(host)) }
  } catch { return { gateway, pin, seen: 'unknown' } }
}

/** What may be said now. Everything can change after an answer, so nothing from it leaves without this check. */
function publish({ gateway, pin, seen }: Look, project: string, registered: readonly string[], host: DestinationHost): Seen {
  const now = admit(gateway, project, registered, host)
  if (now.refused) return now.refused
  if (now.pin === null) return 'unknown'
  // Compare with the machine that answered, not only with the one that was asked.
  const source = typeof seen === 'string' ? pin : keyOf(seen.binding)
  if (source !== null && now.pin !== source) return 'wrong-target'
  if (typeof seen === 'string') return seen
  const at = host.now(), { observedMs, validUntilMs } = seen
  const ageMs = observedMs !== null && observedMs <= at ? at - observedMs : null
  return { ...seen, ageMs, fresh: seen.fresh && ageMs !== null && validUntilMs !== null && at < validUntilMs }
}

/**
 * Show the registered machines for one operation. The registry is enough, so no platform tool is needed.
 * Machine Gateway reads all of them at the same time, each within the host's deadline. All rows are checked again together at the end.
 * @param named - IDs that the operator typed. Any other machine that is not enrolled or not permitted is left out, so its name stays private.
 * @returns One row for each ID, in registry order. A list selects nothing.
 * @throws If the registry or the clock cannot be read, without its details. An empty list would look like no machines.
 */
export async function listDestinations(work: Work, host: DestinationHost, named: readonly string[] = []): Promise<ListedDestination[]> {
  const wanted = copyWork(work), typed = [...named]
  function trusted<T>(read: () => T) { try { return read() } catch { throw Error('registry unavailable') } }
  const gateways = new Set([...trusted(() => host.registered()), ...typed])
  const looks = await Promise.all([...gateways].map(gateway => look(gateway, wanted, host)))
  return trusted(() => {
    const registered = host.registered()
    return looks.flatMap((answer): ListedDestination[] => {
      const { gateway } = answer, seen = publish(answer, wanted.project, registered, host)
      const row = { gateway, ...copyWork(wanted) }
      if (typeof seen !== 'string') {
        const state = stateOf(seen)
        return [{ ...row, state, binding: seen.binding, revision: seen.revision, ageMs: seen.ageMs, options: state === 'ready' ? fitting(seen) : [] }]
      }
      const hidden = (seen === 'denied' || seen === 'unknown-target') && !typed.includes(gateway)
      return hidden ? [] : [{ ...row, state: seen, binding: null, revision: null, ageMs: null, options: [] }]
    })
  })
}

/**
 * Check the owner's explicit choice again, with a new reading. It starts nothing and saves nothing.
 * @param row - The row that the owner saw. The choice is `changed` when the work or the option is not what that row showed, or when the machine restarted or changed its revision. List again then.
 * @returns The confirmed destination, or only the reason for the refusal.
 */
export async function selectDestination(work: Work, row: ListedDestination, optionId: string, host: DestinationHost): Promise<SelectedDestination | { state: Exclude<DestinationState, 'ready'> | 'changed' }> {
  const wanted = copyWork(work), shown = structuredClone(row), { project, need } = wanted
  if (shown.state !== 'ready' || project !== shown.project || need.operation !== shown.need.operation || need.major !== shown.need.major || !shown.options.includes(optionId)) return { state: 'changed' }
  const answer = await look(shown.gateway, wanted, host)
  let seen: Seen
  try { seen = publish(answer, project, host.registered(), host) } catch { return { state: 'unknown' } }
  if (typeof seen === 'string') return { state: seen }
  const state = stateOf(seen), { gateway, binding, revision, validUntilMs } = seen
  if (state !== 'ready') return { state }
  if (revision === null || revision !== shown.revision || !same(binding, shown.binding)) return { state: 'changed' }
  if (validUntilMs === null || !fitting(seen).includes(optionId)) return { state: 'unfit' }
  return { state, gateway, project, binding, revision, optionId, validUntilMs }
}
