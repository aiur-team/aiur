import { analyzeOrder } from '../../group-build-order/planner/analyzeOrder.ts'
import { place, type Host, type Task } from '../src/place.ts'
import { rankHosts } from '../src/targets.ts'
import { type QueuePage, readQueue } from './queue.mts'

/**
 * A reviewed, scoped assignment. Worker IDs name already running, funded options approved for this exact operation.
 * Use null when the ticket comes from no original. Never guess one from its prerequisites.
 */
export type Job = {
  number: number, original: number | null, id: string, updated: string
  operation: 'code' | 'repair' | 'review', pull?: number, head?: string
  workers: string[], scopes: string[], needs: number[]
}

type Ticket = Pick<Job,'number' | 'id' | 'updated'> & {
  open: boolean, clear: boolean | null
  pull: null | { number: number, head: string, action: 'review' | 'repair' | null, writer: string }
}

/** Current scoped facts from the lead. An unknown PR, assignment, hold, authorization or work status cannot set clear. */
export type Batch = {
  revision: string, observedMs: number, validUntilMs: number, newWork: number
  offers: Host[], jobs: Job[], issues: Ticket[], checked: number[]
  /** Every scope in use. Writers hold files. A reviewer holds review-<PR number>. */
  claimed: string[]
  /** The Build Queue page with current claims. Only fitStandalone, for work outside the queue, can leave it out. */
  queue?: QueuePage
}

/** Evidence for prerequisites and exclusions. It never ranks work. */
type Original = { original: number, needs: number[], excluded?: boolean }
type Choice = Job & { worker: string, gateway: string, sample: string, base: string }
type Hold = { number: number, reason: string }
type Plan = { choices: Choice[], held: Hold[], problem?: string }

const numbered = (n: number) => Number.isSafeInteger(n) && n > 0
const distinct = <T,>(xs: T[]) => new Set(xs).size === xs.length
const named = (s: string) => typeof s === 'string' && !!s.trim()
const commit = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{40}$/.test(s)

type Row = { t: { id: string, component: string, tracker: number, depends_on: readonly string[] } }

/** Read prerequisites from the trusted V1 rollout. Its order has no effect. Only direct dependencies block work. */
export function originals(rows: readonly Row[], exclude: (component: string, id: string) => boolean): Original[] {
  const ids = new Map(rows.map(({ t }) => [t.id, t.tracker]))
  if (ids.size !== rows.length || !distinct([...ids.values()])) throw Error('Duplicate ticket or ID')
  return rows.map(({ t }) => ({
    original: t.tracker, ...(exclude(t.component, t.id) ? { excluded: true } : {}),
    needs: t.depends_on.map(id => {
      const input = ids.get(id)
      if (!input) throw Error('Unknown prerequisite ' + id)
      return input
    }),
  }))
}

const canonical = (s: string) => named(s) && !/[\\\0]/.test(s) &&
  s.split('/').every(p => !!p && p !== '.' && p !== '..')
const list = <T,>(items: T[], valid: (item: T) => boolean) => Array.isArray(items) && [...items].every(valid)

function current(b: Batch, catalog: Original[], at: number) {
  if (!b || ![b.issues, b.jobs, b.offers, catalog].every(rows =>
    Array.isArray(rows) && [...rows].every(row => !!row && typeof row === 'object'))) return false
  return commit(b.revision) && [b.observedMs, b.validUntilMs, at, b.newWork].every(n => Number.isSafeInteger(n) && n >= 0) &&
    b.observedMs <= at && at < b.validUntilMs && list(b.claimed, canonical) && list(b.checked, numbered) &&
    distinct(b.jobs.map(j => j.number)) && distinct(b.issues.map(t => t.number)) && distinct(b.issues.map(t => t.id)) &&
    distinct(b.offers.map(h => h.optionId)) && distinct(catalog.map(t => t.original)) &&
    b.issues.every(t => numbered(t.number) && named(t.id) && named(t.updated)) &&
    catalog.every(t => numbered(t.original) && list(t.needs, numbered)) &&
    b.jobs.every(j => numbered(j.number) && (j.original === null || numbered(j.original)) && list(j.scopes, named) && j.scopes.length > 0 &&
      list(j.workers, named) && list(j.needs, numbered) && ['code','repair','review'].includes(j.operation))
}

type Queue = NonNullable<ReturnType<typeof readQueue>>

function dependencies(batch: Batch, catalog: Original[], queue?: Queue) {
  const opening = new Set([...batch.issues.filter(t => t.open !== false).map(t => t.number), ...queue?.order ?? []])
  const edges = batch.jobs.flatMap(j => {
    // The original says where a follow-up comes from. By itself it is no dependency.
    const original = catalog.find(o => o.original === j.original)
    const inputs = [...(original?.needs ?? []), ...j.needs]
    // The queue orders new work. An open PR already exists.
    if (j.operation === 'code') inputs.push(...queue?.needs(j.number) ?? [])
    return inputs.map(n => ({ kind: 'depends_on' as const, from: String(j.number), to: String(n) }))
  })
  const ids = new Set([...batch.jobs.map(j => String(j.number)), ...edges.map(e => e.to)])
  const tickets = [...ids].map(id => ({ id }))
  const cycles = new Set<string>()
  while (true) {
    const order = analyzeOrder({
      revision: batch.revision, tickets, gates: [], edges: edges.filter(e => !cycles.has(e.from)),
    }, {
      revision: batch.revision,
      checks: batch.checked.filter(n => !opening.has(n) && !cycles.has(String(n))).map(String), gates: [],
    })
    if (order.ok) return { ...order, cycles }
    if (!('cycle' in order) || !order.cycle) return order
    // Only isolate the outgoing edges. Dependents must still wait on these tickets.
    for (const id of order.cycle) cycles.add(id)
  }
}

function reason(batch: Batch, job: Job, ticket: Ticket | undefined, needs: string | undefined) {
  if (!job.scopes.every(canonical)) return 'use canonical scopes'
  if (!ticket || ticket.id !== job.id || ticket.updated !== job.updated) return 'refresh ticket'
  if (ticket.open !== true) return 'closed or unknown'
  if (ticket.clear !== true) return 'unresolved hold'
  if (needs) return 'waiting for #' + needs
  if (job.operation === 'code') {
    if (ticket.pull !== null || job.pull !== undefined || job.head !== undefined) return 'check existing PR'
  } else {
    const pr = ticket.pull
    if (!pr || !numbered(pr.number) || pr.number !== job.pull || !commit(pr.head) || pr.head !== job.head ||
        !named(pr.writer) || pr.action !== job.operation) return 'check PR status'
    if (batch.issues.some(t => t.pull?.number === pr.number &&
        (t.pull.head !== pr.head || t.pull.writer !== pr.writer || t.pull.action !== pr.action))) return 'check PR status'
    if (job.operation === 'review' && !job.workers.some(id => id !== pr.writer)) return 'independent reviewer required'
    if (job.operation === 'repair' && !job.workers.includes(pr.writer)) return 'original writer required'
  }
}

function taskFor(j: Job, t: Ticket, offers: Host[], order: number, pendingWorker?: string): Task {
  const review = j.operation === 'review'
  return {
    work: String(j.number), initiative: 'aiur', eligible: true, order,
    urgency: j.operation === 'code' ? 0 : 1, requires: [review ? 'review' : 'code'],
    routes: offers.flatMap(({ gateway, binding, optionId }) => {
      if (!j.workers.includes(optionId) || (pendingWorker !== undefined && pendingWorker !== optionId)) return []
      if (t.pull && (review === (t.pull.writer === optionId))) return []
      return [{ gateway, binding, optionId, fit: 'yes' as const, funded: true }]
    }),
  }
}

/** Check fit for one named follow-up, without adding a parent to the build catalog or choosing work. */
export function fitStandalone(batch: Batch, atMs: number): Choice | string {
  if (!current(batch, [], atMs)) return 'refresh snapshot'
  const [job] = batch.jobs
  if (batch.jobs.length !== 1 || job.operation !== 'code' || job.original === null || job.number === job.original ||
    job.workers.length !== 1 || !job.needs.includes(job.original) || !distinct(job.needs)) return 'check follow-up'
  if (!batch.newWork) return 'intake limit'
  if (job.scopes.some(scope => batch.claimed.includes(scope))) return 'overlapping work'
  const order = dependencies(batch, [])
  if (!order.ok || order.cycles.size) return 'check prerequisites'
  const ticket = batch.issues.find(t => t.number === job.number)
  const hold = reason(batch, job, ticket, order.holds.find(h => h.ticket === String(job.number))?.on)
  if (hold || !ticket) return hold ?? 'refresh ticket'

  // place compares only offers for this one task. No rank enters the saved rollout.
  const choice = place({
    revision: batch.revision, atMs, offers: batch.offers, tasks: [taskFor(job, ticket, batch.offers, 0)],
    rankWork: tasks => tasks[0], rankHosts: (task, hosts) => rankHosts(task, hosts, { atMs })!,
  })
  if (choice.hold) return choice.hold === 'invalid' ? 'invalid capacity' : 'no approved worker'
  return { ...job, worker: choice.optionId, gateway: choice.gateway, sample: choice.sampleId, base: batch.revision }
}

/**
 * One assignment per existing session. Consume shared limits across all of its aliases.
 * Without the debits of a `place` answer this takes all that the worker's offer names. They are the same here, because no task has a parent grant.
 */
export function consume(offers: Host[], worker: string, debits = offers.filter(h => h.optionId === worker).flatMap(h => [h.budget, ...(h.limits ?? []).map(l => l.id)])) {
  const after = (id: string, n: number | null) => n === null || !debits.includes(id) ? n : Math.max(0, n - 1)
  return offers.filter(h => h.optionId !== worker).map(h => ({
    ...h, slots: after(h.budget, h.slots),
    limits: h.limits?.map(l => ({ ...l, remaining: after(l.id, l.remaining) })),
  }))
}

/**
 * Preview one batch at a trusted V1 commit and Build Queue revision. This is the one selection for every worker.
 * Where a worker comes from never counts. A ticket that looks free but has no job stops later new work, because
 * nobody knows whether it comes first. Supply the job with no workers if nobody may take it.
 * Ticket status, active claims, approved scope, reviewer independence and intake allowance must be checked by
 * their owners again before dispatch.
 * @param catalog - Hard inputs and exclusions from this checkout's build order. The queue alone ranks.
 * @param pending - Unresolved tickets and their workers from this pass. Keep their places within the same urgency.
 * @returns Ordered proposals and reasons for every omitted job. Nothing is reserved or sent.
 */
export function planTeam(batch: Batch, catalog: Original[], atMs: number, pending?: ReadonlyMap<number, string>): Plan {
  const hold = (problem: string) => ({
    choices: [], problem,
    held: Array.isArray(batch?.jobs) ? batch.jobs.filter(j => numbered(j?.number))
      .map(j => ({ number: j.number, reason: problem })) : [],
  })
  if (!current(batch, catalog, atMs)) return hold('refresh snapshot')
  const queue = readQueue(batch.queue, batch.revision)
  if (!queue) return hold('refresh queue')
  const order = dependencies(batch, catalog, queue)
  if (!order.ok) return hold(order.message)

  const { revision } = batch
  const pulls = new Set<number>()
  const reserved = new Set(batch.claimed), outstanding = new Map<string, Job>()
  const linked = new Map<number, Set<string>>()
  for (const job of batch.jobs) {
    const pr = batch.issues.find(t => t.number === job.number)?.pull
    if (!pr) continue
    if (!numbered(pr.number) || !job.scopes.every(canonical)) return hold('refresh snapshot')
    const paths = linked.get(pr.number) ?? new Set<string>()
    for (const scope of job.scopes) paths.add(scope)
    linked.set(pr.number, paths)
  }
  // Each write leaves the files of every other open PR alone, also when that PR is held or ranks later.
  const elsewhere = (scope: string, pull?: number) => [...linked].some(([number, paths]) => number !== pull && paths.has(scope))
  const choices: Choice[] = [], held: Hold[] = []
  let offers = [...batch.offers], allowance = batch.newWork
  for (const job of batch.jobs) {
    const work = String(job.number)
    const ticket = batch.issues.find(t => t.number === job.number)
    const original = catalog.find(c => c.original === job.original)
    let why: string | undefined
    if (order.cycles.has(work)) why = 'dependency cycle'
    else if (job.original !== null && !original) why = 'unknown original'
    else if (original?.excluded) why = 'outside current order'
    else if (job.number !== job.original && catalog.some(c => c.original === job.number)) why = 'original mismatch'
    else why = reason(batch, job, ticket, order.holds.find(h => h.ticket === work)?.on) ?? queue.stops(job.number, job.scopes, job.operation)
    if (why) held.push({ number: job.number, reason: why })
    else outstanding.set(work, job)
  }
  const unknown = queue.order.find(n => !batch.jobs.some(j => j.number === n) && !queue.needs(n).length && !queue.stops(n, [], 'code'))
  if (unknown) held.push({ number: unknown, reason: 'missing job' })
  for (const [work, { number, operation }] of outstanding) {
    if (!unknown || operation !== 'code' || queue.position(number)! < queue.position(unknown)!) continue
    held.push({ number, reason: 'missing job for #' + unknown })
    outstanding.delete(work)
  }
  // A partner with an open PR is in progress, whether or not the desk still holds it.
  const started = new Set(batch.issues.filter(t => t.pull).map(t => t.number))

  while (outstanding.size) {
    const tasks: Task[] = []
    for (const [work, job] of outstanding) {
      if (job.pull && pulls.has(job.pull)) {
        held.push({ number: job.number, reason: 'PR already selected' })
        outstanding.delete(work)
        continue
      }
      // Hold the whole PR footprint without extending a worker's permission beyond its own ticket.
      const paths = (job.pull && linked.get(job.pull)) || job.scopes
      // A review only reads, so file claims do not stop it. Its own reservation also stops a repair from moving the head.
      const busy = job.pull && reserved.has('review-' + job.pull) ? 'review already reserved'
        : job.operation !== 'review' && [...paths].some(scope => reserved.has(scope) || elsewhere(scope, job.pull))
          ? 'overlapping work' : undefined
      const partner = job.operation === 'code' ? queue.partners(job.number).find(n => started.has(n)) : undefined
      if (busy || partner || (job.operation === 'code' && !allowance)) {
        held.push({ number: job.number, reason: busy ?? (partner ? 'must follow #' + partner : 'intake limit') })
        outstanding.delete(work)
        continue
      }
      const ticket = batch.issues.find(t => t.number === job.number)!
      tasks.push(taskFor(job, ticket, offers, queue.position(job.number)!, pending?.get(job.number)))
    }
    if (!tasks.length) break
    const choice = place({
      revision, atMs, tasks, offers,
      rankWork(group) {
        if (!pending?.size) return group[0]
        return group.find(task => pending.has(Number(task.work))) ?? group[0]
      },
      rankHosts: (task, options) => rankHosts(task, options, { atMs })!,
    })
    if (choice.hold) {
      if (choice.hold === 'invalid') return hold('invalid capacity')
      for (const [work, job] of outstanding) {
        const candidates = tasks.find(t => t.work === work)!.routes.map(r => r.optionId)
        const errors = choice.excluded.filter(e => e.work === work && (!e.target || candidates.includes(e.target.optionId)))
        held.push({ number: job.number, reason: errors[0]?.reason ?? 'no approved worker' })
      }
      break
    }
    const job = outstanding.get(choice.work)!
    choices.push({ ...structuredClone(job), base: revision, gateway: choice.gateway, worker: choice.optionId, sample: choice.sampleId })
    if (job.pull) pulls.add(job.pull)
    started.add(job.number)
    const footprint = (job.pull && linked.get(job.pull)) || job.scopes
    for (const scope of footprint) reserved.add(scope)
    if (job.operation === 'code') allowance--
    outstanding.delete(choice.work)
    offers = consume(offers, choice.optionId, choice.debits)
  }
  return { choices, held }
}
