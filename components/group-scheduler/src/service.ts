// The weighted order of Aiur V0, src/lib/aiur/gateway/allocation.ex at be8676b3, with exact service times and no quota.
import type { Task } from './place.ts'
import { compareText, exact, type Handoff } from './targets.ts'

/**
 * One initiative. weight is a positive whole number. slotMs is its occupied slot time in the common window, as decimal digits.
 * occupied counts the slots that it holds now. A new initiative is measured as zero. null means that nobody knows.
 */
export type Service = { weight: number, slotMs: string | null, occupied: number | null }
/**
 * A full destination that this work may use and that saves savedMs against a start elsewhere now. freeByMs is the latest time at which it has room again,
 * from its owner. A time to ask again is no such promise.
 * validUntilMs says how long this observation may be used for a choice, not how long the saving lasts. It can end before freeByMs. The next preview then needs a new one.
 */
export type LaterHandoff = Handoff & { freeByMs: number }
/**
 * Facts for one snapshot, by initiative. waiter is the work key of the oldest fitting task that already let another one pass.
 * later can let equal work go first while a short wait saves more than it costs. Its atMs is the time of the snapshot.
 */
export type ServiceFacts = { initiatives: Readonly<Record<string, Service>>, waiter?: string, later?: { atMs: number, handoffs: readonly LaterHandoff[] } }

type Share = { weight: bigint, slotMs: bigint, occupied: bigint | null }
const whole = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0

function shareOf({ initiatives }: ServiceFacts, initiative: string): Share | undefined {
  // A name from outside can be "constructor".
  if (!Object.hasOwn(initiatives, initiative)) return
  const { weight, slotMs, occupied } = initiatives[initiative]
  if (!whole(weight) || weight === 0 || typeof slotMs !== 'string' || !/^(0|[1-9][0-9]*)$/.test(slotMs)) return
  return { weight: BigInt(weight), slotMs: BigInt(slotMs), occupied: whole(occupied) ? BigInt(occupied) : null }
}

/** The tasks with the smallest amount for their weight. Exact, because rounded ratios can turn different service into a tie. */
function least(tasks: readonly Task[], amount: (task: Task) => { of: bigint, weight: bigint }) {
  let best: Task[] = []
  for (const task of tasks) {
    const a = amount(task), b = best.length ? amount(best[0]) : a
    const difference = a.of * b.weight - b.of * a.weight
    if (difference < 0n) best = [task]
    else if (difference === 0n) best.push(task)
  }
  return best
}

/** Does this work gain by waiting for its one known better destination? Old, double or impossible evidence says no. */
function gainsLater({ work, routes, pin }: Task, { later }: ServiceFacts) {
  const found = later?.handoffs.filter(item => item.work === work) ?? []
  if (!later || found.length !== 1) return false
  const [{ savedMs, observedMs, validUntilMs, freeByMs, optionId }] = found, { atMs } = later
  // Work that is pinned elsewhere can never go there.
  if (pin && exact({ ...pin, optionId: pin.optionId ?? optionId }) !== exact(found[0])) return false
  // It is not full if the work can start there now, and a time that is over promised nothing.
  return [atMs, savedMs, observedMs, validUntilMs, freeByMs].every(whole) && observedMs <= atMs && atMs < validUntilMs && atMs < freeByMs &&
    savedMs > freeByMs - atMs && !routes.some(route => exact(route) === exact(found[0]))
}

/**
 * Choose the next work among tasks that `place` found able to start. Highest urgency first, then the initiative with the least service for its weight.
 * A tie between initiatives goes to the least occupied for its weight. Then come the protected waiter, the most released tickets and the queue position.
 * Of the work that is still equal, the one that gains by waiting for a better destination goes last. It still goes when nothing else is left. Then the work key decides.
 * @param impact - How many tickets each task releases, for the same snapshot. A gap for one task of this urgency leaves impact out for all.
 * @returns One of the given tasks. `incomplete-service` when a needed measurement or weight is missing, and for an empty list. It starts nothing.
 */
export function rankWork(tasks: readonly Task[], facts: ServiceFacts, impact?: ReadonlyMap<string, number>): Task | 'incomplete-service' {
  const urgency = tasks.reduce((most, task) => Math.max(most, task.urgency), 0), group = tasks.filter(task => task.urgency === urgency)
  const shares = new Map<string, Share>()
  for (const { initiative } of group) {
    const share = shareOf(facts, initiative)
    if (!share) return 'incomplete-service'
    shares.set(initiative, share)
  }
  const share = (task: Task) => shares.get(task.initiative)!
  let tied = least(group, task => ({ of: share(task).slotMs, weight: share(task).weight }))
  if (tied.some(task => task.initiative !== tied[0].initiative)) {
    if (tied.some(task => share(task).occupied === null)) return 'incomplete-service'
    tied = least(tied, task => ({ of: share(task).occupied!, weight: share(task).weight }))
  }
  const releases = (task: Task) => impact?.get(task.work), comparable = group.every(task => whole(releases(task)))
  const [winner] = tied.toSorted((a, b) => Number(b.work === facts.waiter) - Number(a.work === facts.waiter) ||
    (comparable ? releases(b)! - releases(a)! : 0) || a.order - b.order ||
    Number(gainsLater(a, facts)) - Number(gainsLater(b, facts)) || compareText(a.work, b.work))
  return winner ?? 'incomplete-service'
}

/**
 * Add one chosen new session to a copy of the facts, so that a preview of several starts does not give all of them to one initiative.
 * Use the same positive duration for the whole preview. Work inside an existing session needs no charge.
 * @returns New facts, or null for an unknown initiative or a duration that is not a positive whole number. The measured facts stay as they are.
 */
export function chargeProvisionally(facts: ServiceFacts, initiative: string, durationMs: number): ServiceFacts | null {
  const share = shareOf(facts, initiative)
  if (!share || !whole(durationMs) || durationMs === 0) return null
  const { weight, occupied } = facts.initiatives[initiative]
  const charged = { weight, slotMs: String(share.slotMs + BigInt(durationMs)), occupied: whole(occupied) ? occupied + 1 : null }
  return { ...facts, initiatives: { ...facts.initiatives, [initiative]: charged } }
}
