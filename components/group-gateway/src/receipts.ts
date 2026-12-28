import type { Binding, Enrolled } from './client.ts'
import { isRefusal, readCall, targetOf, type ActionCall, type Receipt, type Refusal } from './receive.ts'

/** A result that cannot change any more. */
export type Outcome = { status: 'done' } & Receipt & { applied: string } | { status: 'refused', reason: Refusal | 'cancelled' }
/** What is saved before the call leaves. outcome is null until the result is proven. */
export type CallRecord = { caller: string, target: string, project: string, key: string, digest: string, expiresMs: number, outcome: Outcome | null }
/** The caller's own durable store. It keeps each record at least until expiresMs. Its errors reach the caller of `reconcileCall`. */
export type Journal = {
  read(id: string): Promise<CallRecord | undefined>
  /** Saves the record only when the ID is new, in one step, and says whether it did. */
  begin(id: string, record: CallRecord): Promise<boolean>
  finish(id: string, outcome: Outcome): Promise<void>
}

/** One authenticated way to the owner of the action. On the receiving machine send is `receiveAction`. */
export type CallTarget = {
  /** Who really answers there now. */
  identify(signal: AbortSignal): Promise<Binding | Enrolled>
  send(caller: string, call: ActionCall, signal: AbortSignal): Promise<Receipt | Refusal | 'unknown'>
  /** Only a lookup by the full request. null means that the owner has no proof, not that nothing happened. */
  find(caller: string, call: ActionCall, signal: AbortSignal): Promise<Receipt | null>
}
/** What the caller's host supplies. An aborted signal ends the waiting, not the action. */
export type CallHost = {
  permits(caller: string, project: string, op: string): boolean
  now(): number
  journal: Journal, target: CallTarget, signal: AbortSignal
}

/**
 * `queued`: accepted and not done yet. `unknown`: it can have happened or can still happen, with the last reason when there is one.
 * Every plain word means that this request sent nothing.
 */
export type CallResult = Outcome | { status: 'queued' } & Receipt | { status: 'unknown', reason: Refusal | 'offline' | null }
  | 'invalid' | 'denied' | 'expired' | 'cancelled' | 'offline' | 'wrong-target' | 'conflict'

// A boot, a version and a generation do not come back, so no other copy can act later. None acted earlier, because the receiver looks for the owner's receipt first.
// After any other refusal another copy can still act.
const final: readonly unknown[] = ['new-boot', 'other-version', 'stale'] satisfies Refusal[]
const unknown = (reason: Refusal | 'offline' | null = null) => ({ status: 'unknown', reason }) as const

/** The answer, or null when there is none before the signal. */
async function ask<T>(signal: AbortSignal, question: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
  if (signal.aborted) return null
  const { promise: ended, resolve } = Promise.withResolvers<null>(), end = () => resolve(null)
  signal.addEventListener('abort', end, { once: true })
  try { return await Promise.race([question(signal), ended]) } catch { return null } finally { signal.removeEventListener('abort', end) }
}

async function settle(caller: string, call: ActionCall, { now, journal, target, signal }: CallHost, permitted: () => boolean): Promise<CallResult> {
  const { project, key, digest, expiresMs } = call, wanted = targetOf(call.gateway, call.binding)
  const id = JSON.stringify([wanted, caller, project, key])
  const stopped = () => !permitted() ? 'denied' : signal.aborted ? 'cancelled' : now() < expiresMs ? null : 'expired'
  const bound = { caller, target: wanted, project, key, digest }
  const sameKey = (row: Receipt | CallRecord) => row.caller === caller && row.target === wanted && row.project === project && row.key === key

  async function elsewhere() {
    const there = await ask(signal, target.identify.bind(target))
    return !there ? 'offline' : targetOf(call.gateway, there as Binding) === wanted ? null : 'wrong-target'
  }
  // The result is true without the note. A later request finds a receipt at the owner again. A refusal then becomes unknown.
  async function keep(outcome: Outcome) {
    await journal.finish(id, outcome).catch(() => {})
    return outcome
  }
  function proof(found: Receipt | 'unknown' | null) {
    if (!found || typeof found !== 'object' || !sameKey(found) || found.digest !== digest) return null
    const { receipt, applied } = found
    if (typeof receipt !== 'string' || !receipt.trim()) return null
    if (applied === null) return { status: 'queued', ...bound, receipt, applied } as const
    return typeof applied === 'string' && applied.trim() ? { status: 'done', ...bound, receipt, applied } as const : null
  }
  function observed(found: Receipt | 'unknown' | null) {
    const result = proof(found)
    return result?.status === 'done' ? keep(result) : result ?? unknown()
  }
  async function send() {
    const late = stopped()
    if (late) return keep({ status: 'refused', reason: late })
    const reply = await ask(signal, signal => target.send(caller, call, signal))
    if (!isRefusal(reply)) return observed(reply)
    return final.includes(reply) ? keep({ status: 'refused', reason: reply }) : unknown(reply)
  }

  let saved = await journal.read(id)
  if (!saved) {
    const early = stopped() ?? await elsewhere() ?? stopped()
    if (early) return early
    if (await journal.begin(id, { ...bound, expiresMs, outcome: null })) return send()
    if (!permitted()) return 'denied'
    saved = await journal.read(id)
  }
  if (saved) {
    if (!sameKey(saved)) return unknown()
    if (saved.digest !== digest) return 'conflict'
    if (saved.expiresMs !== expiresMs) return unknown()
    const { outcome } = saved
    if (outcome?.status === 'refused') {
      const { reason } = outcome
      if (final.includes(reason) || reason === 'denied' || reason === 'expired' || reason === 'cancelled') return { status: 'refused', reason }
    }
    const cached = outcome?.status === 'done' ? proof(outcome) : null
    if (cached?.status === 'done') return cached
  }
  // The deadline stops new actions. A lookup only needs a current grant, even after expiry.
  if (!permitted()) return 'denied'
  const reason = await elsewhere()
  if (reason) return unknown(reason)
  if (!permitted()) return 'denied'
  return observed(await ask(signal, signal => target.find(caller, call, signal)))
}

/**
 * Send one action at most once, or find out what the first try did. It asks only the target in the call and never a replacement.
 * To recover, give it the same call again. The new request never sends it a second time, also after a restart.
 * @param caller - Who the transport or the host proved. The current permission is checked before each lookup and before the answer.
 */
export async function reconcileCall(caller: string, sent: ActionCall, host: CallHost): Promise<CallResult> {
  const call = readCall(caller, sent)
  if (!call) return 'invalid'
  const permitted = () => host.permits(caller, call.project, call.op)
  if (!permitted()) return 'denied'
  const result = await settle(caller, call, host, permitted)
  return permitted() ? result : 'denied'
}
