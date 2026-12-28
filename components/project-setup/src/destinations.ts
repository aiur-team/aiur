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
/** One dated row. options lists the fitting option IDs. binding is null when no identity was proven. */
export type ListedDestination = { gateway: string, state: DestinationState, binding: Binding | null, revision: string | null, ageMs: number | null, options: string[] }
/** What the owner chose, as Machine Gateway confirmed it. No permission and no reservation: the receiver decides again at the start. */
export type SelectedDestination = { state: 'ready', gateway: string, project: string, binding: Binding, revision: string, optionId: string, validUntilMs: number }

const fitting = ({ options }: Inspection) => options.filter(({ fit }) => fit === 'yes').map(({ optionId }) => optionId)

function stateOf(seen: Inspection): DestinationState {
  if (seen.gap !== null) return 'unknown'
  if (!seen.fresh) return 'stale'
  if (seen.draining) return 'draining'
  if (fitting(seen).length) return 'ready'
  return seen.options.every(({ fit }) => fit === 'no') ? 'unfit' : 'unknown'
}

const identity = (seen: Enrolled) => seen.kind === 'local' ? [seen.host, seen.instance] : [seen.service, seen.tenantRef, seen.projectRef, seen.connectionRevision]
const same = (a: Binding, b: Binding | null) => b !== null && a.kind === b.kind && JSON.stringify(identity(a)) === JSON.stringify(identity(b)) &&
  (a.kind !== 'local' || (b.kind === 'local' && a.boot === b.boot))

/** The pinned machine or connection. A damaged entry has none, so it can match no other entry and cannot be used itself. */
function pinned(gateway: string, host: DestinationHost) {
  let pin: Enrolled | undefined
  try { pin = host.directory(gateway) } catch { return null }
  return pin ? JSON.stringify([pin.kind, ...identity(pin)]) : null
}

// Without an answer about the scope, the machine's name stays private as well.
function permitted(gateway: string, project: string, host: DestinationHost) {
  try { return host.permits(gateway, project) } catch { return false }
}

function refusal(gateway: string, project: string, host: DestinationHost) {
  const registered = host.registered(), pin = pinned(gateway, host)
  if (!registered.includes(gateway)) return 'unknown-target' as const
  // Before the duplicate check, so that a conflict never reveals a machine outside the reader's scope.
  if (!permitted(gateway, project, host)) return 'denied' as const
  const entries = registered.filter(id => id === gateway || (pin !== null && pinned(id, host) === pin))
  return entries.length > 1 ? 'ambiguous' as const : null
}

async function inspect(gateway: string, { project, need }: Work, host: DestinationHost) {
  try {
    // The registry can change while the machine answers.
    const before = refusal(gateway, project, host)
    if (before) return before
    const seen = await inspectGateway({ gateway, project, need }, host)
    return typeof seen === 'string' ? seen : refusal(gateway, project, host) ?? seen
  } catch { return 'unknown' as const }
}

/**
 * Show the registered machines for one operation. The registry is enough, so no platform tool is needed.
 * Machine Gateway reads all of them at the same time, each within the host's deadline.
 * @param named - IDs that the operator typed. Any other machine that is not enrolled or not permitted is left out, so its name stays private.
 * @returns One row for each ID, in registry order. A list selects nothing.
 * @throws If the registry itself cannot be read. An empty list would look like no machines.
 */
export async function listDestinations(work: Work, host: DestinationHost, named: readonly string[] = []): Promise<ListedDestination[]> {
  const rows = await Promise.all([...new Set([...host.registered(), ...named])].map(async (gateway): Promise<ListedDestination> => {
    const seen = await inspect(gateway, work, host)
    if (typeof seen === 'string') return { gateway, state: seen, binding: null, revision: null, ageMs: null, options: [] }
    const { binding, revision, ageMs } = seen
    return { gateway, state: stateOf(seen), binding, revision, ageMs, options: fitting(seen) }
  }))
  return rows.filter(({ gateway, state }) => named.includes(gateway) || (state !== 'denied' && state !== 'unknown-target'))
}

/**
 * Check the owner's explicit choice again, with a new reading. It starts nothing and saves nothing.
 * @param row - The row that the owner saw. A machine that restarted or changed its revision since then is `changed`, so list again.
 * @returns The confirmed destination, or only the reason for the refusal.
 */
export async function selectDestination(work: Work, row: ListedDestination, optionId: string, host: DestinationHost): Promise<SelectedDestination | { state: Exclude<DestinationState, 'ready'> | 'changed' }> {
  const seen = await inspect(row.gateway, work, host)
  if (typeof seen === 'string') return { state: seen }
  const state = stateOf(seen), { gateway, project, binding, revision, validUntilMs } = seen
  if (state !== 'ready') return { state }
  if (row.state !== 'ready' || revision === null || revision !== row.revision || !same(binding, row.binding)) return { state: 'changed' }
  if (validUntilMs === null || !fitting(seen).includes(optionId)) return { state: 'unfit' }
  return { state, gateway, project, binding, revision, optionId, validUntilMs }
}
