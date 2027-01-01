export type Offer = { gateway: string, instance: string, fresh: boolean, priority?: number, slots?: number, has: readonly string[], near?: boolean, limit?: string }
/** What a task asks of its host. */
export type Need = {
  needs: readonly string[], pin?: { gateway: string, instance: string }
  // Per gateway. A missing entry means that nobody knows.
  funded: Readonly<Record<string, boolean>>
}
/** Every weaker ranking of this owner, for the work in BO-30.mts and for the hosts here. */
export type Weaker = 'round the ratio' | 'missing service is zero' | 'service before urgency' | 'compare raw service' | 'impact before service' | 'partial impact counts' | 'forget the pass' |
  'first in the list wins' | 'unknown slots are free' | 'old offers count' | 'capability is a preference' | 'unset priority first' | 'slots before priority' | 'ignore the handoff' |
  'every usable host needs a measurement' | 'move a pinned task' | 'unknown eligibility is ready' | 'unknown funding is enough' | 'no provisional charge' | 'inherited names count' |
  'money for any host is enough' | 'round the occupancy' | 'occupancy after impact' | 'missing occupancy is zero'

// A name from outside can be 'constructor'. Only a value that was really given counts.
export const own = <T,>(values: Readonly<Record<string, T>>, key: string, weaker?: Weaker): T | undefined =>
  Object.hasOwn(values, key) || weaker === 'inherited names count' ? values[key] : undefined
export const bytes = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b))
export const name = (offer: { gateway: string, instance: string }) => JSON.stringify([offer.gateway, offer.instance])
export const first = (...differences: number[]) => differences.find(difference => difference !== 0) ?? 0

/**
 * Each host with the reason why it cannot take the task, or the best host first.
 * `near` says only whether a host saves time, not how much. It counts among hosts of equal priority and slots, and only if each of them has one.
 */
export function rankHosts(task: Need, facts: { offers: readonly Offer[], limits: Readonly<Record<string, number>> }, weaker?: Weaker) {
  const money = (offer: Offer) => weaker === 'money for any host is enough' ? Object.values(task.funded).includes(true) : own(task.funded, offer.gateway)
  const reason = (offer: Offer) =>
    task.pin && name(task.pin) !== name(offer) && weaker !== 'move a pinned task' ? 'pinned elsewhere' : !offer.fresh && weaker !== 'old offers count' ? 'stale' :
    task.needs.some(need => !offer.has.includes(need)) && weaker !== 'capability is a preference' ? 'missing capability' :
    money(offer) === undefined && weaker !== 'unknown funding is enough' ? 'funding unknown' : money(offer) === false ? 'not funded' :
    offer.slots === undefined && weaker !== 'unknown slots are free' ? 'slots unknown' : offer.slots === 0 ? 'full' :
    offer.limit !== undefined && !((own(facts.limits, offer.limit) ?? 0) >= 1) ? 'shared limit' : undefined
  const usable = facts.offers.filter(offer => !reason(offer))
  const unset = weaker === 'unset priority first' ? -1 : Infinity, priority = (a: Offer, b: Offer) => a.priority === b.priority ? 0 : (a.priority ?? unset) - (b.priority ?? unset)
  const slots = (a: Offer, b: Offer) => (b.slots ?? 0) - (a.slots ?? 0)
  const higher = (a: Offer, b: Offer) => first(...(weaker === 'slots before priority' ? [slots(a, b)] : []), priority(a, b), slots(a, b))
  // Two tied hosts have the same group, so they always agree on whether the handoff counts.
  const comparable = (offer: Offer) => weaker !== 'ignore the handoff' &&
    usable.every(other => other.near !== undefined || weaker !== 'every usable host needs a measurement' && higher(offer, other) !== 0)
  return {
    usable: usable.toSorted((a, b) => first(higher(a, b), comparable(a) ? Number(b.near) - Number(a.near) : 0,
      ...(weaker === 'first in the list wins' ? [] : [bytes(a.gateway, b.gateway), bytes(a.instance, b.instance)]))),
    excluded: facts.offers.flatMap(offer => { const why = reason(offer); return why ? [name(offer) + ' ' + why] : [] }).sort(bytes),
  }
}
