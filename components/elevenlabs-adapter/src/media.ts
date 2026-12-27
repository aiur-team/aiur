import type { VoiceBinding } from './bind.ts'

/** One host-selected turn. Only a capable conversation port can use a trusted playback offset. */
export type MediaInput = { turnId: string } & (
  | { purpose: 'transcribe', audio: AsyncIterable<Uint8Array> }
  | { purpose: 'speak', text: string }
  | { purpose: 'converse', input: AsyncIterable<Uint8Array | string>, manualTruncation?: boolean, heardMs?: () => number }
)

/** Ordered recognition, one playable chunk or a terminal signal. No event authorizes a decision. */
export type MediaEvent = { session: string, turnId: string } & (
  | { kind: 'preview' | 'commit', segment: string, seq: number, text: string }
  | { kind: 'audio', bytes: Uint8Array }
  | { kind: 'error', code: string }
  | { kind: 'uncertain', code: 'continuity' | 'transport' | 'cancelled', upstream: 'unknown' }
  | { kind: 'interrupt', upstream: 'unknown', truncateMs?: number }
)

const previews = new Set(['partial_transcript', 'final_transcript', 'final_transcript_with_timestamps'])
const commits = new Set(['committed_transcript', 'committed_transcript_with_timestamps'])
// Scribe reports these as distinct message types. Never forward the provider's private error body.
const errors = new Set([
  'error', 'auth_error', 'quota_exceeded', 'commit_throttled', 'unaccepted_terms', 'rate_limited',
  'queue_overflow', 'resource_exhausted', 'session_time_limit_exceeded', 'input_error', 'invalid_request',
  'chunk_size_exceeded', 'insufficient_audio_activity', 'transcriber_error',
])

function named(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function offset(input: Extract<MediaInput, { purpose: 'converse' }>) {
  if (input.manualTruncation !== true) return {}
  try {
    const ms = input.heardMs?.()
    if (ms !== undefined && Number.isSafeInteger(ms) && ms >= 0) return { truncateMs: ms }
  } catch {
    // Failure to measure playback must not suppress the interruption.
  }
  return {}
}

function decode(delta: unknown) {
  if (!named(delta)) return
  try {
    const raw = atob(delta)
    if (btoa(raw) === delta) return Uint8Array.from(raw, c => c.charCodeAt(0))
  } catch {
    return
  }
}

function turnStatus(value: unknown, turnId: string) {
  if (!value || typeof value !== 'object') return 'failed'
  const response = value as Record<string, unknown>
  const details = response.status_details
  if (response.item_id !== undefined && response.item_id !== turnId) return 'other'
  const output = response.output
  if (output !== undefined) {
    if (!Array.isArray(output) || ![...output].every(item => named(item?.id))) return 'failed'
    if (output.length && !output.some(item => item.id === turnId)) return 'other'
  }
  if (response.status === 'incomplete' || response.status === 'cancelled') return response.status
  if (response.error || (details && typeof details === 'object' && 'error' in details && details.error)) return 'failed'
  return response.status === 'completed' ? 'completed' : 'failed'
}

/**
 * Translate one bound stream, without retry or fallback. The host supplies stable segment and seq on
 * Scribe frames, HTTP status and byte body per speech chunk, or the selected Realtime item's frames.
 * A transcription stream ending after a preview does not commit that text. Require the segment's explicit commit.
 * An itemless response ending belongs to that single turn. Success requires a completed status without errors.
 * @param binding - A fresh authorized port for this exact turn. Its transport must settle on abort.
 * @param input - The requested operation and turn ID. For conversation, use the output item ID.
 * @param signal - Local cancellation. Neither abort nor interruption confirms an upstream stop.
 * @returns Events for the pinned session. The transcription owner resolves sequence gaps and duplicate commits.
 */
export async function* translateMedia(binding: VoiceBinding, input: MediaInput, signal: AbortSignal):
  AsyncGenerator<MediaEvent> {
  input = { ...input }
  const { session } = binding
  const { turnId } = input
  const id = { session, turnId }
  const stop = new AbortController()
  const cancel = AbortSignal.any([signal, stop.signal])
  function error(code: string): MediaEvent {
    stop.abort()
    return { ...id, kind: 'error', code }
  }
  function uncertain(code: 'transport' | 'continuity' | 'cancelled'): MediaEvent {
    stop.abort()
    return { ...id, kind: 'uncertain', code, upstream: 'unknown' }
  }
  try {
    if (signal.aborted) { yield uncertain('cancelled'); return }
    if (!named(turnId)) { yield error('invalid'); return }
    let frames: AsyncIterable<unknown>
    if (binding.purpose === 'transcribe' && input.purpose === 'transcribe') {
      frames = binding.port.transcribe(input.audio, cancel)
    } else if (binding.purpose === 'speak' && input.purpose === 'speak') {
      frames = binding.port.speak(input.text, cancel)
    } else if (binding.purpose === 'converse' && input.purpose === 'converse') {
      frames = binding.port.converse(input.input, cancel)
    } else {
      yield error('unsupported')
      return
    }

    let lastSegment: string | undefined
    for await (const value of frames) {
      if (signal.aborted) { yield uncertain('cancelled'); return }
      if (!value || typeof value !== 'object') { yield error('invalid'); return }
      const frame = value as Record<string, unknown>
      if ((frame.session !== undefined && frame.session !== session) ||
          (frame.turnId !== undefined && frame.turnId !== turnId) ||
          (frame.accountRef !== undefined && frame.accountRef !== binding.accountRef)) continue
      const type = frame.message_type ?? frame.type
      // Speech start identifies the new input item, not the output it interrupted.
      if (input.purpose === 'converse' && type !== 'input_audio_buffer.speech_started' &&
          frame.item_id !== undefined && frame.item_id !== turnId) continue
      if (input.purpose === 'converse' && type === 'response.done') {
        const status = turnStatus(frame.response, turnId)
        if (status === 'other') continue
        if (status === 'cancelled') yield uncertain('cancelled')
        else if (status === 'incomplete') yield error('response_incomplete')
        else if (status !== 'completed' || frame.error) yield error('response_failed')
        else stop.abort()
        return
      }
      if (named(type) && errors.has(type)) { yield error(type); return }
      if (frame.error || (named(type) && (type.endsWith('_error') || type.endsWith('.failed')))) {
        yield error('provider_error')
        return
      }
      if (input.purpose === 'transcribe') {
        if (type === 'session_started' && lastSegment !== undefined && frame.segment !== lastSegment) {
          yield uncertain('continuity')
          return
        }
        if (!named(type) || (!previews.has(type) && !commits.has(type))) continue
        const { seq, segment, text } = frame
        if (!named(segment) || typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0 || seq >= Number.MAX_SAFE_INTEGER) {
          yield uncertain('continuity')
          return
        }
        if (typeof text !== 'string') { yield error('invalid'); return }
        lastSegment = segment
        yield { ...id, kind: commits.has(type) ? 'commit' : 'preview', seq, segment, text }
      } else if (input.purpose === 'speak') {
        const { status, body } = frame
        if (status !== 200 && status !== 206) { yield error('response'); return }
        if (!(body instanceof Uint8Array) || !body.length) { yield error('invalid'); return }
        yield { ...id, kind: 'audio', bytes: new Uint8Array(body) }
      } else if (type === 'input_audio_buffer.speech_started') {
        const heard = offset(input)
        stop.abort()
        yield { ...id, kind: 'interrupt', upstream: 'unknown', ...heard }
        return
      } else if (type === 'response.output_audio.delta' && frame.item_id === turnId) {
        const bytes = decode(frame.delta)
        if (!bytes) { yield error('invalid'); return }
        yield { ...id, kind: 'audio', bytes }
      }
    }
    if (input.purpose === 'converse') yield uncertain(signal.aborted ? 'cancelled' : 'transport')
  } catch {
    if (!stop.signal.aborted) yield uncertain(signal.aborted ? 'cancelled' : 'transport')
  } finally {
    stop.abort()
  }
}
