import { recoverAttempt, type Recovery } from '../../group-runner/src/recovery.ts'
import { readReceipt, type Direction, type ReceiptSnapshot } from '../../message-delivery/receipts.ts'
import { recoverPromise, type PromiseGrant, type PromiseJournal } from '../src/promises.ts'

type Report = NonNullable<PromiseJournal['report']>
type Request = Parameters<typeof recoverPromise>[0]
type Notice = { messageId: string, recipient: string, destination: string }
/** The ticket's journal as its owners report it. This caller adds the progress, so nobody else can call it absent. */
export type Journal = Omit<PromiseJournal, 'report'> & { report: Omit<Report, 'progress'> | null }
/** The attempt that the promise names, its Runner key, and the last checkpoint that the reader saved from this attempt. */
export type Original = { key: string, attempt: string, seen?: { cursor: number, eventId: string } }
/** Local readers for one authenticated reader. The host keeps every grant current until the rows are shown. */
export type Source = {
  actor: string, recovery: Recovery
  /** One revision of the ticket, with the stop and the claim from their owners. */
  journal(): Journal
  /** What this reader may see of one step. Give null on denial. */
  grant(request: Request): PromiseGrant | null
  /** The saved direction of this notice, and a pinned read of its record. Use lookup 'unknown' if the record or the endpoint gave no answer. */
  receipt(notice: Notice): { direction: Direction, snapshot: ReceiptSnapshot }
}

const uncertain = { disposition: 'uncertain', checkpoint: { state: 'unknown' } } as const

/**
 * Show each open promise of an interrupted attempt. Promise, attempt, stop, claim, checkpoint and notice stay apart, and none of them settles another.
 * It starts, replaces, cancels, sends and saves nothing. A promise that this reader may not see gives no row.
 */
export async function readInterrupted(original: Original, source: Source) {
  const run = await readAttempt(original, source.recovery)
  // Everything else is read after the wait and without another one, so it belongs to one moment.
  const journal = source.journal()
  return journal.promises.flatMap(({ scope, ref, generation, outcome, version, workKey, attempt, claimGeneration }) => {
    const request = { scope, ref, generation, outcome, version, workKey, attempt, actor: source.actor }
    // A later claim of the same ticket is other work, even under the same name.
    const { checkpoint, ...state } = run.attempt === attempt && run.generation === claimGeneration ? run.found : uncertain
    const { report, evidence } = journal
    const result = recoverPromise(request, { ...journal,
      // Without Runner's proof of the end, a reported cause explains nothing.
      report: report && { ...report, stop: state.disposition === 'Terminal' ? report.stop : null,
        progress: checkpoint.state === 'current' ? checkpoint.eventId : null },
      // Null progress means that there is none. An unknown checkpoint must not look like that.
      evidence: { ...evidence, complete: evidence.complete && checkpoint.state !== 'unknown' } }, source.grant(request))
    if (result.status === 'withheld') return []
    const { notice, ...promise } = { notice: undefined, ...result }
    const current = result.status === 'unresolved' && result.reason === 'stale' ? null : report
    return [{ outcome, workKey, promise, attempt: state, checkpoint,
      stop: state.disposition === 'Terminal' && current?.stop || 'unknown',
      claim: claimOf(evidence, current, claimGeneration), notice: notice ? noticeOf(notice, source) : 'not read' }]
  })
}

async function readAttempt({ key, attempt, seen }: Original, host: Recovery) {
  const after = seen?.cursor ?? 0
  let generation: string | undefined, full = true, through: number | 'all' | undefined
  const recovered = await recoverAttempt(key, after, {
    // Use the host's own object, which can be a class. A copy would lose its methods.
    get reservations() { return host.reservations },
    get sessions() { return host.sessions },
    access(id, claimed) {
      const grant = host.access(id, claimed)
      generation = claimed
      full &&= grant === 'result'
      return grant
    },
    async lookup(binding, cursor, access) {
      const receipt = await host.lookup(binding, cursor, access)
      through = receipt?.events === 'session' ? 'all' : receipt?.window?.through
      return receipt
    },
    refusal: async id => host.refusal?.(id),
    async cancel() { throw Error('A reader never cancels.') },
  })
  if (recovered === 'uncertain' || recovered.attempt !== attempt) return { attempt, generation, found: uncertain }
  const { disposition, unconfirmedTurn, outcome, answerRef, events, gap } = recovered
  // Cursor order decides. A later event with a lower percentage is a correction.
  const last = events.at(-1) ?? (after ? seen : undefined)
  // No events can also mean a gap, a hidden journal or an unknown end. Only a read up to the known end shows the current checkpoint.
  const ended = full && !gap && (through === 'all' || through === (last?.cursor ?? 0))
  const checkpoint = !ended ? { state: 'unknown' as const, ...(gap && { gap }), ...(seen && { seen }) }
    : last ? { state: 'current' as const, ...last } : { state: 'none' as const }
  // The promise knows nothing of an answer. Without it here, finished work could look like none.
  return { attempt, generation, found: { disposition, ...(unconfirmedTurn && { unconfirmedTurn }), ...(outcome && { outcome }), ...(answerRef && { answerRef }), checkpoint } }
}

/** The promise names only its first gap, so an earlier one could hide an unclear claim. */
function claimOf({ owner, competingOffer }: Journal['evidence'], report: Journal['report'], original: string) {
  if (!report || competingOffer !== false) return 'unknown'
  if (owner === 'free') return report.claimGeneration === null ? 'free' : 'unknown'
  if (owner === 'self') return report.claimGeneration === original ? 'original' : 'unknown'
  return owner
}

function noticeOf(notice: Notice, source: Source) {
  try {
    const { direction, snapshot } = source.receipt(notice)
    if (direction.messageId !== notice.messageId || direction.recipient !== notice.recipient) return 'unavailable'
    const result = readReceipt(direction, snapshot)
    // A complete search found no record, and no endpoint knows more. That does not prove that nothing was sent.
    return result === 'unavailable' && snapshot.lookup === 'first' && !snapshot.saved && !snapshot.observations.length ? 'absent' : result
  } catch { return 'unavailable' }
}
