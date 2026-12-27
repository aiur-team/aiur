import { applySegment, type Transcript, type TranscriptEvent } from './segment.ts'

/** A normalized segment or a recording-specific recognition signal. */
export type RecognitionEvent = TranscriptEvent | {
  session: string
  kind: 'flushed' | 'lostIdentity' | 'error'
}

/** Keep one handle per session. Detach the listener on abort and signal flushed after the last frame. */
export type Recording = {
  readonly state: Transcript
  /** Highest unconsumed sequence already seen in a gap or conflict. */
  readonly missingThrough?: number
  /** Revocation stays visible even after the recognition listener retires. */
  readonly permission?: AbortSignal
  listen(receive: (event: RecognitionEvent) => void, signal: AbortSignal): void
  flush(): void | Promise<void>
}

type Clock = {
  now(): number
  after(ms: number, fire: () => void): () => void
}

type Result = Readonly<{ state: Transcript, status: 'settled' | 'review' | 'denied' }>
const stops = new WeakMap<Recording, Promise<Result>>()

/** Stop once using a monotonic clock. Keep the transcript editable when finality is uncertain. */
export function finishRecording(recording: Recording, clock: Clock, timeoutMs = 2000): Promise<Result> {
  const prior = stops.get(recording)
  if (prior) return prior
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2 ** 31 - 1) {
    return Promise.resolve({
      state: recording.state,
      get status() { return recording.permission?.aborted ? 'denied' as const : 'review' as const },
    })
  }
  const { promise, resolve } = Promise.withResolvers<Result>()
  // Reserve before the port can synchronously trigger a second stop.
  stops.set(recording, promise)
  const listener = new AbortController()
  const { permission } = recording
  let { state, missingThrough = -1 } = recording
  let cancel: (() => void) | undefined

  function finish(status: Result['status']) {
    if (listener.signal.aborted) return
    listener.abort()
    cancel?.()
    resolve({ state, get status() { return permission?.aborted ? 'denied' : status } })
  }

  const review = () => finish('review')
  if (permission?.aborted || !state.session || !Number.isSafeInteger(missingThrough)) {
    review()
    return promise
  }
  try {
    const deadline = clock.now() + timeoutMs
    cancel = clock.after(timeoutMs, review)
    permission?.addEventListener('abort', review, { signal: listener.signal })
    recording.listen(event => {
      if (listener.signal.aborted || event.session !== state.session) return
      if (clock.now() >= deadline) return review()
      if (event.kind === 'flushed') {
        return finish(state.preview || state.next <= missingThrough ? 'review' : 'settled')
      }
      if (event.kind !== 'preview' && event.kind !== 'commit') return review()
      if (!event.segment || !Number.isSafeInteger(event.seq) || event.seq < 0) return review()
      const outcome = applySegment(state, event)
      if (typeof outcome !== 'string') state = outcome.state
      else if (outcome !== 'stale') missingThrough = Math.max(missingThrough, event.seq)
    }, listener.signal)
    if (!listener.signal.aborted) Promise.resolve(recording.flush()).catch(review)
  } catch {
    review()
  }
  return promise
}
