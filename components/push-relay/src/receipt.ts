/** What the relay saved for one submission. The row exists once the relay has admitted it. */
export type PushReceipt = Readonly<{
  handle: string
  key: string
  /** The relay's HTTP answer to the sender. */
  status: number
  /** When the relay admitted it, in seconds of the relay clock. */
  sentAt: number
  /**
   * Last provider stage. `rejected` needs a clear refusal by the provider.
   * The V0 relay saves `error` for a refusal and for a lost connection alike.
   */
  delivery: 'queued' | 'retry' | 'delivered' | 'gone' | 'rejected' | 'error' | (string & {})
}>

/** Read access to one relay's saved receipts, supplied by a trusted local host. It has no way to send. */
export interface ReceiptReader {
  /** Whether this handle is registered now, and by this sender. Read it fresh for each call. */
  permits(caller: string, handle: string): boolean
  /** The receipt of exactly this handle and key, or null when there is none. Throw when the store cannot answer. */
  find(handle: string, key: string): PushReceipt | null
  /** Relay clock in whole seconds, the same clock as `sentAt`. */
  now(): number
}

/** Two separate answers. Neither says that a phone showed the notification or that a person saw it. */
export type PushStatus = Readonly<{
  /** Whether the relay took the submission. */
  admission: 'accepted' | 'unknown'
  /** What the provider clearly said. */
  provider: 'accepted' | 'gone' | 'failed' | 'unknown'
  /** The provider asked to wait. Only a diagnosis, never a permission to send again. */
  hint?: 'retryable'
  /** When this look happened, not when the notification was sent. */
  observedAt: number
}>

// The relay may drop a receipt after this many seconds, so an older one counts as gone.
const retention = 86_400

const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const seconds = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0

function outcome(delivery: string): Pick<PushStatus, 'provider' | 'hint'> {
  switch (delivery) {
    case 'delivered': return { provider: 'accepted' }
    case 'gone': return { provider: 'gone' }
    case 'rejected': return { provider: 'failed' }
    case 'retry': return { provider: 'unknown', hint: 'retryable' }
    default: return { provider: 'unknown' }
  }
}

/**
 * Show a sender what is known about one of its push notifications. It reads only.
 * @param push - The device handle and the key of the original submission.
 * @param caller - The sender, as proved by the host. Never pass the send secret.
 * @param source - The relay's saved receipts and clock.
 * @returns Admission and provider answer apart, `denied` before any lookup, or `unavailable` when the store,
 * clock or row cannot be trusted. No answer is a reason to send again.
 */
export function inspectPush(
  push: { handle: string, key: string }, caller: string, source: ReceiptReader,
): PushStatus | 'denied' | 'unavailable' {
  if (!push) return 'denied'
  const { handle, key } = push
  if (![handle, key, caller].every(text)) return 'denied'
  try {
    if (source.permits(caller, handle) !== true) return 'denied'
    const row = source.find(handle, key)
    // Read after the row, so that a receipt saved meanwhile does not look like one from the future.
    const observedAt = source.now()
    if (!seconds(observedAt)) return 'unavailable'
    const nothing = { admission: 'unknown', provider: 'unknown', observedAt } as const
    if (row === null) return nothing
    if (row.handle !== handle || row.key !== key || row.status !== 202 || !seconds(row.sentAt) || typeof row.delivery !== 'string') return 'unavailable'
    const age = observedAt - row.sentAt
    if (age < 0 || age >= retention) return nothing
    return { admission: 'accepted', ...outcome(row.delivery), observedAt }
  } catch {
    return 'unavailable'
  }
}
