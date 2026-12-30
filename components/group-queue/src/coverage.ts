import { createHash } from 'node:crypto'

type Scope = { project: string, queue: string }
type Pin = Scope & { revision: string, workRevision: string, grant: string }
type Key = { work: string, generation: string }
type Page = Pin & { complete: boolean, readMs: number }
type Order = Page & { order: readonly string[], holds: readonly string[], bindings: readonly Key[] }
type Tracked = Page & { items: readonly TrackedWork[] }
type Wait = { state: 'paused' | 'blocked' | 'held', reason: string, reviewAtMs: number | null }

/**
 * One outstanding work key. Membership identifies its last change of presence in the queue.
 * Use the start of uninterrupted eligibility and the last actual advance, in epoch milliseconds.
 * Null progress confirms none. An unknown history makes the tracked page incomplete.
 */
export type TrackedWork = Key & { membership: string } & (
  | { state: 'eligible', eligibleSinceMs: number, progressMs: number | null }
  | Wait
)

/** Trusted host of one project. A read never edits a queue or starts work. */
export type CoverageReader = {
  /** Current authority for both pages. Return null on loss and rotate grant on any access change. */
  current(): (Pin & { nowMs: number, expiresAtMs: number }) | null
  /** Full project order from readQueueGroups, its project holds and one binding per ordered or held key. */
  order(): Order | null
  /** One row per current work key, including paused or blocked work. */
  tracked(): Tracked | null
}

type Finding = Key & { kind: 'omitted' | 'idle', id: string }
type Query = Scope & { fromMs: number, idleMs?: number }

const text = (s: string) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()
const time = (ms: number) => Number.isSafeInteger(ms) && ms >= 0
const matches = (a: Pin, b: Pin) => a.queue === b.queue && a.project === b.project && a.grant === b.grant &&
  a.revision === b.revision && a.workRevision === b.workRevision

function authority({ project, queue }: Scope, reader: CoverageReader) {
  try {
    const pin = structuredClone(reader.current())
    if (pin && [project, queue, pin.grant].every(text) && pin.project === project && pin.queue === queue &&
        time(pin.nowMs) && time(pin.expiresAtMs) && pin.nowMs < pin.expiresAtMs) return pin
  } catch { /* No private read without current authority. */ }
}

function compare(order: Order, tracked: Tracked, idleMs: number) {
  if (![order.order, order.holds, order.bindings, tracked.items].every(Array.isArray)) return
  const ranked = new Set(order.order), held = new Set(order.holds)
  if (ranked.size !== order.order.length || held.size !== order.holds.length) return
  const bindings = new Map<string, string>()
  for (const { work, generation } of order.bindings) {
    if (!text(work) || !text(generation) || bindings.has(work) || (!ranked.has(work) && !held.has(work))) return
    bindings.set(work, generation)
  }
  if (bindings.size !== new Set([...ranked, ...held]).size) return

  const seen = new Set<string>()
  const waits: (Key & Wait)[] = [], findings: Finding[] = []
  for (const item of tracked.items) {
    const { work, generation, state } = item
    if (![work, generation, item.membership].every(text) || seen.has(work)) return
    seen.add(work)
    if (bindings.has(work) && bindings.get(work) !== generation) return
    bindings.delete(work)
    function report(kind: Finding['kind'], episode: string | number) {
      const id = createHash('sha256').update(JSON.stringify([order.project, order.queue, work, generation, kind, episode])).digest('hex')
      findings.push({ kind, work, generation, id })
    }
    if (!ranked.has(work)) report('omitted', item.membership)
    if (state === 'eligible') {
      if (held.has(work) || 'reason' in item || 'reviewAtMs' in item) return
      const { eligibleSinceMs, progressMs } = item
      if (!time(eligibleSinceMs) || (progressMs !== null && !time(progressMs))) return
      const since = Math.max(eligibleSinceMs, progressMs ?? 0)
      if (since > tracked.readMs) return
      if (tracked.readMs - since >= idleMs) report('idle', since)
    } else {
      if ('eligibleSinceMs' in item || 'progressMs' in item) return
      const { reason, reviewAtMs } = item
      if (!['paused', 'blocked', 'held'].includes(state) || !text(reason) || !(reviewAtMs === null || time(reviewAtMs))) return
      waits.push({ work, generation, state, reason, reviewAtMs })
    }
  }
  if (!bindings.size) return { waits, findings }
}

const defaultIdleMs = 48 * 3_600_000

/**
 * Pin one Triggers check name to the same question as its reader, including the resolved idle policy.
 * @param registration - Stable, non-reused name of the host's schedule. Change it when the promise changes.
 * @returns Nothing on invalid settings. The name identifies the question and never grants access.
 */
export function coverageCheck({ project, queue, idleMs = defaultIdleMs }: Scope & { idleMs?: number }, registration: string) {
  if (![registration, project, queue].every(text) || !time(idleMs) || !idleMs) return
  const fields = ['queue coverage', 1, registration, project, queue, idleMs]
  const check = 'coverage-' + createHash('sha256').update(JSON.stringify(fields)).digest('hex')
  return Object.freeze({
    project, queue, idleMs, check,
    read: (fromMs: number, reader: CoverageReader) => readWorkCoverage({ project, queue, idleMs, fromMs }, reader),
  })
}

/**
 * Compare the two full project readings. No writes, notifications or eligibility decisions.
 * @param query - Earliest acceptable observation and optional positive idle limit, in milliseconds.
 * @returns Triggers reading with null items for uncertain coverage. Access loss withholds the entire result.
 */
export function readWorkCoverage(query: Query, reader: CoverageReader) {
  const { project, queue, fromMs, idleMs = defaultIdleMs } = query
  const scope = { project, queue }
  const first = authority(scope, reader)
  const denied = { kind: 'denied' } as const
  if (!first) return denied
  const name = 'queue coverage'
  const gap = { kind: 'incomplete', reading: { project, name, readMs: first.nowMs, items: null } } as const
  if (!time(fromMs) || fromMs > first.nowMs || !time(idleMs) || !idleMs || !text(first.revision) || !text(first.workRevision)) return gap
  const recheck = () => {
    const next = authority(scope, reader)
    if (next && next.grant === first.grant && next.expiresAtMs === first.expiresAtMs) return next
  }
  const fresh = (page: Page, pin: typeof first, previousMs: number) =>
    page.complete === true && matches(page, first) && matches(pin, first) && pin.nowMs >= previousMs &&
    time(page.readMs) && page.readMs >= fromMs && page.readMs <= pin.nowMs
  try {
    const order = structuredClone(reader.order())
    const mid = recheck()
    if (!mid) return denied
    if (!order || !fresh(order, mid, first.nowMs)) return gap
    const tracked = structuredClone(reader.tracked())
    const last = recheck()
    if (!last) return denied
    if (!tracked || !fresh(tracked, last, mid.nowMs)) return gap
    const report = compare(order, tracked, idleMs)
    if (!report) return gap
    const items = report.findings.map(({ id }) => ({ id, digest: id, by: 'queue' }))
    return { kind: 'complete', ...report, reading: { project, name, readMs: Math.min(order.readMs, tracked.readMs), items } } as const
  } catch {
    return recheck() ? gap : denied
  }
}
