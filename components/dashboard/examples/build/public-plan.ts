import { projectPlanning } from '../../../build-activity-board/src/planning.ts'
import type { PlanningRead } from '../../../build-activity-board/src/planning.ts'
import { analyzeOrder } from '../../../group-build-order/planner/analyzeOrder.ts'
import type { BuildHost, BuildStamp } from '../../src/build.ts'
import type { BuildOrderRead } from '../../src/build-order.ts'

/** @internal The public website supplies the complete ordered plan, before filtering. */
export type PublicRow = {
  n: number, name: string, title: string, area: string, wave: number, rank: number, need: readonly number[]
  state: string, alsoPaused: boolean, closedAt?: string
}

type Preview = Pick<BuildHost, 'binding' | 'now' | 'read'> & { stamp: BuildStamp, order: BuildOrderRead }

const states = new Set(['done', 'working', 'review', 'draft', 'blocked', 'paused', 'feedback', 'rework', 'merging',
  'landed', 'available', 'waiting', 'planned', 'deferred', 'closed'])
const named = (value: string) => typeof value === 'string' && value.trim().length > 0 && value.isWellFormed()
let mounts = 0

/** @internal Check UTC seconds with optional fractional digits, before Date.parse can roll a date forward. */
export function isPublicTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)) return false
  const ms = Date.parse(value)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19)
}

function validClosure({ state, closedAt }: PublicRow, checkedMs: number) {
  if (state !== 'closed' && state !== 'done') return closedAt === undefined
  if (!isPublicTimestamp(closedAt)) return false
  const ms = Date.parse(closedAt)
  // Date.parse drops digits after milliseconds. At the cutoff those digits must all be zero.
  return ms < checkedMs || (ms === checkedMs && !/[1-9]/.test(closedAt.slice(23, -1)))
}

function ranksOf(rows: readonly PublicRow[], checkedMs: number) {
  if (!Array.isArray(rows) || !rows.length) throw new TypeError('Missing public plan')
  const ranks = new Map<string, number>()
  for (const row of rows) {
    const { n, rank, need, state, alsoPaused } = row
    if (!Number.isSafeInteger(n) || n < 1 || ranks.has(String(n)) || rank !== ranks.size + 1 ||
        ![row.name, row.title, row.area].every(named) || !states.has(state) ||
        typeof alsoPaused !== 'boolean' || (alsoPaused && state !== 'blocked') ||
        !validClosure(row, checkedMs) ||
        !Array.isArray(need) || new Set(need).size !== need.length) throw new TypeError('Invalid public row')
    for (const key of need) {
      if (!Number.isSafeInteger(key) || !ranks.has(String(key))) throw new TypeError('Invalid public dependency')
    }
    ranks.set(String(n), rank)
  }
  return ranks
}

/**
 * Pin one public preview. Invalid or incomplete data throws before any order can be shown.
 * @param checkedMs - Saved observation time in milliseconds, fixed for the entire preview.
 * @returns A read-only Build source and its matching order. Supply a fresh mount for new data.
 * @internal
 */
export function publicPlan(rows: readonly PublicRow[], checkedMs: number, revision: string): Preview {
  if (!named(revision) || !Number.isSafeInteger(checkedMs) ||
      checkedMs < 0 || !Number.isFinite(new Date(checkedMs).valueOf())) throw new TypeError('Invalid public snapshot')
  const ranks = ranksOf(rows, checkedMs)
  const repository = 'aiur-team/aiur'
  const binding = Object.freeze({
    actor: 'reader', account: 'public', project: 'Aiur V1', repository, instance: 'github.com',
    grantRevision: revision, grant: 'public-plan', executor: 'preview', epoch: 'preview-' + ++mounts,
  })
  const stamp = Object.freeze({ ...binding, generation: 1, activityRevision: revision, queueRevision: revision,
    orderRevision: revision, expiresAtMs: checkedMs + 60_000 })
  const tickets = rows.map(row => ({
    id: String(row.n), title: row.name + ' — ' + row.title, wave: row.wave, external: false, url: '',
  }))
  const feature = tickets.at(-1)!.id
  const links = rows.flatMap(row => row.need.map(n => ({
    kind: 'depends_on' as const, from: String(row.n), to: String(n),
  })))
  const checks = rows.filter(row => row.state === 'done').map(row => String(row.n))
  const analysis = analyzeOrder({ revision, tickets, edges: links, gates: [] }, { revision, checks, gates: [] })
  if (!analysis.ok || analysis.waves.some((ids, index) =>
    ids.some(id => tickets[ranks.get(id)! - 1].wave !== index + 1))) throw new TypeError('Invalid public waves')
  const view = { revision, feature, complete: true, tickets, links, holds: analysis.holds }
  const bindings = tickets.map(({ id }) => ({ id, generation: 'public-' + id }))
  const members = bindings.map(pin => ({ ...pin, ref: pin.id, revision, work: pin.id }))
  const queue = 'public-order'
  const head = { queue, revision, order: tickets.map(ticket => ticket.id),
    holds: rows.filter(row => row.state === 'deferred').map(row => String(row.n)) }
  const work = rows.map(({ area, state, alsoPaused }, i) => ({
    ...bindings[i], title: tickets[i].title, feature, lane: area,
    lifecycle: state === 'done' || state === 'closed' ? 'Done' as const : 'Open' as const,
    pauses: state === 'paused' || alsoPaused ? [{ reason: 'GitHub label' }] : [],
    blockers: state === 'blocked' ? [{ reason: 'GitHub label' }] : [],
  }))
  const tracker = work.map(({ id, generation, lifecycle, title }, i) => ({
    kind: 'ok' as const, ref: id, generation, lifecycle, revision, values: { title, ready: false, launch: 'none' },
    coverage: { history: 'complete', labels: 'complete', incarnation: 'complete' },
    history: lifecycle === 'Done' ? [{ event: 'closed', at: rows[i].closedAt }] : [],
  }))
  const frame = { repository, grant: binding.grant, executor: binding.executor, epoch: binding.epoch, revision,
    generation: stamp.generation }
  const page = <T>(data: T) => ({ ...frame, observedMs: checkedMs, coverage: 'complete' as const, data })
  const plan: PlanningRead = {
    current: { ...frame, queue, queueRevision: revision, feature, orderRevision: revision, members },
    asOfMs: checkedMs, maxAgeMs: 0,
    activity: page({ tickets: work, jobs: [], attempts: [] }), tracker: page(tracker),
    queue: page({ head, bindings: members }), order: page(structuredClone({ view, bindings })),
  }
  if (projectPlanning(plan).kind !== 'ready') throw new TypeError('Incomplete public snapshot')
  return {
    binding, stamp, now: () => checkedMs, order: { stamp, feature, order: view, bindings },
    read(scope) {
      if (scope?.feature !== undefined && scope.feature !== feature) return null
      const saved = { view: 'kanban', scope, selected: null }
      const result = projectPlanning({ ...plan, control: { ...frame, action: { type: 'restore', saved } } })
      if (result.kind !== 'ready' || result.state.view !== 'kanban') return null
      // Activity ranks open work. The published order keeps the positions occupied by closed issues.
      for (const row of result.sections.plan) {
        const rank = ranks.get(row.id)!
        row.qpos = rank
        row.ord = rank
        if (row.planning) row.planning.position = rank
      }
      for (const row of result.sections.hist) row.qpos = ranks.get(row.id)!
      return { stamp, result }
    },
  }
}
