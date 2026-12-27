import assert from 'node:assert/strict'
import test from 'node:test'
import { bindElevenLabs, type ProviderHost, type VoiceSelection, type VoiceSession } from './bind.ts'

const speech = { provider: 'ElevenLabs', model: 'studio', purpose: 'speak' } as const
const quota = { ...speech, purpose: 'quota' } as const
const scribe = { ...speech, purpose: 'transcribe' } as const
const live = { provider: 'Realtime', model: 'live', purpose: 'converse' } as const
const selected = { accountRef: 'A', model: 'studio', purpose: 'speak' } as const
const signal = new AbortController().signal

async function collect(frames: AsyncIterable<unknown>) {
  const results = []
  for await (const frame of frames) results.push(frame)
  return results
}

function fixture() {
  const opened: VoiceSession[] = []
  const calls: VoiceSession[] = []
  const host: ProviderHost = {
    session: 'S1', offers: [speech, scribe, quota, live],
    authorize: route => {
      const account = route.purpose === 'speak' || route.purpose === 'transcribe' ? 'A' : 'B'
      return account === route.accountRef ? 'allowed' : 'denied'
    },
    open(route) {
      opened.push(route)
      return async function* (input, cancellation) {
        assert.equal(cancellation, signal)
        assert.equal(input.purpose, route.purpose)
        calls.push(route)
        yield { session: route.session, accountRef: route.accountRef }
      }
    },
  }
  return { host, opened, calls }
}

test('an absent account, a speech-only grant for quota and an unsupported model open nothing', () => {
  const { host, opened, calls } = fixture()
  assert.equal(bindElevenLabs({ ...selected, accountRef: null }, host), 'unconfigured')
  assert.equal(bindElevenLabs({ ...selected, purpose: 'quota' }, host), 'denied')
  assert.equal(bindElevenLabs({ ...selected, model: 'absent' }, host), 'unsupported')
  assert.equal(bindElevenLabs({ accountRef: 'A', purpose: 'speak' }, host), 'unsupported')
  assert.equal(bindElevenLabs({ ...selected, accountRef: 'B' }, host), 'denied')
  assert.deepEqual(opened, [])
  assert.deepEqual(calls, [])
})

test('A can explicitly request speech without activating another capability', async () => {
  const { host, opened, calls } = fixture()
  const result = bindElevenLabs(selected, host)
  if (typeof result === 'string') assert.fail(result)
  assert.equal(result.purpose, 'speak')
  assert.deepEqual(Object.keys(result.port), ['speak'])
  assert.deepEqual(opened, [{ ...speech, accountRef: 'A', session: 'S1' }])
  assert.equal(calls.length, 0)
  const frames = await collect(result.port.speak('preview', signal))
  assert.deepEqual(frames, [{ session: 'S1', accountRef: 'A' }])
  assert.deepEqual(calls, opened)
})

test('an explicit host Realtime conversation never makes its model a standalone speech or quota port', async () => {
  const { host, opened, calls } = fixture()
  const chat = { ...live, accountRef: 'B' }
  for (const purpose of ['transcribe', 'speak', 'quota'] as const) {
    const overbroad = { ...host, offers: [...host.offers, { ...live, purpose }], authorize: () => 'allowed' as const }
    assert.equal(bindElevenLabs({ ...chat, purpose }, overbroad), 'unsupported')
  }
  assert.equal(bindElevenLabs({ ...chat, provider: 'ElevenLabs' }, host), 'unsupported')
  assert.equal(bindElevenLabs({ ...chat, accountRef: 'A' }, host), 'denied')
  assert.deepEqual(opened, [])
  const conversation = bindElevenLabs(chat, host)
  if (typeof conversation === 'string') assert.fail(conversation)
  assert.equal(conversation.purpose, 'converse')
  assert.deepEqual(Object.keys(conversation.port), ['converse'])
  async function* messages() { yield 'synthetic text' }
  assert.deepEqual(await collect(conversation.port.converse(messages(), signal)), [{ session: 'S1', accountRef: 'B' }])
  assert.deepEqual(calls, [{ ...chat, session: 'S1' }])
  assert.deepEqual(opened, calls)
})

test('quota and transcription are available independently and only on explicit use', async () => {
  const { host, calls } = fixture()
  const reader = bindElevenLabs({ ...quota, accountRef: 'B' }, { ...host, offers: [quota] })
  const recognizer = bindElevenLabs({ ...scribe, accountRef: 'A' }, { ...host, session: 'S2', offers: [scribe] })
  assert.equal(bindElevenLabs(selected, { ...host, offers: [scribe] }), 'unsupported')
  if (typeof reader === 'string') assert.fail(reader)
  if (typeof recognizer === 'string') assert.fail(recognizer)
  assert.equal(reader.purpose, 'quota')
  assert.equal(recognizer.purpose, 'transcribe')
  assert.equal(calls.length, 0)
  async function* empty(): AsyncGenerator<Uint8Array> {}
  await collect(recognizer.port.transcribe(empty(), signal))
  await collect(reader.port.read(signal))
  assert.deepEqual(calls, [
    { ...scribe, accountRef: 'A', session: 'S2' },
    { ...quota, accountRef: 'B', session: 'S1' },
  ])
})

test('changing the default cannot mutate the selected session, voice or submitted operation', async () => {
  const { host, opened, calls } = fixture()
  const offered = { ...speech, voice: 'guide' }
  const input = { ...selected, voice: 'guide', extra: 'private-marker' }
  const server = { ...host, offers: [offered] }
  assert.equal(bindElevenLabs({ ...input, voice: 'other' }, server), 'unsupported')
  assert.equal(bindElevenLabs(selected, server), 'unsupported')
  const result = bindElevenLabs(input, server)
  if (typeof result === 'string') assert.fail(result)
  assert.equal(result.purpose, 'speak')
  assert.equal(Object.isFrozen(result), true)
  assert.equal(Object.isFrozen(result.port), true)
  assert.equal(Object.isFrozen(opened[0]), true)
  server.session = 'S2'
  server.open = () => assert.fail('opened a substitute transport')
  offered.voice = 'other'
  Object.assign(input, { purpose: 'quota', accountRef: 'B', model: 'replacement' })
  await collect(result.port.speak('fixture', signal))
  assert.deepEqual(calls, [{ ...speech, accountRef: 'A', voice: 'guide', session: 'S1' }])
  assert.deepEqual(opened, calls)
  assert.equal(JSON.stringify(result).includes('private-marker'), false)
})

test('one exact grant is required before opening, and revocation before use prevents submission', async () => {
  const { host, opened, calls } = fixture()
  const selectedSession = { ...speech, accountRef: 'A', session: 'S1' }
  let allowed = true
  host.authorize = route => {
    assert.deepEqual(route, selectedSession)
    return allowed ? 'allowed' : 'denied'
  }
  for (const invalid of [null, '', '  ']) {
    assert.equal(bindElevenLabs({ ...selected, accountRef: invalid }, host), 'unconfigured')
    assert.equal(bindElevenLabs({ ...selected, model: invalid }, host), 'unsupported')
  }
  assert.equal(bindElevenLabs(selected, { ...host, authorize: () => 'unconfigured' }), 'unconfigured')
  assert.equal(bindElevenLabs(selected, { ...host, authorize: () => { throw new Error('offline') } }), 'denied')
  assert.equal(bindElevenLabs(selected, { ...host, session: '' }), 'unconfigured')
  assert.deepEqual(opened, [])
  const bound = bindElevenLabs(selected, host)
  if (typeof bound === 'string') assert.fail(bound)
  assert.equal(bound.purpose, 'speak')
  allowed = false
  assert.equal(bindElevenLabs(selected, host), 'denied')
  await assert.rejects(collect(bound.port.speak('private', signal)), /denied/)
  assert.deepEqual(opened, [selectedSession])
  assert.deepEqual(calls, [])
})

test('a late frame after revocation is suppressed and closes the original stream', async () => {
  const waiting = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const { host, calls } = fixture()
  let authorized = true
  let closed = false
  host.authorize = () => authorized ? 'allowed' : 'denied'
  host.open = route => async function* () {
    calls.push(route)
    try {
      waiting.resolve()
      await release.promise
      yield { text: 'late' }
    } finally {
      closed = true
    }
  }
  const result = bindElevenLabs(selected, host)
  if (typeof result === 'string') assert.fail(result)
  assert.equal(result.purpose, 'speak')
  const received: unknown[] = []
  const read = async () => {
    for await (const frame of result.port.speak('preview', signal)) received.push(frame)
  }
  const consuming = read()
  await waiting.promise
  authorized = false
  release.resolve()
  await assert.rejects(consuming, /denied/)
  assert.deepEqual(received, [])
  assert.equal(closed, true)
  assert.deepEqual(calls, [{ ...speech, accountRef: 'A', session: 'S1' }])
})

test('a cancelled submission and a lost reply never trigger another provider call', async () => {
  const { host, calls } = fixture()
  const aborted = bindElevenLabs(selected, host)
  if (typeof aborted === 'string') assert.fail(aborted)
  assert.equal(aborted.purpose, 'speak')
  await assert.rejects(collect(aborted.port.speak('stopped', AbortSignal.abort())), /cancelled/)
  assert.equal(calls.length, 0)

  host.open = route => async function* () {
    calls.push(route)
    yield { sequence: 1 }
    throw new Error('private-marker')
  }
  const active = bindElevenLabs(selected, { ...host, session: 'S2' })
  if (typeof active === 'string') assert.fail(active)
  assert.equal(active.purpose, 'speak')
  const first = active.port.speak('preview', signal)[Symbol.asyncIterator]()
  assert.deepEqual(await first.next(), { value: { sequence: 1 }, done: false })
  await assert.rejects(first.next(), { message: 'Voice transport failed' })
  await assert.rejects(collect(active.port.speak('again', signal)), /already used/)
  assert.deepEqual(calls, [{ ...speech, accountRef: 'A', session: 'S2' }])
})

for (const reason of ['cancelled', 'denied']) {
  test('a delayed transport stopped by the host is ' + reason + ', without a provider error', async () => {
    const { host, calls } = fixture()
    const started = Promise.withResolvers<void>()
    const paused = Promise.withResolvers<void>()
    const controller = new AbortController()
    host.open = route => async function* (_, signal) {
      calls.push(route)
      signal.addEventListener('abort', () => paused.reject(signal.reason), { once: true })
      started.resolve()
      await paused.promise
      yield { unexpected: true }
    }
    const binding = bindElevenLabs(selected, host)
    if (typeof binding === 'string') assert.fail(binding)
    assert.equal(binding.purpose, 'speak')
    const pending = collect(binding.port.speak('hello', controller.signal))
    await started.promise
    if (reason === 'cancelled') controller.abort()
    else {
      host.authorize = () => 'denied'
      paused.reject(new Error('private host reason'))
    }
    await assert.rejects(pending, { message: 'Voice session ' + reason })
    assert.equal(calls.length, 1)
  })
}

test('384 selections match the host grant list. Only eight open a transport', () => {
  const grants = [
    ['A', 'ElevenLabs', 'studio', 'speak'],
    ['A', 'ElevenLabs', 'studio', 'transcribe'],
    ['B', 'ElevenLabs', 'studio', 'quota'],
    ['B', 'Realtime', 'live', 'converse'],
  ]
  let count = 0
  let bound = 0
  function check(input: VoiceSelection, consent: boolean, session: string) {
    const { host, opened, calls } = fixture()
    const server: ProviderHost = {
      ...host, session, authorize: route => consent ? host.authorize(route) : 'denied',
    }
    const { accountRef, provider, model, purpose } = input
    const eligible = consent && grants.some(([a, p, m, op]) =>
      accountRef === a && provider === p && model === m && purpose === op)
    const result = bindElevenLabs(input, server)
    assert.equal(typeof result === 'object', eligible)
    assert.deepEqual(opened, eligible ? [{ ...input, session }] : [])
    assert.deepEqual(calls, [])
    count++
    bound += opened.length
  }

  for (const provider of ['ElevenLabs', 'Realtime'] as const) {
    for (const accountRef of ['A', 'B', null]) {
      for (const model of ['studio', 'live', 'absent', null]) {
        for (const purpose of ['transcribe', 'speak', 'converse', 'quota'] as const) {
          for (const consent of [true, false]) {
            check({ provider, accountRef, model, purpose }, consent, 'S1')
            check({ provider, accountRef, model, purpose }, consent, 'S2')
          }
        }
      }
    }
  }
  assert.deepEqual([count, bound], [384, 8])
})

test('a delayed conversation input must not reach the transport after consent ends', async () => {
  const { host } = fixture()
  const sent: unknown[] = []
  let permitted = true
  host.authorize = () => permitted ? 'allowed' : 'denied'
  host.open = () => async function* (message) {
    assert.equal(message.purpose, 'converse')
    for await (const text of message.input) sent.push(text)
  }
  const result = bindElevenLabs({ ...live, accountRef: 'B' }, host)
  if (typeof result === 'string') assert.fail(result)
  assert.equal(result.purpose, 'converse')
  async function* messages() {
    yield 'allowed'
    permitted = false
    yield 'late'
  }
  await assert.rejects(collect(result.port.converse(messages(), signal)), /denied/)
  assert.deepEqual(sent, ['allowed'])
})

test('delayed consent for the old session cannot authorize a replacement or a different model', () => {
  const { host, opened } = fixture()
  const consent = { ...speech, accountRef: 'A', session: 'S1' }
  host.authorize = route => route.session === consent.session && route.provider === consent.provider &&
    route.model === consent.model && route.accountRef === consent.accountRef &&
    route.purpose === consent.purpose && route.voice === undefined ? 'allowed' : 'denied'
  assert.equal(bindElevenLabs(selected, { ...host, session: 'S2' }), 'denied')
  const replacement = { ...speech, model: 'replacement' }
  assert.equal(bindElevenLabs({ ...selected, model: 'replacement' }, { ...host, offers: [replacement] }), 'denied')
  assert.equal(bindElevenLabs({ ...selected, purpose: 'transcribe' }, host), 'denied')
  assert.deepEqual(opened, [])
  assert.equal(typeof bindElevenLabs(selected, host), 'object')
  assert.deepEqual(opened, [consent])
})
