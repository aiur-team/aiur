import type { openDesk } from '../../work-claims/examples/desk.mts'
import type { Batch } from './maintainers.mts'
import type { QueuePage } from './queue.mts'
import { prepareTeam, type Host, type Step } from './team.mts'

type Result = Awaited<ReturnType<typeof prepareTeam>>
type Desk = Pick<ReturnType<typeof openDesk>, 'snapshot' | 'lookup'>
type Held = ReturnType<Desk['snapshot']>['outstanding'][number] & { worker: string }

/** The Scheduler's host, for workers with one slot each. `queue` gives the published page. This module joins the claims of the desk. */
export type AvailableHost = Host & {
  /**
   * The worker behind an offer name or a holder at the desk, also behind a donor or a second name. It stays private in the host.
   * Return nothing if it is not known. Keep the name of everybody who still holds something, also after they left. One unknown
   * holder stops all new work until the host can name it, or the desk has released or reconciled that operation.
   */
  worker(name: string): string | undefined
  /**
   * Read tickets, PRs, capacity, offers and saved steps anew. A step keeps its operation until the desk has settled it.
   * Keep every open PR with its files in the batch, also after its writer became free. Read the steps first and the PRs last.
   * Work that is taken and released between two readings of the desk is not seen here. A rival that ignores the shared lock can still
   * take the last place between the check and the reservation.
   *
   * `batch.newWork` is how many tickets may still start. `counted` names every operation that this number already includes, also
   * one that needs no place or has ended. List an operation only with evidence, such as its row in the same desk reading or its PR
   * in the same count. Every other operation that the desk shows takes one place, so nothing starts in a place that may be gone.
   * So the number may leave out a rival at this desk if `counted` does too. Work that starts anywhere else is unknown here, and the
   * number must always include it.
   */
  batch(): Promise<{ batch: Batch, steps: ReadonlyMap<number, Step>, counted: readonly string[] }>
}

/**
 * Everything that the desk has not released, with the worker who holds it. Expired, returned and unconfirmed deliveries count, and so do reviews.
 * It throws with the operation if its holder is unknown, because that could be anybody.
 */
export function occupied(host: Pick<AvailableHost, 'worker'> & { desk: Desk }, rows = host.desk.snapshot().outstanding): Held[] {
  const { desk } = host
  return rows.map(row => {
    const holder = desk.lookup(row.op)?.assignment.holder, name = holder && host.worker(holder)
    if (!name) throw Error('unknown holder of ' + row.op)
    return { ...row, worker: name }
  })
}

/** Add each ticket claim of the desk to the published page. Reviews and other operations hold no ticket. */
function join(page: QueuePage, rows: readonly Held[]): QueuePage {
  const tickets = rows.filter(row => /^[1-9]\d*$/.test(row.workKey))
  return { ...page, claims: [...page.claims, ...tickets.map(row => ({ issue: Number(row.workKey), files: row.scopes }))] }
}

// Nothing was reserved, because something changed. A later choice can go on.
const again = /^(refresh .*|lost|blocked)$/
const unavailable = (error: unknown) => 'check availability: ' + (error instanceof Error ? error.message : 'no answer')

/**
 * Prepare work for the workers who hold nothing at the desk. The Scheduler alone selects, and the desk alone records.
 * If somebody takes the worker of a job, this job and all later ones of the plan are not reserved. If somebody takes a ticket or its
 * files, only that job is not. Then everything is read again and the Scheduler chooses again. A worker that `current` refuses twice
 * in a row for a job is left out for that job. A place that `batch` cannot account for stays free, so fewer jobs may start than possible.
 * @param rounds - How often to choose. After the last one the rest stays held with its reason. Each job that is always refused ahead of a
 * worker takes two rounds.
 * @returns The handoffs of all rounds that are still live now. A round that cannot read the availability prepares nobody.
 */
export async function prepareAvailable(catalog: Parameters<typeof prepareTeam>[1], host: AvailableHost, rounds = 3): Promise<Result> {
  type Job = Parameters<Host['current']>[0]
  const ready = new Map<number, { item: Result['ready'][number], job: Job, until: number }>()
  /** Jobs of this call that the desk still has and that are not ready. Their worker and files stay taken. */
  const kept = new Map<number, Result['held'][number]>(), refused = new Map<number, string[]>()
  /** Operations that the desk showed, those that it gave no answer about, and those that are known to need no place. */
  const seen = new Set<string>(), unsure = new Set<string>(), free = new Set<string>()
  let held: Result['held'] = [], jobs = new Map<number, { job: Job, op?: string }>(), problem: string | undefined
  const attempt = <T,>(get: () => T) => { try { return get() } catch { return } }
  /** Remember everything that the desk shows, also if it ends before the next round or its holder has no name. */
  function read() {
    const rows = host.desk.snapshot().outstanding
    for (const row of rows) {
      seen.add(row.op)
      if (row.workKey.startsWith('review-')) free.add(row.op)
    }
    const holders = occupied(host, rows)
    // An own start may have ended before anybody read it. Without an answer it counts too.
    for (const op of new Set([...unsure, ...[...jobs.values()].flatMap(row => row.op ?? [])])) {
      const reached = attempt(() => host.desk.lookup(op) !== undefined)
      if (reached === undefined) unsure.add(op)
      else unsure.delete(op)
      if (reached) seen.add(op)
    }
    return holders
  }
  const named = (name: string) => attempt(() => host.worker(name))

  for (let round = 0; round < rounds; round++) {
    let fresh: Awaited<ReturnType<AvailableHost['batch']>> | undefined
    try {
      // Work that is released while the batch is read may have a PR that the batch does not show. It still counts in this round.
      const first = attempt(read)
      fresh = await host.batch()
      const last = read()
      if (!first) throw Error('no reading before the batch')
      const gone = first.filter(row => !last.some(({ op }) => op === row.op)), before = [...last, ...gone]
      let changed = gone.length > 0

      // The desk tells which jobs of the last round it has, also when their reply was lost.
      const has = (op?: string) => last.some(row => row.op === op)
      for (const [number, { op }] of kept) if (!has(op)) kept.delete(number)
      for (const [number, { op }] of jobs) {
        if (!ready.has(number) && has(op)) kept.set(number, held.find(row => row.number === number && row.op === op)!)
      }
      // A handoff that the desk has settled is over. Its ticket can go out again under a new operation.
      for (const [number, { item }] of ready) if (!has(item.assignment.op)) ready.delete(number)
      const { steps } = fresh, busy = new Set(before.map(row => row.worker))
      const { newWork } = fresh.batch, counted = new Set(fresh.counted)
      /** Places that the number does not include, in use by anything but this operation. Always worked out anew from what is known now. */
      const taken = (own?: string) => [...seen.union(unsure)].filter(op => op !== own && !free.has(op) && !counted.has(op)).length
      const batch: Batch = { ...fresh.batch,
        newWork: Math.max(0, newWork - taken()),
        claimed: [...new Set([...fresh.batch.claimed, ...before.flatMap(row => row.scopes)])],
        queue: fresh.batch.queue && join(fresh.batch.queue, before),
        offers: fresh.batch.offers.filter(({ optionId }) => {
          const worker = named(optionId)
          return worker && !busy.has(worker)
        }),
        jobs: fresh.batch.jobs.map(job => ({ ...job, workers: job.workers.filter(name =>
          (refused.get(job.number) ?? []).filter(worker => worker === named(name)).length < 2) })),
      }

      const ops = new Map([...steps].map(([number, { op }]) => [number, op])), own = new Set(ops.values()), plan: typeof jobs = new Map()
      jobs = plan
      function current(job: Job) {
        // The Scheduler asks for every job in the order of its plan before it reserves the first one.
        const op = ops.get(job.number)
        const now = attempt(read), worker = named(job.worker)
        plan.set(job.number, { job, op })
        const reserved = now?.some(row => row.op === op), order = [...plan.keys()]
        // Without the worker of an earlier job, that job may need the worker of this one.
        const earlier = new Set(order.slice(0, order.indexOf(job.number)).map(number => named(plan.get(number)!.job.worker)))
        if (!now || !worker || now.some(row => row.op !== op && (row.worker === worker ||
          !reserved && earlier.has(row.worker) && !own.has(row.op))) ||
          // Somebody may have taken a place since the batch.
          !reserved && job.operation === 'code' && taken(op) >= newWork) {
          changed = true
          return false
        }
        if (host.current(job)) return refused.delete(job.number) || true
        refused.set(job.number, [...refused.get(job.number) ?? [], worker])
        return false
      }
      function reserve(task: Parameters<Host['desk']['reserve']>[0]) {
        const claim = host.desk.reserve(task)
        // Only this answer proves that the operation is no start. A plan or a lost reply does not: another lead may start the ticket with it.
        if (typeof claim === 'object' && [...plan.values()].some(row => row.op === task.op && row.job.operation !== 'code')) free.add(task.op)
        return claim
      }
      // Call each method on the host itself. It can be a class with its own state.
      const { repoId, preflight } = host, team: Host = { repoId, preflight, current,
        desk: { ...host.desk, lookup: op => host.desk.lookup(op), reserve },
        queue: async () => join(await host.queue(), read()), now: () => host.now(), exclusive: decide => host.exclusive(decide),
        instructions: host.instructions && (input => host.instructions!(input)), workspace: (...job) => host.workspace(...job),
        publish: (...job) => host.publish(...job), verify: (...job) => host.verify(...job) }
      const result = await prepareTeam(batch, catalog, steps, team)

      for (const item of result.ready) {
        const number = item.input.followUp, { job } = plan.get(number)!, offer = batch.offers.find(row => row.optionId === job.worker)!
        ready.set(number, { item, job, until: Math.min(batch.validUntilMs, offer.validUntilMs, item.assignment.expiresAtMs) })
      }
      held = result.held
      problem = result.problem
      if (!changed && !held.some(row => row.op && again.test(row.reason))) break
    } catch (error) {
      // The next round tries again. Keep what is known, first the operations that may have reached the desk.
      problem = unavailable(error)
      const open = [...jobs].filter(([number, { op }]) => !held.some(row => row.number === number && row.op === op))
        .map(([number, { op }]) => ({ number, op, reason: 'check availability' }))
      const rest = attempt(() => fresh?.batch.jobs.map(({ number }) => ({ number, reason: 'check availability' }))) ?? []
      held = [...new Map([...rest, ...held, ...open].map(row => [row.number, row])).values()]
    }
  }

  // A later round takes time. Ask the host about every handoff first, then use one reading of the desk and one time for all.
  const allowed = new Set([...ready.values()].filter(({ job }) => attempt(() => host.current(job)) === true))
  let rows: Held[] = []
  try { rows = read() } catch (error) { problem = unavailable(error) }
  const now = attempt(() => host.now()) ?? Infinity
  for (const [number, handoff] of ready) {
    const { item: { assignment: { op } }, job, until } = handoff, worker = named(job.worker), mine = rows.filter(row => row.worker === worker)
    if (allowed.has(handoff) && now < until && mine.length && mine.every(row => row.op === op && row.status === 'reserved')) continue
    ready.delete(number)
    kept.set(number, { number, op, reason: 'recheck worker' })
  }
  return { ...(problem && { problem }), ready: [...ready.values()].map(row => row.item),
    held: [...kept.values(), ...held.filter(row => !ready.has(row.number) && !kept.has(row.number))] }
}
