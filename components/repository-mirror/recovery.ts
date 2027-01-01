import type { DatabaseSync } from 'node:sqlite'
import { observe, type Observation } from './observe.ts'
import { checkpointSweep, type Ports } from './sweep.ts'

type Scope = Pick<Observation, 'repoId' | 'scope' | 'visibility'>
type Watch = Scope & Pick<Observation, 'kind'>
const subscriptions = ['matched', 'missing', 'wrong-target', 'unknown'] as const
type Delivery = 'unknown' | 'quiet' | 'pending' | 'stale' | 'confirmed'

/**
 * One trusted host sample for an enabled event kind. Report an incomplete activity window or
 * unreadable receipt as unknown. Quiet requires a complete check with no new activity.
 * Supply the exact verified hook. Only null confirms its absence through checkedAtMs.
 * A hook for another edit cannot determine whether this one was delivered.
 */
export type HookCheck = Watch & {
  checkedAtMs: number
  subscription: typeof subscriptions[number]
  activity: 'quiet' | 'unknown' | { edit: Observation, firstSeenMs: number, hook: Observation | null | 'unknown' }
}

const time = (n: number) => Number.isSafeInteger(n) && n >= 0
const same = (a: Watch, b: Watch) => a.repoId === b.repoId && a.scope === b.scope &&
  a.visibility === b.visibility && a.kind === b.kind

function delivery(check: HookCheck, graceMs: number): Delivery {
  const { activity, checkedAtMs } = check
  if (activity === 'quiet' || activity === 'unknown') return activity
  if (!activity || !activity.edit) return 'unknown'
  const { edit, firstSeenMs, hook } = activity
  if (!time(firstSeenMs) || firstSeenMs > checkedAtMs || !same(check, edit) ||
      edit.source !== 'sweep' || hook === 'unknown') return 'unknown'
  const expected = observe(edit, () => null)
  if (typeof expected === 'string') return 'unknown'
  if (hook !== null) {
    if (!hook || !same(check, hook) || hook.source !== 'hook') return 'unknown'
    // Storage rereads when only the hook has the head. That does not make the delivery another edit.
    const swept = { ...edit, head: edit.head === undefined ? hook.head : edit.head }
    const actual = observe(hook, () => hook.objectId === edit.objectId ? swept : null)
    if (typeof actual === 'string') return 'unknown'
    // Storage accepts any repeated deletion. A delivery must also agree on its facts. A deleted branch is compared already.
    const facts = edit.kind === 'branch' ? actual : observe({ ...hook, deleted: false }, () => ({ ...swept, deleted: false }))
    return actual.eventId === expected.eventId && typeof facts === 'object' && facts.action === 'duplicate' ? 'confirmed' : 'unknown'
  }
  // Time passing after the check does not extend the observed absence.
  return checkedAtMs - firstSeenMs >= graceMs ? 'stale' : 'pending'
}

/**
 * Compare a dated subscription check with observed delivery for this scope. Missing configuration
 * and missing activity are independent. The result never authorizes a read or changes a hook.
 */
export function assessHook(target: Watch, check: HookCheck | null,
  policy: { nowMs: number, maxAgeMs: number, graceMs: number }) {
  const { repoId, scope, visibility, kind } = target, watch = { repoId, scope, visibility, kind }
  const { nowMs, maxAgeMs, graceMs } = policy
  if (![nowMs, maxAgeMs, graceMs].every(time)) throw new TypeError('invalid hook timing')
  if (!check || !same(watch, check) || !time(check.checkedAtMs) || check.checkedAtMs > nowMs ||
      nowMs - check.checkedAtMs > maxAgeMs) {
    return { ...watch, checkedAtMs: null, subscription: 'unknown' as const, delivery: 'unknown' as const }
  }
  const { checkedAtMs, subscription: status } = check
  const subscription = subscriptions.includes(status) ? status : 'unknown'
  return { ...watch, checkedAtMs, subscription, delivery: delivery(check, graceMs) }
}

/**
 * Bind one bounded sweep to an authorized host, scope and grant generation. Give workers at this
 * host the same operation. Concurrent calls join it until settlement. There is no result cache.
 * Replace the binding on grant change. The ports still authorize and budget every actual effect.
 */
export function sharedSweep(input: Scope, db: DatabaseSync, ports: Ports, reads: number, current: () => boolean) {
  const { repoId, scope, visibility } = input, target = { repoId, scope, visibility }
  const check = () => { if (current() !== true) throw new Error('sweep grant expired') }
  const guard = async <T>(effect: () => Promise<T>): Promise<T> => {
    check()
    try { return await effect() } finally { check() }
  }
  const bound: Ports = {
    read: at => guard(() => ports.read(at)),
    reread: item => guard(() => ports.reread(item)),
    deliver: (event, item) => guard(() => ports.deliver(event, item)),
  }
  let pending: ReturnType<typeof checkpointSweep> | undefined
  return async () => {
    check()
    pending ??= Promise.resolve().then(() => {
      check()
      return checkpointSweep(target, db, bound, reads)
    }).finally(() => { pending = undefined })
    const result = await pending
    check()
    return { ...result }
  }
}
