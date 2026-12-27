import assert from 'node:assert/strict'
import test from 'node:test'
import { speak, type AudioSink, type SpeechSource, type Utterance } from './speak.ts'

const input: Utterance = { id: 'A', text: '  Read  A & B.\n', voice: 'narrator', maxBytes: 12, timeoutMs: 10 }

// Simulated host, source and output. Move time without firing to exercise delayed timers.
function fixture(sizes: number[] = []) {
  const timers = new Map<() => void, number>()
  const clock = {
    time: 0,
    now() { return this.time },
    after(ms: number, callback: () => void) {
      timers.set(callback, this.time + ms)
      return () => { timers.delete(callback) }
    },
    advance(time: number) {
      this.time = time
      for (const [fire, at] of [...timers]) if (at <= time) fire()
    },
  }
  const controller = new AbortController()
  const starts: Utterance[] = []
  const writes: [string, number][] = []
  const drains: string[] = []
  const stops: string[] = []
  const source: SpeechSource = {
    supports: request => request.voice === 'narrator',
    async *stream(request) {
      starts.push(request)
      for (const size of sizes) yield new Uint8Array(size)
    },
  }
  const sink: AudioSink = {
    kind: 'speaker', stopTimeoutMs: 2,
    supports: () => true,
    write(id, frame) { writes.push([id, frame.byteLength]) },
    async drain(id) { drains.push(id) },
    async abort(id) {
      stops.push(id)
      return true
    },
  }
  const run = (request = input) => speak(request, source, sink, controller.signal, clock)
  return { clock, timers, controller, source, sink, starts, writes, drains, stops, run }
}

test('forward the approved wording and only whole chunks within the cumulative limit', async () => {
  const f = fixture([8, 8, 2])
  assert.deepEqual(await f.run(), { outcome: 'limit', bytes: 8, upstream: 'unknown', local: 'silent' })
  assert.deepEqual(f.starts, [input])
  assert.deepEqual(f.writes, [['A', 8]])
  assert.deepEqual(f.drains, [])
  assert.deepEqual(f.stops, ['A'])
  assert.equal(f.timers.size, 0)
})

test('an idle source reaches limit at the deadline without any chunk', async () => {
  const f = fixture()
  const blocked = Promise.withResolvers<void>()
  f.source.stream = async function* (request) {
    f.starts.push(request)
    await blocked.promise
    yield new Uint8Array(2)
  }
  const done = f.run()
  assert.deepEqual([...f.timers.values()], [10])
  f.clock.advance(10)
  assert.deepEqual(await done, { outcome: 'limit', bytes: 0, upstream: 'unknown', local: 'silent' })
  assert.deepEqual(f.starts, [input])
  assert.deepEqual(f.writes, [])
  assert.equal(f.timers.size, 0)
  blocked.resolve()
})

test('exactly 12 bytes complete only after source end and a terminal drain acknowledgement', async () => {
  const f = fixture([4, 4, 4])
  const entered = Promise.withResolvers<void>()
  const drain = Promise.withResolvers<void>()
  f.sink.drain = () => {
    entered.resolve()
    return drain.promise
  }
  let complete = false
  const done = f.run().then(result => {
    complete = true
    return result
  })
  assert.equal(f.timers.size, 1)
  await entered.promise
  assert.deepEqual(f.writes, [['A', 4], ['A', 4], ['A', 4]])
  f.clock.advance(9)
  await Promise.resolve()
  assert.equal(complete, false)
  drain.resolve()
  assert.deepEqual(await done, { outcome: 'complete', bytes: 12, upstream: 'ended', local: 'silent' })
  assert.deepEqual(f.stops, [])
  assert.equal(f.timers.size, 0)
})

test('unsupported voice, text, output or limits start no source or output', async () => {
  const invalid = [NaN, Infinity, -1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1]
  const f = fixture([4])
  for (const fields of [
    { voice: 'other' }, { text: '  ' }, { id: '' }, { timeoutMs: 2 ** 31 },
    ...invalid.map(maxBytes => ({ maxBytes })),
    ...invalid.map(timeoutMs => ({ timeoutMs })),
  ]) assert.equal((await f.run({ ...input, ...fields })).outcome, 'unsupported')
  f.sink.supports = () => false
  assert.equal((await f.run()).outcome, 'unsupported')
  assert.deepEqual([f.starts, f.writes, f.stops, f.drains, f.timers.size], [[], [], [], [], 0])
})

test('missing providers or withdrawn permission leave both ports untouched', async () => {
  const f = fixture([4])
  const without = await speak(input, undefined, f.sink, f.controller.signal, f.clock)
  assert.equal(without.outcome, 'unsupported')
  f.controller.abort()
  assert.deepEqual(await f.run(), { outcome: 'cancelled', bytes: 0, upstream: 'unknown', local: 'unknown' })
  assert.deepEqual([f.starts, f.writes, f.stops, f.timers.size], [[], [], [], 0])
})

test('a late timer cannot admit audio, drain or cancellation at the deadline', async () => {
  for (const event of ['chunk', 'abort', 'drain']) {
    const f = fixture()
    f.source.stream = async function* () {
      if (event !== 'drain') f.clock.time = 10
      if (event === 'abort') f.controller.abort()
      yield new Uint8Array(4)
    }
    f.sink.drain = async () => { f.clock.time = 10 }
    const result = await f.run()
    assert.equal(result.outcome, 'limit', event)
    assert.equal(result.local, 'silent')
    assert.equal(result.bytes, event === 'drain' ? 4 : 0)
    assert.equal(f.writes.length, event === 'drain' ? 1 : 0)
  }
})

test('cancel before the first frame or during a blocked write, then ignore retired audio', async () => {
  for (const afterWrite of [false, true]) {
    const f = fixture()
    const ready = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const retired = Promise.withResolvers<void>()
    let aborted = false
    f.source.stream = async function* (request, signal) {
      f.starts.push(request)
      if (request.id === 'B') {
        yield new Uint8Array(2)
        return
      }
      signal.addEventListener('abort', () => { aborted = true })
      try {
        if (!afterWrite) {
          ready.resolve()
          await release.promise
        }
        yield new Uint8Array(4)
        yield new Uint8Array(2)
      } finally {
        retired.resolve()
      }
    }
    f.sink.write = async (id, frame) => {
      f.writes.push([id, frame.byteLength])
      if (id === 'A') {
        ready.resolve()
        await release.promise
      }
    }
    const first = f.run()
    await ready.promise
    f.controller.abort()
    assert.equal(aborted, true)
    assert.deepEqual(await first, {
      outcome: 'cancelled', bytes: afterWrite ? 4 : 0, upstream: 'unknown', local: 'silent',
    })
    const second = await speak({ ...input, id: 'B' }, f.source, f.sink, new AbortController().signal, f.clock)
    assert.equal(second.outcome, 'complete')
    release.resolve()
    await retired.promise
    assert.deepEqual(f.writes, afterWrite ? [['A', 4], ['B', 2]] : [['B', 2]])
    assert.deepEqual(f.stops, ['A'])
    assert.deepEqual(f.drains, ['B'])
    assert.equal(f.timers.size, 0)
  }
})

test('source receipts cannot prove local silence, and a late stop acknowledgement unblocks the output', async () => {
  const f = fixture()
  const ack = Promise.withResolvers<boolean>()
  const source = Promise.withResolvers<void>()
  f.source.stream = async function* (request, signal, acknowledge) {
    f.starts.push(request)
    if (request.id === 'A') {
      signal.addEventListener('abort', () => {
        acknowledge('cancelled')
        acknowledge('ended')
      })
      await source.promise
    }
    yield new Uint8Array(2)
  }
  f.sink.abort = () => ack.promise
  const next = (id: string) => speak({ ...input, id }, f.source, f.sink, new AbortController().signal, f.clock)
  const done = f.run()
  f.controller.abort()
  assert.equal((await next('B')).outcome, 'unsupported')
  f.clock.advance(2)
  assert.deepEqual(await done, { outcome: 'failed', bytes: 0, upstream: 'cancelled', local: 'unknown' })
  assert.equal((await next('B')).outcome, 'unsupported')
  assert.equal(f.starts.length, 1)
  ack.resolve(true)
  await ack.promise
  assert.equal((await next('B')).outcome, 'complete')
  assert.equal((await next('B')).outcome, 'unsupported')
  source.resolve()
  assert.deepEqual(f.starts.map(s => s.id), ['A', 'B'])
  assert.deepEqual(f.writes, [['B', 2]])
})

test('a late local acknowledgement cannot repair a missed stop bound even if its timer is queued', async () => {
  const f = fixture([8, 8])
  f.sink.abort = async () => {
    f.clock.time = 2
    return true
  }
  assert.deepEqual(await f.run(), { outcome: 'failed', bytes: 8, upstream: 'unknown', local: 'silent' })
})

test('an empty, malformed or failed stream cannot certify a complete output', async () => {
  for (const failure of ['empty', 'odd', 'source', 'write', 'drain', 'abort']) {
    const f = fixture(failure === 'empty' ? [] : failure === 'odd' ? [1] : [4])
    if (failure === 'source' || failure === 'abort') {
      f.source.stream = async function* () { throw new Error('source unavailable') }
    }
    if (failure === 'write') f.sink.write = () => { throw new Error('device lost') }
    if (failure === 'drain') f.sink.drain = async () => { throw new Error('no acknowledgement') }
    if (failure === 'abort') f.sink.abort = async () => false
    const result = await f.run()
    assert.equal(result.outcome, 'failed')
    assert.equal(result.local, failure === 'abort' ? 'unknown' : 'silent')
    assert.equal(result.upstream, ['empty', 'drain'].includes(failure) ? 'ended' : 'unknown')
    assert.equal(f.timers.size, 0)
    assert.deepEqual(f.drains, [])
  }
})

test('a verified drain and a deadline tick agree in either order', async () => {
  for (const timerFirst of [true, false]) {
    const f = fixture([4])
    const entered = Promise.withResolvers<void>()
    const drained = Promise.withResolvers<void>()
    f.sink.drain = () => {
      entered.resolve()
      return drained.promise
    }
    f.sink.abort = () => new Promise(() => {})
    const done = f.run()
    await entered.promise
    if (timerFirst) f.clock.advance(10)
    else f.clock.time = 10
    drained.resolve()
    assert.deepEqual(await done, { outcome: 'limit', upstream: 'ended', local: 'silent', bytes: 4 })
    assert.equal(f.timers.size, 0)
    assert.equal((await f.run({ ...input, id: 'B' })).outcome, 'complete')
  }
})

test('file output checks every pair of frame sizes before writing, even when a timer is late', async () => {
  const sizes = [1, 2, 4, 8]
  for (const a of sizes) for (const b of sizes) for (const time of [0, 9, 10]) {
    const f = fixture()
    f.sink.kind = 'file'
    f.source.stream = async function* () {
      yield new Uint8Array(a)
      f.clock.time = time
      yield new Uint8Array(b)
    }
    const first = a !== 1
    const limited = first && (time === 10 || a + b > 12)
    const complete = first && !limited && b !== 1
    const expected = complete ? [a, b] : first ? [a] : []
    const result = await f.run()
    assert.deepEqual(f.writes.map(([, size]) => size), expected)
    assert.equal(result.bytes, expected.reduce((sum, n) => sum + n, 0))
    assert.equal(result.outcome, complete ? 'complete' : limited ? 'limit' : 'failed')
    assert.equal(result.local, 'file-only')
    assert.deepEqual(f.drains, complete ? ['A'] : [])
  }
})

test('an unconfirmed file cleanup stays unknown and holds the output', async () => {
  const f = fixture()
  f.sink.kind = 'file'
  f.sink.write = () => { throw new Error('output lost') }
  f.sink.abort = async () => false
  const result = await f.run()
  assert.equal(result.outcome, 'failed')
  assert.equal(result.local, 'unknown')
  assert.equal((await f.run({ ...input, id: 'B' })).outcome, 'unsupported')
})

test('capability probes cannot start overlapping output or authorize missing stop support', async () => {
  const f = fixture([2])
  const other = f.sink.supports
  let nested: ReturnType<typeof speak> | undefined
  f.sink.supports = () => {
    f.sink.supports = other
    nested = f.run({ ...input, id: 'B' })
    return true
  }
  const results = await Promise.all([f.run(), nested])
  assert.deepEqual(results.map(r => r?.outcome).sort(), ['complete', 'unsupported'])
  assert.equal(f.starts.length, 1)
  const bad = fixture([4])
  Object.assign(bad.sink, { abort: undefined })
  assert.equal((await bad.run()).outcome, 'unsupported')
  assert.deepEqual(bad.starts, [])
})

test('freeze only the approved fields before asking a source to start', async () => {
  const f = fixture([8, 8])
  const request = { ...input, privateNote: 'unrelated draft' }
  const done = f.run(request)
  request.maxBytes = 2048
  request.text = 'changed'
  assert.deepEqual(f.starts, [input])
  assert.equal((await done).bytes, 8)
})

test('an upstream end during stop cannot stand in for a terminal drain or a successful abort', async () => {
  const f = fixture()
  const ack = Promise.withResolvers<boolean>()
  const release = Promise.withResolvers<void>()
  f.source.stream = async function* (_, signal, acknowledge) {
    signal.addEventListener('abort', () => acknowledge('ended'))
    await release.promise
    yield new Uint8Array(2)
  }
  f.sink.abort = () => ack.promise
  const done = f.run()
  f.controller.abort()
  f.clock.advance(2)
  assert.deepEqual(await done, { outcome: 'failed', local: 'unknown', upstream: 'ended', bytes: 0 })
  ack.resolve(true)
  release.resolve()
  assert.deepEqual(f.writes, [])
})

test('a confirmed file publication is final even if the timer fires before drain returns', async () => {
  for (const event of ['late clock', 'timeout', 'cancel']) {
    const f = fixture([4])
    f.sink.kind = 'file'
    f.sink.drain = async () => {
      if (event === 'late clock') f.clock.time = 10
      if (event === 'timeout') f.clock.advance(10)
      if (event === 'cancel') f.controller.abort()
      await Promise.resolve()
    }
    assert.deepEqual(await f.run(), { outcome: 'complete', bytes: 4, upstream: 'ended', local: 'file-only' })
    assert.equal(f.timers.size, 0)
  }
})

test('an unresolved file handoff stays unknown and cannot permit another writer', async () => {
  const f = fixture([4])
  f.sink.kind = 'file'
  const started = Promise.withResolvers<void>()
  f.sink.drain = () => { started.resolve(); return new Promise(() => {}) }
  const writing = f.run()
  await started.promise
  f.controller.abort()
  await Promise.resolve()
  f.clock.advance(2)
  assert.deepEqual(await writing, { outcome: 'failed', bytes: 4, upstream: 'ended', local: 'unknown' })
  assert.equal((await speak({ ...input, id: 'B' }, f.source, f.sink, new AbortController().signal, f.clock)).outcome, 'unsupported')
})
