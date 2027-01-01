import { analyzeOrder } from '../../group-build-order/planner/analyzeOrder.ts'
import { readQueueGroups } from '../../group-queue/src/queue.ts'

/** One unreleased reservation. An expired or returned one still holds its ticket and files until the desk releases it. */
export type QueueClaim = { issue: number, files: readonly string[] }

/**
 * The published Build Queue at one revision. It is the only source of ticket order for every worker.
 * The host joins claims from the Work Claims desk, also while public pickup is closed.
 */
export type QueuePage = {
  queue: string, project: string, base: string, revision: string
  order: readonly string[], holds: readonly string[], priorities: Readonly<Record<string, number>>
  /** Only prerequisites that are still open. Each is a ticket of this page. */
  dependencies: Readonly<Record<string, readonly number[]>>
  /** Two tickets that must not be in progress at once. */
  conflicts: readonly (readonly [string, string])[]
  claims: readonly QueueClaim[]
  /** The published entry of each ticket. This reads only its description. It stays optional and decides nothing. */
  donations?: Readonly<Record<string, unknown>>
}

/** Published text for display. It is untrusted, and a field that is missing or unreadable is left out. */
export type QueueDescription = {
  readonly title?: string, readonly outcome?: string, readonly question?: string
  /** Links to earlier reports on this ticket. */
  readonly reports?: readonly string[]
}

type Operation = 'code' | 'repair' | 'review'

const numbered = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0
const key = (k: unknown) => typeof k === 'string' && numbered(Number(k)) && String(Number(k)) === k
const record = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value)
// One printable line, so published text cannot imitate another part of the output.
// This is a copy of the rule in donate/queue.ts, which does not export it.
const line = (value: unknown) => typeof value === 'string' && !!value.trim() && value.length <= 600 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
const report = (value: unknown) => line(value) && /^https:\/\/github\.com\/[\w./#-]+$/.test(String(value))

/** Copy the descriptions, so they stay those of this revision. An unreadable entry leaves the page itself readable. */
function describe({ order, donations }: QueuePage) {
  const found = new Map<number, QueueDescription>()
  if (record(donations)) for (const k of order) {
    const entry = donations![k]
    if (!record(entry)) continue
    const { title, outcome, question, reports } = entry as Record<string, unknown>
    const links = Array.isArray(reports) ? reports.filter(report) : []
    const text = Object.entries({ title, outcome, question }).filter(([, value]) => line(value))
    if (text.length || links.length) {
      found.set(Number(k), Object.freeze({ ...Object.fromEntries(text), ...links.length && { reports: Object.freeze(links) } }))
    }
  }
  return found
}

function complete(page: QueuePage) {
  const { order, holds, priorities, dependencies, conflicts, claims, queue, project, base } = page
  if (![queue, project].every(name => typeof name === 'string' && name.trim()) || !/^[0-9a-f]{40}$/.test(base)) return false
  if (![order, holds, conflicts, claims].every(Array.isArray) || !record(priorities) || !record(dependencies)) return false
  const keys = new Set(order)
  return [...order].every(key) && Object.keys(priorities).length === order.length &&
    order.every((k, i) => numbered(priorities[k]) && priorities[k] <= 99 && (!i || priorities[order[i - 1]] <= priorities[k])) &&
    Object.entries(dependencies).every(([k, needs]) => keys.has(k) && Array.isArray(needs) && [...needs].every(numbered)) &&
    [...conflicts].every(pair => Array.isArray(pair) && pair.length === 2 && pair[0] !== pair[1]) &&
    // A closed ticket can leave the order before its writer hands back, so a claim needs no place in it.
    [...claims].every(row => record(row) && numbered(row.issue) && Array.isArray(row.files) && row.files.length > 0 &&
      [...row.files].every(file => typeof file === 'string' && !!file))
}

/**
 * Read one page for the Scheduler. An incomplete page or one for another V1 commit returns nothing, so it starts nothing.
 * @returns Positions, open prerequisites and the reason why a ticket cannot start. It gives no permission.
 */
export function readQueue(page: QueuePage | undefined, base: string) {
  try {
    if (!page || page.base !== base || !complete(page)) return
    const { queue, project, revision, holds, dependencies, conflicts, claims } = page
    const saved = readQueueGroups({ project, queue, expected: revision }, {
      allowed: name => name === queue,
      read: () => ({ queue, revision, order: page.order, holds, accounts: [], weeklyBps: {}, weights: { [project]: 1 },
        projects: Object.fromEntries(page.order.map(k => [k, project])) }),
    })
    if (typeof saved === 'string') return
    const plan = analyzeOrder({
      revision, gates: [], tickets: saved.order.map(id => ({ id })),
      edges: [
        ...Object.entries(dependencies).flatMap(([from, needs]) => needs.map(n => ({ from, to: String(n), kind: 'depends_on' as const }))),
        ...conflicts.map(([from, to]) => ({ from, to, kind: 'serializes_with' as const })),
      ],
    })
    if (!plan.ok) return
    const positions = new Map(saved.order.map((k, i) => [Number(k), i + 1]))
    const held = new Set(holds.map(Number)), pairs = new Map<number, number[]>()
    for (const [a, b] of plan.conflicts.map(pair => pair.map(Number))) {
      pairs.set(a, [...pairs.get(a) ?? [], b])
      pairs.set(b, [...pairs.get(b) ?? [], a])
    }
    const descriptions = describe(page)
    const partners = (issue: number): readonly number[] => pairs.get(issue) ?? []

    /** What the current claims stop. A review only reads. A repair keeps its own claim. */
    function busy(issue: number, files: readonly string[], operation: Operation) {
      if (operation === 'review') return
      for (const claim of claims) {
        if (claim.issue === issue) {
          if (operation === 'code') return 'already claimed'
        } else if (claim.files.some(file => files.includes(file))) return 'overlapping work'
        else if (operation === 'code' && partners(issue).includes(claim.issue)) return 'must follow #' + claim.issue
      }
    }

    return {
      revision, order: [...positions.keys()], partners, busy,
      position: (issue: number) => positions.get(issue),
      /** What this revision says about a ticket, also if it is held or has no file to write. It is no reason to start. */
      description: (issue: number) => descriptions.get(issue),
      /** Prerequisites that the queue still lists as open. */
      needs: (issue: number): readonly number[] => dependencies[issue] ?? [],
      /** Queue holds stop new work. A review or repair of an open PR depends on its own live checks. */
      stops(issue: number, files: readonly string[], operation: Operation) {
        if (!positions.has(issue)) return 'not in the queue'
        if (operation === 'code' && held.has(issue)) return 'held in the queue'
        return busy(issue, files, operation)
      },
    }
  } catch { return }
}
