const resources = ['cpuMillis', 'memoryBytes', 'diskBytes', 'pids'] as const
type Resource = typeof resources[number]
/** Whole amounts. diskBytes is on the volume of the checkout, and pids counts processes and threads. */
export type Amounts = Record<Resource, number>
/** null means that nobody measured or set it. It is neither zero nor unlimited. */
export type Limit = number | 'unlimited' | null

/** A place held until the process tree is gone. Only the host records the disk pool at admission. */
export type HostGrant = { id: string, boot: string, project: string, kind: 'worker' | 'step', need: Amounts, diskPool?: string }
/**
 * What was free at one moment, after all parent limits. used names how much of that use belongs to a grant.
 * Count each process at one grant only: what a step uses is not part of its session, or too much looks free.
 * Leave a grant out when this is not certain. takenMs is the monotonic clock of that boot.
 * Set diskPool only for proven independent space budgets with stable names for this entire boot.
 * Keep aliases and shared backing stores together. Omit it when unsure. Report only use already reflected in free.
 */
export type HostSample = { host: string, boot: string, takenMs: number, diskPool?: string, free: Record<Resource, Limit>, used: readonly { grant: string, amounts: Amounts }[] }
/** A highest number of open workers or steps, for the whole host or for one project. */
export type Ceiling = { name: string, kind: HostGrant['kind'], project?: string, limit: Limit }
/** The host as it is now. Read all of it in the transaction that saves the grant, or two callers can take the same place. */
export type HostState = {
  host: string, boot: string, nowMs: number, sample: HostSample | null, grants: readonly HostGrant[] | null
  ceilings: readonly Ceiling[], protect: Amounts, maxAgeMs: number
}
/** Equal workers of one project, or one step inside a session that already has a grant. An amount of zero asks nothing of that resource. */
export type HostRequest = { host: string, boot: string, project: string, need: Amounts } & ({ kind: 'worker', count: number } | { kind: 'step', parent: string })

/** One reason why no more fit. pressure and full say what is left and what one more needs. */
export type HostHold =
  | { hold: 'pressure', resource: Resource, left: number, need: number }
  | { hold: 'full', resource: string, open: number, limit: number }
  | { hold: 'unknown', resource: string, reason: string }
  | { hold: 'conflict', resource: 'host' | 'boot' | 'parent' | 'request' }
/** How many of the wanted ones fit now, and every reason why the next one does not. holds is empty when all fit. */
export type Admission = { admitted: number, holds: readonly HostHold[] }

const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''

/** @internal */
export function diskPoolId(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' && value.trim() === value && value.isWellFormed() && !value.includes('\0') ? value : undefined
}

/** What the open grants may still take, although the sample shows it as free. undefined when the grants contradict each other. */
function promises(grants: readonly HostGrant[], sample: HostSample) {
  const promised: Amounts = { cpuMillis: 0, memoryBytes: 0, diskBytes: 0, pids: 0 }, seen = new Set<string>()
  const target = diskPoolId(sample.diskPool)
  for (const { id, boot, need, diskPool } of grants) {
    const key = JSON.stringify([boot, id])
    if (seen.has(key) || !resources.every(name => count(need[name]))) return
    seen.add(key)
    // Another boot can use the same grant ID, and two lines for one grant are not clear. Then the whole amount stays promised.
    const lines = boot === sample.boot ? sample.used.filter(line => line.grant === id) : []
    const pool = boot === sample.boot ? diskPoolId(diskPool) : undefined
    for (const name of resources) {
      if (name === 'diskBytes' && pool && target && pool !== target) continue
      const used = lines.length === 1 ? lines[0].amounts[name] : 0
      promised[name] += Math.max(0, need[name] - (count(used) ? used : 0))
    }
  }
  return promised
}

/**
 * Decide how many equal workers, or whether one step, fit on this host now. Every limit counts at the same time.
 * This reserves nothing and starts nothing.
 * @returns The number that fits and all known reasons that stop the next one. A missing, old or foreign reading is unknown and admits none.
 */
export function admit(request: HostRequest, state: HostState): Admission {
  const { host, boot, sample, grants, protect } = state, { need, kind, project } = request
  const wanted = request.kind === 'worker' ? request.count : 1, holds: HostHold[] = []
  const refuse = (resource: 'host' | 'boot' | 'parent' | 'request'): Admission => ({ admitted: 0, holds: [{ hold: 'conflict', resource }] })
  if (!text(project) || !count(wanted) || !wanted || !resources.every(name => count(need[name])) || resources.every(name => !need[name])) return refuse('request')
  if (!text(host) || request.host !== host) return refuse('host')
  if (!text(boot) || request.boot !== boot) return refuse('boot')
  if (request.kind === 'step' && grants && grants.filter(grant => grant.id === request.parent && grant.boot === boot && grant.kind === 'worker' && grant.project === project).length !== 1) return refuse('parent')

  let fits = wanted
  const bound = (room: number, hold: () => HostHold) => {
    if (room < wanted) holds.push(hold())
    fits = Math.min(fits, Math.max(0, room))
  }
  const unknown = (resource: string, reason: string) => bound(0, () => ({ hold: 'unknown', resource, reason }))

  const ceilings = state.ceilings.filter(ceiling => ceiling.kind === kind && (ceiling.project === undefined || ceiling.project === project))
  if (!grants) unknown('grants', 'open grants not read')
  // Without a word about the whole host, no limit was set and no limit was lifted.
  if (!ceilings.some(ceiling => ceiling.project === undefined)) unknown('slots', 'no limit for the host')
  for (const { name, project: only, limit } of ceilings) {
    if (limit === 'unlimited') continue
    if (!count(limit)) { unknown(name, 'limit not set'); continue }
    if (!grants) continue
    const open = grants.filter(grant => grant.kind === kind && (only === undefined || grant.project === only)).length
    bound(limit - open, () => ({ hold: 'full', resource: name, open, limit }))
  }

  const age = sample ? state.nowMs - sample.takenMs : NaN
  const problem = !sample ? 'no sample' : sample.host !== host ? 'sample of another host' : sample.boot !== boot ? 'sample of another boot'
    : ![state.nowMs, sample.takenMs, state.maxAgeMs].every(count) || age < 0 ? 'sample age unknown' : age > state.maxAgeMs ? 'sample too old' : ''
  const promised = sample && grants && !problem ? promises(grants, sample) : undefined
  if (sample && grants && !problem && !promised) unknown('grants', 'open grants not clear')
  for (const name of resources) {
    if (!need[name]) continue
    const free = problem ? null : sample!.free[name]
    if (free === 'unlimited') continue
    if (!count(free)) unknown(name, problem || 'not measured')
    else if (!count(protect[name])) unknown(name, 'protected amount not set')
    else if (promised) {
      const left = free - protect[name] - promised[name]
      bound(Math.floor(left / need[name]), () => ({ hold: 'pressure', resource: name, left: Math.max(0, left), need: need[name] }))
    }
  }
  return { admitted: fits, holds }
}
