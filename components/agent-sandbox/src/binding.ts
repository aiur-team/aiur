import { prepare, type Observation } from './profile.ts'

type Prepared = Extract<ReturnType<typeof prepare>, { kind: 'bound' }>
/** A single launch bound to a worker attempt, verified controls and expiry. */
export type Workload = { binding: string, attempt: string, effectiveHash: string, expiresAtMs: number }
/** Current host observations and the attempt entitled to spend this binding. */
export type Live = {
  // Read from the machine now, never copied from the earlier preparation.
  observed: Observation | null
  // The one attempt this capacity grant was issued to.
  attempt: string
  nowMs: number
  usedBy?: string
}
/** Serialize claims on a binding and start the worker under the verified controls. */
export interface Host {
  /** Serialize decisions per binding. Persist any returned `use` before resolving and reject on save failure. */
  admit<T>(binding: string, decide: (live: Live) => { result: T, use?: Workload }): Promise<T>
  /** Start one isolated tree only if the live controls still match the workload hash. */
  start(workload: Workload): Promise<{ worker: string }>
}
/** Launch result distinguishing an unused grant, a prior attempt and an uncertain start. */
export type Bound =
  | { kind: 'started', worker: string, effectiveHash: string, expiresAtMs: number }
  | { kind: 'unsupported', fields: readonly string[] }
  // mine means this same attempt already spent the binding. Recover it, do not start again.
  | { kind: 'used', mine: boolean }
  // uncertain means the start was sent and may have worked. unavailable means nothing was sent.
  | { kind: 'stale' | 'uncertain' | 'unavailable' }

/**
 * Recheck live controls and spend the binding before asking the host to launch.
 * If startup is uncertain or this attempt already spent the binding, recover it without another launch.
 */
export async function bindWorker({ request, prepared, attempt }: {
  request: Parameters<typeof prepare>[0]
  prepared: Pick<Prepared, 'binding' | 'effectiveHash'>
  attempt: string
}, host: Host): Promise<Bound> {
  const { binding } = prepared
  if (!attempt) return { kind: 'stale' }
  type Decision = Bound | { kind: 'spent', use: Workload }
  let decision: Decision
  try {
    decision = await host.admit<Decision>(binding, live => {
      // Check this first. A later expiry or control change must not hide a worker that may be running.
      if (live.usedBy === attempt) return { result: { kind: 'used', mine: true } }
      const now = prepare(request, live.observed, live.nowMs)
      if (now.kind !== 'bound') return { result: now }
      if (now.binding !== binding || now.effectiveHash !== prepared.effectiveHash || live.attempt !== attempt) return { result: { kind: 'stale' } }
      if (live.usedBy !== undefined) return { result: { kind: 'used', mine: false } }
      const use = { binding, attempt, effectiveHash: now.effectiveHash, expiresAtMs: now.expiresAtMs }
      return { result: { kind: 'spent', use }, use }
    })
  } catch {
    return { kind: 'unavailable' }
  }
  if (decision.kind !== 'spent') return decision
  const { use } = decision
  try {
    const { worker } = await host.start(use)
    return { kind: 'started', worker, effectiveHash: use.effectiveHash, expiresAtMs: use.expiresAtMs }
  } catch {
    // The binding stays spent, because a worker may be running.
    return { kind: 'uncertain' }
  }
}
