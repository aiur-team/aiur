import type { BuildBinding, BuildStamp, BuildView } from './build.ts'
import type { Ticket } from './build-board.ts'
import { labelled, node } from './build-dom.ts'

type Pin = { ticket: string, generation: string, run: string, attempt: string, through: number }
type Progress = { percent: number | null, observedMs: number | null, freshness: 'fresh' | 'stale' | 'unknown' }
type Evidence = {
  model?: string
  stamp: BuildStamp
  key: Pin
  expiresAtMs: number
  startedAtMs?: number
  source: {
    position: number
    coverage: 'complete' | 'partial' | 'unavailable'
    freshness: Progress['freshness']
    progress: Progress | null
    phase: 'running' | 'waiting' | null
    terminalRecorded?: boolean
    exit: number | null
  }
}

/**
 * Current ticket-to-attempt assignments and separately authorized Run Snapshots.
 * Bind each source to this mount. Cap the Build stamp to the earliest evidence expiry.
 * Pass terminalRecorded from the snapshot at this position. Older readings without it cannot show live work.
 * Optionally provide the authorized public model display name for this same attempt.
 * Keep provider data and journal text outside the DOM.
 */
export type RunReads = {
  pin(identity: Readonly<Ticket['identity']>): Pin | null
  read(key: Readonly<Pin>): Evidence | null
}

type Timing = {
  stamp: BuildStamp, ticket: string, generation: string, expiresAtMs: number,
  startedAtMs?: number, closedAtMs?: number, estimateMs?: number
  complexity?: number, points?: number, overridden?: boolean
}
/**
 * Values that the scheduling and estimate owners resolved for this ticket and plan. Kanban and Gantt can share one reader.
 * Complexity is 1 to 5. An override is already the estimate, and overridden only marks it. Leave unknown values out.
 */
export type TimingRead = (key: Readonly<Ticket['identity']>) => Timing | null

const count = (n: number) => Number.isSafeInteger(n) && n >= 0
const pinFields = ['ticket','generation','run','attempt','through'] as const

function copyBinding(value: BuildBinding): BuildBinding {
  const { actor, account, project, repository, instance, grantRevision, executor, epoch, grant } = value
  return { actor, account, project, repository, instance, grantRevision, executor, epoch, grant }
}

function copyStamp(value: BuildStamp): BuildStamp {
  const binding = copyBinding(value)
  const { generation, activityRevision, queueRevision, orderRevision, expiresAtMs } = value
  return { ...binding, generation, activityRevision, queueRevision, orderRevision, expiresAtMs }
}

function copyPin({ ticket, generation, run, attempt, through }: Pin): Pin {
  return { ticket, generation, run, attempt, through }
}

/** @internal Tie filtered tickets to the unfiltered board without changing the public stamp check. */
export const hasGeneration = Symbol('Build ticket generation')
type Gate = Pick<BuildView,'current' | 'accepts' | 'stamp' | 'signal'> & {
  [hasGeneration]?(id: string, generation: string): boolean
}

// Host callbacks may reuse a row. Keep the original key private and check the row again after each callback.
function currentIdentity(view: Gate, row: Ticket, expected?: Ticket['identity']) {
  try {
    if (view.signal.aborted) return
    const { repository, grant, kind, id, generation } = row.identity
    if (expected && (expected.id !== id || expected.generation !== generation ||
        expected.repository !== repository || expected.grant !== grant)) return
    if (kind === 'ticket' && id === row.id && repository === view.stamp.repository && grant === view.stamp.grant &&
        generation && view[hasGeneration]?.(id,generation) !== false && view.current()) {
      return expected ?? { repository, grant, kind, id, generation }
    }
  } catch { /* An unavailable identity leaves this ticket without reader details. */ }
}

type Held = { reader: RunReads, generation: string, evidence?: Evidence }
const samples = new WeakMap<AbortSignal, Map<string,Held>>()

// A paint can show the same authorized attempt in the menu and on a card.
function runSample(view: Gate, row: Ticket, runs?: RunReads) {
  if (!runs || row.sec !== 'now' || !view.current()) return
  const identity = currentIdentity(view,row)
  if (!identity) return
  const { signal } = view
  let byTicket = samples.get(signal)
  if (!byTicket) {
    byTicket = new Map()
    samples.set(signal,byTicket)
    signal.addEventListener('abort',()=>samples.delete(signal),{once:true})
  }
  const previous = byTicket.get(identity.id)
  if (previous?.reader === runs && previous.generation === identity.generation) return previous.evidence
  const evidence = readRun(view,row,runs,identity)
  if (!currentIdentity(view,row,identity)) return
  if (!previous) byTicket.set(identity.id,{reader:runs,generation:identity.generation,evidence})
  return evidence
}

/** @internal Model display names are separate from account and provider identifiers. */
export function agentTags(view: Gate, row: Ticket, runs?: RunReads) {
  const proof = runSample(view,row,runs)
  if (!proof) return {}
  const { model,source } = proof
  const Agent = row.paused ? 'Paused' : row.stalled ? 'Stalled' : source.phase === 'waiting' ? 'Waiting' : 'Running'
  const Model = typeof model === 'string' && model.length <= 100 && model.trim() === model && model.isWellFormed() && !/[\p{Cc}\p{Cf}]/u.test(model)
    ? model : undefined
  return { Agent, Model, phase: source.phase }
}

// A reader may reuse its objects for the next row. Keep only our own copy of the fields we check and show.
function detach({ model, stamp, key, expiresAtMs, startedAtMs, source }: Evidence): Evidence {
  const { position, coverage, freshness, progress, phase, terminalRecorded, exit } = source
  return { model, stamp: copyStamp(stamp), key: copyPin(key), expiresAtMs, startedAtMs, source: {
    position, coverage, freshness, phase, terminalRecorded, exit, progress: progress && {
      percent: progress.percent, observedMs: progress.observedMs, freshness: progress.freshness,
    },
  } }
}

function readRun(view: Gate, row: Ticket, runs: RunReads, identity: Ticket['identity']) {
  try {
    const assign = runs.pin
    if (!view.current() || !currentIdentity(view,row,identity)) return
    const pin = assign.call(runs,{ ...identity })
    const key = pin && copyPin(pin)
    if (!key || key.ticket !== identity.id || key.generation !== identity.generation ||
        !key.run.trim() || !key.attempt.trim() || !count(key.through) || !currentIdentity(view,row,identity)) return
    const read = runs.read
    if (!view.current() || !currentIdentity(view,row,identity)) return
    const sample = read.call(runs,{ ...key })
    const proof = sample && detach(sample)
    if (!proof || !view.accepts(proof.stamp) || !pinFields.every(k => key[k] === proof.key[k]) ||
        !count(proof.expiresAtMs) || proof.expiresAtMs < view.stamp.expiresAtMs) return
    const { source } = proof
    if (source.coverage !== 'complete' || source.freshness !== 'fresh' || source.position !== key.through ||
        source.terminalRecorded !== false || source.exit !== null ||
        (source.phase !== 'running' && source.phase !== 'waiting')) return
    return proof
  } catch { return }
}

/** @internal */
export function reading(view: BuildView, row: Ticket, runs?: RunReads) {
  try {
    const proof = runSample(view,row,runs)
    if (!proof) return
    const { source, startedAtMs } = proof, progress = source.progress
    if (!progress || progress.freshness !== 'fresh') return
    const { percent, observedMs } = progress
    if (percent === null || !Number.isSafeInteger(percent) || percent < 0 || percent > 100 ||
        observedMs === null || !count(observedMs) || observedMs > view.asOfMs) return
    const elapsed = startedAtMs !== undefined && count(startedAtMs) && startedAtMs <= observedMs
      ? view.asOfMs - startedAtMs : undefined
    return { percent, elapsed, observedMs }
  } catch { return }
}

/** @internal Null means no provider. A failed or refused answer is undefined.
 * Copy the values first, because a host can reuse its object and the access check runs host code. Pass the stamp itself: a copy loses inherited fields. */
export function timing(view: Gate, row: Ticket, reads: { times?: TimingRead }) {
  try {
    if (!view.current()) return
    const read = reads.times
    if (!read) return null
    if (!view.current()) return
    const identity = currentIdentity(view,row)
    if (!identity) return
    const value = read.call(reads,{ ...identity })
    if (!value) return
    const { stamp, ticket, generation, expiresAtMs, startedAtMs, closedAtMs, estimateMs, complexity, points, overridden } = value
    if (ticket !== identity.id || generation !== identity.generation ||
        !count(expiresAtMs) || expiresAtMs < view.stamp.expiresAtMs || !view.accepts(stamp) ||
        !currentIdentity(view,row,identity)) return
    const estimate = estimateMs !== undefined && count(estimateMs) && estimateMs > 0 ? estimateMs : undefined
    return { startedAtMs, closedAtMs, estimate, overridden:estimate !== undefined && overridden === true,
      complexity:complexity !== undefined && [1,2,3,4,5].includes(complexity) ? complexity : undefined,
      points:Number.isFinite(points) && points! >= 0 ? points : undefined }
  } catch { return }
}

/** @internal */
export function duration(ms: number) {
  const minutes = Math.floor(ms / 60000)
  if (!minutes) return Math.floor(ms / 1000) + 's'
  return minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
}

/** @internal */
export function meter(value: NonNullable<ReturnType<typeof reading>>) {
  const { percent, observedMs, elapsed } = value
  const label = percent + '%'
  const bar = labelled(node('span', 'bd-bar'), label + ' complete', 'progressbar')
  bar.setAttribute('aria-valuenow', String(percent))
  const fill = node('i')
  fill.style.width = label
  bar.append(fill)
  const progress = node('span', 'lr-pg')
  progress.style.setProperty('--ph',String(Math.round(42 + percent * 1.03)))
  progress.append(bar, node('b','',label))
  progress.title = 'Observed ' + new Date(observedMs).toLocaleString()
  if (elapsed !== undefined) progress.title += ' · ' + duration(elapsed) + ' since start'
  return progress
}

/** @internal */
export function day(end?: number) {
  return end === undefined ? '—' : new Date(end).toLocaleDateString(undefined,{ month: 'short', day: 'numeric' })
}
