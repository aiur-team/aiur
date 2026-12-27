/** What was enrolled for one gateway ID. Pin a machine by host and instance, or a service by its whole connection. A name or an address is no pin. */
export type Enrolled = { kind: 'local', host: string, instance: string } | HostedBinding
/** One authenticated connection to a service. It never names a machine. */
export type HostedBinding = { kind: 'hosted', service: string, tenantRef: string, projectRef: string, connectionRevision: string }
/** Who really answered. boot is null when the machine did not say it. */
export type Binding = { kind: 'local', host: string, instance: string, boot: string | null } | HostedBinding

/**
 * One shared budget. Every route and project that uses it reports the same budget ID, so count it once for each boot.
 * free is null when nobody knows it. admits says that the service itself refuses work above its limit.
 */
export type Limit = { budget: string, revision: string | null, ceiling: number | null, free: number | null, admits?: boolean }
/**
 * One permitted operation of an option. evidence says how its tools are known. `unavailable` means that they are missing, and null that nobody checked.
 * needs lists what one use takes, with each budget once.
 */
export type OfferedOperation = {
  id: string, major: number, evidence: 'measured' | 'enforced' | 'cooperative' | 'unavailable' | null
  needs: readonly { budget: string, amount: number }[]
}
/** One way to do work there. session names the budget of its sessions. workerRef is only for a worker that exists already. */
export type Offer = { optionId: string, session: string | null, workerRef?: string, operations: readonly OfferedOperation[] }

type Source = { project: string, binding: Binding, revision: string }
/** What one gateway saw itself, at one moment, for one project. */
export type Observation = Source & {
  status: 'read', draining: boolean, sampleId: string, observedMs: number, validUntilMs: number
  limits: readonly Limit[], options: readonly Offer[]
}
/** The gateway answers, but it cannot tell. */
export type ObservationGap = Source & { status: 'gap', reason: string, observedMs: number }

/** An existing authenticated transport. The receiver checks the caller's current grant at every read, also on an open connection. */
export type GatewayClient = {
  /** The identity that the transport proved. */
  identify(gateway: string, signal: AbortSignal): Promise<Enrolled>
  /** localOnly: answer from your own observation and ask no other gateway. */
  read(gateway: string, request: { project: string, localOnly: true }, signal: AbortSignal): Promise<Observation | ObservationGap | 'denied'>
}

/** What the caller's host supplies. deadlineMs covers one whole inspection. */
export type GatewayHost = {
  directory(gateway: string): Enrolled | undefined
  /** Whether this caller may inspect the project there now. */
  permits(gateway: string, project: string): boolean
  now(): number
  deadlineMs: number
  client: GatewayClient
}

/** freeSlots counts sessions only. fit answers for the requested operation. */
export type InspectedOffer = Offer & { freeSlots: number | null, fit: 'yes' | 'no' | 'unknown' }
/** gap says why there are no options. Without fresh, free is null everywhere. */
export type Inspection = {
  gateway: string, project: string, binding: Binding, revision: string | null, draining: boolean | null, gap: string | null
  sampleId: string | null, observedMs: number | null, validUntilMs: number | null, ageMs: number | null, fresh: boolean
  limits: Limit[], options: InspectedOffer[]
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const levels = ['measured', 'enforced', 'cooperative', 'unavailable'] as const
const pins = { local: ['host', 'instance'], hosted: ['service', 'tenantRef', 'projectRef', 'connectionRevision'] } as const

function isEnrolled(found: Enrolled | Binding | null | undefined, enrolled: Enrolled) {
  const its = found as Record<string, unknown> | null | undefined, pinned = enrolled as Record<string, unknown>
  return its?.kind === enrolled.kind && pins[enrolled.kind].every(name => text(its[name]) && its[name] === pinned[name])
}

function copyBinding(found: Binding): Binding {
  if (found.kind === 'local') return { kind: 'local', host: found.host, instance: found.instance, boot: text(found.boot) ? found.boot : null }
  const { service, tenantRef, projectRef, connectionRevision } = found
  return { kind: 'hosted', service, tenantRef, projectRef, connectionRevision }
}

/** Each budget once. When two readings differ, or more is free than the ceiling allows, nobody knows which number holds. */
function copyLimits(rows: readonly Limit[], fresh: boolean) {
  const limits = new Map<string, Limit>()
  for (const { budget, revision, ceiling, free, admits } of rows) {
    if (!text(budget)) throw Error('damaged limit')
    const limit: Limit = { budget, revision: text(revision) ? revision : null, ceiling: count(ceiling) ? ceiling : null, free: fresh && count(free) ? free : null, ...(admits === true && { admits }) }
    const other = limits.get(budget)
    const same = !other || (other.revision === limit.revision && other.ceiling === limit.ceiling && other.free === limit.free && other.admits === limit.admits)
    const odd = count(ceiling) && count(free) && free > ceiling
    limits.set(budget, same && !odd ? limit : { budget, revision: null, ceiling: null, free: null })
  }
  return limits
}

function copyOffers(rows: readonly Offer[]) {
  const offers = rows.map(({ optionId, session, workerRef, operations }): Offer => {
    if (!text(optionId)) throw Error('damaged option')
    const offered = operations.map(({ id, major, evidence, needs }) => {
      const wanted = needs.map(({ budget, amount }) => {
        if (!text(budget) || !count(amount) || amount === 0) throw Error('damaged need')
        return { budget, amount }
      })
      if (!text(id) || !count(major)) throw Error('damaged operation')
      if (new Set(wanted.map(({ budget }) => budget)).size !== wanted.length) throw Error('ambiguous need')
      return { id, major, evidence: levels.find(level => level === evidence) ?? null, needs: wanted }
    })
    if (new Set(offered.map(({ id, major }) => id + ' ' + major)).size !== offered.length) throw Error('ambiguous operation')
    return { optionId, session: text(session) ? session : null, ...(text(workerRef) && { workerRef }), operations: offered }
  })
  if (new Set(offers.map(({ optionId }) => optionId)).size !== offers.length) throw Error('ambiguous option')
  return offers
}

type Need = { operation: string, major: number }
function fitOf(need: Need | undefined, offer: Offer, limits: ReadonlyMap<string, Limit>, binding: Binding, fresh: boolean, draining: boolean | null): InspectedOffer['fit'] {
  if (!need) return 'unknown'
  const operation = offer.operations.find(({ id, major }) => id === need.operation && major === need.major)
  if (!operation || operation.evidence === 'unavailable' || draining) return 'no'
  const room = operation.needs.map(({ budget, amount }) => {
    const limit = limits.get(budget)
    if (limit && limit.free !== null) return limit.free >= amount
    // Only a service that enforces its own limit can take work without telling its free slots.
    return binding.kind === 'hosted' && limit?.admits === true ? true : null
  })
  if (room.includes(false)) return 'no'
  return operation.evidence !== null && draining === false && fresh && !room.includes(null) && (binding.kind === 'hosted' || binding.boot !== null) ? 'yes' : 'unknown'
}

function project(gateway: string, need: Need | undefined, answer: Observation | ObservationGap, wanted: string, now: number): Inspection {
  const binding = copyBinding(answer.binding), observedMs = count(answer.observedMs) ? answer.observedMs : null
  const ageMs = observedMs !== null && observedMs <= now ? now - observedMs : null
  const empty: Inspection = { gateway, project: wanted, binding, revision: text(answer.revision) ? answer.revision : null, draining: null, gap: 'The answer could not be read.',
    sampleId: null, observedMs, validUntilMs: null, ageMs, fresh: false, limits: [], options: [] }
  try {
    if (answer.project !== wanted || !text(answer.revision)) return empty
    if (answer.status === 'gap') return text(answer.reason) ? { ...empty, gap: answer.reason } : empty
    if (answer.status !== 'read' || !text(answer.sampleId)) return empty
    const validUntilMs = count(answer.validUntilMs) ? answer.validUntilMs : null
    const fresh = ageMs !== null && validUntilMs !== null && now < validUntilMs, draining = typeof answer.draining === 'boolean' ? answer.draining : null
    const limits = copyLimits(answer.limits, fresh)
    const options = copyOffers(answer.options).map(offer => ({ ...offer,
      freeSlots: offer.session === null ? null : limits.get(offer.session)?.free ?? null, fit: fitOf(need, offer, limits, binding, fresh, draining) }))
    return { ...empty, draining, gap: null, sampleId: answer.sampleId, validUntilMs, fresh, limits: [...limits.values()], options }
  } catch { return empty }
}

/**
 * Read one project on one enrolled gateway. It asks only that gateway, starts nothing and keeps nothing.
 * @param request - The enrolled ID, never a display name. need asks whether one operation fits now.
 * @returns A dated observation, or why there is none. `unknown-target`: not enrolled, or not any more. `unreachable`: enrolled, but without an answer in time.
 * `wrong-target`: something else answered or is enrolled now. A fit of `yes` is no permission and no reservation. The owner of the limit decides at the start.
 */
export async function inspectGateway(request: { gateway: string, project: string, need?: Need }, host: GatewayHost): Promise<Inspection | 'denied' | 'unknown-target' | 'unreachable' | 'wrong-target'> {
  const { gateway, project: wanted, need } = request, { client, deadlineMs } = host
  // A longer time than this makes setTimeout end at once.
  if (!count(deadlineMs) || deadlineMs === 0 || deadlineMs >= 2 ** 31) throw TypeError('deadlineMs')
  const listed = host.directory(gateway)
  if (!listed) return 'unknown-target'
  const enrolled = { ...listed }
  if (!host.permits(gateway, wanted)) return 'denied'

  // The enrollment can end or name another machine while an answer is on its way.
  function moved() {
    const now = host.directory(gateway)
    return !now ? 'unknown-target' as const : isEnrolled(now, enrolled) ? null : 'wrong-target' as const
  }
  const ended = new AbortController()
  async function ask() {
    const found = await client.identify(gateway, ended.signal)
    if (ended.signal.aborted) return 'unreachable' as const
    if (!isEnrolled(found, enrolled)) return 'wrong-target' as const
    if (!host.permits(gateway, wanted)) return 'denied' as const
    return moved() ?? client.read(gateway, { project: wanted, localOnly: true }, ended.signal)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  // The client can ignore the signal, so the wait ends here as well.
  const late = new Promise<'unreachable'>(resolve => { timer = setTimeout(() => { ended.abort(); resolve('unreachable') }, deadlineMs) })
  const answer = await Promise.race([ask(), late]).catch(() => 'unreachable' as const)
  clearTimeout(timer)

  if (!host.permits(gateway, wanted)) return 'denied'
  const change = moved()
  if (change) return change
  if (answer === 'denied' || answer === 'unreachable' || answer === 'unknown-target') return answer
  // The machine can be replaced between the two calls.
  if (answer === 'wrong-target' || !isEnrolled(answer?.binding, enrolled)) return 'wrong-target'
  return project(gateway, need, answer, wanted, host.now())
}
