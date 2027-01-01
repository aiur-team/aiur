import { createHash } from 'node:crypto'
import type { Binding, Effective, Guide, Provider, ReceiverNeed, Run } from './session.ts'
import { copyBinding } from './identity.ts'

type Problem =
  | { field: 'guide', reason: 'over-limit', requiredBytes: number, limitBytes: number, shortfall: number }
  | { field: 'model' | 'effort', reason: 'unreported' | 'unsupported' | 'changed', required: string }

/** One blocked step. Use key for idempotent Request delivery. A decision never bypasses the next check. */
export type SetupHold = { key: string, attempt: string, step: string, problem: Problem }

function hold({ binding, step, revision, required }: Run, problem: Problem): SetupHold {
  const evidence = [binding, step, revision, required.map(g => g.digest), problem]
  const key = createHash('sha256').update(JSON.stringify(evidence)).digest('hex')
  return { key, attempt: binding.attempt, step, problem }
}

const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
const present = (value: unknown) => typeof value === 'string' && value.trim().length > 0

/** @internal Validate the exact copy passed to the provider before any session can open. */
export function preflight(input: Run, binding: Binding, now: number) {
  const { step, revision, required, optional, maxGuideBytes, tools, limits, hosted, progressIntervalMs } = input
  const { turns, callsPerTurn, deadlineMs, spendCap } = limits
  const run: Run = {
    binding, step, revision, maxGuideBytes, hosted, progressIntervalMs,
    limits: { turns, callsPerTurn, deadlineMs, spendCap },
    tools: { required: [...tools.required], permitted: [...tools.permitted] },
    required: [...required].map(({ digest, body }) => ({ digest, body })),
    optional: [...optional].map(({ id, digest, about, load }) => ({
      id, digest, about, load: async () => load.call({ id, digest, about, load }),
    })),
  }
  const guides = new Map<string, Guide>()
  const invalid: string[] = []
  if (![step, run.revision, run.limits.spendCap].every(present)) invalid.push('binding')
  if (!count(run.limits.turns) || !count(run.limits.callsPerTurn) || !count(run.limits.deadlineMs) || !count(run.progressIntervalMs)) invalid.push('limits')
  if (run.limits.deadlineMs <= now) invalid.push('deadline')
  for (const guide of run.required) {
    if (createHash('sha256').update(guide.body).digest('hex') !== guide.digest) invalid.push('guide ' + guide.digest)
    guides.set(guide.digest, guide)
  }
  const preloadBytes = [...guides.values()].reduce((bytes, { body }) => bytes + Buffer.byteLength(body), 0)
  if (!count(maxGuideBytes) || preloadBytes > maxGuideBytes) invalid.push('guide size')
  for (const tool of run.tools.required) if (!run.tools.permitted.includes(tool)) invalid.push('tool ' + tool)
  const setup = invalid.length === 1 && invalid[0] === 'guide size' && count(maxGuideBytes)
    ? hold(run, { field: 'guide', reason: 'over-limit', requiredBytes: preloadBytes,
      limitBytes: maxGuideBytes, shortfall: preloadBytes - maxGuideBytes }) : undefined
  return { run, guides, invalid, setup }
}

const receiverNeeds = ['guides', 'generation', 'funding'] as const satisfies readonly ReceiverNeed[]

type Limits = { known: readonly ReceiverNeed[], valid: boolean } | undefined

/** @internal Read the declaration once, since it can run adapter code. Omitted is undefined. An invalid list keeps the needs that it names. */
export function readLimits(receiver: Pick<Provider, 'unsupported'>): Limits {
  try {
    const value: unknown = receiver.unsupported
    if (value === undefined) return
    if (Array.isArray(value)) {
      const names: unknown[] = [...value], known = receiverNeeds.filter(need => names.includes(need))
      return { known, valid: names.every(name => known.some(need => need === name)) }
    }
  } catch { /* Unreadable. Say nothing about the adapter. */ }
  return { known: [], valid: false }
}

/** @internal After any answer, a missing one is unusable instead of undeclared. An unusable answer stops all new work, so it lifts no limit. For silence, openSession applies this only to a run with guides, a claim generation or funding. */
export const nextLimits = (before: Limits, now: Limits): Limits => now ?? (before && { ...before, valid: false })

/** @internal Name the limits that this run meets, and an unusable answer. Only a fresh funded attempt with guides needs an answer at all. */
export function checkReceiver(limits: Limits, binding: Binding, guides: number, fresh: boolean) {
  const needs = { guides: guides > 0, generation: binding.generation !== undefined, funding: binding.funding !== undefined }
  const unknown = limits ? !limits.valid : fresh && needs.funding && needs.guides
  return [...(limits?.known ?? []).filter(need => needs[need]), ...(unknown ? ['unknown'] : [])].map(need => 'receiver ' + need)
}

function mismatch(binding: Binding, effective: Effective): Problem | undefined {
  for (const field of ['model', 'effort'] as const) {
    const required = binding[field], actual = effective[field]
    if (required === undefined || actual === required) continue
    const reason = actual === null ? 'unsupported' : present(actual) ? 'changed' : 'unreported'
    return { field, reason, required }
  }
}

/** @internal Acknowledgement is required before disclosure. It cannot establish measured usage. */
export async function checkSession(run: Run, provider: Provider, session: string) {
  const { binding, tools, limits } = run
  const rules = { tools: [...tools.permitted], callsPerTurn: limits.callsPerTurn }
  const effective = await provider.restrict(session, rules, copyBinding(binding)).catch(() => null)
  if (!effective || effective.session !== session) return { unmet: ['permissions'] }
  const granted = [...effective.tools], { callsPerTurn } = effective
  const unmet = [
    ...tools.required.filter(tool => !granted.includes(tool)).map(tool => 'missing tool ' + tool),
    ...granted.filter(tool => !tools.permitted.includes(tool)).map(tool => 'extra tool ' + tool),
  ]
  if (!count(callsPerTurn) || callsPerTurn > limits.callsPerTurn) unmet.push('call limit')
  if (effective.role !== binding.role) unmet.push('role')
  const problem = mismatch(binding, effective)
  if (problem) unmet.push(problem.field)
  if (effective.revision !== run.revision) unmet.push('checkout')
  if (run.hosted && effective.uploadApproved !== true) unmet.push('upload')
  return { unmet, ...(problem && { setup: hold(run, problem) }) }
}
