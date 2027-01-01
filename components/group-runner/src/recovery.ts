import { isDeepStrictEqual } from 'node:util'
import type { DatabaseSync } from 'node:sqlite'
import { absentNow, busyTimeout, readCommitted } from './admission.ts'
import type { ProgressEvent as Event } from './progress.ts'
import type { Binding, Store } from './session.ts'
import { savedNow } from './store.ts'
import { bindingFields, encodeAdmission, sameBinding, storedText, text, validAdmission, validAttemptKey,
  type Admission } from './identity.ts'

/** Evidence from the original worker owner for one attempt, turn and retained event window. */
export type Receipt = {
  binding: Binding, generation?: string, session?: string, turn: number
  inputHash: string, revision: string, deadlineMs: number, limitRef: string
  disposition: 'Queued' | 'Started' | 'Terminal' | 'ProvenNonStart'
  // Non-start and stop both require positive evidence from the original owner.
  nonStart?: 'denied' | 'retryable', requestRef?: string, stopped?: true
  exit?: number, answerRef?: string, outputDigest?: string
  outcome?: 'tool-limit' | 'turn-exception' | 'answer'
  /** Digests of the guides that the receiver held for this turn. It may name more than the required ones. Omit it if unknown. */
  guides?: readonly string[]
  // Monotone within a reply. The same ID at the same cursor may repeat.
  events: readonly Event[]
  // Earliest resumable cursor and latest watermark. Without this, retention is unknown.
  window?: { from: number, through: number }
}

// A local owner supplies the worker disposition only. Runner reads the matching session journal.
type LocalReceipt = Omit<Receipt, 'events' | 'window'> & { events: 'session' }

type Access = 'status' | 'result'
type Recovered = {
  attempt: string, gap?: 'expired' | 'ahead', unconfirmedTurn?: number
  /** The receiver reported every guide that this turn required. Without it, nothing is known. It says nothing about other guides, tools or what the worker did. */
  requiredGuides?: 'reported'
} & Pick<Receipt,
  'disposition' | 'events' | 'requestRef' | 'nonStart' | 'exit' | 'answerRef' | 'outputDigest' | 'outcome'>

/** A durable refusal from the original launch owner. The fence covers all sends for this admission. */
export type AdmissionRefusal = Admission & {
  attempt: string, intentDigest: string, coordinated?: { work: string, generation: string, child: string }
  disposition: 'ProvenNonStart', nonStart: 'denied' | 'retryable', requestRef: string, fenced: 'attempt'
}

/** Look up receipts by attempt. Cancellation survives caller loss and must never run during a read. */
export type Recovery = {
  reservations: DatabaseSync, sessions: Store
  access(attempt: string, generation?: string): Access | undefined
  // For status, send events: [] plus binding and disposition evidence (including exit or stop).
  // Omit private fields, including outcome if the answer is withheld.
  // For local result reads, events: 'session' selects Runner's saved progress journal.
  lookup(binding: Binding, after: number, access: Access): Promise<Receipt | LocalReceipt | undefined>
  /** Optional read for a missing journal. A rejected request or an empty search cannot fence future sends. */
  refusal?(attempt: string): Promise<AdmissionRefusal | undefined>
  cancel(attempt: string): Promise<void>
}

// Only SQLITE_BUSY can spend the caller's wait.
const busy = (error: unknown) => error instanceof Error && 'errcode' in error && error.errcode === 5
const count = (n: number) => Number.isSafeInteger(n) && n >= 0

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

function admission(db: DatabaseSync, key: string) {
  const statement = db.prepare('SELECT attempt, intent, scope, binding FROM attempts WHERE key=?')
  statement.setReturnArrays(false)
  return statement.get(key)
}

function confirmRefusal(
  db: DatabaseSync, key: string, original: NonNullable<ReturnType<typeof admission>>,
  check: () => Access | undefined,
) {
  const same = (timeout = 0) => isDeepStrictEqual(original, readCommitted(db, reader => admission(reader, key), timeout))
  const access = check()
  if (!access) return
  try { return same() ? access : undefined }
  catch (error) {
    // Recheck every fact after that one wait.
    if (!busy(error)) throw error
  }
  const timeout = busyTimeout(db)
  if (!timeout || !same(timeout)) return
  const latest = check()
  if (latest && same()) return latest === 'status' ? latest : access
}

function matchesRefusal(
  proof: AdmissionRefusal | undefined, original: NonNullable<ReturnType<typeof admission>>,
  scope: string[] | null,
): proof is AdmissionRefusal {
  if (!proof || proof.disposition !== 'ProvenNonStart' || proof.fenced !== 'attempt' ||
      !text(proof.requestRef) || (proof.nonStart !== 'denied' && proof.nonStart !== 'retryable')) return false
  const { inputHash, revision, deadlineMs, limitRef, requestRef, nonStart } = proof
  const { attempt, intent } = original
  if (!validAdmission(proof) || !text(attempt) || !storedText(intent) || encodeAdmission(proof) !== original.binding)
    return false
  const expected: AdmissionRefusal = {
    attempt, intentDigest: intent, inputHash, revision, deadlineMs, limitRef,
    ...(scope && { coordinated: { work: scope[0], generation: scope[1], child: scope[2] } }),
    disposition: 'ProvenNonStart', nonStart, requestRef, fenced: 'attempt',
  }
  return isDeepStrictEqual(proof, expected)
}

/**
 * Read the original attempt without launching or cancelling a worker.
 * @param after - Last consumed event cursor. Status-only readers receive no events.
 * @returns A matching receipt, including any replay gap, or uncertain if the evidence cannot be verified.
 */
export async function recoverAttempt(key: string, after: number, source: Recovery): Promise<Recovered | 'uncertain'> {
  if (!validAttemptKey(key) || !count(after) || typeof source?.cancel !== 'function') return 'uncertain'
  try {
    const db = source.reservations
    const row = admission(db, key)
    if (!row || typeof row.attempt !== 'string' || !row.binding) return 'uncertain'
    const { attempt } = row
    const scope: unknown = row.scope === null ? null : JSON.parse(String(row.scope))
    if (scope !== null && (!Array.isArray(scope) || scope.length !== 3 || !scope.every(text))) return 'uncertain'
    const generation: string | undefined = scope?.[1]
    const sessions = source.sessions
    const read = () => sessions.transact(attempt, saved => ({ result: structuredClone(saved) }))
    const admitted = (timeout = 0) =>
      isDeepStrictEqual(row, readCommitted(db, reader => admission(reader, key), timeout))
    // A session read can wait on a writer. A later grant can narrow this read but never widen it.
    const accessFor = (limit: Access): Access | undefined => {
      const grant = source.access(attempt, generation)
      if (grant === 'result') return limit
      if (grant === 'status') return grant
    }
    const initial = accessFor('result')
    if (!initial) return 'uncertain'
    const original = read()
    const access = accessFor(initial)
    if (!access || source.sessions !== sessions) return 'uncertain'
    if (original === undefined) {
      // A grant callback can replace the admission or record a first session itself.
      const stillEmpty = () => source.sessions === sessions && sessions.transact(attempt, absentNow) &&
        source.reservations === db && !db.isTransaction && admitted()
      if (!source.refusal || !stillEmpty()) return 'uncertain'
      const proof = structuredClone(await source.refusal(attempt))
      if (!matchesRefusal(proof, row, scope)) return 'uncertain'
      const confirmed = confirmRefusal(db, key, row, () => {
        const grant = accessFor(access)
        if (grant && read() === undefined && source.reservations === db && !db.isTransaction) return grant
      })
      const now = confirmed && accessFor(confirmed)
      if (!now || !stillEmpty()) return 'uncertain'
      const { nonStart, requestRef } = proof
      return { attempt, disposition: 'ProvenNonStart', events: [],
        ...(now === 'result' && { nonStart, requestRef }) }
    }
    if (original.binding.attempt !== attempt ||
        (original.binding.generation !== undefined && original.binding.generation !== generation)) return 'uncertain'
    // Progress and the end of a turn may move on. Any other change that a read sees is final.
    // Compare the session before the admission read, which can still fail on a lock.
    const unchanged = (wait = false) => {
      const saved = wait ? read() : sessions.transact(attempt, savedNow)
      if (saved && sameBinding(saved.binding, original.binding) && saved.handle === original.handle &&
          saved.session === original.session && saved.turns === original.turns && saved.retired === original.retired &&
          source.sessions === sessions && source.reservations === db && !db.isTransaction &&
          admitted(wait ? busyTimeout(db) : 0)) return saved
    }
    // Read without waiting, so the grant still holds. After a lock, wait once and ask for a new grant.
    const confirm = (grant: Access | undefined) => {
      try { return { grant, saved: grant && unchanged() } }
      catch (error) { if (!busy(error)) throw error }
      const later = unchanged(true) ? accessFor(grant!) : undefined
      return { grant: later, saved: later && unchanged() }
    }
    const first = confirm(access)
    if (!first.grant || !first.saved) return 'uncertain'
    const owner = await source.lookup({ ...original.binding }, after, first.grant)
    if (!unchanged(true)) return 'uncertain'
    const { grant: now, saved: current } = confirm(accessFor(first.grant))
    if (!owner || !now || !current || owner.generation !== generation) return 'uncertain'
    if ((owner.events === 'session' || current.binding.generation !== undefined) &&
        current.binding.generation !== generation) return 'uncertain'
    const journal = current.progress ?? []
    const record: Receipt = owner.events === 'session'
      ? { ...owner, events: journal, window: { from: 0, through: journal.length } }
      : owner
    if (!bindingFields.every(field => text(record.binding[field])) ||
        !sameBinding(record.binding, current.binding)) return 'uncertain'
    if (encodeAdmission(record) !== row.binding ||
        (current.session !== undefined && current.session !== record.session) || !consistent(record)) return 'uncertain'

    // A worker can die before receiving the last send. Only an authoritative stop
    // for that exact session outlives this discrepancy. Never attribute the previous answer to it.
    const lostSend = current.turnOpen && current.session && record.disposition === 'Terminal' &&
      record.turn + 1 === current.turns
    if (record.turn !== current.turns && !lostSend) return 'uncertain'
    // Compare only with the guides saved for exactly this turn. `delivered` belongs to the open session and can be newer.
    const needed = current.turnGuides?.turn === record.turn ? current.turnGuides.digests : undefined
    const reported: unknown = record.guides
    if (needed && reported !== undefined &&
        !(Array.isArray(reported) && reported.every(text) && needed.every(digest => reported.includes(digest)))) return 'uncertain'
    const { disposition, requestRef, nonStart, exit, answerRef, outputDigest, outcome } = record
    if (now !== 'result') return { attempt, disposition, events: [] }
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
      ...(!!needed?.length && reported !== undefined && { requiredGuides: 'reported' as const }),
    }
  } catch {
    // A missing store or lost reply never proves a non-start.
    return 'uncertain'
  }
}
