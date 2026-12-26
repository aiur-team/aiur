// docs/research/2026-12-15-aiur-v1-component-review/implementation/
// components/BO-73.md:48–64,104–114,124–181,193 and integration/reviews/66-78.md (V1-73).
// #9327–29. File publication, speaker silence and upstream receipts have distinct witnesses.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-73',
  scope: 'One selected output, utterances A then B, a 12-byte stream budget, a 10-tick deadline and a 2-tick local stop bound.',
  assumptions: [
    'A new utterance has a higher ID. Replayed starts and callbacks carry their original ID. Nonempty narration requires a complete sample. The first authoritative upstream terminal signal is definitive.',
    'A monotone host schedules deadline and stop timers in silence. A local drain or reset is a verified terminal witness for that generation. A transient empty buffer supplies neither signal.',
    'The file port stages declared mono PCM16 frames at 16 kHz. Successful publication means finalized lengths and an atomic replacement. A failed replacement leaves the previous file intact.',
  ],
  invariants: [
    'No partial write across a byte bound. No source chunk at or beyond the deadline. Cancel and source completion retire the input immediately.',
    'The previous file survives zero samples, an odd frame, timeout, interrupted save or failed publish. No stage survives terminal failure.',
    'No retired sample after local silence. A refused or timed-out stop blocks reuse until matching local evidence arrives. Upstream cancellation never implies silence.',
  ],
  progress: 'A silent source reaches limit, and an unresponsive local stop fails within its bound. A subsequent verified reset permits B even if upstream cancellation remains unknown.',
  exclusions: [
    'A bounded port model. WAV encoding, filesystem cleanup, local silence, upstream billing, timer delivery and audible output need instrumented consumer checks.',
    'Two utterances, one active at a time. A final result freezes the upstream evidence available at local retirement. No later lookup or concurrent file writer.',
  ],
  tickets: {
    'V1-73-A': 'Pass approved text unchanged and enforce byte, voice and time limits before forwarding.',
    'V1-73-B': 'Stage complete PCM16 frames and publish only a complete file.',
    'V1-73-C': 'Retire the source before cancellation and gate a new speaker generation on verified local silence.',
  },
} as const

type ID = 1 | 2
type Event = { id: ID, now: number } & (
  | { kind: 'start', text: string, supported: boolean }
  | { kind: 'chunk', bytes: 1 | 2 | 4 | 8 }
  | { kind: 'tick' | 'stop' | 'sourceEnd' | 'cancelAck' | 'refused' | 'drain' | 'reset' | 'sample' | 'publish' | 'writeError' }
)
type State = {
  sink: 'speaker' | 'file', id: 0 | ID, deadline: number, stopBy: number, bytes: number, buffered: number,
  phase: 'idle' | 'open' | 'finishing' | 'stopping' | 'blocked',
  result: 'pending' | 'complete' | 'cancelled' | 'limit' | 'failed' | null,
  upstream: 'unknown' | 'ended' | 'cancelled',
  file: 'previous' | { id: ID, samples: number, rate: 16000 },
}
type Output = {
  state: State, effect: 'none' | 'source' | 'write' | 'audible' | 'stopSink' | 'publish' | 'unsupported',
  text?: string,
}

function empty(sink: State['sink']): State {
  return { sink, id: 0, phase: 'idle', deadline: 0, stopBy: 0, bytes: 0, buffered: 0, result: null, upstream: 'unknown', file: 'previous' }
}

function abort(s: State, now: number, result: 'limit' | 'failed' | 'pending'): Output {
  if (s.sink === 'file') return {
    effect: 'none', state: { ...s, phase: 'idle', buffered: 0, result: result === 'pending' ? 'cancelled' : result },
  }
  return { effect: 'stopSink', state: { ...s, phase: 'stopping', stopBy: now + 2, result } }
}

export function step(s: State, e: Event): Output {
  const no = (state = s): Output => ({ state, effect: 'none' })
  if (e.kind === 'start') {
    if (s.phase !== 'idle' || e.id <= s.id) return no()
    if (!e.supported) return { state: s, effect: 'unsupported' }
    return {
      state: { ...empty(s.sink), file: s.file, phase: 'open', id: e.id, deadline: e.now + 10, result: 'pending' },
      effect: 'source', text: e.text,
    }
  }
  if (e.id !== s.id || s.phase === 'idle') return no()
  if (s.phase === 'stopping' && e.now >= s.stopBy) s = { ...s, phase: 'blocked', result: 'failed' }
  if (e.kind === 'sourceEnd' && s.phase === 'open') {
    const ended = { ...s, upstream: 'ended' } as const
    if (e.now >= s.deadline) return abort(ended, e.now, 'limit')
    if (s.bytes === 0) return abort(ended, e.now, 'failed')
    return no({ ...ended, phase: 'finishing' })
  }
  const live = s.phase === 'open' || s.phase === 'finishing'
  // Preserve a missed bound and positive local evidence in the same step.
  // An unexpected terminal sink closure cannot certify complete narration.
  if (s.sink === 'speaker' && (e.kind === 'drain' || e.kind === 'reset')) {
    const result = !live ? (s.result === 'pending' ? 'cancelled' : s.result)
      : e.now >= s.deadline ? 'limit'
      : s.phase === 'finishing' && e.kind === 'drain' ? 'complete' : 'failed'
    return no({ ...s, phase: 'idle', buffered: 0, result })
  }
  if (live && e.now >= s.deadline) return abort(s, e.now, 'limit')
  if (e.kind === 'stop' && (s.phase === 'open' || s.phase === 'finishing')) return abort(s, e.now, 'pending')
  if (e.kind === 'chunk' && s.phase === 'open') {
    if (s.bytes + e.bytes > 12) return abort(s, e.now, 'limit')
    if (e.bytes % 2) return abort(s, e.now, 'failed')
    return { effect: 'write', state: { ...s, bytes: s.bytes + e.bytes, buffered: s.buffered + e.bytes } }
  }
  if (s.sink === 'file') {
    if (e.kind === 'writeError') return abort(s, e.now, 'failed')
    if (e.kind === 'publish' && s.phase === 'finishing') return {
      effect: 'publish', state: { ...s, phase: 'idle', result: 'complete', buffered: 0, file: { id: e.id, rate: 16000, samples: s.bytes / 2 } },
    }
    return no()
  }
  if (e.kind === 'sample' && s.buffered > 0) return { effect: 'audible', state: { ...s, buffered: s.buffered - 2 } }
  if (s.phase === 'stopping' || s.phase === 'blocked') {
    if (e.kind === 'sourceEnd' && s.upstream === 'unknown') return no({ ...s, upstream: 'ended' })
    if (e.kind === 'cancelAck' && s.upstream === 'unknown') return no({ ...s, upstream: 'cancelled' })
    if (e.kind === 'refused') return no({ ...s, phase: 'blocked', result: 'failed' })
  }
  return no()
}

const start = (id: ID, now = 0) => ({ id, now, kind: 'start', supported: true, text: 'Read  A & B.' } as const)
const chunk = (id: ID, bytes: 1 | 2 | 4 | 8, now = 0) => ({ id, now, kind: 'chunk', bytes } as const)
function begin(sink: State['sink']): State {
  const source = step(empty(sink), start(1))
  assert.deepEqual([source.effect, source.text], ['source', 'Read  A & B.'])
  return source.state
}

test('V1-73-A · voice refusal, silent source and two chunks over budget', () => {
  const s = empty('speaker')
  assert.deepEqual(step(s, { ...start(1), supported: false }), { state: s, effect: 'unsupported' })
  const idle = step(begin('speaker'), { id: 1, now: 10, kind: 'tick' }).state
  assert.deepEqual([idle.bytes, idle.result], [0, 'limit'])
  const first = step(begin('speaker'), chunk(1, 8))
  const over = step(first.state, chunk(1, 8))
  assert.deepEqual([first.effect, over.effect, over.state.result, over.state.bytes], ['write', 'stopSink', 'limit', 8])
  assert.equal(step(over.state, chunk(1, 2)).effect, 'none')
})

test('V1-73-A/B · every pair of frame sizes, second arrival and file completion outcome', () => {
  let checks = 0
  const sizes = [1, 2, 4, 8] as const
  for (const a of sizes) for (const b of sizes) for (const now of [0, 9, 10])
    for (const end of ['publish', 'stop', 'writeError', 'tick'] as const) {
      const first = step(begin('file'), chunk(1, a))
      const second = step(first.state, chunk(1, b, now))
      const staged = step(second.state, { id: 1, now, kind: 'sourceEnd' }).state
      const final = step(staged, { id: 1, now: end === 'tick' ? 10 : now, kind: end })
      const valid = a !== 1 && b !== 1 && a + b <= 12 && now !== 10
      const published = valid && end === 'publish'
      assert.equal(second.effect === 'write', valid)
      assert.equal(final.effect === 'publish', published)
      assert.deepEqual(final.state.file, published ? { id: 1, rate: 16000, samples: (a + b) / 2 } : 'previous')
      assert.deepEqual([final.state.phase, final.state.buffered], ['idle', 0])
      checks++
    }
  assert.equal(checks, 192)
})

test('V1-73-B/C · abort an outstanding save and preserve the previous two samples even after a late publish', () => {
  const data = step(begin('file'), chunk(1, 4)).state
  const sourceEnd = step(data, { kind: 'sourceEnd', id: 1, now: 0 }).state
  const saved = step(sourceEnd, { kind: 'publish', id: 1, now: 1 }).state
  assert.deepEqual(saved.file, { id: 1, samples: 2, rate: 16000 })
  const interrupted = step(step(saved, start(2, 1)).state, chunk(2, 8, 1)).state
  const cancelled = step(interrupted, { kind: 'stop', id: 2, now: 2 }).state
  assert.equal(cancelled.buffered, 0)
  assert.deepEqual(step(cancelled, { kind: 'publish', id: 2, now: 3 }).state.file, saved.file)
})

function stopBuffered(): State {
  const playing = step(begin('speaker'), chunk(1, 4)).state
  return step(playing, { id: 1, kind: 'stop', now: 1 }).state
}

test('V1-73-C · evidence races, including wrong-generation acknowledgements and delayed samples', () => {
  const signals = (['refused', 'cancelAck', 'drain', 'reset', 'sample', 'tick'] as const)
    .flatMap(kind => ([1, 2] as const).map(id => ({ kind, id, now: 1 })))
  let checks = 0
  for (const a of signals) for (const b of signals) for (const c of signals) {
    let s = stopBuffered()
    const history: typeof signals = []
    for (const signal of [a, b, c]) {
      const silent = history.some(x => x.id === 1 && (x.kind === 'drain' || x.kind === 'reset'))
      const out = step(s, signal)
      const emitted = history.filter(x => x.id === 1 && x.kind === 'sample').length
      assert.equal(out.effect === 'audible', !silent && emitted < 2 && signal.kind === 'sample' && signal.id === 1)
      assert.equal(step(s, start(2, 1)).effect === 'source', silent)
      assert.equal(step(s, chunk(1, 2, 1)).effect, 'none')
      history.push(signal)
      s = out.state
    }
    assert.equal(step(s, start(2, 1)).effect === 'source', history.some(x => x.id === 1 && ['drain', 'reset'].includes(x.kind)))
    checks++
  }
  assert.equal(checks, 1728)
})

test('V1-73-C · a provider-only cancellation rule would start B with A still audible', () => {
  const upstream = step(stopBuffered(), { kind: 'cancelAck', id: 1, now: 1 }).state
  const weakerAllowsB = upstream.upstream === 'cancelled'
  assert.equal(weakerAllowsB, true)
  assert.equal(step(upstream, { kind: 'sample', id: 1, now: 1 }).effect, 'audible')
  assert.equal(step(upstream, start(2, 1)).effect, 'none')
  for (const cause of ['tick', 'refused'] as const) {
    const blocked = step(stopBuffered(), { id: 1, kind: cause, now: cause === 'tick' ? 3 : 1 }).state
    assert.deepEqual([blocked.phase, blocked.result], ['blocked', 'failed'])
    assert.equal(step(blocked, start(2, 3)).effect, 'none')
    const reset = step(blocked, { kind: 'reset', id: 1, now: 3 }).state
    assert.deepEqual([reset.upstream, reset.buffered], ['unknown', 0])
    const b = step(step(reset, start(2, 4)).state, chunk(2, 4, 4)).state
    assert.equal(step(b, chunk(1, 2, 4)).effect, 'none')
    assert.equal(step(b, { id: 1, kind: 'sample', now: 4 }).effect, 'none')
    const sample = step(b, { id: 2, kind: 'sample', now: 4 })
    assert.equal(sample.effect, 'audible')
    const done = step(sample.state, { kind: 'sourceEnd', id: 2, now: 5 }).state
    assert.equal(step(done, { id: 2, kind: 'drain', now: 5 }).state.result, 'complete')
  }
})

function silenceOracle(reduce: typeof step) {
  // The speaker acknowledges local silence independently of the producer.
  // A final drain and a clock tick at the same moment commute for silence.
  for (const sourceEnded of [true, false]) for (const kind of ['drain', 'reset'] as const)
    for (const now of [10, 11, 9]) for (const tickFirst of [false, true]) {
      let s = reduce(empty('speaker'), start(1)).state
      s = reduce(s, chunk(1, 4, 1)).state
      if (sourceEnded) s = reduce(s, { id: 1, kind: 'sourceEnd', now: 8 }).state
      if (tickFirst || now > 10) s = reduce(s, { id: 1, kind: 'tick', now: Math.min(now, 10) }).state
      const retired = reduce(s, { id: 1, kind, now }).state
      const oldSample = reduce(retired, { id: 1, kind: 'sample', now: now + 1 })
      assert.equal(oldSample.effect, 'none', 'acknowledged local silence was lost')
      const expected = now >= 10 ? 'limit' : sourceEnded && kind === 'drain' ? 'complete' : 'failed'
      assert.deepEqual([retired.phase, retired.buffered, retired.result], ['idle', 0, expected])
      assert.equal(retired.upstream, sourceEnded ? 'ended' : 'unknown')
      assert.equal(reduce(retired, chunk(1, 2, now + 1)).effect, 'none')
      assert.equal(reduce(retired, start(2, now + 1)).effect, 'source')
    }
  const upstream = reduce(stopBuffered(), { id: 1, now: 1, kind: 'cancelAck' }).state
  assert.equal(reduce(upstream, start(2, 2)).effect, 'none', 'upstream receipt implied silence')
  const reset = reduce(upstream, { id: 1, now: 2, kind: 'reset' }).state
  assert.equal(reduce(reset, start(2, 2)).effect, 'source')
}

test('V1-73-C · a terminal local drain survives the deadline race, independently of provider cancellation', () => {
  silenceOracle(step)
  const clockWins: typeof step = (s, e) => step(s, e.kind === 'drain' && e.now === s.deadline ? { ...e, kind: 'tick' } : e)
  const upstreamOnly: typeof step = (s, e) => step(s, e.kind === 'cancelAck' ? { ...e, kind: 'drain' } : e)
  assert.throws(() => silenceOracle(clockWins), /acknowledged local silence was lost/)
  assert.throws(() => silenceOracle(upstreamOnly), /upstream receipt implied silence/)
})

function emptyAudioOracle(reduce: typeof step) {
  // Non-empty narration needs at least one complete sample. A valid WAV
  // header alone cannot replace a previous narration.
  for (const now of [1, 10]) {
    const prior = reduce(begin('file'), chunk(1, 4)).state
    const staged = reduce(prior, { id: 1, kind: 'sourceEnd', now: 0 }).state
    const saved = reduce(staged, { id: 1, kind: 'publish', now: 0 }).state
    const opened = reduce(saved, start(2, 0)).state
    const emptyEnd = reduce(opened, { id: 2, kind: 'sourceEnd', now }).state
    const latePublish = reduce(emptyEnd, { id: 2, kind: 'publish', now })
    assert.deepEqual(latePublish.state.file, saved.file, 'zero samples replaced the prior narration')
    assert.equal(latePublish.effect, 'none')
    const result = now < 10 ? 'failed' : 'limit'
    assert.deepEqual([emptyEnd.phase, emptyEnd.result, emptyEnd.upstream, emptyEnd.buffered], ['idle', result, 'ended', 0])
    const terminal = reduce(begin('speaker'), { id: 1, kind: 'sourceEnd', now }).state
    const silent = reduce(terminal, { id: 1, kind: 'drain', now }).state
    assert.deepEqual([silent.phase, silent.result, silent.upstream], ['idle', result, 'ended'], 'empty speaker reported success')
    assert.equal(reduce(silent, start(2, now)).effect, 'source')
  }
}

test('V1-73-A/B · an empty source cannot deliver non-empty narration', () => {
  emptyAudioOracle(step)
  const headerOnly: typeof step = (s, e) => e.kind === 'sourceEnd' && s.bytes === 0 && e.now < s.deadline
    ? { state: { ...s, upstream: 'ended', phase: 'finishing' }, effect: 'none' } : step(s, e)
  assert.throws(() => emptyAudioOracle(headerOnly), /zero samples replaced the prior narration/)
})

function restartOracle(reduce: typeof step) {
  for (const sink of ['file', 'speaker'] as const) {
    const played = reduce(begin(sink), chunk(1, 2, 1)).state
    const ended = reduce(played, { kind: 'sourceEnd', id: 1, now: 2 }).state
    const done = reduce(ended, { kind: sink === 'file' ? 'publish' : 'drain', id: 1, now: 3 }).state
    assert.equal(done.result, 'complete')
    for (const supported of [true, false]) {
      const replay = reduce(done, { ...start(1, 4), supported })
      assert.deepEqual(replay, { state: done, effect: 'none' }, 'replayed a retired utterance')
    }
    assert.equal(reduce(done, start(2, 4)).effect, 'source')
  }
}

test('V1-73-A/C · repeating an ID after completion is inert even if availability changed', () => {
  restartOracle(step)
  const reuse: typeof step = (s, e) =>
    step(e.kind === 'start' && s.phase === 'idle' && e.id === s.id ? { ...s, id: 0 } : s, e)
  assert.throws(() => restartOracle(reuse), /replayed a retired utterance/)
})

function endOracle(reduce: typeof step) {
  for (const now of [2, 3, 4]) {
    const ended = reduce(stopBuffered(), { id: 1, kind: 'sourceEnd', now })
    assert.equal(ended.state.upstream, 'ended', 'stop erased the upstream end witness')
    const timedOut = now >= 3
    assert.deepEqual([ended.effect, ended.state.buffered, ended.state.phase],
      ['none', 4, timedOut ? 'blocked' : 'stopping'])
    assert.equal(reduce(ended.state, start(2, now)).effect, 'none')
    const quiet = reduce(ended.state, { id: 1, kind: 'drain', now }).state
    assert.deepEqual([quiet.result, quiet.upstream], [timedOut ? 'failed' : 'cancelled', 'ended'])
    assert.equal(reduce(quiet, start(2, now)).effect, 'source')
  }
}

test('V1-73-C · source completion during stop never certifies silence or repairs a missed stop bound', () => {
  endOracle(step)
  const ignoreEnd: typeof step = (s, e) => e.kind === 'sourceEnd' && s.phase === 'stopping'
    ? step(s, { ...e, kind: 'tick' }) : step(s, e)
  assert.throws(() => endOracle(ignoreEnd), /stop erased the upstream end witness/)
})
