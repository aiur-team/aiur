// docs/research/2026-12-15-aiur-v1-component-review/implementation/
// components/BO-72.md:48–64,112–115,126–185,197 and integration/reviews/66-78.md (V1-72).
// #9601 corrected the competing commit. See components/verify/test/segment.test.ts for the implementation comparison.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-72',
  scope: 'Ordered words, one last flush and a manual edit in two independent recording and thread pairs.',
  assumptions: [
    'BO-74 supplies typed frames from sequence 1. Segment IDs are opaque. A revisable final is a preview. Only one segment may be unsettled.',
    'The host supplies monotone milliseconds and delivers a timer at the configured bound, even in silence. A fresh recording ID is never reused.',
    'Append records a recognition result. BO-60 owns the editable draft. A whole-draft manual correction takes precedence over further recognition until the next recording.',
  ],
  invariants: [
    'Append once per recording and segment. A duplicate can advance the cursor but cannot consume another preview. No flush settles an unconsumed position, including a rejected conflict.',
    'A new segment cannot overtake the open preview. Repeated stop cannot extend the deadline. Denial remains visible even after timeout or lost identity.',
    'No recognition event sends text or overwrites a manual correction. Frames and timers for another recording have no authority.',
  ],
  progress: 'Replay the missing prefix in order or retain unsettled words for review. A timer retires a pending flush by 2000 ms in the example.',
  exclusions: [
    'The adapter, microphone, clock delivery and real composer are external. This checks the effect protocol, not actual capture or submission.',
    'Two segments, two words, and one recording per thread. The bounded sequence check uses three arrivals and no malformed wire data.',
  ],
  tickets: {
    'V1-72-A': 'Replace previews, reject gaps and changed commits, and append identical words for distinct segments.',
    'V1-72-B': 'Bound the last flush, reject a late callback and require review after a loss of identity.',
    'V1-72-C': 'Preserve edits across corrections, permission loss and a thread switch. Never submit.',
  },
} as const

type Session = 'A' | 'B'
type Word = 'Oak' | 'Elm'
type Segment = { id: 1 | 2, text: Word }
type Frame = Segment & { kind: 'preview' | 'commit', seq: number }
type Event = { session: Session, now: number } & (Frame | { kind: 'stop' | 'flushed' | 'tick' | 'revoke' | 'lostIdentity' } | { kind: 'edit', text: string })
type State = {
  session: Session, next: number, committed: readonly Segment[], preview: Segment | null,
  edit: string | null, deadline: number | null, status: 'open' | 'settled' | 'review' | 'denied',
  missingThrough: number,
}
type Outcome = { state: State, effect: 'append' | 'flush' | 'none', result: 'ok' | 'stale' | 'gap' | 'conflict' }

function open(session: Session): State {
  return { session, next: 1, committed: [], preview: null, edit: null, deadline: null, status: 'open', missingThrough: 0 }
}
function draft(s: State): string {
  return s.edit ?? [...s.committed, ...(s.preview ? [s.preview] : [])].map(part => part.text).join(' ')
}

export function step(s: State, e: Event): Outcome {
  const keep = (result: Outcome['result'], state = s): Outcome => ({ state, effect: 'none', result })
  if (s.session !== e.session) return keep('stale')
  if (e.kind === 'revoke') return s.status === 'denied' ? keep('stale') : keep('ok', { ...s, status: 'denied' })
  const waiting = s.preview !== null || s.next <= s.missingThrough
  if (s.status === 'open' && s.deadline !== null && e.now >= s.deadline) {
    s = { ...s, status: 'review' }
  }
  if (e.kind === 'edit') return keep('ok', { ...s, edit: e.text })
  if (s.status !== 'open') return keep('stale')
  switch (e.kind) {
    case 'tick': return keep('ok')
    case 'lostIdentity': return keep('ok', { ...s, status: 'review' })
    case 'stop': return s.deadline === null
      ? { state: { ...s, deadline: e.now + 2000 }, effect: 'flush', result: 'ok' }
      : keep('stale')
    case 'flushed': return s.deadline === null ? keep('stale') : keep('ok', { ...s, status: waiting ? 'review' : 'settled' })
    case 'preview':
    case 'commit': {
      const reject = (reason: 'gap' | 'conflict') => keep(reason, e.seq < s.next ? s :
        { ...s, missingThrough: Math.max(e.seq, s.missingThrough) })
      if (e.seq > s.next) return reject('gap')
      const prior = s.committed.find(item => item.id === e.id)
      if (prior && e.kind === 'commit' && prior.text !== e.text) return reject('conflict')
      if (e.seq < s.next) return keep('stale')
      const advanced = { ...s, next: s.next + 1 }
      if (prior) return e.kind === 'commit' ? keep('ok', advanced) : reject('conflict')
      if (s.preview && s.preview.id !== e.id) return reject('conflict')
      const part = { id: e.id, text: e.text }
      if (e.kind === 'preview') return keep('ok', { ...advanced, preview: part })
      return {
        state: { ...advanced, committed: [...s.committed, part], preview: null },
        effect: 'append', result: 'ok',
      }
    }
  }
}

function frame(seq: number, kind: Frame['kind'], id: Segment['id'], text: Word, session: Session = 'A', now = 0): Frame & { session: Session, now: number } {
  return { session, now, seq, kind, id, text }
}

test('V1-72-A · corrected words, missing sequence and exact replay before the next identical phrase', () => {
  const oak = step(open('A'), frame(1, 'preview', 1, 'Oak')).state
  const gap = step(oak, frame(3, 'commit', 1, 'Elm'))
  assert.equal(gap.result, 'gap')
  assert.equal(draft(gap.state), 'Oak')
  assert.equal(gap.state.committed.length, 0)
  const elm = step(gap.state, frame(2, 'preview', 1, 'Elm')).state
  const commit = frame(3, 'commit', 1, 'Elm')
  const once = step(elm, commit)
  assert.equal(once.effect, 'append')
  assert.equal(step(once.state, commit).effect, 'none')
  assert.equal(step(once.state, frame(3, 'commit', 1, 'Oak')).result, 'conflict')
  const twice = step(once.state, frame(4, 'commit', 2, 'Elm')).state
  assert.equal(draft(twice), 'Elm Elm')
  const byText = new Set(twice.committed.map(part => part.text))
  assert.equal(byText.size, 1, 'a text deduplicator loses the second deliberate word')
})

test('V1-72-A · every ordered or retransmitted commit in three arrivals, checked against the accepted prefix', () => {
  const cases = [1, 2, 3].flatMap(seq => ([1, 2] as const).flatMap(id =>
    (['Oak', 'Elm'] as const).flatMap(text => (['A', 'B'] as const).map(session => frame(seq, 'commit', id, text, session)))))
  let count = 0
  for (const a of cases) for (const b of cases) for (const c of cases) {
    let current = open('A')
    const accepted: Frame[] = []
    const words = new Map<number, Word>()
    for (const event of [a, b, c]) {
      const out = step(current, event)
      const key = event.id
      const recorded = words.get(key)
      const status = event.session === 'B' ? 'stale' : event.seq > accepted.length + 1 ? 'gap'
        : recorded && recorded !== event.text ? 'conflict' : event.seq <= accepted.length ? 'stale' : 'ok'
      assert.equal(out.result, status)
      assert.equal(out.effect, status === 'ok' && !recorded ? 'append' : 'none')
      if (status === 'ok') {
        accepted.push(event)
        words.set(key, event.text)
      }
      assert.equal(out.state.next, accepted.length + 1)
      assert.deepEqual(out.state.committed.map(item => [item.id, item.text]), [...words])
      current = out.state
    }
    count++
  }
  assert.equal(count, 13824)
})

test('V1-72-B · a duplicate stop does not buy another 2000 ms. An on-time final or an explicit review resolves uncertainty', () => {
  const committed = step(open('A'), frame(1, 'commit', 1, 'Oak')).state
  const provisional = step(committed, frame(2, 'preview', 2, 'Elm')).state
  const first = step(provisional, { session: 'A', now: 10, kind: 'stop' })
  const replay = step(first.state, { session: 'A', now: 2009, kind: 'stop' })
  assert.deepEqual([first.effect, replay.effect, replay.state.deadline], ['flush', 'none', 2010])
  const last = step(replay.state, frame(3, 'commit', 2, 'Elm', 'A', 2009)).state
  assert.equal(step(last, { session: 'A', now: 2009, kind: 'flushed' }).state.status, 'settled')
  for (const late of [frame(3, 'commit', 2, 'Elm', 'A', 2010), { kind: 'tick', session: 'A', now: 2010 } as const]) {
    const stopped = step(replay.state, late).state
    assert.deepEqual([stopped.status, stopped.committed.length, stopped.preview?.text], ['review', 1, 'Elm'])
  }
  const lost = step(provisional, { session: 'A', now: 0, kind: 'lostIdentity' }).state
  assert.equal(lost.status, 'review')
  assert.equal(step(lost, frame(3, 'commit', 2, 'Elm')).effect, 'none')
})

test('V1-72-B/C · two threads, permission loss and manual edits across all 48 late callback cases', () => {
  let count = 0
  for (const kind of ['stop', 'revoke', 'lostIdentity'] as const) for (const source of ['A', 'B'] as const)
    for (const arrival of ['preview', 'commit'] as const) for (const now of [1, 2000])
      for (const text of ['Oak', 'Elm'] as const) {
        const heard = step(open('A'), frame(1, 'preview', 1, 'Oak')).state
        const edited = step(heard, { session: 'A', kind: 'edit', text: 'Elm', now: 0 }).state
        const s = step(edited, { session: 'A', kind, now: 0 }).state
        const late = frame(2, arrival, 1, text, source, now)
        const reopened = step(s, late)
        const other = step(open('B'), late)
        assert.equal(draft(reopened.state), 'Elm')
        assert.equal(draft(other.state), '')
        assert.equal(reopened.effect, kind === 'stop' && source === 'A' && arrival === 'commit' && now < 2000 ? 'append' : 'none')
        if (kind === 'revoke') {
          assert.equal(reopened.state.status, 'denied')
          assert.equal(draft(step(reopened.state, { session: 'A', kind: 'edit', text: 'typed', now }).state), 'typed')
        }
        count++
      }
  assert.equal(count, 48)
})

test('V1-72-B/C · reopen on a fresh recording with the same next sequence. Flush cannot certify a gap', () => {
  const fromA = frame(1, 'commit', 1, 'Oak', 'A')
  const b = open('B')
  assert.deepEqual(step(b, fromA), { state: b, result: 'stale', effect: 'none' })
  const typed = step(b, { kind: 'edit', text: 'my note', session: 'B', now: 0 }).state
  const gap = step(typed, frame(2, 'commit', 2, 'Elm', 'B')).state
  const waiting = step(gap, { kind: 'stop', session: 'B', now: 0 }).state
  const flush = { kind: 'flushed', session: 'B', now: 1 } as const
  assert.equal(step(waiting, flush).state.status, 'review')
  const first = step(waiting, frame(1, 'commit', 1, 'Elm', 'B')).state
  const second = step(first, frame(2, 'commit', 2, 'Elm', 'B')).state
  assert.equal(step(second, flush).state.status, 'settled')
  assert.equal(draft(second), 'my note')
})

function continuityOracle(reduce: typeof step) {
  const stop = { session: 'A', kind: 'stop', now: 1 } as const
  const eof = { session: 'A', kind: 'flushed', now: 3 } as const
  const oak = reduce(open('A'), frame(1, 'commit', 1, 'Oak')).state
  const typed = reduce(oak, { kind: 'edit', text: 'Elm', session: 'A', now: 0 }).state
  for (const at of [1, 2, 3]) for (const action of ['commit', 'preview'] as const) {
    const bad = reduce(typed, frame(at, action, 1, 'Elm'))
    assert.equal(bad.result, at === 3 ? 'gap' : at === 1 && action === 'preview' ? 'stale' : 'conflict')
    assert.deepEqual([bad.state.next, bad.effect, draft(bad.state)], [2, 'none', 'Elm'])
    const pending = reduce(bad.state, stop).state
    // A stale conflict cannot invalidate an accepted prefix. An unconsumed
    // current position or observed future gap must be replayed before success.
    assert.equal(reduce(pending, eof).state.status, at === 1 ? 'settled' : 'review',
      at === 1 ? 'old conflict erased progress' : 'flush skipped an unresolved position')
    if (at === 1) continue
    const duplicate = reduce(pending, frame(2, 'commit', 1, 'Oak', 'A', 2))
    assert.deepEqual([duplicate.state.next, duplicate.effect], [3, 'none'])
    const after = reduce(duplicate.state, eof)
    assert.equal(after.state.status, at === 2 ? 'settled' : 'review', 'replay lost the remaining gap')
    if (at === 3) {
      const recovered = reduce(duplicate.state, frame(3, 'commit', 2, 'Oak', 'A', 2))
      assert.equal(recovered.effect, 'append')
      assert.equal(reduce(recovered.state, eof).state.status, 'settled')
      assert.equal(draft(recovered.state), 'Elm', 'recognition replaced typed text')
    }
  }
}

test('V1-72-A/B/C · reject a changed commit at the next position. Flush settles only a complete prefix.', () => {
  continuityOracle(step)
  const skipConflict: typeof step = (s, e) => {
    const out = step(s, e)
    return out.result === 'conflict' ? { ...out, state: s } : out
  }
  const eraseEdit: typeof step = (s, e) => {
    const out = step(s, e)
    return out.effect === 'append' ? { ...out, state: { ...out.state, edit: null } } : out
  }
  assert.throws(() => continuityOracle(skipConflict), /flush skipped an unresolved position/)
  assert.throws(() => continuityOracle(eraseEdit), /recognition replaced typed text/)
})

function revocationOracle(reduce: typeof step) {
  const spoken = reduce(open('A'), frame(1, 'preview', 1, 'Oak')).state
  const stopped = reduce(spoken, { session: 'A', kind: 'stop', now: 0 }).state
  for (const kind of ['tick', 'lostIdentity'] as const) for (const now of [1, 2000, 2001]) {
    const revoke = { session: 'A', kind: 'revoke', now } as const
    const retirement = { session: 'A', kind, now } as const
    for (const events of [[revoke, retirement], [retirement, revoke]]) {
      const after = events.reduce((s, event) => reduce(s, event).state, stopped)
      assert.equal(after.status, 'denied', 'retirement masked permission loss')
      assert.equal(reduce(after, frame(2, 'commit', 1, 'Elm', 'A', now)).effect, 'none')
      assert.equal(draft(after), 'Oak')
      const edited = reduce(after, { session: 'A', kind: 'edit', text: 'typing', now }).state
      assert.deepEqual([draft(edited), edited.status], ['typing', 'denied'])
    }
    assert.equal(reduce(stopped, { ...revoke, session: 'B' }).state, stopped)
  }
}

test('V1-72-B/C · revocation wins in either order with identity loss or the deadline', () => {
  revocationOracle(step)
  const firstWins: typeof step = (s, e) => e.kind === 'revoke' && s.status === 'review'
    ? { state: s, result: 'stale', effect: 'none' } : step(s, e)
  const timeoutFirst: typeof step = (s, e) => e.kind === 'revoke' && s.deadline === e.now
    ? step(s, { ...e, kind: 'tick' }) : step(s, e)
  for (const weaker of [firstWins, timeoutFirst])
    assert.throws(() => revocationOracle(weaker), /retirement masked permission loss/)
})

function orderedOracle(reduce: typeof step) {
  for (const id of [1, 2] as const) {
    const next = id === 1 ? 2 : 1
    const spoken = reduce(open('A'), frame(1, 'preview', id, 'Oak')).state
    const crossed = reduce(spoken, frame(2, 'commit', next, 'Elm'))
    assert.deepEqual([crossed.result, crossed.effect, crossed.state.next, draft(crossed.state)],
      ['conflict', 'none', 2, 'Oak'], 'another segment overtook the unresolved preview')
    const late = reduce(crossed.state, frame(3, 'commit', id, 'Oak'))
    assert.deepEqual([late.result, late.effect, draft(late.state)], ['gap', 'none', 'Oak'])
    const replay = reduce(late.state, frame(2, 'commit', id, 'Oak'))
    const done = reduce(replay.state, frame(3, 'commit', next, 'Elm'))
    assert.deepEqual([replay.effect, done.effect, draft(done.state)], ['append', 'append', 'Oak Elm'])
  }
}

test('V1-72-A · preserve preview order, then replay the corrected prefix even for opaque IDs', () => {
  orderedOracle(step)
  const commitThrough: typeof step = (s, e) => {
    if (e.kind !== 'commit' || !s.preview || s.preview.id === e.id) return step(s, e)
    const out = step({ ...s, preview: null }, e)
    return { ...out, state: { ...out.state, preview: s.preview } }
  }
  assert.throws(() => orderedOracle(commitThrough), /another segment overtook/)
})
