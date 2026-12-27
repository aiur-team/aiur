import { advance, type Step } from './graph.ts'

/** A key and deadline saved before launch. Recording a successor also spends one retry. */
export type Attempt = {
  key: string, deadlineMs: number
  verified?: boolean
  // A failure on the last attempt without an end reason is waiting for a retry.
  failure?: string
  // Set when the step ends without another attempt.
  ended?: 'notRetryable' | 'noRetries' | 'sameFailure'
}
/** Versioned attempts for a single approved workflow definition. */
export type Run = {
  id: string, version: number
  // The digest of the approved workflow, from advance.
  definition: string
  attempts: Record<string, readonly Attempt[]>
  // Set when a person or a newer run ended this one.
  stopped?: boolean
}
/** Runner evidence for the exact saved attempt. Unknown outcomes keep the original key. */
export type Outcome = { key: string } & (
  | { state: 'verified' }
  // Still working, or waiting for something that is not there yet.
  | { state: 'running' }
  | { state: 'failed', retryable: boolean, evidence: string }
  // The runner is certain that this key never started.
  | { state: 'notStarted' }
  | { state: 'unknown' })
/** The shared store, runner and current authorization checks used during recovery. */
export type Ports = {
  /** Read the current saved version of this run. */
  load(): Promise<Run>
  /** Save only over the expected active version. Every change, including a stop, advances it. */
  commit(next: Run, expected: number): Promise<boolean>
  /** Check the original attempt and its proof with the owning runner. */
  lookup(key: string): Promise<Outcome>
  /** Check current permission, holds, budget and capacity for this step. */
  mayStart(step: string): Promise<boolean>
}

const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

/**
 * Reconcile one step with the saved run and persist any authorized successor.
 * @param ports - Share the same versioned store and authoritative runner across hosts.
 * @returns A step status. A start offers a key that Runner must launch at most once.
 */
export async function resumeStep(input: { steps: readonly Step[], step: string, available: ReadonlySet<string>, deadlineMs: number, nowMs: number }, ports: Ports) {
  const { steps, step, available, deadlineMs, nowMs } = structuredClone(input)
  const run = structuredClone(await ports.load()), { definition, attempts } = run
  if (run.stopped) return { status: 'stopped' as const }
  const people = new Map(steps.map(({ id, by }) => [id, by.id]))
  const receipts = Object.entries(attempts).filter(([, list]) => list.at(-1)?.verified).map(([id]) => ({ step: id, by: people.get(id) ?? '', definition }))
  const plan = advance({ steps, available, receipts })
  // Also when nothing is verified yet, the steps must be the approved ones.
  if (plan.error === 'stale' || (!plan.error && plan.definition !== definition)) return { status: 'stale' as const }
  if (plan.error || !people.has(step) || ![deadlineMs, nowMs].every(Number.isSafeInteger)) return { status: 'invalid' as const }

  const { waiting, held } = plan, list = Object.hasOwn(attempts, step) ? attempts[step] : [], last = list.at(-1)
  if (last?.verified) return { status: 'verified' as const }
  if (last?.ended) return { status: 'failed' as const, reason: last.ended }

  async function save(next: readonly Attempt[] | 'reoffer') {
    const changed = { ...run, version: run.version + 1, attempts: next === 'reoffer' ? attempts : { ...attempts, [step]: next } }
    try { return await ports.commit(changed, run.version) }
    catch {
      // An unchanged attempt cannot identify which host won a second offer.
      return next !== 'reoffer' && JSON.stringify(await ports.load()) === JSON.stringify(changed)
    }
  }
  // Every offer passes the same holds, also a second offer of the same key.
  async function hold(deadline: number) {
    if (nowMs >= deadline) return 'overdue' as const
    return held.find(item => item.step === step)?.reason ?? (await ports.mayStart(step) === true ? undefined : 'notAllowed' as const)
  }
  // A retry gets a new key. The key is the same on every host, so a repeated
  // request after a crash names the same attempt.
  async function start(withFailure?: readonly Attempt[]) {
    const block = await hold(deadlineMs).catch(async (error: unknown) => {
      if (withFailure) await save(withFailure)
      throw error
    })
    if (block) {
      if (withFailure && !await save(withFailure)) return { status: 'stale' as const }
      return { status: 'held' as const, reason: block }
    }
    const before = withFailure ?? list
    const attempt = { key: JSON.stringify([run.id, definition, step, before.length + 1]), deadlineMs }
    return await save([...before, attempt]) ? { status: 'start' as const, ...attempt } : { status: 'stale' as const }
  }

  if (!last) {
    const needs = waiting.find(item => item.step === step)?.needs
    return needs ? { status: 'waiting' as const, needs } : start()
  }
  if (last.failure !== undefined) return start()

  const { key } = last, outcome = structuredClone(await ports.lookup(key))
  // An answer about an earlier attempt says nothing about this one.
  if (outcome.key !== key) return { status: 'invalidReceipt' as const }
  if (outcome.state === 'verified') return await save([...list.slice(0, -1), { ...last, verified: true }]) ? { status: 'verified' as const } : { status: 'stale' as const }
  if (outcome.state === 'notStarted') {
    // An expired attempt keeps its key, so a late answer about it still counts.
    const block = await hold(last.deadlineMs)
    if (block) return { status: 'held' as const, reason: block }
    return await save('reoffer') ? { status: 'start' as const, key, deadlineMs: last.deadlineMs } : { status: 'stale' as const }
  }
  if (outcome.state === 'failed') {
    const { retryable, evidence } = outcome
    if (typeof retryable !== 'boolean' || !text(evidence)) return { status: 'invalidReceipt' as const }
    const ended: Attempt['ended'] = !retryable ? 'notRetryable' : list.length > steps.find(({ id }) => id === step)!.retries ? 'noRetries'
      : list.some(({ failure }) => failure === evidence) ? 'sameFailure' : undefined
    const failed = [...list.slice(0, -1), { ...last, failure: evidence, ...(ended ? { ended } : {}) }]
    if (!ended) return start(failed)
    return await save(failed) ? { status: 'failed' as const, reason: ended } : { status: 'stale' as const }
  }
  // No answer, or still working. Neither one costs a retry, even past the deadline.
  return { status: outcome.state === 'running' ? 'running' as const : 'unknown' as const, key, deadlineMs: last.deadlineMs, overdue: nowMs >= last.deadlineMs }
}
