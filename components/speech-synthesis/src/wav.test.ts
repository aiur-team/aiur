import assert from 'node:assert/strict'
import {
  mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { speak, type SpeechSource } from './speak.ts'
import { wavSink } from './wav.ts'

// Two signed samples per file. The previous one is 8 kHz. The replacement is 16 kHz.
const previous = Buffer.from('524946462800000057415645666d74201000000001000100401f0000803e0000020010006461746104000000ff7f0080', 'hex')
const expected = Buffer.from('524946462800000057415645666d74201000000001000100803e0000007d000002001000646174610400000001020304', 'hex')
const input = { id: 'A', text: 'Build Elm', voice: 'fixture', maxBytes: 4, timeoutMs: 5000 }

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'narration-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'clip.wav')
  writeFileSync(path, previous)
  const sink = wavSink(path, 16_000)
  function check(bytes = previous) {
    assert.deepEqual(readFileSync(path), bytes)
    assert.deepEqual(readdirSync(dir), ['clip.wav'])
  }
  return { dir, path, sink, check }
}

function source(...frames: Uint8Array[]): SpeechSource {
  return { supports: () => true, async *stream() { yield* frames } }
}

test('a single odd byte after the first sample fails without changing the earlier narration', async t => {
  const { sink, check } = fixture(t)
  const result = await speak(input, source(Uint8Array.of(1, 2), Uint8Array.of(3)), sink, new AbortController().signal)
  assert.deepEqual(result, { outcome: 'failed', upstream: 'unknown', local: 'file-only', bytes: 2 })
  check()
})

function stage(dir: string) {
  const siblings = readdirSync(dir).filter(name => name !== 'clip.wav')
  assert.equal(siblings.length, 1)
  return join(dir, siblings[0])
}

test('two samples at 16 kHz replace the old WAV only after source completion', async t => {
  const { dir, path, sink, check } = fixture(t)
  const data = Uint8Array.of(9, 1, 2, 3, 4, 9)
  const pcm = source()
  pcm.stream = async function* () {
    yield data.subarray(1, 3)
    assert.deepEqual(readFileSync(path), previous)
    assert.equal(statSync(stage(dir)).mode & 0o077, 0)
    yield data.subarray(3, 5)
    assert.deepEqual(readFileSync(path), previous)
  }
  const result = await speak(input, pcm, sink, new AbortController().signal)
  assert.deepEqual(result, { outcome: 'complete', upstream: 'ended', local: 'file-only', bytes: 4 })
  check(expected)
})

test('unsupported rates and unrepresentable RIFF bounds start no source and create no file', async t => {
  const { path, sink, check } = fixture(t)
  let starts = 0
  const pcm = source()
  pcm.stream = async function* () { starts++; yield expected.subarray(44) }
  const signal = new AbortController().signal
  for (const rate of [NaN, Infinity, -1, 0, 1.5, 2 ** 31]) {
    assert.equal((await speak(input, pcm, wavSink(path, rate), signal)).outcome, 'unsupported')
  }
  assert.equal((await speak({ ...input, maxBytes: 2 ** 32 - 36 }, pcm, sink, signal)).outcome, 'unsupported')
  assert.equal(starts, 0)
  check()
})

test('the sink itself discards malformed PCM after a good sample and refuses an empty drain', async t => {
  const { sink, check } = fixture(t)
  for (const size of [0, 1, 3]) {
    const signal = new AbortController().signal
    const id = 'invalid-' + size
    await assert.rejects(sink.drain(id, signal))
    await sink.write(id, Uint8Array.of(1, 2), signal)
    await assert.rejects(Promise.resolve(sink.write(id, new Uint8Array(size), signal)))
    await assert.rejects(sink.drain(id, signal))
    check()
  }
})

test('a completed source with a missing stage fails publication and leaves an older WAV recoverable', async t => {
  const { dir, sink, check } = fixture(t)
  const pcm = source()
  pcm.stream = async function* () {
    yield expected.subarray(44)
    unlinkSync(stage(dir))
  }
  const signal = new AbortController().signal
  const failure = await speak(input, pcm, sink, signal)
  assert.deepEqual(failure, { outcome: 'failed', upstream: 'ended', local: 'file-only', bytes: 4 })
  check()
  const retry = await speak({ ...input, id: 'B' }, source(expected.subarray(44)), sink, signal)
  assert.equal(retry.outcome, 'complete')
  check(expected)
})

test('a missing parent and a directory at the destination fail without leftover siblings', async t => {
  const { dir, check } = fixture(t)
  const folder = join(dir, 'folder')
  const signal = new AbortController().signal
  const pcm = source(expected.subarray(44))
  const missing = await speak(input, pcm, wavSink(join(folder, 'take.wav'), 16_000), signal)
  assert.equal(missing.outcome, 'failed')
  check()
  mkdirSync(folder)
  const blocked = await speak(input, pcm, wavSink(folder, 16_000), signal)
  assert.deepEqual(blocked, { outcome: 'failed', upstream: 'ended', local: 'file-only', bytes: 4 })
  assert.deepEqual(readdirSync(folder), [])
  assert.deepEqual(readdirSync(dir).sort(), ['clip.wav', 'folder'])
})

test('cancel during an open or a pending drain and keep delayed A callbacks away from B', async t => {
  for (const phase of ['opening', 'draining']) {
    const { sink, check } = fixture(t)
    const a = new AbortController()
    const write = Promise.resolve(sink.write('A', Uint8Array.of(9, 9), a.signal))
    if (phase === 'draining') await write
    const pending = phase === 'draining' ? sink.drain('A', a.signal) : write
    const rejected = assert.rejects(pending)
    await Promise.resolve()
    a.abort()
    assert.equal(await sink.abort('A'), true)
    check()
    const b = new AbortController()
    await sink.write('B', expected.subarray(44), b.signal)
    assert.equal(await sink.abort('A'), false)
    await assert.rejects(sink.drain('A', a.signal))
    await sink.drain('B', b.signal)
    await rejected
    check(expected)
  }
})

test('a truncated or substituted stage cannot publish even when the source reports success', async t => {
  for (const damage of ['truncate', 'substitute']) {
    const { dir, path, sink, check } = fixture(t)
    const pcm = source()
    pcm.stream = async function* () {
      yield expected.subarray(44)
      const sibling = stage(dir)
      if (damage === 'truncate') truncateSync(sibling, 46)
      else {
        unlinkSync(sibling)
        writeFileSync(sibling, Buffer.alloc(48, 7))
      }
    }
    const result = await speak(input, pcm, sink, new AbortController().signal)
    assert.equal(result.upstream, 'ended')
    assert.equal(result.outcome, 'failed')
    if (damage === 'truncate') {
      assert.equal(result.local, 'file-only')
      check()
    } else {
      assert.equal(result.local, 'unknown')
      assert.deepEqual(readFileSync(path), previous)
      assert.deepEqual(readFileSync(stage(dir)), Buffer.alloc(48, 7))
    }
  }
})

test('an explicit abort without a provider acknowledgement cannot overwrite a competing publication', async t => {
  const { path, sink, check } = fixture(t)
  const a = new AbortController().signal
  await sink.write('A', Uint8Array.of(7, 8), a)
  const other = wavSink(path, 16_000)
  const result = await speak({ ...input, id: 'B' }, source(expected.subarray(44)), other, new AbortController().signal)
  assert.equal(result.outcome, 'complete')
  const pending = assert.rejects(sink.drain('A', a))
  await Promise.resolve()
  assert.equal(await sink.abort('A'), true)
  await pending
  await assert.rejects(sink.drain('A', a))
  check(expected)
})

test('two declared rates and 25 pairs of frame sizes publish only complete, in-budget samples', async t => {
  const { path, check } = fixture(t)
  const sizes = [0, 1, 2, 3, 4]
  for (const rate of [24_000, 44_100]) for (const first of sizes) for (const second of sizes) {
    writeFileSync(path, previous)
    const pcm = source(Buffer.alloc(first, 1), Buffer.alloc(second, 2))
    const result = await speak({ ...input, maxBytes: 6 }, pcm, wavSink(path, rate), new AbortController().signal)
    const total = first + second
    const permitted = [2, 4].includes(first) && [2, 4].includes(second) && total <= 6
    assert.equal(result.outcome === 'complete', permitted)
    if (!permitted) {
      check()
      continue
    }
    const bytes = readFileSync(path)
    assert.equal(bytes.length, 44 + total)
    assert.equal(bytes.readUInt32LE(4), bytes.length - 8)
    assert.equal(bytes.readUInt32LE(24), rate)
    assert.equal(bytes.readUInt32LE(28), rate * 2)
    assert.equal(bytes.readUInt32LE(40), total)
    assert.deepEqual([...bytes.subarray(44)], [...Array(first).fill(1), ...Array(second).fill(2)])
  }
})

test('the accepted bytes stay fixed while the private sibling opens', async t => {
  const { sink, check } = fixture(t)
  const signal = new AbortController().signal
  const pcm = Uint8Array.of(1, 2, 3, 4)
  const pending = sink.write('A', pcm, signal)
  pcm.fill(0)
  await pending
  await sink.drain('A', signal)
  check(expected)
})

test('timeout or cancellation between frames keeps the original and permits B before the late A frame', async t => {
  for (const reason of ['limit', 'cancelled']) {
    const { path, sink, check } = fixture(t)
    const ready = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const returned = Promise.withResolvers<void>()
    const pcm = source()
    pcm.stream = async function* () {
      try {
        yield Uint8Array.of(9, 9)
        ready.resolve()
        await resume.promise
        yield Uint8Array.of(8, 8)
      } finally {
        returned.resolve()
      }
    }
    let fire!: () => void
    const clock = {
      time: 0,
      now() { return this.time },
      after(_ms: number, callback: () => void) { fire = callback; return () => {} },
    }
    const a = new AbortController()
    const pending = speak(input, pcm, sink, a.signal, clock)
    await ready.promise
    assert.deepEqual(readFileSync(path), previous)
    const b = () => speak({ ...input, id: 'B' }, source(expected.subarray(44)), sink, new AbortController().signal)
    assert.equal((await b()).outcome, 'unsupported')
    if (reason === 'limit') {
      clock.time = input.timeoutMs
      fire()
    } else a.abort()
    assert.deepEqual(await pending, { outcome: reason, local: 'file-only', bytes: 2, upstream: 'unknown' })
    check()
    assert.equal((await b()).outcome, 'complete')
    resume.resolve()
    await returned.promise
    check(expected)
  }
})

test('a stop after the rename reports the new WAV even when the receipt arrives later', async t => {
  const { sink, check } = fixture(t)
  const controller = new AbortController()
  const drain = sink.drain
  sink.drain = async (id, signal) => {
    await drain(id, signal)
    controller.abort()
    await new Promise(resolve => setImmediate(resolve))
  }
  const result = await speak(input, source(Uint8Array.of(1, 2, 3, 4)), sink, controller.signal)
  check(expected)
  assert.equal(result.outcome, 'complete')
})
