import { type Assignment, type openDesk } from '../../work-claims/examples/desk.mts'
import { type Batch, type Job, planTeam } from './maintainers.mts'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/** One explicit contributor instruction. Obtain the text from the trusted lead, never from a PR. */
export type Brief = {
  original: number, followUp: number, base: string, role: 'code' | 'review'
  scope: string, stop: string, check: string, languages: string[], paths: string[], tools: string[]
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
export function instructions(input: Brief) {
  const cwd = resolve(import.meta.dirname, '../../..')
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

/** The trusted host owns live observations, installation, publication and independent verification. */
export type Host = {
  desk: Desk
  repoId: string
  now(): number
  /** Recheck ticket, holds, PR head, assigned worker, authorizations and funding. */
  current(job: Choice): boolean
  instructions?(input: Brief): string
  /** Use a managed writer or recover the verified existing PR. Return only after testing required tools. */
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

function live(host: Host, assignment: Assignment, current: () => boolean) {
  try {
    if (!current()) return false
    const row = host.desk.lookup(assignment.op)
    return row?.live === true && row.status === 'reserved' && row.assignment.digest === assignment.digest
  } catch { return false }
}

async function prepareOne(job: Choice, step: Step, host: Host, current: () => boolean) {
  const { op, expectedGeneration, ttlMs, branch } = step
  let phase = 'check assignment'
  try {
    if (!current()) return 'refresh snapshot'
    if (host.desk.lookup(op)) return 'recover existing operation'
    const review = job.operation === 'review'
    if (!review && !branch?.trim()) return 'missing branch'
    const input = brief(job, step)
    const text = (host.instructions ?? instructions)(structuredClone(input))
    const digest = packetDigest(text)
    if (!digest || !current()) return 'check instructions'

    phase = 'reconcile reservation'
    const assignment = host.desk.reserve({
      ...footprint(job), repoId: host.repoId, holder: job.worker, action: 'acquire',
      op, expectedGeneration, ttlMs, base: job.base, packetDigest: digest,
    })
    if (typeof assignment === 'string') return assignment
    const active = () => live(host, assignment, current)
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

/**
 * Prepare already authorized, active maintainers. Use one serialized lead per assignment operation.
 * A ready result is a handoff for the selected worker only. It does not prove delivery or launch.
 */
export async function prepareTeam(snapshot: Batch, catalog: Catalog, steps: ReadonlyMap<number, Step>, host: Host): Promise<Result> {
  const batch = structuredClone(snapshot)
  const plan = planTeam(batch, catalog, host.now())
  const result: Result = { ready: [], held: [...plan.held] }
  if (plan.problem) return { ...result, problem: plan.problem }
  const drafts = plan.choices.map(job => structuredClone(steps.get(job.number)))
  const outcomes = await Promise.all(plan.choices.map(async (job, i) => {
    const { number } = job
    const step = drafts[i]
    if (!step?.op || drafts.some((other, j) => j !== i && other?.op === step.op)) {
      return { number, reason: 'check operation' }
    }
    const option = batch.offers.find(row => row.optionId === job.worker && row.sampleId === job.sample)
    const current = () => {
      const time = host.now()
      return Number.isSafeInteger(time) && batch.observedMs <= time && time < batch.validUntilMs &&
        !!option && option.observedMs <= time && time < option.validUntilMs &&
        host.current(structuredClone(job)) === true
    }
    const outcome = await prepareOne(job, step, host, current)
    return typeof outcome === 'string' ? { number, op: step.op, reason: outcome } : { number, outcome, current }
  }))
  // Another checkout may have taken longer than the first writer's remaining lease.
  for (const row of outcomes) {
    if (row.reason !== undefined) result.held.push(row)
    else if (live(host, row.outcome.assignment, row.current)) result.ready.push(row.outcome)
    else result.held.push({ number: row.number, op: row.outcome.assignment.op, reason: 'recheck worker' })
  }
  return result
}
