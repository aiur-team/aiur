import type { Recovery } from '../../group-runner/src/recovery.ts'
import type { Direction, Observation, ReceiptSnapshot } from '../receipts.ts'

// Pass the two installed exports. Neither can send, book or launch.
type Readers = {
  recoverAttempt: typeof import('../../group-runner/src/recovery.ts').recoverAttempt
  readReceipt: typeof import('../receipts.ts').readReceipt
}
/** The host takes all three from its saved repair. writerKey is the Runner key of the intended attempt. */
export type Repair = { finding: string, writerKey: string, direction: Direction }
/** The host keeps every grant current until the rows are shown. */
export type Source = {
  recovery: Recovery
  /** Ask the exact endpoint what it knows. An empty list means it answered without evidence. Throw if the answer is lost. */
  endpoint(direction: Direction): Promise<readonly Observation[]>
  /** Pinned read of the saved delivery, the viewer's grant and the time. lookup 'first' means a complete search found no record. */
  saved(direction: Direction): Omit<ReceiptSnapshot, 'observations'>
}

/**
 * Show each repair's own delivery beside its writer's status. Neither one settles the other.
 * Rows of one writer share one status, read once after every endpoint answered. The next call reads it again.
 */
export async function readRepairs({ recoverAttempt, readReceipt }: Readers, repairs: readonly Repair[], source: Source) {
  const recovery = statusOnly(source.recovery)
  const replies = await Promise.all(repairs.map(async ({ finding, writerKey, direction }) =>
    ({ finding, writerKey, direction, observations: await ask(source, direction) })))
  // The writer can stop between two replies. Asked for each row, one attempt could show two states.
  const keys = [...new Set(replies.map(({ writerKey }) => writerKey))]
  const writers = new Map(await Promise.all(keys.map(async key => [key, await recoverAttempt(key, 0, recovery)] as const)))
  // Read the saved records last, so the time and the grants are fresh for every row.
  return replies.map(({ finding, writerKey, direction, observations }) => {
    const writer = writers.get(writerKey)!
    const { targetAttempt: attempt, recipient, account, session, route } = direction
    return {
      finding, attempt, destination: { recipient, account, session, route },
      delivery: delivery(readReceipt, direction, observations, source),
      writer: writer !== 'uncertain' && writer.attempt === attempt ? writer.disposition : 'uncertain' as const,
    }
  })
}

/** Call each method on the host's own object, which can be a class. A copy would lose its methods. */
function statusOnly(host: Recovery): Recovery {
  return {
    get reservations() { return host.reservations },
    get sessions() { return host.sessions },
    access: (attempt, generation) => host.access(attempt, generation) && 'status',
    lookup: (binding, after, access) => host.lookup(binding, after, access),
    refusal: async attempt => host.refusal?.(attempt),
    async cancel() { throw Error('A display never cancels.') },
  }
}

async function ask(source: Source, direction: Direction) {
  try { return await source.endpoint(direction) }
  catch { return undefined }
}

function delivery(readReceipt: Readers['readReceipt'], direction: Direction,
  observations: readonly Observation[] | undefined, source: Source) {
  try {
    const saved = source.saved(direction)
    // A lost answer is not an empty one. It must not look like a wake without evidence.
    const result = readReceipt(direction, { ...saved, observations: observations ?? [], ...(!observations && { lookup: 'unknown' }) })
    if (result === 'locked' && saved.readUntilMs !== undefined && saved.nowMs >= saved.readUntilMs) return 'expired'
    // This is about our record only. It does not prove that nothing was sent.
    return result === 'unavailable' && saved.lookup === 'first' && !saved.saved ? 'absent' : result
  } catch { return 'unavailable' }
}
