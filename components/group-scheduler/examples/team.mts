import { type Assignment, type Task, type openDesk } from '../../work-claims/examples/desk.mts'
import { join as joinAnswers, type Continuation } from './continuation-join.mts'
import { type Basis, type Preflight, selectTeam } from './selection.mts'
import { type Batch, type Job, consume, fitStandalone, planTeam } from './maintainers.mts'
import { type QueuePage, readQueue } from './queue.mts'
import { isDeepStrictEqual as same } from 'node:util'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/** One explicit contributor instruction. Obtain the text from the trusted lead, never from a PR. */
export type Brief = {
  original: number | null, followUp: number, base: string, role: 'code' | 'review'
  scope: string, stop: string, check: string, languages: string[], paths: string[], tools: string[]
  standalone?: { source: string, needs: number[] }
}

/** Compare a complete CLI packet with its final digest, excluding the label and terminal line break. */
export function packetDigest(text: string) {
  if (!text || typeof text !== 'string' || Buffer.byteLength(text) > 32769) return
  const [body, line, ...extra] = text.split('\n\nPacket · sha256 ')
  if (!body || !line || extra.length) return
  const actual = createHash('sha256').update(body).digest('hex')
  if (line === actual || line === actual + '\n') return actual
}

/**
 * Run the same contributor route used by a peer, including role selection and model limits.
 * Run this module only from the trusted lead checkout. No worker checkout supplies code here.
 */
export function instructions(input: Brief, cwd = resolve(import.meta.dirname, '../../..')) {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-brief-'))
  const file = join(dir, 'assignment.json')
  try {
    writeFileSync(file, JSON.stringify(input), { mode: 0o600, flag: 'wx' })
    try {
      return execFileSync(process.execPath, ['docs/v1.mts', 'assign', file], {
        cwd, encoding: 'utf8', timeout: 60_000, maxBuffer: 32769, stdio: ['ignore', 'pipe', 'ignore'],
      })
    } finally { unlinkSync(file) }
  } finally { rmdirSync(dir) }
}

type Catalog = Parameters<typeof planTeam>[1]
type Choice = ReturnType<typeof planTeam>['choices'][number]
type Checkout = {
  base: string, path: string, branch: string, ready: boolean
  ownershipRef?: string, source?: 'native' | 'restored' | 'cold'
}
type Desk = ReturnType<typeof openDesk>
type Result = { problem?: string, ready: Ready[], held: { number: number, op?: string, reason: string }[] }
type Ready = { assignment: Assignment, text: string, input: Brief, checkout?: Checkout }

/** One approved follow-up. Retain op with this input before reserving, including after a lost reply. */
export type Step = Pick<Brief, 'scope' | 'stop' | 'check' | 'languages'> & {
  op: string, expectedGeneration: string, ttlMs: number, branch?: string
}

/** Use the desk clock throughout. Bound every callback by its deadline and reconcile uncertain effects. */
export type Host = {
  desk: Desk
  preflight?: Preflight
  repoId: string
  now(): number
  /**
   * Read the current Build Queue page and join every unreleased ticket claim from this desk. Called only inside exclusive.
   * One `desk.snapshot()` lists them all, also work that nobody announced and expired work. Leave out reviews, which name a PR.
   */
  queue(): Promise<QueuePage>
  /** Run one decision at a time under the lock that every user of this desk shares, also across processes. */
  exclusive<T>(decide: () => Promise<T>): Promise<T>
  /** Recheck ticket, holds, PR head, worker identity, permissions and funding. A newly reserved review stops a repair. */
  current(job: Choice): boolean
  /** The default is docs/v1.mts assign. Required for a ticket without an original. */
  instructions?(input: Brief): string
  /** Give each writer its own verified folder. Recover an existing PR at its head. Test the required tools. */
  workspace(job: Choice, claim: Assignment, branch: string): Promise<Checkout | undefined>
  /** Confirm the branch and any required issue link, or explicit local-only policy. */
  publish(job: Choice, checkout: Checkout, claim: Assignment, active: () => boolean): Promise<boolean>
  /** Confirm the current checkout, available tools and session delivery capability. Never start a turn. */
  verify(job: Choice, assignment: Assignment, input: Brief, checkout?: Checkout): Promise<boolean>
}

function brief(job: Choice, step: Step): Brief {
  const review = job.operation === 'review'
  const subject = job.pull ? ' PR #' + job.pull + ' at ' + job.head + '.' : ''
  return {
    original: job.original, followUp: job.number, base: job.base, role: review ? 'review' : 'code',
    paths: [...job.scopes], tools: review ? ['read'] : ['read', 'edit', 'test'],
    scope: step.scope + subject + (review ? '' : ' Branch ' + step.branch + '.'),
    languages: [...step.languages], stop: step.stop, check: step.check,
  }
}

function footprint(job: Job) {
  if (job.operation === 'review') return { workKey: 'review-' + job.pull, scopes: ['review-' + job.pull] }
  return { workKey: String(job.number), scopes: job.scopes }
}

function availability(job: Choice, batch: Batch, host: Host, approved = () => true) {
  const option = batch.offers.find(row => row.optionId === job.worker && row.sampleId === job.sample)
  const at = (time: number) => Number.isSafeInteger(time) && batch.observedMs <= time && time < batch.validUntilMs &&
    !!option && option.observedMs <= time && time < option.validUntilMs
  const current = () => at(host.now()) && host.current(structuredClone(job)) === true && approved() && at(host.now())
  return { at, current }
}

type Window = ReturnType<typeof availability>
/** Why the job is no longer the right one for this page, or nothing when it still is. */
type Recheck = (page: QueuePage) => string | undefined

/**
 * Make one claim decision under the lock that all users of the desk share. Every kind of worker uses it.
 * A replay of a confirmed request returns its original reservation, whatever the queue says by then.
 * Otherwise `recheck` repeats the selection on the current page. A reason from it reserves nothing and asks for a new plan.
 */
export function reserveSelected(task: Task, host: Pick<Host, 'desk' | 'queue' | 'exclusive'>, recheck: Recheck) {
  return host.exclusive(async () => {
    if (!host.desk.lookup(task.op)) {
      const reason = recheck(await host.queue())
      if (reason) return reason
    }
    return host.desk.reserve(task)
  })
}

function live(host: Host, assignment: Assignment, window: Window) {
  try {
    if (!window.current()) return false
    const row = host.desk.lookup(assignment.op)
    const now = host.now()
    return window.at(now) && now < assignment.expiresAtMs && row?.live === true &&
      row.status === 'reserved' && row.assignment.digest === assignment.digest
  } catch { return false }
}

async function prepareOne(job: Choice, step: Step, host: Host, window: Window, recheck: Recheck,
  { standalone }: { standalone?: { source: string, root?: string } } = {}) {
  const { current } = window
  const { op, expectedGeneration, ttlMs, branch } = step
  let phase = 'check assignment'
  try {
    if (!current()) return 'refresh snapshot'
    if (host.desk.lookup(op)) return 'recover existing operation'
    const review = job.operation === 'review'
    if (!review && !branch?.trim()) return 'missing branch'
    // docs/v1.mts writes packets for an original only. Without one the lead supplies the text. Never guess an original.
    if (job.original === null && !host.instructions) return 'supply instructions'
    const input = brief(job, step)
    if (standalone) input.standalone = { source: standalone.source, needs: [...job.needs] }
    const text = standalone ? instructions(input, standalone.root) : (host.instructions ?? instructions)(structuredClone(input))
    const digest = packetDigest(text)
    if (!digest || !current()) return 'check instructions'

    phase = 'refresh queue'
    const assignment = await reserveSelected({
      ...footprint(job), repoId: host.repoId, holder: job.worker, action: 'acquire',
      op, expectedGeneration, ttlMs, base: job.base, packetDigest: digest,
    }, host, page => {
      const reason = recheck(page) ?? (current() ? undefined : 'refresh snapshot')
      if (!reason) phase = 'reconcile reservation'
      return reason
    })
    if (typeof assignment === 'string') return assignment
    const active = () => live(host, assignment, window)
    let checkout: Checkout | undefined
    if (!review) {
      phase = 'reconcile workspace'
      if (!active()) return phase
      checkout = await host.workspace(structuredClone(job), structuredClone(assignment), branch!)
      if (!checkout || checkout.ready !== true || checkout.base !== (job.head ?? job.base) ||
          checkout.branch !== branch || !checkout.path?.trim() || !active()) return phase
      checkout = structuredClone(checkout)
      phase = 'reconcile publication'
      if (job.operation === 'code' &&
          await host.publish(structuredClone(job), structuredClone(checkout), structuredClone(assignment), active) !== true) return phase
    }
    phase = 'recheck worker'
    if (!active() || await host.verify(structuredClone(job), structuredClone(assignment),
      structuredClone(input), structuredClone(checkout)) !== true || !active()) return phase
    return { assignment, text, input, ...(checkout && { checkout }) }
  } catch {
    // Do not discard reservations after a lost reply. Recovery starts with lookup(op).
    return phase
  }
}

type Landings = 'unrelated' | 'none' | 'elsewhere'
/** What the lead saved with one prepared operation when its worker confirmed it. It counts for this operation and generation only. */
export type Agreement = {
  op: string, generation: string
  queue: Pick<QueuePage, 'queue' | 'project'>
  procedure: readonly string[], command?: string
  /**
   * Whether this worker agreed to go on after an unrelated landing. Leave it out if that is missing, withdrawn or unclear.
   * `elsewhere`: the worker keeps its agreement private, and its own answer has to show it.
   */
  landings?: Landings
}

/** The project's side of the facts that `continueWork` asks for. */
type Facts = { tip?: string, page?: QueuePage, packetDigest?: string, landings?: Landings, returned?: boolean, local: 'elsewhere' }

/** Read everything anew on each call. An error is a missing fact, so the worker waits. */
export type ConfirmedHost = Pick<Host, 'desk' | 'queue' | 'exclusive'> & {
  /**
   * Always `continueWork` from continuation.mts. The host passes it in, because that decision uses CI's own files. An import here
   * would make them an input of everybody who works on a file that uses this one, and hold that work after each landing.
   */
  decide(op: string, confirmed: Omit<Agreement, 'op' | 'generation' | 'landings'> & { assignment: Assignment, checkout: string },
    desk: Pick<Desk, 'lookup'>, observe: () => Promise<Facts>): Promise<Continuation>
  agreement(op: string): Promise<Agreement | undefined>
  /** The newest V1 commit. The current directory is the root of a trusted clone that contains it and the first base. */
  head(): Promise<string>
  /** The digest of this packet, made again with its first base from the task as it is approved and published now. */
  task(item: Ready): Promise<string>
  /** Whether the worker already said that it returns the work, also if the desk has not recorded it. */
  returned(op: string): Promise<boolean>
}

/**
 * Ask at a command boundary whether a worker with a confirmed assignment may go on after V1 moved. The shared decision
 * answers for the project and again on the worker's machine for its checkout. Here both answers are joined.
 * If V1 changed something that the work only imports, the project still allows it and the worker's own answer ends it.
 * Nothing is reserved, renewed or released. No answer changes the way
 * to return the work: the desk accepts a return until the claim expires, and after that only a reconciliation.
 * Both looks at the facts belong to one lock of the desk, so it is also held while Git and CI's graph are read: about a second after
 * a landing, and 3 to 4 seconds the first time in a process.
 * @param item - The ready item that this worker confirmed, unchanged.
 * @param local - The worker's own answer, with the path of the checkout that it is about.
 * @returns Only `continue` lets the work go on, and only until V1 moves again. A review stays on its PR head, so it always gets `hold` here.
 */
export async function recheckConfirmed(item: Ready, local: { checkout: string, answer: Continuation } | undefined, host: ConfirmedHost): Promise<Continuation> {
  const { assignment, text, checkout } = item, { op, generation } = assignment
  const hold = (reason: string): Continuation => ({ op, decision: 'hold', reason })
  if (item.input.role === 'review' || !checkout) return hold('a review stays on its pull request')
  const agreement = async () => {
    const saved = structuredClone(await host.agreement(op))
    return saved?.op === op && saved.generation === generation ? saved : undefined
  }
  const known = <T,>(read: () => Promise<T>) => read().catch(() => undefined)
  try {
    return await host.exclusive(async () => {
      if (packetDigest(text) !== assignment.packetDigest || !same(host.desk.lookup(op)?.assignment, assignment)) return hold('not the confirmed assignment')
      const saved = await agreement()
      if (!saved) return hold('no agreement for this operation')
      const { queue, procedure, command } = saved
      let tip: string | undefined
      const project = await host.decide(op, { assignment, queue, procedure, command, checkout: checkout.path }, { lookup: id => host.desk.lookup(id) }, async () => ({
        tip: tip = await known(() => host.head()), page: await known(() => host.queue()), packetDigest: await known(() => host.task(item)),
        // Any change of the agreement counts, because the question was asked with the saved one.
        landings: same(await known(agreement), saved) ? saved.landings : undefined, returned: await known(() => host.returned(op)), local: 'elsewhere',
      }))
      if (project.op === op && project.decision === 'hold' && !project.tip) return project
      // This cannot prove a decision right. It only ties the answer to this operation and to the commit that was really read last.
      if (!tip || project.tip !== tip) return hold('the decision is not about the newest V1 commit')
      // An answer about another folder is none, whatever it says.
      return joinAnswers(op, project.tip, project, local?.checkout === checkout.path ? local.answer : undefined)
    })
  } catch { return hold('cannot read the evidence') }
}

/** A trusted lead reads this exact mandate independently of the ticket or candidate packet. */
export type StandaloneHost = Host & {
  instructions?: never
  preflight?: never
  /** Optional clean lead checkout. Never take this directory from a ticket, PR or delivery. */
  trustedRoot?: string
  approval(op: string): { repoId: string, base: string, source: string, job: Job, step: Step } | undefined
}

/**
 * Prepare one previously authorized maintainer follow-up outside automatic selection.
 * The trusted CLI validates the registered source. A lost reply retains the original operation.
 */
export async function prepareStandalone(snapshot: Batch, draft: Step, source: string, host: StandaloneHost): Promise<Result> {
  const { batch, step } = structuredClone({ batch: snapshot, step: draft })
  const selected = fitStandalone(batch, host.now())
  const hold = (reason: string) => ({
    ready: [], held: Array.isArray(batch?.jobs) ? batch.jobs.filter(job => job?.number)
      .map(({ number }) => ({ number, op: step?.op, reason })) : [],
  })
  if (typeof selected === 'string') return hold(selected)
  if (!source || !step?.op || host.instructions !== undefined || host.preflight !== undefined ||
    !same(step.languages, ['typescript']) || !step.branch?.startsWith('aiur/' + selected.number + '-') ||
    !/^aiur\/[1-9]\d*-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(step.branch)) return hold('check follow-up')
  const mandate = { repoId: host.repoId, base: batch.revision, source, job: batch.jobs[0], step }
  const window = availability(selected, batch, host, () => same(host.approval(step.op), mandate))
  const item = await prepareOne(selected, step, host, window, page => {
    const queue = readQueue(page, batch.revision)
    if (!queue) return 'refresh queue'
    // A queued ticket keeps its place. A separate mandate cannot move it forward.
    return queue.position(selected.number) ? 'select from the queue' : queue.busy(selected.number, selected.scopes, selected.operation)
  }, { standalone: { source, root: host.trustedRoot } })
  if (typeof item === 'string') return hold(item)
  return { ready: [item], held: [] }
}

/**
 * Prepare already authorized, active workers from the current Build Queue. Each reservation repeats the selection first.
 * `refresh queue` means that another job now comes first for this worker. Plan again without asking anyone.
 * Use one serialized lead per assignment operation.
 * A ready result is a handoff for the selected worker only. It does not prove delivery or launch.
 */
export async function prepareTeam(snapshot: Batch, catalog: Catalog, steps: ReadonlyMap<number, Step>, host: Host): Promise<Result> {
  const batch = structuredClone(snapshot), drafts = structuredClone(new Map(steps))
  // Count every role before a decline can remove the other holder of an ambiguous key.
  const counts = new Map<string, number>()
  for (const step of drafts.values()) if (step?.op) counts.set(step.op, (counts.get(step.op) ?? 0) + 1)
  const plan: ReturnType<typeof selectTeam> = host.preflight ? selectTeam(batch, catalog, host.now.bind(host), host.preflight, number => {
    const op = drafts.get(number)?.op
    if (!op || counts.get(op) !== 1) return 'check operation'
    if (host.desk.lookup(op)) return 'recover existing operation'
  }) : planTeam(batch, catalog, host.now())
  const basis: Basis = plan.basis ?? { batch }
  const result: Result = { ready: [], held: [...plan.held] }
  if (plan.problem) return { ...result, problem: plan.problem }
  const known = (number: number) => { const op = drafts.get(number)?.op; return !!op && !!host.desk.lookup(op) }
  // The batch can already include an operation that the desk had before this pass. Such a job keeps its turn in the plan.
  const earlier = new Set(plan.choices.map(row => row.number).filter(number => { try { return known(number) } catch { return } }))
  const outcomes = await Promise.all(plan.choices.map(async job => {
    const { number } = job
    const step = drafts.get(number)
    if (!step?.op || counts.get(step.op) !== 1) {
      return { number, reason: 'check operation' }
    }
    const window = availability(job, batch, host)
    const outcome = await prepareOne(job, step, host, window, page => {
      // First check every real claim, also those of this pass. A changed page can pair this job with one of them.
      if (readQueue(page, job.base)?.stops(number, job.scopes, job.operation)) return 'refresh queue'
      // Then select again for the rest. What this pass has reserved stays, also after a lost reply. The batch is older than
      // these reservations, so each one takes its worker, shared limits and place from it exactly once.
      const made = plan.choices.filter(row => !earlier.has(row.number) && known(row.number))
      const done = (row: Job) => made.some(({ number, pull }) => number === row.number || pull !== undefined && pull === row.pull)
      const { batch: start, pending } = basis
      const fresh = planTeam({ ...start, queue: page,
        newWork: start.newWork - made.filter(({ operation }) => operation === 'code').length,
        offers: made.reduce((offers, { worker }) => consume(offers, worker), start.offers),
        // Without a job the ticket would look forgotten and stop later new work.
        jobs: start.jobs.map(row => done(row) ? { ...row, workers: [] } : row) }, catalog, host.now(), pending)
      if (fresh.problem) return fresh.problem
      if (!fresh.choices.some(choice => choice.number === number && choice.worker === job.worker)) return 'refresh queue'
    })
    return typeof outcome === 'string' ? { number, op: step.op, reason: outcome } : { number, outcome, window }
  }))
  const checked = outcomes.map(row => row.reason === undefined && live(host, row.outcome.assignment, row.window))
  // After every external read, use a single cutoff. A slow sibling can exhaust a faster worker's lease.
  const cutoff = host.now()
  for (const [i, row] of outcomes.entries()) {
    if (row.reason !== undefined) result.held.push(row)
    else if (checked[i] && row.window.at(cutoff) && cutoff < row.outcome.assignment.expiresAtMs) result.ready.push(row.outcome)
    else result.held.push({ number: row.number, op: row.outcome.assignment.op, reason: 'recheck worker' })
  }
  return result
}
