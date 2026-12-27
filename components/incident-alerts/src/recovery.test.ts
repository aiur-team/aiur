import assert from 'node:assert/strict'
import test from 'node:test'
import { recordSignal, type Signal } from './signal.ts'
import { applyRecovery, type Recovery, type RecoveryState, type Monitor } from './recovery.ts'

const source = { project: 'garden', resource: 'runner-pool', origin: 'ci', topic: 'jobs', streamGeneration: 'g1' }
const pool = { ...source, code: 'queueFull' }
const empty = (): RecoveryState => ({ episodes: new Map(), seen: new Map(), deployments: new Map() })
// Simulated listener. Its delivered interval includes this observation.
const monitor = (from: number, through: number): Monitor => ({ ...source, authorized: true, from, through })
function failure(sequence: number, more: Partial<Signal> = {}): Signal {
  return { ...pool, sequence, kind: 'failure', eventId: 'e' + sequence, evidenceRef: 'log' + sequence, run: 'r' + sequence,
    owner: 'ops', nextAction: 'probe', ...more }
}

function fail(state: RecoveryState, sequence: number, more: Partial<Signal> = {}) {
  const result = recordSignal(failure(sequence, more), state)
  assert.ok(typeof result === 'object', String(result))
  return result
}

function up(episode: string, sequence: number): Recovery {
  return { ...pool, episode, sequence, kind: 'recovered', eventId: 'e' + sequence, evidenceRef: 'health' + sequence }
}

function deploy(episode: string, sequence: number, revision = 'build-2'): Recovery {
  return { ...pool, episode, sequence, kind: 'deployed', revision, eventId: 'e' + sequence, evidenceRef: 'deployment' + sequence }
}

function probe(episode: string, sequence: number, revision = 'build-2'): Recovery {
  return { ...pool, episode, sequence, kind: 'fix-verified', revision, eventId: 'e' + sequence, evidenceRef: 'probe' + sequence }
}

function accept(state: RecoveryState, event: Recovery, current = monitor(6, event.sequence)) {
  const result = applyRecovery(event, state, current)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('clear at 7, recur at 8, then replay the old recovery and verify only the original fix', () => {
  const state = empty(), first = fail(state, 6), { incident, episode } = first
  const recovered = accept(state, up(episode, 7))
  assert.deepEqual(recovered, { incident, episode, active: false, affectedRuns: 1, verifiedFix: false,
    noticeKey: JSON.stringify(['recovered', episode]), duplicate: false })
  const restarted = structuredClone(state), next = fail(restarted, 8)
  assert.notEqual(next.episode, episode)
  const before = structuredClone(restarted)
  const replay = accept(restarted, up(episode, 7))
  assert.deepEqual([replay.duplicate, replay.noticeKey], [true, null])
  assert.equal(applyRecovery(up(episode, 9), restarted, monitor(6, 9)), 'stale')
  assert.deepEqual(restarted, before)
  const deployed = accept(restarted, deploy(episode, 10))
  assert.deepEqual([deployed.active, deployed.verifiedFix, deployed.noticeKey], [false, false, null])
  const checked = accept(restarted, probe(episode, 11))
  assert.deepEqual([checked.episode, checked.verifiedFix, checked.noticeKey], [episode, true, null])
  const [old, current] = restarted.episodes.get(incident)!
  assert.deepEqual([old.active, old.verification?.revision, [...old.runs]], [false, 'build-2', ['r6']])
  assert.equal(old.verification?.deployment.evidenceRef, 'deployment10')
  assert.deepEqual([current.active, current.verification, [...current.runs]], [true, undefined, ['r8']])
  assert.equal(recordSignal(failure(7, { eventId: 'late' }), restarted), 'stale')
  assert.equal(fail(restarted, 6).active, false)
})

test('a hole holds the incident open until the listener has applied every event since it began', () => {
  const state = empty(), { episode, incident } = fail(state, 49), back = up(episode, 52)
  fail(state, 51)
  assert.equal(applyRecovery(back, state, monitor(51, 52)), 'gap')
  assert.equal(state.episodes.get(incident)![0].active, true)
  fail(state, 50)
  const closed = accept(state, back, monitor(49, 52))
  assert.deepEqual([closed.active, closed.affectedRuns, closed.verifiedFix], [false, 3, false])
  assert.deepEqual([...state.episodes.get(incident)![0].positions.values()], [{ first: 49, latest: 52, latestOther: 51 }])
})

test('a missed recovery followed by another failure cannot close both outages on a later announcement', () => {
  const state = empty(), { episode, incident } = fail(state, 1)
  assert.equal(applyRecovery(up(episode, 3), state, monitor(1, 1)), 'gap')
  fail(state, 4)
  fail(state, 2)
  assert.equal(applyRecovery(up(episode, 5), state, monitor(1, 5)), 'gap')
  assert.equal(state.episodes.get(incident)![0].active, true)
})

test('an opening copy alone does not count as another failure after recovery', () => {
  for (const retry of [2, 4]) {
    const state = empty()
    const { episode } = fail(state, 3, { eventId: 'e1', run: 'r1', evidenceRef: 'log1' })
    assert.equal(applyRecovery(up(episode, 2), state, monitor(2, 3)), 'gap')
    assert.equal(fail(state, 1).duplicate, true)
    const closed = accept(state, up(episode, retry), monitor(1, Math.max(3, retry)))
    assert.deepEqual([closed.active, closed.affectedRuns], [false, 1])
  }
})

test('keep a distinct failure at the copy position, even on the same run', () => {
  const state = empty(), { episode } = fail(state, 3, { eventId: 'e1', run: 'r1', evidenceRef: 'log1' })
  fail(state, 3, { run: 'r1' })
  assert.equal(applyRecovery(up(episode, 2), state, monitor(2, 3)), 'gap')
  fail(state, 1)
  assert.equal(applyRecovery(up(episode, 2), state, monitor(1, 3)), 'gap')
  assert.equal(applyRecovery(up(episode, 4), state, monitor(1, 4)), 'gap')
})

test('keep both failures when the original shares a position with a different event', () => {
  const state = empty(), { episode } = fail(state, 3, { eventId: 'e1', run: 'r1', evidenceRef: 'log1' })
  fail(state, 1, { eventId: 'other', run: 'r2' })
  assert.equal(fail(state, 1).duplicate, true)
  const result = accept(state, up(episode, 2), monitor(1, 3))
  assert.deepEqual([result.active, result.affectedRuns], [false, 2])
})

test('a copy after recovery does not hide an earlier independent failure or delay clearance', () => {
  const state = empty(), { episode } = fail(state, 4, { eventId: 'e1', run: 'r1', evidenceRef: 'log1' })
  fail(state, 2)
  assert.equal(applyRecovery(up(episode, 3), state, monitor(2, 4)), 'gap')
  fail(state, 1)
  const result = accept(state, up(episode, 3), monitor(1, 4))
  assert.deepEqual([result.active, result.affectedRuns], [false, 2])
})

test('an older snapshot without distinct positions never drops a possible later failure', () => {
  const state = empty(), { episode, incident } = fail(state, 3, { eventId: 'e1', run: 'r1', evidenceRef: 'log1' })
  const [line] = state.episodes.get(incident)![0].positions.values()
  delete line.latestOther
  fail(state, 1)
  assert.equal(applyRecovery(up(episode, 2), state, monitor(1, 3)), 'gap')
})

test('a recovery before the first copy cannot clear a later failure on reannouncement', () => {
  const state = empty()
  const { incident, episode } = fail(state, 3, { eventId: 'e1', run: 'r1', evidenceRef: 'log1' })
  const early = up(episode, 2)
  assert.equal(applyRecovery(early, state, monitor(2, 3)), 'gap')
  const disk = structuredClone(state)
  assert.equal(fail(disk, 1).duplicate, true)
  fail(disk, 4)
  assert.equal(applyRecovery(up(episode, 5), disk, monitor(1, 5)), 'gap')
  assert.equal(disk.episodes.get(incident)![0].active, true)
})

test('a recovery seen before the outage survives a restart and cannot clear a later failure', () => {
  const first = fail(empty(), 1)
  const state = empty()
  assert.equal(applyRecovery(up(first.episode, 3), state, monitor(1, 3)), 'gap')
  assert.equal(state.episodes.size, 0)
  const disk = structuredClone(state)
  fail(disk, 1)
  fail(disk, 4)
  assert.equal(applyRecovery(up(first.episode, 5), disk, monitor(1, 5)), 'gap')
  assert.equal(disk.episodes.get(first.incident)![0].active, true)
  fail(state, 1)
  assert.equal(accept(state, up(first.episode, 3), monitor(1, 3)).active, false)
})

test('valid recovery positions outlive invalid monitor intervals, even before opening', () => {
  const { incident, episode } = fail(empty(), 1)
  for (const before of [false, true]) for (const range of [monitor(4, 3), monitor(0, 3), monitor(1, NaN)]) {
    const state = empty()
    if (!before) fail(state, 1)
    assert.equal(applyRecovery(up(episode, 3), state, range), 'gap')
    if (before) fail(state, 1)
    fail(state, 4)
    assert.equal(applyRecovery(up(episode, 5), state, monitor(1, 5)), 'gap')
    assert.equal(state.episodes.get(incident)![0].active, true)
  }
})

test('only the named episode in the same project, resource, cause and stream can clear', () => {
  const state = empty(), { episode } = fail(state, 6), back = up(episode, 7)
  fail(state, 6, { project: 'other' })
  fail(state, 6, { resource: 'other', eventId: 'disk' })
  fail(state, 6, { code: 'probe', eventId: 'probe' })
  const snapshot = structuredClone(state)
  for (const field of ['project', 'resource', 'origin', 'topic', 'streamGeneration']) {
    const changed = { ...monitor(6, 7), [field]: 'other' }
    assert.equal(applyRecovery(back, state, changed), 'denied')
    assert.equal(applyRecovery({ ...back, [field]: 'other' }, state, changed), 'gap')
  }
  for (const authorized of [false, undefined, 1, 'true']) {
    assert.equal(applyRecovery(back, state, { ...monitor(6, 7), authorized } as Monitor), 'denied')
  }
  for (const change of [{ code: 'probe' }, { episode: 'missing' }, { code: null }]) {
    assert.equal(applyRecovery({ ...back, ...change }, state, monitor(6, 7)), 'gap')
  }
  assert.equal(applyRecovery({ ...back, sequence: 6 }, state, monitor(6, 7)), 'stale')
  const key = JSON.stringify([JSON.stringify(['garden', 'runner-pool', 'queueFull']),
    JSON.stringify(['ci', 'jobs', 'g1']), 'missing'])
  assert.deepEqual(state, { ...snapshot, firstRecovery: new Map([[key, 7]]) })
  accept(state, back)
  assert.deepEqual([...state.episodes.values()].map(list => list[0].active), [false, true, true, true])
})

test('incomparable streams cannot be ordered by their sequence numbers', () => {
  for (const change of [{ streamGeneration: 'g2' }, { topic: 'other' }, { origin: 'other' }]) {
    const state = empty(), { episode } = fail(state, 6)
    fail(state, 1, { ...change, eventId: 'restart' })
    const snapshot = structuredClone(state)
    assert.equal(applyRecovery(up(episode, 7), state, monitor(1, 7)), 'gap')
    assert.equal(applyRecovery({ ...up(episode, 7), ...change }, state, { ...monitor(1, 7), ...change }), 'gap')
    assert.deepEqual(state, snapshot)
  }
})

test('a new stream may start at one after recovery but cannot verify the old fix', () => {
  const state = empty(), first = fail(state, 6)
  accept(state, up(first.episode, 7))
  accept(state, deploy(first.episode, 8))
  const streamGeneration = 'g2', next = fail(state, 1, { streamGeneration, eventId: 'next' })
  assert.notEqual(first.episode, next.episode)
  assert.equal(applyRecovery({ ...probe(first.episode, 9), streamGeneration }, state,
    { ...monitor(1, 9), streamGeneration }), 'gap')
  assert.deepEqual(state.episodes.get(first.incident)!.map(item => [item.active, !!item.verification]), [[false, false], [true, false]])
})

test('a check needs its own evidence and the latest deployed revision after the last failure', () => {
  const state = empty(), { episode } = fail(state, 6)
  assert.equal(accept(state, deploy(episode, 7)).verifiedFix, false)
  assert.equal(applyRecovery(probe(episode, 8), state, monitor(6, 8)), 'gap')
  fail(state, 8)
  accept(state, up(episode, 9))
  assert.equal(applyRecovery(probe(episode, 10), state, monitor(6, 10)), 'gap')
  const current = deploy(episode, 12, 'build-3')
  accept(state, current)
  assert.equal(applyRecovery(deploy(episode, 11), state, monitor(6, 12)), 'stale')
  const snapshot = structuredClone(state)
  for (const event of [probe(episode, 13), probe(episode, 10, 'build-3'),
    { ...probe(episode, 13, 'build-3'), evidenceRef: current.evidenceRef },
    { ...probe(episode, 13, 'build-3'), evidenceRef: 'health9' }]) {
    assert.equal(applyRecovery(event, state, monitor(6, 13)), 'gap')
  }
  assert.deepEqual(state, snapshot)
  const verified = probe(episode, 13, 'build-3')
  assert.equal(accept(state, verified).verifiedFix, true)
  assert.equal(accept(state, verified).duplicate, true)
})

test('an event ID cannot change facts or evidence on replay, including across failure and recovery', () => {
  const state = empty(), { episode } = fail(state, 6), back = up(episode, 7)
  assert.equal(applyRecovery({ ...back, eventId: 'e6' }, state, monitor(6, 7)), 'conflict')
  accept(state, back)
  const snapshot = structuredClone(state)
  for (const change of [{ episode: 'other' }, { evidenceRef: 'edited' }, { code: null }, { kind: 'deployed', revision: 'v2' }]) {
    assert.equal(applyRecovery({ ...back, ...change } as Recovery, state, monitor(6, 7)), 'conflict')
  }
  assert.equal(accept(state, { ...back, sequence: 8 }).duplicate, true)
  assert.equal(recordSignal(failure(8, { eventId: 'e7' }), state), 'conflict')
  assert.deepEqual(state, snapshot)
})

test('an invalid observation or missing authority changes nothing', () => {
  const state = empty(), { episode } = fail(state, 6), snapshot = structuredClone(state)
  const bad = (event: unknown) => assert.equal(applyRecovery(event as Recovery, state, monitor(6, 7)), 'invalidSignal')
  const back = up(episode, 7)
  for (const field of Object.keys(back)) for (const v of [' ', undefined, '\ud800']) bad({ ...back, [field]: v })
  for (const kind of ['gap', 'constructor', 'failure', 'deployed', 'fix-verified']) bad({ ...back, kind })
  for (const sequence of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1]) bad({ ...back, sequence })
  assert.deepEqual(state, snapshot)
})

test('an incomplete source cannot establish deployment or independent verification', () => {
  const state = empty(), { episode } = fail(state, 6)
  accept(state, up(episode, 7))
  const saved = structuredClone(state)
  for (const current of [monitor(6, 7), monitor(9, 8), monitor(0, 10), monitor(NaN, 10)]) {
    assert.equal(applyRecovery(deploy(episode, 8), state, current), 'gap')
  }
  assert.deepEqual(state, saved)
  accept(state, deploy(episode, 8))
  assert.equal(applyRecovery(probe(episode, 9), state, monitor(7, 9)), 'gap')
  assert.equal(accept(state, probe(episode, 9)).verifiedFix, true)
})

test('bounded clearance across authority, delivery holes, freshness, episode and stream', () => {
  let cases = 0, closures = 0
  for (const authorized of [false, true]) for (const from of [5, 6, 7]) for (const through of [6, 7, 8]) {
    for (const sequence of [5, 6, 7, 8]) for (const episode of ['["garden","ci","jobs","e6"]', 'old']) {
      for (const streamGeneration of ['g1', 'g2']) {
        const state = empty(), active = fail(state, 6)
        const event = { ...up(episode, sequence), streamGeneration, eventId: 'candidate' }
        const result = applyRecovery(event, state, { ...monitor(from, through), streamGeneration, authorized })
        const mayClose = authorized && from <= 6 && through >= sequence && sequence > 6 &&
          episode === active.episode && streamGeneration === 'g1'
        assert.equal(!state.episodes.get(active.incident)![0].active, mayClose)
        assert.equal(typeof result === 'object' && !!result.noticeKey, mayClose)
        if (mayClose) closures++
        cases++
      }
    }
  }
  assert.deepEqual([cases, closures], [288, 6])
})
