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

/** Show each repair's own delivery beside its writer's status. Neither one settles the other. */
export async function readRepairs({ recoverAttempt, readReceipt }: Readers, repairs: readonly Repair[], source: Source) {
  const recovery: Recovery = {
    ...source.recovery,
    access: (attempt, generation) => source.recovery.access(attempt, generation) && 'status',
  }
  const replies = await Promise.all(repairs.map(async ({ finding, writerKey, direction }) => {
    const observations = await ask(source, direction)
    const writer = await recoverAttempt(writerKey, 0, recovery)
    return { finding, direction, observations, writer }
  }))
  // Read the saved records last, so the time and the grants are fresh for every row.
  return replies.map(({ finding, direction, observations, writer }) => {
    const { targetAttempt: attempt, recipient, account, session, route } = direction
    return {
      finding, attempt, destination: { recipient, account, session, route },
      delivery: delivery(readReceipt, direction, observations, source),
      writer: writer !== 'uncertain' && writer.attempt === attempt ? writer.disposition : 'uncertain' as const,
    }
  })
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
