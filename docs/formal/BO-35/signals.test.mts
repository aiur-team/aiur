import assert from 'node:assert/strict'
import test from 'node:test'
import { at, empty, explore, failed, log, pairs, record, replay, type Event, type Weaker } from './signals.mts'

const [e1, e2, e2b, e3, e4, e5, e6, e7, e8, e9, e10, g1] = log

test('BO-35 allowed: two outages in order, a verified fix, and 200 failures over four runs', () => {
  const { state, answers } = replay([e1, e2, e3, e4, e5, e6, e7, e8, e9, e10])
  assert.deepEqual(answers, ['opened', 'counted', 'closed', 'noted', 'opened', 'stale', 'closed', 'gap', 'noted', 'fixed'])
  assert.deepEqual(state.episodes.map(({ runs, active, fixed }) => [runs, active, fixed]), [[['r1', 'r2'], false, false], [['r1'], false, true]])
  const many = Array.from({ length: 200 }, (_, i) => failed(i + 1, 'r' + i % 4)), storm = replay([...many, ...many])
  assert.deepEqual([storm.state.episodes.length, storm.state.episodes[0].runs.length, storm.answers.filter(is => is === 'repeat').length], [1, 4, 200])
})

test('BO-35 refused: a late recovery, a deployment alone, no authority, and incomplete signals', () => {
  assert.deepEqual(replay([e1, e2, e3, e4, e5, e3, e6, e2b]).answers.slice(-3), ['repeat', 'stale', 'stale'])
  assert.equal(replay([e1, e2, e3, e4, e5, e3, e6]).state.episodes[1].active, true)
  assert.deepEqual([replay([e1, e2, e3, e4, e5, e6, e7, e8, e9]).state.episodes[1].fixed, record(replay([e1, e2]).state, e3, false).answer.is], [false, 'no authority'])
  for (const bad of [failed(0, 'r1'), failed(1, ''), at(1, 'failure'), at(3, 'recovered'), failed(1, 'r1', { cause: ' ' }), at(8, 'fix verified', { episode: 'e4' })])
    assert.deepEqual(record(empty, bad, true), { state: empty, answer: { is: 'invalid' } })
  // Every other field is needed. An unknown cause or run is null, and that is not the same as a missing one.
  for (const [event, fields] of [[e1, ['run']], [e3, ['episode']], [e9, ['revision']], [e10, ['episode', 'revision']]] as const)
    for (const field of ['project', 'origin', 'topic', 'generation', 'sequence', 'id', 'resource', 'cause', ...fields]) {
      const { [field as 'id']: _, ...rest } = event
      assert.equal(record(empty, rest as Event, true).answer.is, 'invalid', event.kind + ' ' + field)
    }
  // A kind that only a plain object knows fills no position. Otherwise it would act as a recovery and close the outage.
  const odd = at(2, 'constructor' as Event['kind'], { episode: 'e1' })
  assert.deepEqual(replay([e1, odd, e3]).answers, ['opened', 'invalid', 'gap'])
  assert.deepEqual(replay([e1, odd, e3], 'an inherited name is a kind').answers, ['opened', 'closed', 'stale'])
  // One position holds one event. A second one at the place of a recovery, or a recovery at the place of a failure, changes nothing.
  assert.equal(replay([e1, e2, e3, failed(3, 'r9', { id: 'odd' })]).answers.at(-1), 'stale')
  assert.equal(replay([e1, at(1, 'recovered', { id: 'odd', episode: 'e1' })]).answers.at(-1), 'gap')
  assert.deepEqual(record(empty, at(1, 'failure', { run: null }), true).answer, { is: 'opened', runs: 0, atLeast: true })
})

test('BO-35 refused: a deployment of another project or resource, or an older one, proves no fix', () => {
  const closed = [e1, e2, e3], fix = at(5, 'fix verified', { episode: 'e1', revision: 'v2' })
  for (const [other, answer] of [[{}, 'fixed'], [{ project: 'Q' }, 'gap'], [{ resource: 'runner' }, 'gap']] as const) {
    const events = [...closed, at(4, 'deployed', { revision: 'v2', ...other }), ...('project' in other ? [failed(4, 'r1', { resource: 'runner' })] : []), fix]
    assert.equal(replay(events).answers.at(-1), answer)
    assert.equal(replay(events, 'a deployment anywhere').answers.at(-1), 'project' in other ? 'gap' : 'fixed')
  }
  // Version 3 replaced version 2 before the check, also when the older report comes last.
  const late = [...closed, at(5, 'deployed', { revision: 'v3' }), at(4, 'deployed', { revision: 'v2' }), at(6, 'fix verified', { episode: 'e1', revision: 'v2' })]
  assert.equal(replay(late).answers.at(-1), 'gap')
  // A second deployment at the place of the first one replaces nothing. A deployment at the place of the failure is not after it.
  const second = [...closed, at(4, 'deployed', { revision: 'v1' }), at(4, 'deployed', { id: 'odd', revision: 'v2' }), fix]
  const tie = [e1, e2, at(2, 'deployed', { id: 'odd', revision: 'v2' }), e3, at(4, 'fix verified', { episode: 'e1', revision: 'v2' })]
  assert.deepEqual([replay(second).answers.at(-1), replay(tie).answers.at(-1)], ['gap', 'gap'])
})

test('BO-35 allowed: in order, with every event sent twice, the state follows the real outage at each step', () => {
  for (let size = 1; size <= 11; size++) {
    const down = size < 4 || (size > 5 && size < 8), { state } = replay(log.slice(0, size).flatMap(event => [event, event]))
    assert.equal(state.episodes.some(item => item.active), down, 'after ' + size)
  }
})

test('BO-35 recovery: a missing event keeps the outage open until it comes, and two streams need a person', () => {
  const { answers, state } = replay([e1, e3, e2, e3])
  assert.deepEqual([answers, state.episodes[0].active], [['opened', 'gap', 'counted', 'closed'], false])
  // Recovery 3 came before failure 2, so failure 5 joined the first outage. The repeated recovery 6 must not close it.
  const mixed = [e1, e3, e4, e5, e2, e6]
  assert.deepEqual([replay(mixed).answers.at(-1), replay(mixed, 'a repeated recovery is enough').answers.at(-1)], ['gap', 'closed'])
  // The stated limit: the new generation also reported this outage, so recovery 7 has no known order.
  assert.deepEqual([replay([e1, e2, e3, e4, e5, e6, g1, e7]).answers.at(-1), replay([e5, e7]).answers.at(-1)], ['gap', 'gap'])
})

test('BO-35 bounded: every order, repeat and loss of the twelve events', () => {
  const { states, steps, answers, fault } = explore()
  assert.equal(fault, undefined)
  assert.deepEqual([states, steps], [15_912, 402_096])
  for (const answer of ['opened', 'counted', 'closed', 'fixed', 'noted', 'repeat', 'conflict', 'stale', 'gap', 'no authority']) assert.ok(answers.has(answer), answer)
})

test('BO-35 bounded: every pair of failures from two values in each field', () => {
  assert.deepEqual(pairs(), { counts: { repeat: 192, conflict: 3_264, opened: 47_808, counted: 4_032 }, wrong: [] })
})

test('BO-35 negative control: each weaker rule for a signal breaks the promise it should keep', () => {
  const expected: Partial<Record<Weaker, string>> = {
    'close whatever is open': 'closed while it fails', 'a repeated recovery is enough': 'closed while it fails',
    'close without the missing events': 'closed over a hole', 'close by an old sequence': 'closed while it fails',
    'trust the order of two streams': 'closed while it fails',
    'anyone may close': 'changed without authority', 'an old failure counts': 'old failure counted', 'a deployment is a fix': 'unproven fix', 'a fix of any revision': 'unproven fix',
    'an earlier deployment is the fix': 'unproven fix',
    'a repeat counts': 'repeat counted',
  }
  // A fix comes last in the history, so those two searches start in the second outage.
  const second = replay([e1, e2, e3, e4, e5, e6]).state
  for (const [weaker, fault] of Object.entries(expected)) assert.equal(explore(weaker as Weaker, fault, weaker.includes('fix') ? second : empty).fault, fault, weaker)
  for (const weaker of ['other facts are a repeat', 'ignore the topic', 'ignore the origin', 'ignore the project', 'one incident for each cause', 'one incident for each resource'] as const)
    assert.deepEqual(pairs(weaker).wrong.includes('wrong incident'), true, weaker)
  assert.deepEqual(pairs('ignore an unknown run').wrong, ['wrong count'])
  // The visible harm: the first recovery, announced again at 6, closes the outage that began at 5.
  assert.deepEqual(replay([e1, e2, e3, e4, e5, e6], 'close whatever is open').state.episodes.map(item => item.active), [false, false])
})
