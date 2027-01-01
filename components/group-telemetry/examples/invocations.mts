import { randomUUID } from 'node:crypto'
import { observe, type Store } from '../src/observe.ts'

const modes = ['live', 'replay', 'fixture'] as const
const paths = ['cli', 'library', 'skill', 'native', 'api'] as const
const triggers = ['agent', 'human', 'system', 'listener', 'retry'] as const
const results = ['returned', 'passed', 'held', 'failed'] as const
type Trigger = typeof triggers[number]
type Result = typeof results[number]
type Note = 'manual' | 'skipped'
type Header = { key: string, trigger: Trigger, via: typeof paths[number] }
type Event = Omit<Header, 'via'> & {
  via: Header['via'] | null, outcome: Result | Note | 'running', seq: number, atMs: number
}

/** A run and attempt keep their producer's identity. The optional Analytics binding is independent. */
export type Context = {
  project: string, run: string, attempt: string, mode: typeof modes[number]
  ticket?: string, target?: string
}
/** A local, private export. Replaying a mirror must preserve the original epoch and sequence. */
export type Batch = { context: Context, epoch: string, events: Event[], started: number, lost: boolean }
/** Check the current grant for this exact attempt and any associated measurement scope. */
export type Permit = (context: Readonly<Context>) => boolean
/** Public fields of one observed operation. Durations are absent for manual steps and pending calls. */
export type Step = Omit<Event, 'seq'> & { elapsedMs: number | null }

const time = (n: number) => Number.isSafeInteger(n) && n >= 0
/** Only static component and operation labels belong in a report. */
export const validOperation = (name: string) => typeof name === 'string' && /^[a-z][a-z0-9-]{0,47}\.[a-z][A-Za-z0-9]{0,62}$/.test(name)
function allowed(context: Context, permits: Permit) {
  try {
    const { project, run, attempt, ticket, target } = context
    const identity = ticket === undefined && target === undefined ? [project, run, attempt] : [project, run, attempt, ticket, target]
    return modes.includes(context.mode) && identity
      .every(v => typeof v === 'string' && !!v.trim()) && permits({ ...context }) === true
  } catch { return false }
}

function valid(row: Event) {
  if (!row || !time(row.atMs) || row.atMs > 8_640_000_000_000_000 || !validOperation(row.key) || !triggers.includes(row.trigger)) return false
  if (row.outcome === 'manual' || row.outcome === 'skipped') return row.via === null
  return row.via !== null && paths.includes(row.via) && (row.outcome === 'running' || results.includes(row.outcome))
}

/**
 * Wrap the call at the operation boundary. Supply static owner.operation keys, never user input.
 * The wrapper forwards the result or rejection unchanged. A diagnostics failure loses evidence only.
 */
export function recordOperations(scope: Context, permits: Permit, now = Date.now) {
  const context = Object.freeze({ ...scope })
  const batch: Batch = { context, epoch: randomUUID(), events: [], started: 0, lost: false }
  function save(header: Omit<Event, 'seq' | 'atMs'>, seq: number) {
    try {
      if (!allowed(context, permits)) return batch.lost = true
      const { key, via, trigger, outcome } = header
      const event = { seq, key, via, trigger, outcome, atMs: now() }
      if (valid(event)) batch.events.push(event)
      else batch.lost = true
    } catch { batch.lost = true }
  }
  return {
    async call<T>(header: Header, work: () => T | Promise<T>, classify?: (result: T) => Result): Promise<T> {
      const seq = ++batch.started
      const { key, trigger, via } = header
      save({ key, trigger, via, outcome: 'running' }, seq)
      let outcome: Result = 'failed'
      try {
        const value = await work()
        outcome = 'returned'
        if (classify) {
          try {
            const judged = classify(value)
            if (results.includes(judged)) outcome = judged
            else batch.lost = true
          } catch { batch.lost = true }
        }
        return value
      } finally {
        save({ key, trigger, via, outcome }, seq)
      }
    },
    note(key: string, outcome: Note, trigger: Trigger) {
      save({ key, via: null, trigger, outcome }, ++batch.started)
    },
    snapshot: () => allowed(context, permits) ? structuredClone(batch) : undefined,
  }
}

function same(left: Context, right: Context) {
  return left?.project === right.project && left.run === right.run &&
    left.attempt === right.attempt &&
    left.mode === right.mode && left.ticket === right.ticket && left.target === right.target
}

function project(start: Event, end?: Event): Step | undefined {
  const { key, trigger, via, atMs, outcome } = start
  if (!end) return { key, trigger, via, atMs, outcome, elapsedMs: null }
  if (outcome !== 'running' || key !== end.key || trigger !== end.trigger || via !== end.via || end.atMs < atMs)
    return
  return { key, trigger, via, atMs, outcome: end.outcome, elapsedMs: end.atMs - atMs }
}

type Recorded = { epoch: string, seq: number }
type Row = { at: Recorded, start?: Event, end?: Event }
/** Compare the recorder first. Calling two recorders equal would let the arrival order decide again. */
function recordedOrder(a: Recorded, b: Recorded) {
  if (a.epoch === b.epoch) return a.seq - b.seq
  return a.epoch < b.epoch ? -1 : 1
}

/**
 * Reduce private snapshots from a trusted host into a redacted timeline.
 * A start and result describe one invocation, including when snapshots arrive in reverse.
 * Steps are in time order. At equal times one recorder's steps keep their sequence. The order
 * between two recorders is then only stable and says nothing about which came first.
 */
export function replay(context: Context, batches: readonly Batch[], permits: Permit) {
  if (!allowed(context, permits) || !Array.isArray(batches) || batches.some(b => !same(b?.context, context))) return
  const store: Store = new Map()
  const rows = new Map<string, Row>()
  const invalid = new Set<string>()
  const counts = new Map<string, number>()
  let incomplete = batches.length === 0
  for (const { epoch, events, started, lost } of batches) {
    if (typeof epoch !== 'string' || !epoch.trim() || !time(started) || !Array.isArray(events)) { incomplete = true; continue }
    counts.set(epoch, Math.max(counts.get(epoch) ?? 0, started))
    incomplete ||= lost !== false
    for (const event of events) {
      const seq = event?.seq
      if (!time(seq) || !seq || seq > started) { incomplete = true; continue }
      const id = JSON.stringify([epoch, seq])
      if (!valid(event)) { invalid.add(id); continue }
      const { key, trigger, via, outcome, atMs } = event
      const revision = outcome === 'running' || via === null ? 0 : 1
      const row: Row = rows.get(id) ?? { at: { epoch, seq } }
      // Collect first so a terminal snapshot can arrive before its separate start record.
      const side = revision ? 'end' : 'start'
      const data = { seq, key, trigger, via, outcome, atMs }
      const recorded = observe({
        scope: context, source: 'operation', epoch, seq: 2 * seq + revision, revision: 0,
        occurredMs: atMs, kind: 'invocation', bytes: Buffer.from(JSON.stringify(data)), dataRef: id,
      }, store)
      if (recorded === 'inserted') { row[side] = data; rows.set(id, row) }
      else if (recorded !== 'duplicate') invalid.add(id)
    }
  }
  const steps: { at: Recorded, step: Step }[] = []
  for (const [id, { at, start, end }] of rows) {
    const step = start && !invalid.has(id) ? project(start, end) : undefined
    if (step) steps.push({ at, step })
    if (!step || step.outcome === 'running') incomplete = true
  }
  const expected = Array.from(counts.values()).reduce((n, count) => n + count, 0)
  incomplete ||= invalid.size > 0 || expected !== steps.length
  if (!allowed(context, permits)) return
  steps.sort((a, b) => a.step.atMs - b.step.atMs || recordedOrder(a.at, b.at))
  return { mode: context.mode, steps: steps.map(({ step }) => step), incomplete }
}
