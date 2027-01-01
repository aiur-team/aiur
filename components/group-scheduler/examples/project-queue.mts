import { AsyncLocalStorage } from 'node:async_hooks'
import { isDeepStrictEqual as same } from 'node:util'
import { type Batch, type Job, planTeam } from './maintainers.mts'
import type { QueuePage } from './queue.mts'
import { prepareTeam, type Host, type Step } from './team.mts'

type Catalog = Parameters<typeof planTeam>[1]
type Choice = Parameters<Host['current']>[0]
type Result = Awaited<ReturnType<typeof prepareTeam>>

/** The lead's own records for one pass. Nothing here comes from the published page. */
export type Approved = {
  /** `scopes` and `needs` of each job are the approved files and the delivered prerequisites of its ticket. */
  batch: Omit<Batch, 'claimed' | 'checked' | 'queue'>
  /** The merged PR that the lead verified for each delivered prerequisite. */
  receipts: Readonly<Record<number, number>>
  steps: ReadonlyMap<number, Step>
}

/** The published Build Queue page with its ticket terms, and every open V1 pull request. */
export type Published = {
  page: QueuePage & { donations: Readonly<Record<string, unknown>> }
  /** All changed paths of each one, also the old name of a renamed file. Fail if the list or a PR is incomplete. */
  pulls: readonly { number: number, files: readonly string[] }[]
}

/** The Scheduler's host. This module supplies `queue` from the published page and the desk. */
export type ProjectHost = Omit<Host, 'queue'> & {
  approved(): Promise<Approved>
  /** Read everything again on each call. It also runs inside `exclusive`. */
  published(): Promise<Published>
}

const ticket = (key: string) => /^[1-9]\d*$/.test(key) && Number.isSafeInteger(Number(key))

/** Compare the approval with the published terms. No term is corrected, narrowed or added here. */
function differs({ scopes, needs }: Job, entry: unknown, receipts: Approved['receipts']) {
  const { files, needs: proofs } = (entry ?? {}) as { files?: unknown, needs?: unknown }
  if (!Array.isArray(files) || !same([...files].sort(), [...scopes].sort())) return 'check published files'
  if (!same(proofs, Object.fromEntries(needs.map(n => [n, receipts[n]])))) return 'check prerequisite receipts'
}

/** Each listed PR names all its paths, and every PR that the lead knows is listed. Otherwise some changed files are unknown. */
const complete = (pulls: unknown, issues: Batch['issues']) => Array.isArray(pulls) &&
  pulls.every(pr => pr?.number > 0 && Array.isArray(pr.files) && pr.files.length && pr.files.every((path: unknown) => typeof path === 'string' && path)) &&
  issues.every(({ pull }) => !pull || pulls.some(pr => pr.number === pull.number))

/** Join the approval with one reading of the desk, the page and the pull requests. */
async function join({ batch, receipts }: Approved, host: ProjectHost) {
  // The desk comes first. Work that is handed back during the reading then still shows as a claim or as its pull request.
  const { outstanding } = host.desk.snapshot(), { page, pulls } = await host.published()
  if (!complete(pulls, batch.issues)) throw Error('incomplete pull requests')
  const off = new Map<number, string>()
  for (const job of batch.jobs) {
    const reason = page.order.includes(String(job.number)) && differs(job, page.donations[job.number], receipts)
    if (reason) off.set(job.number, reason)
  }
  const approved = new Set(batch.jobs.flatMap(job => job.scopes))
  const taken = pulls.flatMap(({ number, files }) => {
    // The Scheduler itself keeps the approved files of a linked PR, so that its own repair can go on.
    const linked = batch.issues.filter(row => row.pull?.number === number).map(row => row.number)
    const own = batch.jobs.filter(job => linked.includes(job.number)).flatMap(job => job.scopes)
    return files.filter(file => approved.has(file) && !own.includes(file))
  })
  const joined: Batch = {
    ...batch, checked: Object.keys(receipts).map(Number),
    issues: batch.issues.map(row => off.has(row.number) ? { ...row, clear: null } : row),
    claimed: [...new Set([...taken, ...outstanding.filter(row => !ticket(row.workKey)).flatMap(row => row.scopes)])],
    // The desk alone decides about claims. The published ones are an older copy of it.
    queue: { ...page, claims: outstanding.filter(row => ticket(row.workKey)).map(row => ({ issue: Number(row.workKey), files: row.scopes })) },
  }
  return { batch: joined, off }
}

/**
 * Supply `prepareTeam`, or a caller around it, with approved project work. `batch` starts a pass. Inside each decision everything
 * published is read again, and the job must still be the next one for its worker on unchanged terms. Nothing is checked after the reservation.
 */
export function projectHost(catalog: Catalog, host: ProjectHost) {
  const decision = new AsyncLocalStorage<{ fresh?: Batch }>()
  let pass: { approved: Approved, planned: Batch } | undefined
  /** The choices of the caller's plan by worker. The Scheduler asks `current` about each of them before the first reservation. */
  const chosen = new Map<string, Choice>()

  /**
   * The Scheduler's plan for these choices alone, without the tickets in `skip`. All other choices of this pass have used their shared
   * budgets and limits. The offers are from the start of the pass, so they never contain that use and it counts once, as in the caller's plan.
   */
  const plan = (batch: Batch, wanted: readonly Choice[], skip: ReadonlySet<number>) => {
    const working = (rows: readonly Choice[]) => batch.offers.filter(row => rows.some(job => job.worker === row.optionId))
    const used = working([...chosen.values()].filter(job => !wanted.includes(job))).map(({ budget, limits = [] }) => new Set([budget, ...limits.map(({ id }) => id)]))
    const left = (id: string, count: number | null) => count === null ? null : Math.max(0, count - used.filter(ids => ids.has(id)).length)
    return planTeam({
      ...batch, newWork: wanted.filter(job => job.operation === 'code').length,
      offers: working(wanted).map(row => ({ ...row, slots: left(row.budget, row.slots), limits: row.limits?.map(limit => ({ ...limit, remaining: left(limit.id, limit.remaining) })) })),
      jobs: batch.jobs.map(job => ({ ...job, workers: skip.has(job.number) ? [] : wanted.find(row => row.number === job.number)?.workers ?? job.workers })),
    }, catalog, host.now()).choices
  }

  function unchanged(job: Choice, fresh: Batch) {
    const { approved, planned } = pass!, all = [...chosen.values()], skip = new Set<number>()
    // The caller passed over each ticket that was free for these workers and is not in its plan.
    for (;;) {
      const more = plan(planned, all, skip).find(row => !all.some(({ number }) => number === row.number))
      if (!more) break
      skip.add(more.number)
    }
    // What this pass has reserved stays as it is. All other choices are open again, because one worker that moves can move the next one.
    const reserved = ({ number }: Choice) => { const op = approved.steps.get(number)?.op; return !!op && !!host.desk.lookup(op) }
    const now = plan(fresh, all.filter(row => row.number === job.number || !reserved(row)), skip).find(row => row.number === job.number)
    // A newer pass can have another approval for the same ticket. Only the list of workers may be narrower in the caller's job.
    return same({ ...now, workers: [] }, { ...job, workers: [] })
  }

  return {
    desk: host.desk, repoId: host.repoId, preflight: host.preflight,
    now: () => host.now(),
    exclusive: <T,>(decide: () => Promise<T>) => host.exclusive(() => decision.run({}, decide)),
    instructions: host.instructions && (input => host.instructions!(input)),
    workspace: (...args) => host.workspace(...args),
    publish: (...args) => host.publish(...args),
    verify: (...args) => host.verify(...args),
    async queue() {
      const { batch } = await join(pass!.approved, host), store = decision.getStore()
      if (store) store.fresh = batch
      return batch.queue!
    },
    current(job) {
      for (const [worker, { number }] of chosen) if (number === job.number) chosen.delete(worker)
      chosen.set(job.worker, job)
      const fresh = decision.getStore()?.fresh
      return (!fresh || unchanged(job, fresh)) && host.current(job)
    },
    /** Read the approval and the published state for a new pass. `off` names each ticket whose terms differ. */
    async batch() {
      const approved = structuredClone(await host.approved()), { batch, off } = await join(approved, host)
      pass = { approved, planned: batch }
      chosen.clear()
      return { batch, steps: approved.steps, off }
    },
  } satisfies Host & Record<'batch', unknown>
}

/**
 * Prepare approved project work from the current queue, its published terms and the whole desk.
 * A ticket whose files or receipts differ is held. `refresh snapshot` means that something changed before the reservation: call again.
 */
export async function prepareProject(catalog: Catalog, host: ProjectHost): Promise<Result> {
  const project = projectHost(catalog, host)
  let input: Awaited<ReturnType<typeof project.batch>>
  try { input = await project.batch() } catch (error) {
    return { problem: 'refresh project facts: ' + (error instanceof Error ? error.message : 'no answer'), ready: [], held: [] }
  }
  const result = await prepareTeam(input.batch, catalog, input.steps, project)
  return { ...result, held: result.held.map(row => row.reason === 'unresolved hold' ? { ...row, reason: input.off.get(row.number) ?? row.reason } : row) }
}
