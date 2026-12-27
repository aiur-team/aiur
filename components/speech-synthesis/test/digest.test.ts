import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { bindComposer } from '../../conversation-widget/src/bind.ts'
import { speak, type AudioSink, type SpeechSource, type Utterance } from '../src/speak.ts'
import { wavSink } from '../src/wav.ts'

const a = { id: 'A', text: 'Build Elm passed.', voice: 'fixture', maxBytes: 12, timeoutMs: 10 }
const b = { ...a, id: 'B', text: 'Review Oak next.' }

function samples(id: string) {
  return id === 'A' ? Uint8Array.of(11, 0, 12, 0) : Uint8Array.of(21, 0, 22, 0)
}

function clock() {
  const timers = new Map<() => void, number>()
  let time = 0
  return {
    now: () => time,
    after(ms: number, fire: () => void) {
      timers.set(fire, time + ms)
      return () => { timers.delete(fire) }
    },
    advance(to: number) {
      assert.ok(to >= time)
      time = to
      for (const [fire, at] of [...timers]) if (at <= time && timers.has(fire)) fire()
    },
    timers,
  }
}

// Simulated provider. A's late chunk and natural end are independent of the cancellation receipt.
function delayedSource(firstPending = false, confirmsCancel = false) {
  const waiting = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const returned = Promise.withResolvers<void>()
  const started: Utterance[] = []
  const events: string[] = []
  const source: SpeechSource = {
    supports: () => true,
    async *stream(request, signal, acknowledge) {
      started.push(request)
      if (request.id === 'B') {
        yield samples(request.id)
        return
      }
      signal.addEventListener('abort', () => {
        events.push('cancel requested')
        if (confirmsCancel) acknowledge('cancelled')
      })
      if (!firstPending) yield samples(request.id)
      waiting.resolve()
      await resume.promise
      try {
        events.push('late frame')
        yield Uint8Array.of(19, 0)
      } finally {
        events.push('end')
        acknowledge('ended')
        returned.resolve()
      }
    },
  }
  async function deliverLate() {
    resume.resolve()
    await returned.promise
    assert.deepEqual(events, ['cancel requested', 'late frame', 'end'])
  }
  return { source, started, waiting: waiting.promise, deliverLate }
}

function drainGate() {
  return { entered: Promise.withResolvers<void>(), quiet: Promise.withResolvers<void>() }
}

// Pull PCM16 samples from the simulated speaker independently of accepting writes.
function interruptPlayback(source: SpeechSource) {
  const time = clock()
  const controller = new AbortController()
  const stop = Promise.withResolvers<boolean>()
  const queue: { id: string, sample: number }[] = []
  const trace: [number, string, string, number?][] = []
  const writes: string[] = []
  const first = drainGate()
  const second = drainGate()
  const sink: AudioSink = {
    kind: 'speaker', stopTimeoutMs: 2, supports: () => true,
    write(id, frame) {
      writes.push(id)
      const data = new DataView(frame.buffer, frame.byteOffset, frame.byteLength)
      for (let i = 0; i < frame.byteLength; i += 2) queue.push({ id, sample: data.getInt16(i, true) })
    },
    abort(id) {
      trace.push([time.now(), 'stop', id])
      return stop.promise
    },
    drain(id) {
      const gate = id === 'A' ? first : second
      gate.entered.resolve()
      return gate.quiet.promise
    },
  }
  function playOne() {
    const item = queue.shift()
    assert.ok(item)
    trace.push([time.now(), 'sample', item.id, item.sample])
  }
  function answerStop(accepted: boolean) {
    if (accepted) {
      queue.length = 0
      trace.push([time.now(), 'quiet', 'A'])
    }
    stop.resolve(accepted)
    return stop.promise
  }
  const playing = speak(a, source, sink, controller.signal, time)
  const next = () => speak(b, source, sink, new AbortController().signal, time)
  async function checkBlocked() {
    const outcome = await Promise.race([
      next().then(result => result.outcome),
      second.entered.promise.then(() => 'B reached speaker'),
    ])
    assert.equal(outcome, 'unsupported')
  }
  return { time, controller, playing, playOne, next, first, second, queue, writes, trace, answerStop, checkBlocked }
}

test('only B reaches the simulated speaker after stop acknowledgement across 24 callback orderings', async () => {
  for (const pending of [false, true]) for (const confirms of [false, true]) {
    for (const delay of [0, 1]) for (const lateAt of [0, 1, 2]) {
      const script = delayedSource(pending, confirms)
      const reader = interruptPlayback(script.source)
      await script.waiting
      if (!pending) reader.playOne()
      reader.time.advance(1)
      reader.controller.abort()
      await reader.checkBlocked()
      assert.deepEqual(script.started, [a])
      reader.time.advance(1 + delay)
      await reader.answerStop(true)
      const stopped = await reader.playing
      const expected = {
        outcome: 'cancelled', bytes: pending ? 0 : 4, local: 'silent', upstream: confirms ? 'cancelled' : 'unknown',
      }
      assert.deepEqual(stopped, expected)
      let completed = false
      const next = reader.next().then(result => {
        completed = true
        return result
      })
      await reader.second.entered.promise
      reader.time.advance(3)
      for (let pulled = 0; pulled <= 2; pulled++) {
        if (pulled === lateAt) await script.deliverLate()
        if (pulled < 2) reader.playOne()
      }
      assert.equal(completed, false)
      assert.deepEqual(reader.queue, [])
      reader.second.quiet.resolve()
      assert.deepEqual(await next, { outcome: 'complete', bytes: 4, local: 'silent', upstream: 'ended' })
      assert.deepEqual(reader.trace, [
        ...(pending ? [] : [[0, 'sample', 'A', 11]]),
        [1, 'stop', 'A'], [1 + delay, 'quiet', 'A'],
        [3, 'sample', 'B', 21], [3, 'sample', 'B', 22],
      ])
      assert.deepEqual(reader.writes, pending ? ['B'] : ['A', 'B'])
      assert.deepEqual(script.started, [a, b])
      assert.deepEqual(stopped, expected)
      assert.equal(reader.time.timers.size, 0)
    }
  }
})

async function hearNext(reader: ReturnType<typeof interruptPlayback>) {
  const reading = reader.next()
  await reader.second.entered.promise
  reader.playOne()
  reader.playOne()
  assert.deepEqual(reader.queue, [])
  reader.second.quiet.resolve()
  assert.deepEqual(await reading, { outcome: 'complete', local: 'silent', bytes: 4, upstream: 'ended' })
  assert.deepEqual(reader.trace.slice(-2).map(event => event.slice(2)), [['B', 21], ['B', 22]])
}

test('a refused or overdue stop blocks B even if the provider confirms cancellation', async () => {
  for (const confirms of [false, true]) for (const refusal of [false, true]) {
    const script = delayedSource(false, confirms)
    const reader = interruptPlayback(script.source)
    await script.waiting
    reader.playOne()
    reader.time.advance(1)
    reader.controller.abort()
    assert.deepEqual(reader.trace.at(-1), [1, 'stop', 'A'])
    assert.deepEqual([...reader.time.timers.values()], [3])
    if (refusal) await reader.answerStop(false)
    else reader.time.advance(3)
    const result = await reader.playing
    const expected = {
      outcome: 'failed', bytes: 4, local: 'unknown', upstream: confirms ? 'cancelled' : 'unknown',
    }
    assert.deepEqual(result, expected)
    assert.equal(reader.time.now(), refusal ? 1 : 3)
    await reader.checkBlocked()
    // A provider-only check could start B with sample 12 still queued.
    reader.playOne()
    assert.deepEqual(reader.trace.at(-1), [reader.time.now(), 'sample', 'A', 12])
    await script.deliverLate()
    await reader.checkBlocked()
    assert.deepEqual(script.started, [a])
    if (!refusal) {
      await reader.answerStop(true)
      await hearNext(reader)
    }
    assert.deepEqual(result, expected)
    assert.equal(reader.time.timers.size, 0)
  }
})

function narration(): SpeechSource {
  return {
    supports: () => true,
    async *stream(request) { yield samples(request.id) },
  }
}

test('a matching terminal drain after stop refusal releases the same speaker for B', async () => {
  const reader = interruptPlayback(narration())
  await reader.first.entered.promise
  reader.playOne()
  reader.controller.abort()
  await reader.answerStop(false)
  const failed = await reader.playing
  assert.deepEqual(failed, { outcome: 'failed', local: 'unknown', upstream: 'ended', bytes: 4 })
  await reader.checkBlocked()
  reader.playOne()
  await reader.checkBlocked()
  reader.first.quiet.resolve()
  await reader.first.quiet.promise
  await hearNext(reader)
  assert.deepEqual(reader.writes, ['A', 'B'])
  assert.equal(failed.local, 'unknown')
})

function temporaryFile(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'digest-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'digest.wav')
  return { dir, path, sink: wavSink(path, 16_000) }
}

test('interrupt the same digest on speaker and file while the typed conversation stays editable', async t => {
  for (const outcome of ['cancelled', 'limit']) {
    const { dir, path, sink } = temporaryFile(t)
    const input = Object.assign(new EventTarget(), { value: '' })
    let sends = 0
    const composer = bindComposer({
      input, drafts: new Map(), scope: { account: 'reader', project: 'garden', thread: 'digest' },
      async onSend() {
        sends++
        return false
      },
    })
    t.after(composer.dispose)
    const previous = await speak(b, narration(), sink, new AbortController().signal, clock())
    assert.equal(previous.outcome, 'complete')
    const original = readFileSync(path)
    assert.deepEqual([...original.subarray(44)], [21, 0, 22, 0])

    const playback = delayedSource()
    const save = delayedSource()
    const reader = interruptPlayback(playback.source)
    const saving = speak(a, save.source, sink, reader.controller.signal, reader.time)
    await Promise.all([playback.waiting, save.waiting])
    assert.deepEqual(playback.started, [a])
    assert.deepEqual(save.started, [a])
    assert.equal(readdirSync(dir).length, 2)
    assert.deepEqual(readFileSync(path), original)
    reader.playOne()
    if (outcome === 'cancelled') reader.controller.abort()
    else reader.time.advance(a.timeoutMs)
    input.value = 'Please hold the next review.'
    input.dispatchEvent(new Event('input'))
    assert.equal(composer.state.text, input.value)
    await reader.answerStop(true)
    assert.deepEqual(await reader.playing, { outcome, upstream: 'unknown', local: 'silent', bytes: 4 })
    assert.deepEqual(await saving, { outcome, upstream: 'unknown', local: 'file-only', bytes: 4 })
    assert.deepEqual(readdirSync(dir), ['digest.wav'])
    await hearNext(reader)
    await Promise.all([playback.deliverLate(), save.deliverLate()])
    assert.deepEqual(reader.writes, ['A', 'B'])
    assert.deepEqual(readFileSync(path), original)
    assert.deepEqual(readdirSync(dir), ['digest.wav'])
    assert.equal(composer.state.text, 'Please hold the next review.')
    assert.equal(sends, 0)
  }
})

test('after the WAV is published, a stalled receipt requires reconciliation before the next save', async t => {
  for (const stall of [false, true]) {
    const { dir, path, sink } = temporaryFile(t)
    const published = Promise.withResolvers<void>()
    const receipt = Promise.withResolvers<void>()
    const publish = sink.drain
    sink.drain = async (id, signal) => {
      await publish(id, signal)
      if (id === 'A') {
        published.resolve()
        await receipt.promise
      }
    }
    const time = clock()
    const controller = new AbortController()
    const writing = speak(a, narration(), sink, controller.signal, time)
    const saveNext = () => speak(b, narration(), sink, new AbortController().signal, time)
    await published.promise
    controller.abort()
    if (stall) time.advance(sink.stopTimeoutMs)
    else receipt.resolve()
    const result = await writing
    assert.deepEqual(result, {
      outcome: stall ? 'failed' : 'complete', bytes: 4, upstream: 'ended', local: stall ? 'unknown' : 'file-only',
    })
    assert.deepEqual([...readFileSync(path).subarray(44)], [11, 0, 12, 0])
    if (stall) {
      assert.equal((await saveNext()).outcome, 'unsupported')
      receipt.resolve()
      await new Promise(resolve => setImmediate(resolve))
      assert.equal(result.local, 'unknown')
    }
    assert.equal((await saveNext()).outcome, 'complete')
    assert.deepEqual([...readFileSync(path).subarray(44)], [21, 0, 22, 0])
    assert.deepEqual(readdirSync(dir), ['digest.wav'])
  }
})
