import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { appendFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setImmediate as settle, setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { offerSample, openCapture, type Capture, type Sample, type Sink } from './capture.ts'

const bytes = (length: number) => new Uint8Array(length).fill(length)
const totals = ({ offered, dropped, flushed }: Capture) => ({ offered, dropped, flushed })

// Simulated storage that answers only when told to.
function stalled() {
  const received: Sample[] = [], replies: PromiseWithResolvers<void>[] = []
  const sink: Sink = sample => {
    received.push(sample)
    const reply = Promise.withResolvers<void>()
    replies.push(reply)
    return reply.promise
  }
  return { sink, received, store: () => replies.shift()?.resolve(), fail: () => replies.shift()?.reject(new Error('disk full')) }
}

test('feature: a log written by a real worker shows its own gap', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'capture-')), path = join(dir, 'run.log'), gate = Promise.withResolvers<void>()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const capture = openCapture(8, async ({ position, bytes }) => {
    await gate.promise
    await appendFile(path, position + ' ' + Buffer.from(bytes) + '\n')
  })
  const say = (text: string) => offerSample(capture, Buffer.from(text)).status
  assert.deepEqual([say('start'), say('step two'), say('end')], ['accepted', 'dropped', 'accepted'])
  assert.deepEqual(totals(capture), { offered: 3, dropped: 1, flushed: 0 })
  gate.resolve()
  // Give up after a while, so a failing sink cannot hang the run.
  for (let turn = 0; capture.flushed < 3 && turn < 200; turn++) await sleep(10)
  assert.equal(capture.flushed, 3)
  assert.equal(readFileSync(path, 'utf8'), '1 start\n3 end\n')
})

test('a stalled sink with room for one event takes the first and drops the next', async () => {
  const { sink, received, store } = stalled(), capture = openCapture(4, sink)
  assert.deepEqual(offerSample(capture, bytes(4)), { status: 'accepted', position: 1 })
  // The sink has not even started when the worker gets its answer.
  assert.deepEqual(received, [])
  assert.deepEqual(offerSample(capture, bytes(4)), { status: 'dropped', position: 2 })
  await settle()
  assert.deepEqual([totals(capture), received.length], [{ offered: 2, dropped: 1, flushed: 0 }, 1])
  store()
  await settle()
  assert.deepEqual(totals(capture), { offered: 2, dropped: 1, flushed: 1 })
})

test('eight bytes hold six, refuse three, and take three again after a flush', async () => {
  const { sink, store } = stalled(), capture = openCapture(8, sink)
  const offers = [6, 3].map(length => offerSample(capture, bytes(length)).status)
  await settle()
  assert.deepEqual([offers, capture.flushed], [['accepted', 'dropped'], 0])
  store()
  await settle()
  assert.deepEqual(offerSample(capture, bytes(3)), { status: 'accepted', position: 3 })
  await settle()
  assert.equal(capture.flushed, 1)
  store()
  await settle()
  assert.equal(capture.flushed, 3)
})

test('disabled capture says so and counts nothing', () => {
  const capture = openCapture(8, null)
  assert.deepEqual(offerSample(capture, bytes(3)), { status: 'disabled' })
  assert.deepEqual(totals(capture), { offered: 0, dropped: 0, flushed: 0 })
})

test('a failing sink keeps its sample and is asked again only on the next offer', async () => {
  let calls = 0
  const seen: number[] = [], capture = openCapture(8, sample => {
    seen.push(sample.position)
    if (++calls === 1) throw new Error('not a promise')
    return calls === 2 ? Promise.reject(new Error('disk full')) : Promise.resolve()
  })
  offerSample(capture, bytes(3))
  for (let turn = 0; turn < 5; turn++) await settle()
  assert.deepEqual([seen, capture.flushed], [[1], 0])
  offerSample(capture, bytes(3))
  await settle()
  assert.deepEqual([seen, capture.flushed], [[1, 1], 0])
  // Even a dropped offer gives the sink another try.
  assert.equal(offerSample(capture, bytes(3)).status, 'dropped')
  await settle()
  assert.deepEqual([seen, totals(capture)], [[1, 1, 1, 2], { offered: 3, dropped: 1, flushed: 2 }])
})

test('a sink that damages its sample cannot change the retry or the count', async () => {
  const seen: [number, number[]][] = []
  let fail = true
  const capture = openCapture(4, sample => {
    seen.push([sample.position, [...sample.bytes]])
    // Change everything, then give the memory away, as a transfer would.
    sample.bytes.fill(9)
    sample.position = 99
    structuredClone(sample.bytes, { transfer: [sample.bytes.buffer as ArrayBuffer] })
    return fail ? Promise.reject(new Error('disk full')) : Promise.resolve()
  })
  offerSample(capture, bytes(3))
  await settle()
  fail = false
  assert.equal(offerSample(capture, bytes(2)).status, 'dropped')
  await settle()
  assert.deepEqual([seen, capture.flushed], [[[1, [3, 3, 3]], [1, [3, 3, 3]]], 1])
  // All four bytes are free again, and no more than four.
  assert.deepEqual([4, 1].map(length => offerSample(capture, bytes(length)).status), ['accepted', 'dropped'])
})

test('a sample that misreports its size cannot pass the limit', async () => {
  class Odd extends Uint8Array {
    override *[Symbol.iterator]() { for (let count = 0; count < 100; count++) yield 7; return undefined }
  }
  class Small extends Uint8Array { override get length() { return 1 } }
  const { sink, received } = stalled(), capture = openCapture(4, sink)
  assert.equal(offerSample(capture, new Small(100)).status, 'dropped')
  class Large extends Uint8Array { override get length() { return 100 } }
  assert.equal(offerSample(openCapture(4, async () => {}), new Large(1)).status, 'accepted')
  assert.equal(offerSample(capture, new Odd(2)).status, 'accepted')
  await settle()
  assert.deepEqual(received[0].bytes, new Uint8Array(2))
})

test('the worker can reuse its buffer and empty samples still fill the limit', async () => {
  const { sink, received } = stalled(), capture = openCapture(2, sink), buffer = bytes(1)
  offerSample(capture, buffer)
  buffer.fill(9)
  await settle()
  assert.deepEqual(received[0].bytes, bytes(1))
  assert.deepEqual([0, 0].map(length => offerSample(capture, bytes(length)).status), ['accepted', 'dropped'])
  assert.throws(() => offerSample(capture, 'text' as unknown as Uint8Array), /invalid sample/)
  assert.throws(() => offerSample({ ...capture }, buffer), /unknown capture/)
  for (const limit of [0, 1.5, NaN]) assert.throws(() => openCapture(limit, sink), /invalid limit/)
})

test('a worker process finishes while its sink never answers', async () => {
  const worker = `
    import { offerSample, openCapture } from ${JSON.stringify(new URL('./capture.ts', import.meta.url).href)}
    const capture = openCapture(4, () => new Promise(() => {}))
    for (let step = 0; step < 1000; step++) offerSample(capture, new Uint8Array(4))
    setTimeout(() => console.log(JSON.stringify(capture)), 1)`
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', worker], { timeout: 10_000 })
  assert.deepEqual(JSON.parse(stdout), { offered: 1000, dropped: 999, flushed: 0 })
})

// Every history of six steps: offer one, two or three bytes with room for
// three, or let the sink store or fail. The expected state is a plain list.
async function checkHistories(offer: typeof offerSample) {
  const steps = [1, 2, 3, 'store', 'fail'] as const
  let histories = 0
  for (let code = 0; code < steps.length ** 6; code++) {
    const history = Array.from({ length: 6 }, (_, index) => steps[Math.floor(code / steps.length ** index) % steps.length])
    const { sink, received, store, fail } = stalled(), capture = openCapture(3, sink)
    let held: [position: number, length: number][] = [], asked = false, offered = 0, dropped = 0, flushed = 0
    for (const step of history) {
      if (typeof step === 'number') {
        const fits = held.reduce((sum, [, length]) => sum + length, 0) + step <= 3
        const result = offer(capture, bytes(step))
        offered++
        if (fits) held.push([offered, step]); else dropped++
        asked = held.length > 0
        assert.deepEqual(result, { status: fits ? 'accepted' : 'dropped', position: offered }, history.join())
      } else if (step === 'store') {
        store()
        if (asked) { flushed = held[0][0]; held = held.slice(1); asked = held.length > 0 }
      } else { fail(); asked = false }
      for (let turn = 0; turn < 8; turn++) await null
      assert.deepEqual(totals(capture), { offered, dropped, flushed }, history.join())
      // The sink is always working on the oldest sample that is not stored.
      if (asked) assert.deepEqual([received.at(-1)!.position, received.at(-1)!.bytes.length], held[0], history.join())
    }
    histories++
  }
  return histories
}

test('bounded: every six-step history of offers, stores and failures', async () => {
  assert.equal(await checkHistories(offerSample), 5 ** 6)
})

test('negative control: the same histories catch two wrong captures', async () => {
  // One that hides a loss, and one that never asks a failed sink again.
  await assert.rejects(checkHistories((capture, sample) => ({ ...offerSample(capture, sample), status: 'accepted' }) as ReturnType<typeof offerSample>), assert.AssertionError)
  const broken = new WeakMap<Capture, Capture>()
  await assert.rejects(checkHistories((capture, sample) => {
    const other = broken.get(capture) ?? openCapture(3, () => new Promise(() => {}))
    broken.set(capture, other)
    return offerSample(other, sample)
  }), assert.AssertionError)
})
