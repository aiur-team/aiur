import type { DatabaseSync } from 'node:sqlite'
import type { ProgressEvent as Event } from './progress.ts'
import type { Binding, Store } from './session.ts'
import { bindingFields, encodeAdmission, sameBinding } from './identity.ts'

/** Evidence from the original worker owner for one attempt, turn and retained event window. */
export type Receipt = {
  binding: Binding, generation?: string, session?: string, turn: number
  inputHash: string, revision: string, deadlineMs: number, limitRef: string
  disposition: 'Queued' | 'Started' | 'Terminal' | 'ProvenNonStart'
  // Non-start and stop both require positive evidence from the original owner.
  nonStart?: 'denied' | 'retryable', requestRef?: string, stopped?: true
  exit?: number, answerRef?: string, outputDigest?: string
  outcome?: 'tool-limit' | 'turn-exception' | 'answer'
  // Monotone within a reply. The same ID at the same cursor may repeat.
  events: readonly Event[]
  // Earliest resumable cursor and latest watermark. Without this, retention is unknown.
  window?: { from: number, through: number }
}

// A local owner supplies the worker disposition only. Runner reads the matching session journal.
type LocalReceipt = Omit<Receipt, 'events' | 'window'> & { events: 'session' }

type Access = 'status' | 'result'
type Recovered = { attempt: string, gap?: 'expired' | 'ahead', unconfirmedTurn?: number } & Pick<Receipt,
  'disposition' | 'events' | 'requestRef' | 'nonStart' | 'exit' | 'answerRef' | 'outputDigest' | 'outcome'>

/** Look up receipts by attempt. Cancellation survives caller loss and must never run during a read. */
export type Recovery = {
  reservations: DatabaseSync, sessions: Store
  access(attempt: string, generation?: string): Access | undefined
  // For status, send events: [] plus binding and disposition evidence (including exit or stop).
  // Omit private fields, including outcome if the answer is withheld.
  // For local result reads, events: 'session' selects Runner's saved progress journal.
  lookup(binding: Binding, after: number, access: Access): Promise<Receipt | LocalReceipt | undefined>
  cancel(attempt: string): Promise<void>
}

const count = (n: number) => Number.isSafeInteger(n) && n >= 0

const text = (s: string) => typeof s === 'string' && s.trim().length > 0

function replay(events: readonly Event[], attempt: string, after: number) {
  const seen = new Map<string, Event>()
  let last = -1
  for (const { cursor, eventId, attempt: id, requestId, percent, step, observedMs } of events) {
    if (id !== attempt || !count(cursor) || cursor < last || !text(eventId) || !text(step) ||
        !count(observedMs) || (requestId !== undefined && !text(requestId)) ||
        (percent !== null && (!count(percent) || percent > 100))) return
    const event = { cursor, eventId, attempt, ...(requestId && { requestId }), percent, step, observedMs }
    const prior = seen.get(eventId)
    if (prior) {
      if (prior.cursor !== cursor || prior.step !== step || prior.percent !== percent ||
          prior.observedMs !== observedMs || prior.requestId !== requestId) return
    } else if (cursor === last) return
    seen.set(eventId, event)
    last = cursor
  }
  return [...seen.values()].filter(e => e.cursor > after)
}

// A session ID or a request to cancel does not prove the worker's fate.
function consistent(record: Receipt) {
  const { disposition, session, requestRef, nonStart, exit, stopped, answerRef, outputDigest, outcome } = record
  if (!Array.isArray(record.events) || !count(record.turn) ||
      (requestRef !== undefined && !text(requestRef))) return false
  if (disposition === 'Queued' || disposition === 'ProvenNonStart') {
    if (session !== undefined || record.turn || record.events.length || exit !== undefined ||
        stopped !== undefined || answerRef !== undefined || outputDigest !== undefined || outcome !== undefined) return false
    return disposition === 'Queued' ? !!requestRef && nonStart === undefined
      : nonStart === 'denied' || nonStart === 'retryable'
  }
  if (!session || !text(session) || nonStart !== undefined ||
      (answerRef !== undefined && !text(answerRef)) || (outputDigest !== undefined && !text(outputDigest)) ||
      (outcome !== undefined && outcome !== 'turn-exception' && outcome !== 'tool-limit' && outcome !== 'answer') ||
      (outcome === 'answer' && !answerRef)) return false
  if (disposition === 'Started') return exit === undefined && stopped === undefined
  return disposition === 'Terminal' && (exit === undefined || Number.isSafeInteger(exit)) &&
    (exit !== undefined || stopped === true)
}

/**
 * Read the original attempt without launching or cancelling a worker.
 * @param after - Last consumed event cursor. Status-only readers receive no events.
 * @returns A matching receipt, including any replay gap, or uncertain if the evidence cannot be verified.
 */
export async function recoverAttempt(key: string, after: number, source: Recovery): Promise<Recovered | 'uncertain'> {
  if (!text(key) || !count(after) || typeof source?.cancel !== 'function') return 'uncertain'
  try {
    // Read the original admission without reserving a missing key or refreshing a grant.
    const lookup = source.reservations.prepare('SELECT attempt, scope, binding FROM attempts WHERE key=?')
    lookup.setReturnArrays(false)
    const row = lookup.get(key)
    if (!row || typeof row.attempt !== 'string' || !row.binding) return 'uncertain'
    const { attempt } = row
    const scope: unknown = row.scope === null ? null : JSON.parse(String(row.scope))
    if (scope !== null && (!Array.isArray(scope) || scope.length !== 3 || !scope.every(text))) return 'uncertain'
    const generation: string | undefined = scope?.[1]
    const read = () => source.sessions.transact(attempt, saved => ({ result: structuredClone(saved) }))
    const access = source.access(attempt, generation)
    if (access !== 'result' && access !== 'status') return 'uncertain'
    const original = read()
    if (original?.binding.attempt !== attempt) return 'uncertain'
    const owner = await source.lookup({ ...original.binding }, after, access)
    const current = read()
    const now = source.access(attempt, generation)
    if (!owner || (now !== 'result' && now !== 'status') || !current || owner.generation !== generation) return 'uncertain'
    if ((owner.events === 'session' || current.binding.generation !== undefined) &&
        current.binding.generation !== generation) return 'uncertain'
    const journal = current.progress ?? []
    const record: Receipt = owner.events === 'session'
      ? { ...owner, events: journal, window: { from: 0, through: journal.length } }
      : owner
    if (current.handle !== original.handle || current.session !== original.session ||
        current.turns !== original.turns || current.retired !== original.retired) return 'uncertain'
    if (!bindingFields.every(field => text(record.binding[field])) ||
        !sameBinding(record.binding, original.binding) || !sameBinding(record.binding, current.binding)) return 'uncertain'
    if (encodeAdmission(record) !== row.binding ||
        (current.session !== undefined && current.session !== record.session) || !consistent(record)) return 'uncertain'

    // A worker can die before receiving the last send. Only an authoritative stop
    // for that exact session outlives this discrepancy. Never attribute the previous answer to it.
    const lostSend = current.turnOpen && current.session && record.disposition === 'Terminal' &&
      record.turn + 1 === current.turns
    if (record.turn !== current.turns && !lostSend) return 'uncertain'
    const { disposition, requestRef, nonStart, exit, answerRef, outputDigest, outcome } = record
    if (access !== 'result' || now !== 'result') return { attempt, disposition, events: [] }
    let gap: Recovered['gap']
    if (record.window) {
      const { from, through } = record.window
      if (!count(from) || !count(through) || from > through || record.events.some(e => e.cursor > through))
        return 'uncertain'
      if (after < from) gap = 'expired'
      if (after > through) gap = 'ahead'
    }
    const events = gap ? [] : replay(record.events, attempt, after)
    if (!events) return 'uncertain'
    const status = { attempt, disposition, events, ...(gap && { gap }), ...(exit !== undefined && { exit }) }
    if (lostSend) return { ...status, unconfirmedTurn: current.turns }
    // Receipt fields are a snapshot, independent of the cursor into the event stream.
    return {
      ...status, ...(requestRef && { requestRef }), ...(nonStart && { nonStart }), ...(answerRef && { answerRef }),
      ...(outputDigest && { outputDigest }), ...(outcome && { outcome }),
    }
  } catch {
    // A missing store or lost reply never proves a non-start.
    return 'uncertain'
  }
}
