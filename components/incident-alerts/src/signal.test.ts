import assert from 'node:assert/strict'
import test from 'node:test'
import { recordSignal, type Incidents, type Signal } from './signal.ts'

const empty = (): Incidents => ({ episodes: new Map(), seen: new Map() })
// A fixture: one full runner pool, seen from one simulated origin.
const failure: Signal = { kind: 'failure', project: 'garden', resource: 'runner-pool', code: 'queueFull', origin: 'ci', topic: 'jobs', streamGeneration: 'g1',
  sequence: 1, eventId: 'E', run: 'run-1', owner: 'ops', nextAction: 'add a runner', evidenceRef: 'job-1' }

function record(store: Incidents, more: Partial<Signal> = {}) {
  const result = recordSignal({ ...failure, ...more }, store)
  assert.ok(typeof result === 'object', String(result))
  return result
}
const nth = (n: number, runs: number): Partial<Signal> => ({ sequence: n + 1, eventId: 'E' + n, run: 'run-' + n % runs, evidenceRef: 'job-' + n })

test('two hundred failures over four runs are one episode with four affected runs', () => {
  const store = empty(), notices = []
  for (let n = 0; n < 200; n++) notices.push(record(store, nth(n, 4)).noticeKey)
  const last = record(store, nth(199, 4))
  assert.deepEqual([last.affectedRuns, last.active, last.duplicate], [4, true, true])
  // One notice, named after the first event.
  assert.deepEqual(notices.filter(key => key !== null), ['["garden","ci","jobs","E0"]'])
  assert.equal(last.episode, notices[0])
  const saved = structuredClone(store)
  for (let n = 0; n < 200; n++) assert.equal(record(store, nth(n, 4)).noticeKey, null)
  assert.deepEqual(store, saved)
  const other = record(store, { ...nth(0, 4), project: 'flight' })
  assert.notEqual(other.incident, last.incident)
  assert.deepEqual([other.affectedRuns, other.noticeKey, store.episodes.size], [1, other.episode, 2])
})

test('one event ID on two topics is two failures', () => {
  const store = empty(), a = record(store, { topic: 'account-a', resource: 'account-a' }), b = record(store, { topic: 'account-b', resource: 'account-b' })
  assert.notEqual(a.episode, b.episode)
  assert.deepEqual([a.noticeKey, b.noticeKey], [a.episode, b.episode])
  for (const name of ['account-a', 'account-b']) {
    const again = record(store, { topic: name, resource: name })
    assert.deepEqual([again.affectedRuns, again.duplicate], [1, true])
  }
  // The same holds for two origins and one resource. They share an episode.
  record(store, { run: 'run-1' })
  assert.deepEqual(record(store, { origin: 'ci-2', run: 'run-2' }).affectedRuns, 2)
})

test('several runs in one outage count once each and another cause stays separate', () => {
  const store = empty()
  for (let n = 0; n < 28; n++) record(store, nth(n, 28))
  assert.equal(record(store, nth(5, 28)).affectedRuns, 28)
  const cause = record(store, { sequence: 40, eventId: 'X', code: 'testFailed', run: 'run-3' })
  assert.deepEqual([cause.affectedRuns, cause.noticeKey], [1, cause.episode])
  // An exit code alone is no cause, so it blames neither of them.
  const unknown = record(store, { sequence: 41, eventId: 'Y', code: null, run: 'run-3' })
  const named = record(store, { sequence: 42, eventId: 'Z', code: 'null', run: 'run-3' })
  assert.equal(new Set([cause.incident, unknown.incident, named.incident]).size, 3)
  // A failure outside any run is an incident without affected runs.
  assert.equal(record(store, { sequence: 43, eventId: 'V', resource: 'host', run: null }).affectedRuns, 0)
})

test('the first and latest place in each stream and the newest next action are kept', () => {
  const store = empty(), { incident } = record(store, { sequence: 5 })
  const [episode] = store.episodes.get(incident)!
  record(store, { sequence: 3, eventId: 'early', owner: 'nobody', nextAction: 'old advice' })
  assert.equal(episode.nextAction, 'add a runner')
  record(store, { sequence: 9, eventId: 'late', owner: 'creator', nextAction: 'wait for the pool' })
  assert.equal(episode.nextAction, 'wait for the pool')
  record(store, { sequence: 2, eventId: 'other', topic: 'pool', owner: 'creator', nextAction: 'check the pool' })
  assert.deepEqual([...episode.positions], [['["ci","jobs","g1"]', { first: 3, latest: 9, latestOther: 9 }], ['["ci","pool","g1"]', { first: 2, latest: 2 }]])
  assert.deepEqual([episode.owner, episode.nextAction, store.episodes.get(incident)!.length], ['creator', 'check the pool', 1])
})

test('missing data or a claimed recovery changes nothing', () => {
  const store = empty()
  record(store)
  const saved = structuredClone(store)
  for (const kind of ['gap', 'recovered', 'plannedSleep', undefined]) {
    assert.equal(recordSignal({ ...failure, eventId: 'next', sequence: 2, kind } as unknown as Signal, store), 'notFailure')
  }
  assert.deepEqual(store, saved)
})

test('after a recovery an old failure is stale and a new one is a new episode', () => {
  const store = empty(), first = record(store, { sequence: 4 }), [closed] = store.episodes.get(first.incident)!
  // What #9192 will do for a verified recovery at sequence 6.
  closed.active = false
  closed.positions.set('["ci","jobs","g1"]', { first: 4, latest: 6 })
  for (const sequence of [2, 6]) assert.equal(recordSignal({ ...failure, sequence, eventId: 'late' }, store), 'stale')
  assert.deepEqual([record(store, { sequence: 4 }).active, record(store, { sequence: 4 }).episode], [false, first.episode])
  const again = record(store, { sequence: 7, eventId: 'again', run: 'run-9' })
  assert.deepEqual([again.affectedRuns, again.active, again.noticeKey], [1, true, again.episode])
  assert.notEqual(again.episode, first.episode)
  // An old failure that arrives now does not count in the new episode.
  assert.equal(recordSignal({ ...failure, sequence: 5, eventId: 'older', run: 'run-7' }, store), 'stale')
  assert.equal(record(store, { sequence: 7, eventId: 'again', run: 'run-9' }).affectedRuns, 1)
  assert.deepEqual(store.episodes.get(first.incident)!.map(({ id, active, runs }) => [id, active, runs.size]), [[first.episode, false, 1], [again.episode, true, 1]])
  // A rebuilt stream counts from one again, so its numbers are not older.
  closed.active = false
  store.episodes.get(first.incident)![1].active = false
  assert.equal(record(store, { sequence: 1, eventId: 'rebuilt', streamGeneration: 'g2' }).affectedRuns, 1)
})

test('one event ID with other facts is a conflict and a new sequence is not', () => {
  const store = empty()
  record(store)
  const saved = structuredClone(store)
  for (const change of [{ resource: 'x' }, { code: 'x' }, { run: 'x' }, { evidenceRef: 'x' }]) {
    assert.equal(recordSignal({ ...failure, ...change }, store), 'conflict', JSON.stringify(change))
  }
  assert.equal(record(store, { sequence: 8, streamGeneration: 'g2' }).duplicate, true)
  assert.deepEqual(store, saved)
})

test('only an earlier copy of the opening in its stream can extend the recovery interval', () => {
  const store = empty(), first = record(store, { sequence: 5 })
  record(store, { eventId: 'other', sequence: 6, owner: 'operator', nextAction: 'check CI' })
  const saved = structuredClone(store)
  record(store, { eventId: 'other', sequence: 2 })
  record(store, { streamGeneration: 'g2' })
  assert.equal(recordSignal({ ...failure, run: 'different' }, store), 'conflict')
  assert.deepEqual(store, saved)

  const repeat = record(store, { sequence: 3 })
  assert.deepEqual(repeat, { ...first, duplicate: true, noticeKey: null })
  const [episode] = saved.episodes.get(first.incident)!
  episode.positions.get('["ci","jobs","g1"]')!.first = 3
  assert.deepEqual(store, saved)
})

test('the same opening cannot backdate another stream generation', () => {
  const store = empty()
  record(store, { sequence: 6 })
  record(store, { eventId: 'second', sequence: 3, streamGeneration: 'g2' })
  const saved = structuredClone(store)
  assert.equal(record(store, { streamGeneration: 'g2' }).duplicate, true)
  assert.deepEqual(store, saved)
})

test('an incomplete signal is refused before anything is saved', () => {
  const store = empty()
  for (const field of ['project', 'resource', 'code', 'origin', 'topic', 'streamGeneration', 'eventId', 'run', 'owner', 'nextAction', 'evidenceRef']) {
    for (const value of ['', ' ', '\ud800', 7, undefined]) assert.equal(recordSignal({ ...failure, [field]: value } as Signal, store), 'invalidSignal', field)
  }
  for (const sequence of [0, -1, 1.5, NaN, '1']) assert.equal(recordSignal({ ...failure, sequence } as Signal, store), 'invalidSignal')
  assert.deepEqual(store, empty())
})

test('bounded: every history of up to five steps counts each failure once', () => {
  // Five events and a recovery step that closes every open episode. The third
  // event is a second run, the fourth another cause, the fifth another topic.
  const events: Signal[] = [{ ...failure, sequence: 1, eventId: 'a' }, { ...failure, sequence: 2, eventId: 'b' }, { ...failure, sequence: 3, eventId: 'c', run: 'run-2' },
    { ...failure, sequence: 4, eventId: 'd', code: 'testFailed' }, { ...failure, sequence: 1, eventId: 'a', topic: 'pool', run: 'run-3' }]
  const recovery = events.length
  let histories = 0, stale = 0
  function walk(steps: number[]) {
    if (steps.length) {
      histories++
      const store = empty()
      const accepted: { signal: Signal, at: number }[] = []
      steps.forEach((step, at) => {
        if (step === recovery) {
          for (const list of store.episodes.values()) for (const episode of list) episode.active = false
          return
        }
        const signal = events[step], about = JSON.stringify([steps, at]), result = recordSignal(signal, store)
        // What must be true, read from the history alone.
        const same = accepted.filter(item => item.signal.code === signal.code)
        const cleared = steps.lastIndexOf(recovery, at), open = same.filter(item => item.at > cleared)
        if (accepted.some(item => item.signal === signal)) {
          assert.ok(typeof result === 'object' && result.duplicate && result.noticeKey === null, about)
          return
        }
        if (same.some(item => item.at < cleared && item.signal.topic === signal.topic && item.signal.sequence >= signal.sequence)) {
          stale++
          assert.equal(result, 'stale', about)
          return
        }
        accepted.push({ signal, at })
        open.push({ signal, at })
        assert.ok(typeof result === 'object' && !result.duplicate && result.active, about)
        assert.equal(result.affectedRuns, new Set(open.map(item => item.signal.run)).size, about)
        assert.equal(result.noticeKey, open.length === 1 ? result.episode : null, about)
        assert.equal(result.episode, JSON.stringify(['garden', 'ci', open[0].signal.topic, open[0].signal.eventId]), about)
      })
    }
    if (steps.length < 5) for (let step = 0; step <= recovery; step++) walk([...steps, step])
  }
  walk([])
  assert.equal(histories, 6 + 36 + 216 + 1296 + 7776)
  assert.ok(stale > 0)
})
