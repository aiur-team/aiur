import type { Observation } from '../../group-telemetry/src/observe.ts'

type Scope = Observation['scope']
/** A saved event with a shared journal position and a sequence local to its producer. */
export type RunEvent = {
  scope: Scope, source: string, epoch: string, seq: number, revision: number, position: number
  occurredMs: number | null
  // 'start' and 'resume' mean running. Other kinds leave the phase alone.
  kind: string
  reason?: string // for 'wait'
  percent?: number | null, step?: string // for 'progress'
}
/** Read one run attempt through a fixed journal position with a stated freshness limit. */
export type Request = Scope & {
  through: number, asOfMs: number, maxAgeMs: number, events: readonly RunEvent[]
  // The source said it sent nothing after `throughSeq` for this attempt.
  ends?: readonly { scope: Scope, position: number, source: string, epoch: string, throughSeq: number }[]
  terminal: { scope: Scope, position: number, exit: number | null } | null
}
type Freshness = 'fresh' | 'stale' | 'unknown'
/**
 * Run state and evidence gaps at the requested position. The last phase and progress remain historical
 * when terminalRecorded is true, even without an exit code. Exit alone cannot establish verification.
 */
export type Snapshot = {
  position: number, phase: 'running' | 'waiting' | null, waitReasons: string[]
  progress: { percent: number | null, step: string, source: string, observedMs: number | null, ageMs: number | null, freshness: Freshness } | null
  // True when this source has an end through this position, even without an exit code.
  // False means no such record was supplied. It cannot prove the worker is still active.
  // An exit code never says that the output was checked. #9181 owns that.
  terminalRecorded: boolean, exit: number | null, verified: null
  coverage: 'complete' | 'partial' | 'unavailable', freshness: Freshness, ageMs: number | null, reasons: string[]
}

const counter = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const moves = (event: RunEvent) => ['start', 'wait', 'resume'].includes(event.kind)

/** Reconstruct the visible run state from saved events and reject a mismatched scope or journal position. */
export function snapshot(request: Request): Snapshot | 'wrong-scope' | 'bad-position' {
  const { project, run, attempt, through, asOfMs, maxAgeMs, terminal, ends = [] } = request
  const mine = (scope: Scope) => scope.project === project && scope.run === run && scope.attempt === attempt
  if (![project, run, attempt].every(text) || (terminal && !mine(terminal.scope))) return 'wrong-scope'
  if (![through, ...request.events.map(event => event.position), ...ends.map(end => end.position), terminal?.position ?? 0]
    .every(counter)) return 'bad-position'
  if (!Number.isSafeInteger(asOfMs) || !counter(maxAgeMs)) throw new TypeError('invalid clock')

  // Take the saved prefix first. A later correction cannot change it.
  const reasons: string[] = [], streams = new Map<string, Map<number, RunEvent>>()
  const label = (source: string, epoch: string) => JSON.stringify([source, epoch])
  for (const event of request.events) {
    if (event.position > through || !mine(event.scope)) continue
    const { source, epoch, seq, revision, occurredMs } = event
    if (!text(source) || !text(epoch) || !counter(seq) || !counter(revision) ||
      (occurredMs !== null && !Number.isSafeInteger(occurredMs))) throw new TypeError('invalid event')
    const key = label(source, epoch), stream = streams.get(key) ?? new Map<number, RunEvent>(), prior = stream.get(seq)
    if (!prior || revision > prior.revision) stream.set(seq, event)
    streams.set(key, stream)
  }

  const aged = (at: number | null) => {
    const ageMs = at === null || at > asOfMs ? null : asOfMs - at
    return { ageMs, freshness: ageMs === null ? 'unknown' : ageMs <= maxAgeMs ? 'fresh' : 'stale' } as const
  }
  // Each stream in its own order. Commit order says only when it was saved.
  const ordered = [...streams.values()].map(stream => [...stream.values()].sort((a, b) => a.seq - b.seq))
  // Two streams share no sequence, so only their event times can rank them.
  const newest = (name: string, wanted: (event: RunEvent) => boolean) => {
    const last = ordered.flatMap(events => events.findLast(wanted) ?? [])
    if (last.length < 2) return last[0] ?? null
    const times = last.map(event => event.occurredMs ?? NaN), top = Math.max(...times)
    if (!Number.isNaN(top) && times.filter(time => time === top).length === 1) return last[times.indexOf(top)]
    reasons.push('unknown order of ' + name + ' from several sources')
    return null
  }

  const step = newest('phase', moves), waitReasons = new Set<string>()
  if (step?.kind === 'wait') {
    const events = [...streams.get(label(step.source, step.epoch))!.values()].filter(event => moves(event)).sort((a, b) => a.seq - b.seq)
    // Every wait since the attempt last ran still counts.
    for (const { reason } of events.slice(events.findLastIndex(event => event.kind !== 'wait') + 1)) {
      if (text(reason)) waitReasons.add(reason)
      else reasons.push('a wait has no reason')
    }
  }
  const usable = ({ kind, percent, step }: RunEvent) => kind === 'progress' && text(step) &&
    (percent === null || (counter(percent) && percent! <= 100))
  if (ordered.flat().some(event => event.kind === 'progress' && !usable(event))) reasons.push('unusable progress ignored')
  const report = newest('progress', usable)

  let whole = true
  const missing = (key: string, from: number, to: number) => {
    whole = false
    const [source, epoch] = JSON.parse(key)
    reasons.push(`missing ${from === to ? from : from + '-' + to} from ${source} ${epoch}`)
  }
  const finished = new Map<string, number>()
  for (const { scope, position, source, epoch, throughSeq } of [...ends].sort((a, b) => a.position - b.position)) {
    if (!mine(scope)) continue
    if (!counter(throughSeq)) throw new TypeError('invalid end')
    if (position <= through) finished.set(label(source, epoch), throughSeq)
  }
  for (const key of new Set([...streams.keys(), ...finished.keys()])) {
    const known = [...streams.get(key)?.keys() ?? []].sort((a, b) => a - b), end = finished.get(key)
    // Sequence 0 is used by some sources, so it is accepted but never demanded.
    let next = 1
    for (const seq of known) {
      if (seq > next) missing(key, next, seq - 1)
      next = seq + 1
    }
    if (end === undefined) { whole = false; reasons.push('no end from ' + JSON.parse(key).join(' ')) }
    else if (end >= next) missing(key, next, end)
    else if (end < next - 1) { whole = false; reasons.push('events after the end of ' + JSON.parse(key).join(' ')) }
  }

  // The age of the evidence is unknown while any stream's last event has no time.
  const times = ordered.map(events => events.at(-1)!.occurredMs)
  const latest = !times.length || times.includes(null) ? null : Math.max(...times as number[])
  if (times.includes(null)) reasons.push('the last event has no time')
  if (latest !== null && latest > asOfMs) reasons.push('the last event is later than the clock')
  const recorded = terminal && terminal.position <= through ? terminal : null
  return {
    position: through, phase: step ? step.kind === 'wait' ? 'waiting' : 'running' : null, waitReasons: [...waitReasons],
    progress: report && { percent: report.percent!, step: report.step!, source: report.source, observedMs: report.occurredMs, ...aged(report.occurredMs) },
    terminalRecorded: recorded !== null, exit: recorded?.exit ?? null, verified: null,
    coverage: !ordered.length ? 'unavailable' : whole ? 'complete' : 'partial', ...aged(latest), reasons,
  }
}
