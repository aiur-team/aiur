import assert from 'node:assert/strict'
import test from 'node:test'
import { applySegment, type Transcript } from '../../speech-transcription/src/segment.ts'
import { bindElevenLabs, type ProviderHost, type VoiceBinding } from './bind.ts'
import { translateMedia } from './media.ts'

async function* empty(): AsyncGenerator<Uint8Array> {}
const scribe = { purpose: 'transcribe', turnId: 'T', audio: empty() } as const
const say = { purpose: 'speak', turnId: 'T', text: 'preview' } as const
const chat = { purpose: 'converse', turnId: 'T', input: empty() } as const
const signal = new AbortController().signal

function fixture(purpose: VoiceBinding['purpose'], frames: unknown[] | ReturnType<ProviderHost['open']>) {
  const provider = purpose === 'converse' ? 'Realtime' : 'ElevenLabs'
  const route = { provider, purpose, model: 'studio' } as const
  const calls: string[] = []
  let allowed = true
  const host: ProviderHost = {
    session: 'test', offers: [route],
    authorize: route => allowed && route.accountRef === 'A' ? 'allowed' : 'denied',
    open: () => (input, stop) => {
      calls.push(input.purpose)
      return typeof frames === 'function' ? frames(input, stop) : (async function* () { yield* frames })()
    },
  }
  const binding = bindElevenLabs({ ...route, accountRef: 'A' }, host)
  assert.ok(typeof binding === 'object')
  return { binding, calls, revoke: () => { allowed = false } }
}

const oak = { message_type: 'final_transcript', seq: 0, segment: 's1', text: 'Oak' }
const elm = { message_type: 'committed_transcript', seq: 1, segment: 's1', text: 'Elm' }
const identity = { session: 'test', turnId: 'T' }

async function collect<T>(stream: AsyncIterable<T>) {
  const result: T[] = []
  for await (const event of stream) result.push(event)
  return result
}

test('Scribe final Oak previews, committed Elm appends once, and a resume without identity adds nothing', async () => {
  const { binding, calls } = fixture('transcribe', [oak, elm, { ...elm, seq: 2 }, { ...elm, seq: 3, segment: undefined }])
  const events = await collect(translateMedia(binding, scribe, signal))
  assert.deepEqual(events[0], { ...identity, kind: 'preview', seq: 0, segment: 's1', text: 'Oak' })
  assert.deepEqual(events[1], { ...identity, kind: 'commit', seq: 1, segment: 's1', text: 'Elm' })
  assert.deepEqual(events[3], { ...identity, kind: 'uncertain', code: 'continuity', upstream: 'unknown' })
  let state: Transcript = { session: 'test', next: 0, preview: null, committed: [] }
  const appended = []
  for (const event of events) {
    if (event.kind !== 'preview' && event.kind !== 'commit') continue
    const applied = applySegment(state, event)
    assert.ok(typeof applied === 'object')
    state = applied.state
    if (applied.appended) appended.push(applied.appended)
  }
  assert.deepEqual(appended, ['Elm'])
  assert.deepEqual(calls, ['transcribe'])
})

test('all Scribe provisional and committed message types retain their own meaning', async () => {
  for (const message_type of ['partial_transcript', 'final_transcript', 'final_transcript_with_timestamps',
    'committed_transcript', 'committed_transcript_with_timestamps']) {
    const { binding } = fixture('transcribe', [{ ...oak, message_type }])
    const [event] = await collect(translateMedia(binding, scribe, signal))
    assert.equal(event.kind, message_type.startsWith('committed_') ? 'commit' : 'preview')
  }
})

test('a delayed quota error surfaces immediately, before any further read, and cannot settle Oak', async () => {
  const release = Promise.withResolvers<void>()
  let reads = 0
  const { binding } = fixture('transcribe', async function* () {
    yield { ...oak, message_type: 'final_transcript_with_timestamps' }
    await release.promise
    yield { message_type: 'quota_exceeded', error: 'private diagnostic' }
    reads++
    yield elm
  })
  const events = translateMedia(binding, scribe, signal)
  assert.deepEqual((await events.next()).value, { ...identity, kind: 'preview', seq: 0, segment: 's1', text: 'Oak' })
  const next = events.next()
  release.resolve()
  assert.deepEqual((await next).value, { ...identity, kind: 'error', code: 'quota_exceeded' })
  assert.equal((await events.next()).done, true)
  assert.equal(reads, 0)
})

test('failed responses never emit bytes, even on a successful-looking error body', async () => {
  const body = Uint8Array.of(1, 2)
  for (const status of [undefined, 400, 500, 429, '200', 302, 204]) {
    const { binding } = fixture('speak', [{ status, body }, { status: 200, body }])
    assert.deepEqual(await collect(translateMedia(binding, say, signal)), [{ ...identity, kind: 'error', code: 'response' }])
  }
  const { binding } = fixture('speak', [{ status: 200, body }, { status: 206, body }, { status: 500, body }])
  const events = await collect(translateMedia(binding, say, signal))
  body.fill(0)
  assert.deepEqual(events, [
    { ...identity, kind: 'audio', bytes: Uint8Array.of(1, 2) },
    { ...identity, kind: 'audio', bytes: Uint8Array.of(1, 2) },
    { ...identity, kind: 'error', code: 'response' },
  ])
})

test('a Realtime interruption fences late frames and gives the heard offset only on a capable port', async () => {
  const audio = { type: 'response.output_audio.delta', item_id: 'T', delta: 'AAA=' }
  for (const manualTruncation of [false, true]) {
    let observations = 0, cancelled = false
    const { binding, calls } = fixture('converse', async function* (_, stop) {
      stop.addEventListener('abort', () => { cancelled = true })
      yield { ...audio, item_id: 'other' }
      yield audio
      yield { type: 'input_audio_buffer.speech_started', item_id: 'new-input', truncateMs: 999 }
      yield audio
    })
    const events = await collect(translateMedia(binding, {
      ...chat, manualTruncation, heardMs: () => { observations++; return 137 },
    }, signal))
    assert.deepEqual(events, [
      { ...identity, kind: 'audio', bytes: Uint8Array.of(0, 0) },
      { ...identity, kind: 'interrupt', upstream: 'unknown', ...(manualTruncation && { truncateMs: 137 }) },
    ])
    assert.equal(observations, Number(manualTruncation))
    assert.equal(cancelled, true)
    assert.deepEqual(calls, ['converse'])
  }
})

test('a revoked grant, an aborted read and a transport fault never deliver queued audio or retry', async () => {
  for (const loss of ['revoke', 'abort', 'fault']) {
    const gate = Promise.withResolvers<void>(), started = Promise.withResolvers<void>()
    const controller = new AbortController()
    const { binding, calls, revoke } = fixture('speak', async function* () {
      started.resolve()
      await gate.promise
      if (loss === 'fault') throw Error('private diagnostic')
      yield { status: 200, body: Uint8Array.of(42) }
    })
    const events = collect(translateMedia(binding, say, controller.signal))
    await started.promise
    if (loss === 'abort') controller.abort()
    if (loss === 'revoke') revoke()
    gate.resolve()
    assert.deepEqual(await events, [{ ...identity, kind: 'uncertain',
      code: loss === 'abort' ? 'cancelled' : 'transport', upstream: 'unknown' }])
    assert.deepEqual(calls, ['speak'])
  }
})

test('a terminal provider error survives failed teardown once and stops the local stream immediately', async () => {
  let cancelled = false
  const { binding } = fixture('transcribe', async function* (_, signal) {
    signal.addEventListener('abort', () => { cancelled = true })
    try {
      yield { message_type: 'rate_limited' }
    } finally {
      throw Error('provider close failed')
    }
  })
  const stream = translateMedia(binding, scribe, signal)
  assert.deepEqual((await stream.next()).value, { ...identity, kind: 'error', code: 'rate_limited' })
  assert.equal(cancelled, true)
  assert.equal((await stream.next()).done, true)
})

test('foreign frames cannot replace the pinned turn, session or account and a different purpose does not send', async () => {
  const body = Uint8Array.of(1)
  const chunk = { status: 200, body }
  const { binding, calls } = fixture('speak', [
    { ...chunk, session: 'other' }, { ...chunk, accountRef: 'B' }, { ...chunk, turnId: 'Q' }, chunk,
  ])
  assert.deepEqual(await collect(translateMedia(binding, scribe, signal)), [{ ...identity, kind: 'error', code: 'unsupported' }])
  assert.deepEqual(calls, [])
  assert.deepEqual(await collect(translateMedia(binding, say, signal)), [{ ...identity, kind: 'audio', bytes: body }])
  assert.deepEqual(calls, ['speak'])
})

test('an interrupted turn never emits a tool request, a second response, or an untrusted heard offset', async () => {
  const { binding } = fixture('converse', [
    { type: 'response.function_call_arguments.done', arguments: 'confirm' },
    { type: 'input_audio_buffer.speech_started', heardMs: 101 },
    { type: 'response.output_audio.delta', item_id: 'T', delta: 'AAA=' },
  ])
  const events = await collect(translateMedia(binding, { ...chat, manualTruncation: true, heardMs: () => NaN }, signal))
  assert.deepEqual(events, [{ ...identity, kind: 'interrupt', upstream: 'unknown' }])
})

test('a second session start without continuity fences every following word', async () => {
  const { binding } = fixture('transcribe', [
    { message_type: 'session_started' }, oak, elm, { message_type: 'session_started' },
    { ...elm, seq: 2, segment: 'guessed-new-id' },
  ])
  const events = await collect(translateMedia(binding, scribe, signal))
  assert.deepEqual(events.map(e => e.kind), ['preview', 'commit', 'uncertain'])
})

test('unrecognized Scribe errors cannot disclose private diagnostics or let a later commit through', async () => {
  for (const failure of [
    { message_type: 'billing_error' },
    { message_type: 'private_plan_error', error: 'private invoice' },
    { message_type: 'unknown', error: { message: 'private invoice' } },
  ]) {
    const { binding } = fixture('transcribe', [
      { ...failure, session: 'other' }, { ...failure, accountRef: 'B' }, { ...failure, turnId: 'Q' },
      oak, failure, elm,
    ])
    assert.deepEqual(await collect(translateMedia(binding, scribe, signal)), [
      { ...identity, kind: 'preview', seq: 0, segment: 's1', text: 'Oak' },
      { ...identity, kind: 'error', code: 'provider_error' },
    ])
  }
})

const chunk = { type: 'response.output_audio.delta', item_id: 'T', delta: 'AQI=' }
const heard = { ...identity, kind: 'audio', bytes: Uint8Array.of(1, 2) }

test('a failed or incomplete Realtime response ends the selected turn without forwarding its details', async () => {
  for (const [status, code] of [
    ['failed', 'response_failed'], ['incomplete', 'response_incomplete'], ['private status', 'response_failed'],
  ]) {
    for (const output of [undefined, [], [{ id: 'other' }, { id: 'T' }]]) {
      const response = { id: 'response-id', status, output, status_details: { error: 'private' } }
      const { binding } = fixture('converse', [chunk, { type: 'response.done', response }, chunk])
      assert.deepEqual(await collect(translateMedia(binding, chat, signal)), [heard, { ...identity, kind: 'error', code }])
    }
  }
})

test('only the selected Realtime item can end playback and completed turns stay complete', async () => {
  const failure = { type: 'response.done', response: { status: 'failed' } }
  const completed = { type: 'response.done', response: { status: 'completed', output: [{ id: 'T' }] } }
  const { binding } = fixture('converse', [
    { ...failure, session: 'other' }, { ...failure, turnId: 'Q' }, { ...failure, accountRef: 'B' },
    { ...failure, item_id: 'other' }, { ...failure, response: { status: 'failed', item_id: 'other' } },
    { ...failure, response: { status: 'failed', output: [{ id: 'other' }] } },
    { type: 'error', item_id: 'other' }, chunk, completed, failure, chunk,
  ])
  assert.deepEqual(await collect(translateMedia(binding, chat, signal)), [heard])
})

test('a cancelled response stops local playback without claiming confirmation', async () => {
  const { binding } = fixture('converse', [{ type: 'response.done', response: { status: 'cancelled' } }, chunk])
  assert.deepEqual(await collect(translateMedia(binding, chat, signal)), [
    { ...identity, kind: 'uncertain', code: 'cancelled', upstream: 'unknown' },
  ])
})

test('a malformed ending or explicit Realtime error cannot look like normal completion', async () => {
  for (const response of [undefined, null, {}, { status: 'completed', error: 'private' }]) {
    const { binding } = fixture('converse', [{ type: 'response.done', response }, chunk])
    assert.deepEqual(await collect(translateMedia(binding, chat, signal)), [
      { ...identity, kind: 'error', code: 'response_failed' },
    ])
  }
  const { binding } = fixture('converse', [{ type: 'conversation.item.input_audio_transcription.failed' }, chunk])
  assert.deepEqual(await collect(translateMedia(binding, chat, signal)), [
    { ...identity, kind: 'error', code: 'provider_error' },
  ])
})

test('a stopped stream without the selected completion does not certify the turn', async () => {
  for (const tail of [[], [{ type: 'response.done', response: { status: 'completed', output: [{ id: 'another' }] } }]]) {
    const { binding } = fixture('converse', [chunk, ...tail])
    assert.deepEqual(await collect(translateMedia(binding, chat, signal)), [
      heard, { ...identity, kind: 'uncertain', code: 'transport', upstream: 'unknown' },
    ])
  }
})

test('an ambiguous output list or nested failure cannot certify an item', async () => {
  for (const response of [
    { status: 'completed', output: new Array(1) },
    { status: 'completed', output: [null] },
    { status: 'completed', output: 'unreadable' },
    { status: 'completed', status_details: { error: { message: 'private' } } },
  ]) {
    const { binding } = fixture('converse', [chunk, { type: 'response.done', response }, chunk])
    assert.deepEqual(await collect(translateMedia(binding, chat, signal)), [heard, { ...identity, kind: 'error', code: 'response_failed' }])
  }
})
