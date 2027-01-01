import { AsyncLocalStorage } from 'node:async_hooks'
import { isDeepStrictEqual as same } from 'node:util'
import { type Batch, consume, type Job, planTeam } from './maintainers.mts'
import type { QueuePage } from './queue.mts'
import { packetDigest, prepareTeam, recheckConfirmed, type Agreement, type Brief, type ConfirmedHost, type Host, type Step } from './team.mts'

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
  pulls: readonly Pull[]
}
type Pull = {
  number: number
  /** All changed paths, also the old name of a renamed file. Fail if the list or a PR is incomplete. */
  files: readonly string[]
  /**
   * The tickets that it works on, read anew with the list and by the same rule as for contributors. An empty list means none. Leave it
   * out if that is unknown. Then only `approved()` can link it. A PR that opens after the first list of a pass, or that had this
   * list earlier in the pass, stops new work of that pass while it is left out. One that opens between `approved()` and that first list stays
   * unlinked here until the next pass, so its ticket can still start.
   */
  tickets?: readonly number[]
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
  pulls.every(pr => pr?.number > 0 && Array.isArray(pr.files) && pr.files.length && pr.files.every((path: unknown) => typeof path === 'string' && path) &&
    (pr.tickets === undefined || Array.isArray(pr.tickets) && pr.tickets.every((n: unknown) => Number.isSafeInteger(n) && Number(n) > 0))) &&
  issues.every(({ pull }) => !pull || pulls.some(pr => pr.number === pull.number))

/**
 * Add each pull request that works on a queued ticket and that the approval does not know there. Such a ticket and its partner are in
 * progress. A link of the approval stays, because only the lead can take it back.
 */
function link(issues: Batch['issues'], pulls: readonly Pull[], order: readonly string[]) {
  const rows = new Map(issues.map(row => [row.number, row]))
  for (const { number, tickets = [] } of pulls) for (const n of tickets) {
    if (rows.get(n)?.pull || !order.includes(String(n))) continue
    // Its head and writer are unknown here. Only the approval can name them for a review or a repair.
    const pull = issues.find(row => row.pull?.number === number)?.pull ?? { number, head: '', action: null, writer: '' }
    rows.set(n, { ...rows.get(n) ?? { number: n, id: 'pull-' + number + '-' + n, updated: 'unknown', open: true, clear: null }, pull })
  }
  return [...rows.values()]
}

/** Join the approval with one reading of the desk, the page and the pull requests. */
async function join({ batch, receipts }: Approved, host: Pick<ProjectHost, 'desk' | 'published'>) {
  // The desk comes first. Work that is handed back during the reading then still shows as a claim or as its pull request.
  const { outstanding } = host.desk.snapshot(), { page, pulls } = await host.published()
  if (!complete(pulls, batch.issues)) throw Error('incomplete pull requests')
  const off = new Map<number, string>()
  for (const job of batch.jobs) {
    const reason = page.order.includes(String(job.number)) && differs(job, page.donations[job.number], receipts)
    if (reason) off.set(job.number, reason)
  }
  const approved = new Set(batch.jobs.flatMap(job => job.scopes)), issues = link(batch.issues, pulls, page.order)
  const taken = pulls.flatMap(({ number, files }) => {
    // The Scheduler itself keeps the approved files of a linked PR, so that its own repair can go on.
    const linked = issues.filter(row => row.pull?.number === number).map(row => row.number)
    const own = batch.jobs.filter(job => linked.includes(job.number)).flatMap(job => job.scopes)
    return files.filter(file => approved.has(file) && !own.includes(file))
  })
  const joined: Batch = {
    ...batch, checked: Object.keys(receipts).map(Number),
    issues: issues.map(row => off.has(row.number) ? { ...row, clear: null } : row),
    claimed: [...new Set([...taken, ...outstanding.filter(row => !ticket(row.workKey)).flatMap(row => row.scopes)])],
    // The desk alone decides about claims. The published ones are an older copy of it.
    queue: { ...page, claims: outstanding.filter(row => ticket(row.workKey)).map(row => ({ issue: Number(row.workKey), files: row.scopes })) },
  }
  return { batch: joined, off, pulls }
}

/**
 * Supply `prepareTeam`, or a caller around it, with approved project work. `batch` starts a pass. Inside each decision everything
 * published is read again, and the job must still be the next one for its worker on unchanged terms. Nothing is checked after the reservation.
 */
export function projectHost(catalog: Catalog, host: ProjectHost) {
  const decision = new AsyncLocalStorage<{ fresh?: Batch, unclear?: boolean }>()
  /** `silent` holds the pull requests whose tickets were unknown in every list of this pass. */
  let pass: { approved: Approved, planned: Batch, silent: Set<number> } | undefined
  /** The choices of the caller's plan by worker. The Scheduler asks `current` about each of them before the first reservation. */
  const chosen = new Map<string, Choice>()

  /**
   * The Scheduler's plan for these choices alone, without the tickets in `skip`. All other choices of this pass have used their shared
   * budgets and limits. The offers are from the start of the pass, so they never contain that use and it counts once, as in the caller's plan.
   */
  const plan = (batch: Batch, wanted: readonly Choice[], skip: ReadonlySet<number>) => {
    const left = [...chosen.values()].filter(job => !wanted.includes(job)).reduce((offers, { worker }) => consume(offers, worker), batch.offers)
    return planTeam({
      ...batch, newWork: wanted.filter(job => job.operation === 'code').length,
      offers: left.filter(row => wanted.some(job => job.worker === row.optionId)),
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
      const { approved, silent } = pass!, { batch, pulls } = await join(approved, host), store = decision.getStore()
      for (const { number, tickets } of pulls) if (tickets) silent.delete(number)
      // The approval may not know the tickets of any other one. This guards the current pass only: the next one starts with what is unknown
      // then, so it needs complete links from the host (#10488).
      if (store) Object.assign(store, { fresh: batch, unclear: pulls.some(pr => !pr.tickets && !silent.has(pr.number)) })
      return batch.queue!
    },
    current(job) {
      for (const [worker, { number }] of chosen) if (number === job.number) chosen.delete(worker)
      chosen.set(job.worker, job)
      const { fresh, unclear } = decision.getStore() ?? {}
      return !(unclear && job.operation === 'code') && (!fresh || unchanged(job, fresh)) && host.current(job)
    },
    /** Read the approval and the published state for a new pass. `off` names each ticket whose terms differ. */
    async batch() {
      const approved = structuredClone(await host.approved()), { batch, off, pulls } = await join(approved, host)
      pass = { approved, planned: batch, silent: new Set(pulls.filter(pr => !pr.tickets).map(pr => pr.number)) }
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

type Item = Parameters<typeof recheckConfirmed>[0]
type Answer = Awaited<ReturnType<typeof recheckConfirmed>>

/** What the lead keeps privately for one confirmed operation and generation. */
export type Kept = {
  /** The item as `prepareProject` returned it. */
  item: Item
  /** Each of this job's `needs` with its merged PR when the work was approved, and nothing else. Another set of numbers holds. */
  receipts: Readonly<Record<number, number>>
  agreement?: Agreement
}

/** Read everything again on each call. An error is a missing fact, so the worker waits. */
export type RecheckHost = Pick<ProjectHost, 'desk' | 'now' | 'exclusive' | 'published'> & Pick<ConfirmedHost, 'decide' | 'head' | 'returned'> & {
  /**
   * Each refreshed approval keeps every ticket in progress: its code job with this worker, its receipts, its first `op` in `steps` and `clear: true`.
   * The writer waits while one of them is gone, also if a hold on the page for work in progress makes `clear` false or the step goes to a review of the PR.
   */
  approved(): Promise<Approved>
  kept(op: string, generation: string): Promise<Kept | undefined>
  /**
   * Make the packet in a clean trusted checkout whose HEAD is `input.base`, with `instructions(input, checkout)` from team.mts. The command
   * refuses every other commit, so an updated lead checkout would hold each worker after each landing.
   */
  packet(input: Brief): string
}

const sorted = (files: readonly string[]) => [...files].sort()
const merged = (receipts: unknown): receipts is Record<string, number> => !!receipts && typeof receipts === 'object' &&
  Object.values(receipts).every(pr => Number.isSafeInteger(pr) && pr > 0)
/** Whether both name the same merged PRs. Undefined if one of them lacks a number or a prerequisite, because that proves no change. */
function agree(a: unknown, b: unknown) {
  if (!merged(a) || !merged(b)) return
  const keys = Object.keys(a)
  return keys.some(n => Object.hasOwn(b, n) && a[n] !== b[n]) ? false : same(sorted(keys), sorted(Object.keys(b))) || undefined
}

/**
 * Ask at a command boundary whether a project worker may go on with its confirmed ticket. The task is made again at its first base from
 * the approval as it is now, and the approval must still equal the published terms. `recheckConfirmed` takes every look under the lock.
 * Nothing is reserved, renewed, returned or released.
 * @param local - The worker's own answer, with the path of the checkout that it is about.
 * @returns Only `continue` lets the work go on. Terms that are there on both sides and differ give `fresh`. Anything missing, or moving during the question, gives `hold`.
 */
export async function recheckProject(op: string, local: Parameters<typeof recheckConfirmed>[1], host: RecheckHost): Promise<Answer> {
  const hold = (reason: string): Answer => ({ op, decision: 'hold', reason })
  try {
    const assignment = host.desk.lookup(op)?.assignment
    if (!assignment) return hold('the desk does not know this operation')
    const read = async () => structuredClone(await host.kept(op, assignment.generation)), kept = await read()
    if (kept?.item?.assignment?.op !== op || !kept.receipts) return hold('no private record of this operation')
    const { item, receipts } = kept, { input } = item, number = Number(assignment.workKey)
    // The packet of a repair names a PR head, which its own writer moves.
    if (item.checkout && item.checkout.base !== assignment.base) return hold('a repair stays on its pull request')
    let look: { approved: Approved, page: Published['page'], off?: string } | undefined, because: string | undefined, made: { asked: Brief, digest?: string } | undefined

    /** The digest of the task now, or the name of a difference that no packet shows. */
    function task({ approved: { batch, steps, receipts: proofs }, page, off }: NonNullable<typeof look>) {
      const unclear = (reason: string) => { because = reason; return Error(reason) }, now = host.now()
      const jobs = batch.jobs.filter(job => job.number === number), step = steps.get(number), [job] = jobs, tickets = batch.issues.filter(row => row.number === number), [ticket] = tickets
      if (batch.revision !== page.base || !(batch.observedMs <= now && now < batch.validUntilMs)) throw unclear('refresh the approval')
      if (jobs.length !== 1 || step?.op !== op) throw unclear('no current approval of this operation')
      if (tickets.length !== 1 || ticket.open !== true || ticket.clear !== true) throw unclear('unresolved hold')
      if (!job.workers.includes(assignment!.holder)) throw unclear('check worker')
      if (!job.scopes.length || job.original === undefined || ![step.scope, step.branch, step.stop, step.check].every(text => text?.trim())) throw unclear('incomplete approval')
      if (!job.id || job.id !== ticket.id || !job.updated || job.updated !== ticket.updated) throw unclear('refresh ticket')
      const code = job.operation === 'code', { pull } = ticket
      // The writer's own draft leaves the job as it is. Any other link to a pull request has to match that one completely.
      if (code ? job.pull !== undefined || job.head !== undefined || pull === undefined || (pull && (pull.writer !== assignment!.holder || pull.action !== null))
        : !['review', 'repair'].includes(job.operation) || !pull || pull.number !== job.pull || !/^[0-9a-f]{40}$/.test(pull.head) ||
          pull.head !== job.head || pull.action !== job.operation || !pull.writer ||
          !job.workers.some(name => (name === pull.writer) === (job.operation === 'repair'))) throw unclear('check PR status')
      const { files, needs } = (page.donations[number] ?? {}) as { files?: unknown, needs?: unknown }, approved = Object.fromEntries(job.needs.map(n => [n, proofs[n]]))
      if (!Array.isArray(files) || !files.length) throw unclear('check published files')
      const agreed = [agree(needs, approved), agree(approved, receipts)]
      if (agreed.includes(undefined)) throw unclear('check prerequisite receipts')
      // A complete approval of a review or a repair has replaced the code job. Its packet would be another one.
      because = !code ? 'check operation' : off ?? (agreed.includes(false) ? 'check prerequisite receipts' : undefined)
      if (because) return because
      const asked: Brief = {
        ...input, original: job.original, scope: step.scope + ' Branch ' + step.branch + '.',
        // Another order of the same files is the same task.
        paths: same(sorted(job.scopes), sorted(input.paths)) ? input.paths : [...job.scopes],
        languages: [...step.languages], stop: step.stop, check: step.check,
      }
      // Within one question the same input at the same commit is the same packet. Making it takes seconds under the lock.
      if (!same(asked, made?.asked)) made = { asked, digest: packetDigest(host.packet(structuredClone(asked))) }
      if (!made!.digest) throw unclear('check instructions')
      return made!.digest
    }

    const answer = await recheckConfirmed(item, local, {
      desk: host.desk, exclusive: decide => host.exclusive(decide), decide: (...args) => host.decide(...args),
      head: () => host.head(), returned: id => host.returned(id),
      async agreement() {
        const now = await read()
        return same({ ...now, agreement: null }, { ...kept, agreement: null }) ? now!.agreement : undefined
      },
      // One reading supplies the page and the terms, so they cannot come from two moments.
      async queue() {
        look = because = undefined
        let shown: Published
        // `join` reads the desk before the page, so this keeps the page that it read.
        const approved = structuredClone(await host.approved()), { batch, off } = await join(approved, { desk: host.desk, published: async () => shown = await host.published() })
        look = { approved, page: shown!.page, off: off.get(number) }
        return batch.queue!
      },
      async task() { return task(look!) },
    })
    // Name the cause where the shared decision sees only one digest.
    return because && 'reason' in answer && ['the task changed', 'cannot read packetDigest'].includes(answer.reason) ? { ...answer, reason: because } : answer
  } catch { return hold('cannot read the evidence') }
}
