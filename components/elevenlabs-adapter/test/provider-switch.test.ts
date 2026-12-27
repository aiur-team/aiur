import assert from 'node:assert/strict'
import test from 'node:test'
import { speak, type AudioSink, type SpeechSource } from '../../speech-synthesis/src/speak.ts'
import { applySegment, type Transcript } from '../../speech-transcription/src/segment.ts'
import { bindElevenLabs, type ProviderHost, type VoiceBinding, type VoiceSession } from '../src/bind.ts'
import { translateMedia, type MediaEvent } from '../src/media.ts'
import { readSubscription } from '../src/quota.ts'

const preview = {
  session: 'S1', provider: 'ElevenLabs', accountRef: 'A', purpose: 'speak', model: 'studio', voice: 'guide',
} as const
const conversation = {
  session: 'S2', provider: 'Realtime', accountRef: 'B', purpose: 'converse', model: 'live', voice: 'partner',
} as const
const note = { session: 'S3', provider: 'ElevenLabs', accountRef: 'A', purpose: 'transcribe', model: 'studio' } as const
const meter = { session: 'S4', provider: 'ElevenLabs', accountRef: 'B', purpose: 'quota', model: 'studio' } as const
const request = { id: 'preview', voice: 'guide', text: 'Build Elm.', maxBytes: 12, timeoutMs: 5000 }
const eight = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8)

type Transport = ReturnType<ProviderHost['open']>

// The simulated editor can change its selection in place. Grants name one immutable host session.
function retainSpeechSession(initial: VoiceSession) {
  const selected = { ...initial }
  const grants = new Map<string, VoiceSession>([[initial.session, initial]])
  const removed = new Set<VoiceSession['provider']>()
  const calls: VoiceSession[] = []
  const opened: VoiceSession[] = []
  const offers = [preview, conversation, note, meter]
  function bind(transport: Transport) {
    const host: ProviderHost = {
      session: selected.session,
      offers: offers.filter(offer => !removed.has(offer.provider)),
      authorize(route) {
        const grant = grants.get(route.session)
        return grant && !removed.has(route.provider) &&
          grant.accountRef === route.accountRef && grant.provider === route.provider &&
          grant.purpose === route.purpose && grant.model === route.model && grant.voice === route.voice
          ? 'allowed' : 'denied'
      },
      open(route) {
        opened.push({ ...route })
        return (input, signal) => {
          calls.push({ ...route })
          return transport(input, signal)
        }
      },
    }
    return bindElevenLabs(selected, host)
  }
  function use(transport: Transport) {
    const binding = bind(transport)
    assert.ok(typeof binding === 'object', String(binding))
    return binding
  }
  return {
    calls, opened, bind, use, grants, removed,
    select(next: VoiceSession) { Object.assign(selected, { voice: undefined }, next) },
  }
}

function speaker() {
  const frames: [string, ...number[]][] = []
  const stops: string[] = []
  const drains: string[] = []
  const sink: AudioSink = {
    kind: 'speaker', supports: () => true, stopTimeoutMs: 1000,
    write(id, bytes) { frames.push([id, ...bytes]) },
    async drain(id) { drains.push(id) },
    async abort(id) {
      stops.push(id)
      return true
    },
  }
  return { sink, frames, stops, drains }
}

function narration(binding: VoiceBinding, events: MediaEvent[]): SpeechSource {
  return {
    supports: input => binding.purpose === 'speak' && input.voice === binding.voice,
    async *stream({ id, text }, signal) {
      for await (const event of translateMedia(binding, { purpose: 'speak', text, turnId: id }, signal)) {
        events.push(event)
        if (event.kind !== 'audio') throw new Error('Narration did not complete')
        yield event.bytes
      }
    },
  }
}

test('an error after eight bytes cannot become successful narration', async () => {
  for (const status of [202, 429, '200']) {
    const editor = retainSpeechSession(preview)
    const output = speaker()
    const events: MediaEvent[] = []
    const binding = editor.use(async function* () {
      yield { status: 200, body: eight }
      yield { status, body: Uint8Array.of(99, 99) }
    })
    const result = await speak(request, narration(binding, events), output.sink, new AbortController().signal)
    assert.deepEqual(events.at(-1), { session: 'S1', turnId: 'preview', kind: 'error', code: 'response' })
    assert.deepEqual(result, { outcome: 'failed', upstream: 'unknown', local: 'silent', bytes: 8 })
    assert.deepEqual(output.frames, [['preview', ...eight]])
    assert.deepEqual(output.drains, [])
    assert.deepEqual(editor.calls, [preview])
  }
})

test('a new selection never redirects a pending preview or revives revoked audio', async () => {
  const otherAccount = { ...preview, session: 'S5', accountRef: 'B' }
  for (const selected of [preview, otherAccount, conversation]) {
    for (const loss of ['none', 'revoke', 'remove', 'revoke then remove', 'cancel']) {
      const editor = retainSpeechSession(preview)
      const waiting = Promise.withResolvers<void>()
      const switched = Promise.withResolvers<void>()
      const received = Promise.withResolvers<void>()
      const deliver = Promise.withResolvers<void>()
      const controller = new AbortController()
      const output = speaker()
      const events: MediaEvent[] = []
      const binding = editor.use(async function* (_, stop) {
        stop.addEventListener('abort', () => deliver.resolve(), { once: true })
        yield { status: 200, body: eight.subarray(0, 4) }
        waiting.resolve()
        await switched.promise
        yield { status: 206, body: eight.subarray(4), accountRef: 'A', session: 'S1' }
        received.resolve()
        await deliver.promise
        yield { status: 206, body: Uint8Array.of(9, 10), accountRef: 'A', session: 'S1', turnId: 'preview' }
      })
      const playing = speak(request, narration(binding, events), output.sink, controller.signal)
      await waiting.promise
      assert.deepEqual(output.frames, [['preview', 1, 2, 3, 4]])
      editor.select(selected)
      switched.resolve()
      const continued = await Promise.race([received.promise.then(() => true), playing.then(() => false)])
      assert.ok(continued, 'Default change retired A')
      const accepted = [['preview', 1, 2, 3, 4], ['preview', 5, 6, 7, 8]]
      assert.deepEqual(output.frames, accepted)
      assert.deepEqual(events.map(event => event.session), ['S1', 'S1'])
      if (loss === 'revoke' || loss === 'revoke then remove') editor.grants.delete('S1')
      if (loss === 'remove' || loss === 'revoke then remove') editor.removed.add('ElevenLabs')
      if (loss === 'cancel') controller.abort()
      deliver.resolve()
      const result = await playing
      // Local silence can be acknowledged before the transport releases its cancelled read.
      await new Promise(resolve => setImmediate(resolve))
      assert.deepEqual(editor.opened, [preview])
      assert.deepEqual(editor.calls, [preview])
      if (loss === 'none') {
        assert.deepEqual(output.frames, [...accepted, ['preview', 9, 10]])
        assert.deepEqual(result, { outcome: 'complete', upstream: 'ended', local: 'silent', bytes: 10 })
        assert.deepEqual(output.drains, ['preview'])
      } else {
        assert.deepEqual(output.frames, accepted)
        assert.deepEqual(output.stops, ['preview'])
        assert.deepEqual(output.drains, [])
        assert.deepEqual(events.at(-1), {
          session: 'S1', turnId: 'preview', kind: 'uncertain', upstream: 'unknown',
          code: loss === 'cancel' ? 'cancelled' : 'transport',
        })
        assert.deepEqual(result, {
          outcome: loss === 'cancel' ? 'cancelled' : 'failed', upstream: 'unknown', local: 'silent', bytes: 8,
        })
      }
    }
  }
})

async function collect<T>(events: AsyncIterable<T>) {
  const seen: T[] = []
  for await (const event of events) seen.push(event)
  return seen
}

test('a lost reply on A cannot resubmit to Realtime B or leak bytes into a fresh conversation', async () => {
  const editor = retainSpeechSession(preview)
  const output = speaker()
  const events: MediaEvent[] = []
  const signal = new AbortController().signal
  const onA: string[] = []
  const binding = editor.use(async function* (input) {
    if (input.purpose === 'speak') onA.push(input.text)
    yield { status: 200, body: eight }
    throw new Error('private transport diagnostic')
  })
  const result = await speak(request, narration(binding, events), output.sink, signal)
  assert.deepEqual(result, { outcome: 'failed', local: 'silent', upstream: 'unknown', bytes: 8 })
  assert.deepEqual(events, [
    { kind: 'audio', session: 'S1', turnId: 'preview', bytes: eight },
    { kind: 'uncertain', session: 'S1', turnId: 'preview', code: 'transport', upstream: 'unknown' },
  ])
  editor.select(conversation)
  editor.grants.delete('S1')
  editor.removed.add('ElevenLabs')
  const onB: (string | Uint8Array)[] = []
  const realtime: Transport = async function* (input) {
    if (input.purpose === 'converse') for await (const item of input.input) onB.push(item)
    // Replay the old bytes with each individual identity mismatch, even under B's item ID.
    const late = { type: 'response.output_audio.delta', item_id: 'fresh', delta: 'AQIDBAUGBwg=' }
    yield { ...late, accountRef: 'A' }
    yield { ...late, session: 'S1' }
    yield { ...late, turnId: 'preview' }
    yield { ...late, session: 'S2', turnId: 'fresh', accountRef: 'B', delta: 'FQA=' }
    yield { type: 'response.done', response: { status: 'completed', output: [{ id: 'fresh' }] } }
  }
  assert.equal(editor.bind(realtime), 'denied')
  assert.deepEqual(onA, ['Build Elm.'])
  assert.deepEqual(editor.calls, [preview])
  assert.deepEqual(editor.opened, [preview])

  editor.grants.set('S2', conversation)
  const chat = editor.use(realtime)
  const attempt = translateMedia(chat, { purpose: 'speak', turnId: 'preview', text: request.text }, signal)
  assert.deepEqual(await collect(attempt), [{ session: 'S2', turnId: 'preview', kind: 'error', code: 'unsupported' }])
  assert.equal(await readSubscription(chat, { signal, now: () => 10 }), 'unsupported')
  assert.deepEqual(editor.calls, [preview])

  async function* question() { yield 'Fresh question.' }
  const fresh = translateMedia(chat, { purpose: 'converse', turnId: 'fresh', input: question() }, signal)
  assert.deepEqual(await collect(fresh), [
    { session: 'S2', turnId: 'fresh', kind: 'audio', bytes: Uint8Array.of(21, 0) },
  ])
  assert.deepEqual(onB, ['Fresh question.'])
  assert.deepEqual(editor.calls, [preview, conversation])

  editor.removed.add('Realtime')
  for (const selection of [conversation, preview, note, meter]) {
    editor.select(selection)
    assert.equal(editor.bind(realtime), 'unsupported')
  }
  const native: SpeechSource = {
    supports: input => input.voice === 'local',
    async *stream() { yield Uint8Array.of(31, 0) },
  }
  const next = await speak({ ...request, id: 'native', voice: 'local' }, native, output.sink, signal)
  assert.deepEqual(next, { outcome: 'complete', local: 'silent', upstream: 'ended', bytes: 2 })
  assert.deepEqual(output.frames, [['preview', ...eight], ['native', 31, 0]])
  assert.deepEqual(output.drains, ['native'])
  assert.deepEqual(editor.opened, [preview, conversation])
  assert.deepEqual(editor.calls, [preview, conversation])
  assert.equal(result.upstream, 'unknown')
})

test('a switched dictation stays on A and revocation fences the next input chunk', async () => {
  const editor = retainSpeechSession(note)
  const uploaded: number[][] = []
  const binding = editor.use(async function* (input) {
    if (input.purpose !== 'transcribe') return
    for await (const chunk of input.audio) {
      uploaded.push([...chunk])
      const first = uploaded.length === 1
      yield {
        session: 'S3', accountRef: 'A', segment: 's1', seq: uploaded.length,
        message_type: first ? 'final_transcript' : 'committed_transcript',
        text: first ? 'Oak' : 'Elm',
      }
    }
  })
  async function* microphone() {
    yield Uint8Array.of(1, 2)
    editor.select({ ...note, session: 'later', accountRef: 'B' })
    yield Uint8Array.of(3, 4)
    editor.select(conversation)
    editor.grants.delete('S3')
    yield Uint8Array.of(5, 6)
  }
  const signal = new AbortController().signal
  const events = translateMedia(binding, { purpose: 'transcribe', turnId: 'note', audio: microphone() }, signal)
  let draft: Transcript = { session: 'S3', next: 1, committed: [], preview: null }
  const seen: MediaEvent[] = []
  for await (const event of events) {
    seen.push(event)
    if (event.kind !== 'preview' && event.kind !== 'commit') continue
    const result = applySegment(draft, event)
    assert.ok(typeof result === 'object')
    draft = result.state
    if (event.kind === 'preview') assert.deepEqual(draft.committed, [])
  }
  assert.deepEqual(seen.map(event => event.kind), ['preview', 'commit', 'uncertain'])
  assert.deepEqual(seen.at(-1), { session: 'S3', turnId: 'note', kind: 'uncertain', code: 'transport', upstream: 'unknown' })
  assert.deepEqual(draft.committed, [{ segment: 's1', text: 'Elm' }])
  assert.deepEqual(uploaded, [[1, 2], [3, 4]])
  assert.deepEqual(editor.calls, [note])
})

test('one requested subscription reading stays on B and removing the adapter leaves no poller', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  for (const scenario of ['known', 'missing', 'malformed', 'revoked', 'removed']) {
    const editor = retainSpeechSession(meter)
    const received = Promise.withResolvers<void>()
    const finish = Promise.withResolvers<void>()
    const read: Transport = async function* () {
      const used = scenario === 'malformed' ? 'private invalid value' : 25_000
      const body = scenario === 'missing' ? {} : { character_count: used, character_limit: 100_000 }
      yield { accountRef: 'B', session: 'S4', status: 200, body }
      received.resolve()
      await finish.promise
    }
    const pending = readSubscription(editor.use(read), { signal: new AbortController().signal, now: () => 10 })
    await received.promise
    editor.select({ ...meter, session: 'later', accountRef: 'A' })
    if (scenario === 'revoked') editor.grants.delete('S4')
    if (scenario === 'removed') editor.removed.add('ElevenLabs')
    finish.resolve()
    const result = await pending
    if (scenario === 'revoked' || scenario === 'removed') assert.equal(result, 'denied')
    else {
      assert.ok(typeof result === 'object')
      assert.deepEqual([result.accountRef, result.session, result.observed], ['B', 'S4', 10])
      assert.equal(result.remaining, scenario === 'known' ? 75_000 : null)
      assert.equal(result.used, scenario === 'known' ? 25_000 : null)
    }
    editor.removed.add('ElevenLabs')
    assert.equal(editor.bind(read), 'unsupported')
    t.mock.timers.tick(3_600_000)
    assert.deepEqual(editor.opened, [meter])
    assert.deepEqual(editor.calls, [meter])
  }
})
