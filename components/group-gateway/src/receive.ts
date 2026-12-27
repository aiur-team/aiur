import { createHash } from 'node:crypto'
import type { Binding } from './client.ts'

/**
 * One action for one project on one machine, as the caller saw it. payload is the exact JSON text for the operation.
 * After expiresMs, on the clock of the receiver, it must not act.
 */
export type ActionBody = {
  gateway: string, binding: Binding, project: string, op: string, major: number, payload: string
  expectedGeneration: string, key: string, expiresMs: number
}
/** digest binds the caller and the whole body, so no field can change on the way. */
export type ActionCall = ActionBody & { digest: string }

/** Why nothing was done by this delivery. Another copy of the same call can still have acted. */
export type Refusal = 'invalid' | 'wrong-target' | 'denied' | 'expired' | 'not-selected' | 'other-version' | 'new-boot' | 'stale' | 'conflict'
/** What the owner of the project saved together with the effect. applied is the generation after it. null: accepted, but not done yet. */
export type Receipt = { caller: string, target: string, project: string, key: string, digest: string, receipt: string, applied: string | null }

/**
 * One selected operation at one major version, for example pause of the project owner. parse throws on a payload that it does not know.
 * In the step that saves the effect, apply looks first for a receipt with the same caller, project and key. It returns that one, or `conflict` when the digest differs.
 * Then it calls current() and returns its answer when there is one. Without this lookup a repeat acts twice when the generation stays the same.
 */
export type Handler<Input = unknown> = {
  major: number
  parse(payload: string): Input
  apply(input: Input, call: ActionCall & { caller: string }, current: () => Refusal | null): Promise<{ receipt: string, applied: string } | Refusal>
}
/** What the receiving machine knows about itself. Each function answers for this moment. */
export type Receiver = {
  gateway: string
  machine(): { host: string, instance: string, boot: string }
  /** A right to read, a launch receipt or a familiar tab name is no right to do this operation. */
  permits(caller: string, project: string, op: string): boolean
  /** undefined for a project that this machine does not serve. */
  generation(project: string): string | undefined
  now(): number
  /** The receipt that the owner saved for this caller, project and key, whatever its digest. The owner keeps it at least until the deadline of its call. */
  saved(call: ActionCall & { caller: string }): Promise<Receipt | null>
  /** Only what the operator selected. */
  handlers(): Readonly<Record<string, Handler>>
}

const refusals: readonly unknown[] = ['invalid', 'wrong-target', 'denied', 'expired', 'not-selected', 'other-version', 'new-boot', 'stale', 'conflict'] satisfies Refusal[]
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

/** @internal */
export const isRefusal = (value: unknown): value is Refusal => refusals.includes(value)

/** @internal The place that must answer: a machine without its boot, or a whole service connection. */
export function targetOf(gateway: string, binding: Binding) {
  return JSON.stringify([gateway, ...binding.kind === 'local' ? ['local', binding.host, binding.instance]
    : ['hosted', binding.service, binding.tenantRef, binding.projectRef, binding.connectionRevision]])
}

/** SHA-256 of the caller and every field of the call, in a fixed order. */
export function callDigest(caller: string, { gateway, binding, project, op, major, payload, expectedGeneration, key, expiresMs }: ActionBody) {
  const boot = binding.kind === 'local' ? binding.boot : null
  return createHash('sha256').update(JSON.stringify([caller, targetOf(gateway, binding), boot, project, op, major, payload, expectedGeneration, key, expiresMs])).digest('hex')
}

/** @internal A checked copy, so a later change of the given object has no effect. null when a name is missing or the digest does not match. */
export function readCall(caller: string, call: ActionCall): ActionCall | null {
  try {
    const { gateway, project, op, major, payload, expectedGeneration, key, expiresMs, digest } = call, binding = { ...call.binding }
    const names = binding.kind === 'local' ? [binding.host, binding.instance, binding.boot]
      : binding.kind === 'hosted' ? [binding.service, binding.tenantRef, binding.projectRef, binding.connectionRevision] : [null]
    const copy = { gateway, binding, project, op, major, payload, expectedGeneration, key, expiresMs, digest }
    return [caller, gateway, project, op, payload, expectedGeneration, key, ...names].every(text) &&
      [major, expiresMs].every(value => Number.isSafeInteger(value) && value >= 0) && digest === callDigest(caller, copy) ? copy : null
  } catch { return null }
}

/**
 * Decide on the receiving machine whether one action may happen now, and let the selected owner do it.
 * A repeat gets the first receipt, as long as the owner has it. This keeps nothing itself. `reconcileCall` in front of it also remembers a call without an answer.
 * @param caller - Who the transport proved, never a name from the call.
 * @returns The receipt, or why this delivery did nothing. `unknown`: the owner was asked, but there is no answer that may be shown.
 */
export async function receiveAction(caller: string, sent: ActionCall, receiver: Receiver): Promise<Receipt | Refusal | 'unknown'> {
  const call = readCall(caller, sent)
  if (!call) return 'invalid'
  const { gateway, binding, project, op, major, key, digest, expectedGeneration, expiresMs } = call, target = targetOf(gateway, binding)
  const select = () => { const all = receiver.handlers(); return Object.hasOwn(all, op) ? all[op] : undefined }

  function reached(): Refusal | null {
    const { host, instance } = receiver.machine()
    if (binding.kind !== 'local' || gateway !== receiver.gateway || binding.host !== host || binding.instance !== instance) return 'wrong-target'
    // A project of somebody else and one that does not exist get the same answer.
    return receiver.permits(caller, project, op) && receiver.generation(project) !== undefined ? null : 'denied'
  }
  function current(): Refusal | null {
    const away = reached()
    if (away) return away
    if (!(receiver.now() < expiresMs)) return 'expired'
    const selected = select()
    if (!selected) return 'not-selected'
    if (selected.major !== major) return 'other-version'
    if (binding.kind === 'local' && binding.boot !== receiver.machine().boot) return 'new-boot'
    return receiver.generation(project) === expectedGeneration ? null : 'stale'
  }

  // A previous copy may have acted. Its receipt is guaranteed only until the deadline.
  const earlier = async (refused: Refusal) => {
    let first
    try { first = await receiver.saved({ ...call, caller }) } catch { return 'unknown' }
    const away = reached()
    if (away) return away
    if (!first) return receiver.now() < expiresMs ? refused : 'expired'
    if (first.caller !== caller || first.target !== target || first.project !== project || first.key !== key || !text(first.receipt) || !text(first.applied)) return 'unknown'
    return first.digest === digest ? { caller, target, project, key, digest, receipt: first.receipt, applied: first.applied } : 'conflict'
  }

  const refused = current()
  if (refused) return reached() ?? earlier(refused)
  const handler = select()!
  let input
  try { input = handler.parse(call.payload) } catch { return 'invalid' }
  // Nothing waits between the check and this call. An owner that waits before it saves asks current() again.
  let answer
  try { answer = await handler.apply(input, { ...call, caller }, current) } catch { return 'unknown' }
  if (isRefusal(answer)) return answer
  if (!text(answer?.receipt) || !text(answer.applied) || !receiver.permits(caller, project, op)) return 'unknown'
  return { caller, target, project, key, digest, receipt: answer.receipt, applied: answer.applied }
}
