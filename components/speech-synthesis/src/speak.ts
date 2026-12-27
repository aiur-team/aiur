/** Approved text, output voice and bounds for one utterance. */
export type Utterance = Readonly<{ id: string, text: string, voice: string, maxBytes: number, timeoutMs: number }>

/** Check capabilities locally. Normal iterator completion certifies the end of the source. */
export type SpeechSource = {
  supports(input: Utterance): boolean
  /** Yield whole PCM16 frames. On abort use acknowledge only for a confirmed upstream receipt. */
  stream(
    input: Utterance, signal: AbortSignal, acknowledge: (status: 'ended' | 'cancelled') => void,
  ): AsyncIterable<Uint8Array>
}

/** A selected output. Drain confirms completion. Successful abort confirms local silence or staged file removal. */
export type AudioSink = {
  kind: 'speaker' | 'file'
  stopTimeoutMs: number
  supports(input: Utterance): boolean
  /** Respect abort even during a pending write. The next frame waits for acceptance. */
  write(id: string, bytes: Uint8Array, signal: AbortSignal): void | Promise<void>
  /** Resolve only for terminal silence or successful file publication. */
  drain(id: string, signal: AbortSignal): Promise<void>
  /** Return true only after discarding this utterance's output. */
  abort(id: string): Promise<boolean>
}

type Result = {
  outcome: 'complete' | 'cancelled' | 'limit' | 'failed' | 'unsupported'
  upstream: 'ended' | 'cancelled' | 'unknown'
  local: 'silent' | 'unknown' | 'file-only'
  bytes: number
}

type Clock = {
  now(): number
  after(ms: number, fire: () => void): () => void
}

const hostClock: Clock = {
  now: () => performance.now(),
  after(ms, fire) {
    const timer = setTimeout(fire, ms)
    return () => clearTimeout(timer)
  },
}

function validWait(ms: number) {
  return Number.isSafeInteger(ms) && ms > 0 && ms <= 2 ** 31 - 1
}

function supports(input: Utterance, source: SpeechSource, sink: AudioSink): boolean {
  const { id, text, voice, maxBytes, timeoutMs } = input
  try {
    return [id, text, voice].every(value => typeof value === 'string' && value.trim() !== '') &&
      Number.isSafeInteger(maxBytes) && maxBytes >= 2 && validWait(timeoutMs) && validWait(sink.stopTimeoutMs) &&
      (sink.kind === 'speaker' || sink.kind === 'file') &&
      [source.stream, sink.write, sink.drain, sink.abort].every(fn => typeof fn === 'function') &&
      source.supports(input) === true && sink.supports(input) === true
  } catch {
    return false
  }
}

const outputs = new WeakMap<AudioSink, { id: string, ready: boolean }>()

/**
 * Send approved words once to a selected sink. Use fresh IDs and a stable handle per output.
 * Bytes count frames handed to the sink. A stop can take up to the sink's additional stopTimeoutMs.
 * Only a verified local stop or drain releases the sink for another utterance.
 * A confirmed file handoff wins over a late stop. Unknown output requires checking the destination.
 * A late provider receipt leaves upstream unknown at return. Never infer a billing stop from local silence.
 */
export function speak(
  input: Utterance, source: SpeechSource | undefined, sink: AudioSink | undefined,
  signal: AbortSignal, clock: Clock = hostClock,
): Promise<Result> {
  const { id, text, voice, maxBytes, timeoutMs } = input
  const request = Object.freeze({ id, text, voice, maxBytes, timeoutMs })
  const refusal = (outcome: 'unsupported' | 'cancelled') =>
    Promise.resolve<Result>({ outcome, bytes: 0, upstream: 'unknown', local: 'unknown' })
  if (signal.aborted) return refusal('cancelled')
  if (!source || !sink) return refusal('unsupported')
  const previous = outputs.get(sink)
  if (previous && (!previous.ready || previous.id === request.id)) return refusal('unsupported')
  if (!supports(request, source, sink) || outputs.get(sink) !== previous) return refusal('unsupported')
  if (signal.aborted) return refusal('cancelled')
  return play(request, source, sink, signal, clock)
}

function play(request: Utterance, source: SpeechSource, sink: AudioSink, signal: AbortSignal, clock: Clock) {
  const { id, timeoutMs, maxBytes } = request
  const { stopTimeoutMs, kind } = sink
  const output = { id, ready: false }
  outputs.set(sink, output)
  let stopping: { reason: 'limit' | 'cancelled' | 'failed', by: number } | undefined

  const { promise, resolve } = Promise.withResolvers<Result>()
  const life = new AbortController()
  const deadline = clock.now() + timeoutMs
  let clearTimer = clock.after(timeoutMs, () => stop('limit'))
  let bytes = 0
  let upstream: Result['upstream'] = 'unknown'
  let finished = false
  let publication: Promise<void> | undefined

  function finish(outcome: Result['outcome'], quiet: boolean) {
    // A late acknowledgement releases this generation without changing its reported outcome.
    if (quiet) output.ready = true
    if (finished) return
    finished = true
    clearTimer()
    signal.removeEventListener('abort', cancel)
    const local = !quiet ? 'unknown' : kind === 'file' ? 'file-only' : 'silent'
    resolve({ outcome, bytes, upstream, local })
  }

  async function stop(reason: 'limit' | 'cancelled' | 'failed') {
    if (finished || life.signal.aborted) return
    const now = clock.now()
    stopping = { reason: now >= deadline ? 'limit' : reason, by: now + stopTimeoutMs }
    clearTimer()
    clearTimer = clock.after(stopTimeoutMs, () => finish('failed', false))
    life.abort()
    let quiet = false
    try { quiet = await sink.abort(id) === true } catch { /* No stop receipt. */ }
    // A stop can find an idle sink just after a rename. The bounded drain receipt settles that race.
    if (publication) await publication.catch(() => {})
    finish(quiet && clock.now() < stopping.by ? stopping.reason : 'failed', quiet)
  }

  function cancel() {
    return stop('cancelled')
  }

  function acknowledge(receipt: 'ended' | 'cancelled') {
    if (finished || !stopping || upstream !== 'unknown') return
    if (receipt === 'ended' || receipt === 'cancelled') upstream = receipt
  }

  async function forward() {
    for await (const frame of source.stream(request, life.signal, acknowledge)) {
      if (life.signal.aborted) return
      if (!(frame instanceof Uint8Array)) return stop('failed')
      const size = frame.byteLength
      if (clock.now() >= deadline || size > maxBytes - bytes) return stop('limit')
      if (size === 0 || size % 2) return stop('failed')
      bytes += size
      await sink.write(id, frame, life.signal)
      if (life.signal.aborted) return
      if (clock.now() >= deadline) return stop('limit')
    }
    if (life.signal.aborted) return
    upstream = 'ended'
    if (clock.now() >= deadline) return stop('limit')
    if (!bytes) return stop('failed')
    const drain = sink.drain(id, life.signal)
    if (kind === 'file') publication = drain
    await drain
    if (kind === 'file') return finish('complete', true)
    if (stopping) finish(clock.now() < stopping.by ? stopping.reason : 'failed', true)
    else finish(clock.now() >= deadline ? 'limit' : 'complete', true)
  }

  signal.addEventListener('abort', cancel, { once: true })
  forward().catch(() => stop('failed'))
  return promise
}
