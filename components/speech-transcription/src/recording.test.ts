import assert from 'node:assert/strict'
import test from 'node:test'
import { finishRecording, type Recording, type RecognitionEvent } from './recording.ts'
import type { Transcript } from './segment.ts'

const prefix = { segment: '1', text: 'Oak' }
const preview = { segment: '2', text: 'El' }
const state: Transcript = { session: 'A', next: 3, committed: [prefix], preview }
const commit = { session: 'A', segment: '2', text: 'Elm', seq: 3, kind: 'commit' } as const
const flushed = { session: 'A', kind: 'flushed' } as const

// Simulated recognizer and clock. Keep queued callbacks even after cancellation.
function fixture(initial = state) {
  let receive: (event: RecognitionEvent) => void
  let fire: () => void
  const calls = { flush: 0, listeners: 0, timers: 0, deadline: 0 }
  const clock = {
    time: 0,
    now() { return this.time },
    after(ms: number, callback: () => void) {
      fire = callback
      calls.deadline = this.time + ms
      calls.timers++
      return () => { calls.timers-- }
    },
  }
  const recording: Recording = {
    state: initial,
    listen(fn, signal) {
      receive = fn
      calls.listeners++
      signal.addEventListener('abort', () => { calls.listeners-- })
    },
    flush() { calls.flush++ },
  }
  return { recording, clock, calls, emit: (event: RecognitionEvent) => receive(event), fire: () => fire() }
}

test('two stops request one flush, preserve the unfinished draft at 2000 ms and isolate B', async () => {
  const a = fixture()
  const done = finishRecording(a.recording, a.clock)
  a.clock.time = 1999
  assert.equal(finishRecording(a.recording, a.clock), done)
  assert.deepEqual(a.calls, { flush: 1, listeners: 1, timers: 1, deadline: 2000 })
  a.clock.time = 2000
  a.fire()
  assert.deepEqual(await done, { status: 'review', state })
  assert.deepEqual(a.calls, { flush: 1, listeners: 0, timers: 0, deadline: 2000 })
  const b = fixture({ ...state, session: 'B' })
  const next = finishRecording(b.recording, b.clock)
  for (const port of [a, b]) {
    port.emit(commit)
    port.emit(flushed)
  }
  assert.equal(b.calls.listeners, 1)
  assert.equal(finishRecording(a.recording, a.clock), done)
  assert.equal(a.calls.flush, 1)
  b.emit({ ...flushed, session: 'B' })
  assert.deepEqual(await next, { status: 'review', state: b.recording.state })
})

test('an on-time final settles the suffix once and the old timer cannot finish B', async () => {
  const a = fixture()
  const done = finishRecording(a.recording, a.clock)
  assert.equal(a.calls.listeners, 1)
  a.clock.time = 1900
  a.emit(commit)
  a.emit(commit)
  a.emit(flushed)
  const result = await done
  assert.deepEqual(result, {
    status: 'settled',
    state: { session: 'A', next: 4, committed: [prefix, { segment: '2', text: 'Elm' }], preview: null },
  })
  assert.deepEqual(a.calls, { flush: 1, listeners: 0, timers: 0, deadline: 2000 })
  const b = fixture({ ...state, session: 'B' })
  const next = finishRecording(b.recording, b.clock)
  a.clock.time = 2001
  a.fire()
  assert.equal(result.status, 'settled')
  assert.equal(b.calls.listeners, 1)
  b.emit({ ...commit, session: 'B', text: 'Pine' })
  b.emit({ ...flushed, session: 'B' })
  assert.equal((await next).state.committed.at(-1)?.text, 'Pine')
})

test('flush cannot bridge a conflict or gap until every rejected position is replayed', async () => {
  const initial = { ...state, next: 2, preview: null }
  const duplicate = { ...commit, ...prefix, seq: 2 }
  const conflict = { ...duplicate, text: 'Changed' }
  const cases = [
    { events: [conflict], status: 'review', next: 2 },
    { events: [conflict, duplicate], status: 'settled', next: 3 },
    { events: [{ ...conflict, seq: 1 }], status: 'settled', next: 2 },
    { events: [commit, duplicate], status: 'review', next: 3 },
    { events: [commit, duplicate, commit], status: 'settled', next: 4 },
    { events: [duplicate], missingThrough: 3, status: 'review', next: 3 },
    { events: [duplicate, commit], missingThrough: 3, status: 'settled', next: 4 },
  ]
  for (const { events, missingThrough, status, next } of cases) {
    const a = fixture(initial)
    const done = finishRecording({ ...a.recording, missingThrough }, a.clock)
    for (const event of events) a.emit(event)
    a.emit(flushed)
    const result = await done
    assert.deepEqual([result.status, result.state.next], [status, next])
    assert.deepEqual(result.state.committed.map(c => c.text), next === 4 ? ['Oak', 'Elm'] : ['Oak'])
  }
})

test('only an on-time final in the same recording can settle the preview, even with a delayed timer', async () => {
  for (const time of [0, 1999, 2000, 2001]) for (const session of ['A', 'B']) {
    for (const kind of ['commit', 'preview', 'lostIdentity', 'error'] as const) {
      const a = fixture()
      const done = finishRecording(a.recording, a.clock)
      a.clock.time = time
      a.emit({ ...commit, kind, session })
      a.emit(flushed)
      a.fire()
      const result = await done
      const onTime = time < 2000 && session === 'A'
      const settled = onTime && kind === 'commit'
      assert.equal(result.status, settled ? 'settled' : 'review')
      assert.deepEqual(result.state.committed.map(c => c.text), settled ? ['Oak', 'Elm'] : ['Oak'])
      assert.equal(result.state.preview?.text, settled ? undefined : onTime && kind === 'preview' ? 'Elm' : 'El')
      assert.deepEqual([a.calls.listeners, a.calls.timers], [0, 0])
    }
  }
})

test('a reconnect with lost identity or withdrawn permission preserves the draft for review', async () => {
  for (const phase of ['before', 'during', 'after loss', 'after timeout']) {
    const a = fixture()
    const permission = new AbortController()
    if (phase === 'before') permission.abort()
    const done = finishRecording({ ...a.recording, permission: permission.signal }, a.clock)
    if (phase === 'after loss') a.emit({ ...flushed, kind: 'lostIdentity' })
    if (phase === 'after timeout') {
      a.clock.time = 2000
      a.fire()
    }
    if (phase.startsWith('after')) assert.equal((await done).status, 'review')
    permission.abort()
    if (a.calls.flush) {
      a.emit(commit)
      a.emit(flushed)
    }
    assert.deepEqual(await done, { state, status: 'denied' })
    assert.deepEqual([a.calls.flush, a.calls.timers, a.calls.listeners], [phase === 'before' ? 0 : 1, 0, 0])
  }
})

test('synchronous replay, a reentrant stop or a failed flush always retire the listener', async () => {
  for (const mode of ['replay', 'reentrant', 'throw', 'reject']) {
    const a = fixture()
    let nested: ReturnType<typeof finishRecording> | undefined
    const recording: Recording = {
      state,
      listen(fn, signal) {
        a.recording.listen(fn, signal)
        if (mode === 'replay') fn({ session: 'A', kind: 'lostIdentity' })
      },
      flush() {
        a.recording.flush()
        if (mode === 'throw') throw new Error('offline')
        if (mode === 'reject') return Promise.reject(new Error('offline'))
        if (mode === 'reentrant') nested = finishRecording(recording, a.clock)
        a.emit(commit)
        a.emit(flushed)
      },
    }
    const done = finishRecording(recording, a.clock, 25)
    if (mode === 'reentrant') assert.equal(nested, done)
    assert.equal((await done).status, mode === 'reentrant' ? 'settled' : 'review')
    assert.deepEqual(a.calls, { flush: mode === 'replay' ? 0 : 1, listeners: 0, timers: 0, deadline: 25 })
  }
})

test('a malformed cursor cannot erase a known gap or certify lost identity on reconnect', async () => {
  for (const bad of [{ ...commit, seq: NaN }, { ...commit, segment: '' }]) {
    const a = fixture({ ...state, preview: null })
    const done = finishRecording(a.recording, a.clock)
    a.emit({ ...commit, seq: 4 })
    a.emit(bad)
    a.emit(commit)
    a.emit({ ...commit, seq: 4 })
    a.emit(flushed)
    assert.deepEqual(await done, { state: a.recording.state, status: 'review' })
  }
})

test('invalid waits leave no timer or recognition request', async () => {
  for (const wait of [NaN, -1, 0, 1.1, 2 ** 31]) {
    const a = fixture()
    const done = finishRecording(a.recording, a.clock, wait)
    assert.deepEqual(a.calls, { flush: 0, listeners: 0, timers: 0, deadline: 0 })
    assert.deepEqual(await done, { state, status: 'review' })
    const retry = finishRecording(a.recording, a.clock)
    assert.equal(a.calls.flush, 1)
    a.emit(commit)
    a.emit(flushed)
    assert.equal((await retry).status, 'settled')
  }
})
