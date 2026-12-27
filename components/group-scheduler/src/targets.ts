// The order of Aiur V0, src/lib/aiur/gateway/placement_policy.rs at be8676b3, with a stable identity instead of the position in the list.
import type { Host, Task } from './place.ts'

type Target = Pick<Host, 'gateway' | 'binding' | 'optionId'>
/** Measured time that this work saves on one exact option, for example because its input is already there. 0 means that nothing is saved. */
export type Handoff = Target & { work: string, savedMs: number, observedMs: number, validUntilMs: number }
/** Optional reasons to prefer one of the matching hosts. atMs is the time of the snapshot. gateways are those that a person approved for this kind of work. */
export type Preference = { atMs: number, gateways?: readonly string[], handoffs?: readonly Handoff[] }

const whole = (value: number) => Number.isSafeInteger(value) && value >= 0

/** @internal The order of the UTF-8 bytes. JavaScript compares UTF-16, which is another order for some characters. */
export function compareText(a: string, b: string) {
  const x = [...a], y = [...b], at = x.findIndex((character, i) => character !== y[i])
  return at < 0 ? x.length - y.length : at >= y.length ? 1 : x[at].codePointAt(0)! - y[at].codePointAt(0)!
}

/** Order two destinations by gateway, instance and option. Use it for exclusions too. A hosted service has no instance and comes before the instances of its gateway. */
export function compareTargets(a: Target, b: Target) {
  const instance = ({ binding }: Target) => 'host' in binding ? binding.instance : ''
  return compareText(a.gateway, b.gateway) || compareText(instance(a), instance(b)) || compareText(a.optionId, b.optionId)
}

/** @internal Two texts are equal only for the same option of the same machine start or service connection. */
export const exact = ({ gateway, binding, optionId }: Target) => JSON.stringify([gateway, optionId, ...'host' in binding ? ['host', binding.host, binding.instance, binding.boot]
  : ['service', binding.service, binding.tenantRef, binding.projectRef, binding.connectionRevision]])

/**
 * Choose one of the hosts that `place` found able to take this work. The order of the list has no influence.
 * Lowest priority number first, none last. Then an approved gateway, then more free slots, then a proven saving, then the identity.
 * A saving counts only when every host of the tie has one current measurement of its own.
 * @returns One of the given hosts, or undefined for an empty list. It checks no permission and reserves nothing.
 */
export function rankHosts(task: Pick<Task, 'work'>, hosts: readonly Host[], { atMs, gateways = [], handoffs = [] }: Preference = { atMs: 0 }) {
  const compare = (a: Host, b: Host) => (a.priority === b.priority ? 0 : (a.priority ?? Infinity) - (b.priority ?? Infinity)) ||
    Number(gateways.includes(b.gateway)) - Number(gateways.includes(a.gateway)) ||
    // An unknown number of slots is no headroom.
    (b.slots ?? -1) - (a.slots ?? -1)
  const [first, ...rest] = hosts.toSorted((a, b) => compare(a, b) || compareTargets(a, b))
  const tied = [first, ...rest].filter(host => host && compare(first, host) === 0)
  const saved = tied.map(host => {
    const found = handoffs.filter(item => item.work === task.work && exact(item) === exact(host))
    const [{ savedMs, observedMs, validUntilMs }] = found.length === 1 ? found : [{ savedMs: NaN, observedMs: NaN, validUntilMs: NaN }]
    return [savedMs, observedMs, validUntilMs].every(whole) && observedMs <= atMs && atMs < validUntilMs ? savedMs : NaN
  })
  // Math.max gives NaN when one measurement is missing, and then the first identity stays.
  return tied[Math.max(0, saved.indexOf(Math.max(...saved)))]
}
