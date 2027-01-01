import assert from 'node:assert/strict'
import test from 'node:test'
import { step, type Action, type Weaker } from './run.mts'
import { approve, approved, arriveC, block, checked, explore, exportOf, firstOf, go, pause, read, readY, release, resume, resumeY, run, type Group } from './search.mts'

test('BO-19 allowed: C starts once, after two approvals', () => {
  const { answers, state } = run([...approved, release, release, arriveC, release])
  assert.deepEqual([answers.slice(-4), state.cStarts], [['sent', 'already sent', 'started', 'already sent'], 1])
})

test('BO-19 refused: an old approval, one of two Requests, one of two holds and a lost export', () => {
  const waits = run([...checked, approve('R1'), approve('R1'), approve('R2', 1, 'agent'), release, approve('R2'), release])
  assert.deepEqual([waits.answers.at(-3), waits.answers.at(-1), waits.state.cStarts], ['waits for approval', 'waits for export', 0])
  assert.deepEqual(run([...approved, pause, block, pause, release, block, { do: 'release', admitted: false }, release]).answers.slice(-4), ['held', 'done', 'not admitted', 'sent'])
  // C was sent in time, but its input changed before it arrived. The new output needs its own approval.
  const changed = run([...approved, release, { do: 'changeInput' }, arriveC, ...go('verified'), release])
  assert.deepEqual([changed.answers.at(-7), changed.answers.at(-1), changed.state.aStarts, changed.state.cStarts], ['stale', 'waits for approval', 1, 0])
})

test('BO-19 recovery: two hosts race for one retry, a timeout spends nothing and an old receipt changes nothing', () => {
  const failed: Action[] = [...go('f1'), { do: 'restart' }]
  const race = run([...failed, read, readY, resume, resumeY, { do: 'timeout' }, readY, resumeY, { do: 'receipt', attempt: 1 }])
  assert.deepEqual(race.answers.slice(6), ['retry', 'retry', 'retried', 'stale', 'unknown', 'check', 'check', 'already known'])
  assert.deepEqual([race.state.b.length, race.state.retriesLeft, race.state.b[1].known], [2, 0, null])
  // The second failure ends the work. A lost start is never replaced.
  assert.equal(run([...failed, ...go('f1'), read]).answers.at(-1), 'stop')
  assert.deepEqual(run([read, resume, { do: 'lose' }, { do: 'timeout' }, { do: 'lookup' }, { do: 'restart' }, read]).answers.slice(3), ['unknown', 'unknown', 'restarted', 'check'])
  // The start was still on its way when the run was stopped, its deadline passed or a hold came.
  const offer = (name: 'stop' | 'deadline' | 'pause') => run([read, resume, { do: name }, { do: 'arrive' }, { do: 'lookup' }, read, resume]).answers.slice(3)
  assert.deepEqual([offer('stop'), offer('deadline'), offer('pause')],
    [['refused', 'notStarted', 'stop', 'stop'], ['refused', 'notStarted', 'overdue', 'overdue'], ['refused', 'notStarted', 'offer', 'held']])
  // The second offer keeps the key and costs no retry. A worker that ran past its deadline still delivers.
  const second = run([read, resume, pause, { do: 'arrive' }, { do: 'lookup' }, pause, read, resume, { do: 'arrive' }, { do: 'deadline' }, { do: 'finish', as: 'verified' }, { do: 'lookup' }])
  assert.deepEqual([second.answers.at(-1), second.state.b.length, second.state.retriesLeft], ['verified', 1, 1])
  // The deadline can also pass between the read and the second offer.
  assert.equal(run([read, resume, pause, { do: 'arrive' }, { do: 'lookup' }, pause, read, { do: 'deadline' }, resume]).answers.at(-1), 'overdue')
  // A held retry is not charged.
  assert.equal(run([...failed, read, pause, resume]).state.retriesLeft, 1)
  const twice = (second: 'f1' | 'f2') => { let state = firstOf('repeat'); for (const action of [...go('f1'), ...go(second), read]) state = step(state, action)!.state; return state.read.x!.work }
  assert.deepEqual([twice('f1'), twice('f2')], ['stop', 'retry'])
  // C was approved and sent, and then a hold came or its deadline passed.
  for (const name of ['pause', 'block', 'deadlineC', 'stop'] as const) assert.equal(run([...approved, release, { do: name }, arriveC]).state.cStarts, 0, name)
  assert.equal(run([...approved, release, exportOf(0), arriveC]).state.cStarts, 0)
  // C was admitted for the first output. By the time that start arrives, the second output is finished, exported and approved. It needs its own admission.
  const newer: Action = { do: 'arriveC', admission: 2 }
  const moved = [...approved, release, { do: 'changeInput' } as Action, ...go('verified'), exportOf(2), approve('R1', 2), approve('R2', 2)]
  assert.deepEqual(run([...moved, arriveC, release, arriveC, newer, newer]).answers.slice(-5), ['stale', 'sent', 'stale', 'started', 'stale'])
  assert.deepEqual(run([...moved, release, arriveC, newer]).answers.slice(-3), ['sent', 'stale', 'started'])
  assert.deepEqual([run([...moved, arriveC]).state.cStarts, run([...moved, arriveC], 'an old admission counts for new work').state.cStarts], [0, 1])
  // The export of the first output is no export of the second one.
  assert.equal(run([...approved, { do: 'changeInput' }, ...go('verified'), approve('R1', 2), approve('R2', 2), release]).answers.at(-1), 'waits for export')
  const cancelled = (restartPlan: boolean) => run([read, resume, { do: 'arrive' }, { do: 'cancel', restartPlan }, { do: 'lookup' }, { do: 'restart' }, read]).answers.at(-1)
  assert.deepEqual([cancelled(true), cancelled(false)], ['retry', 'stop'])
})

test('BO-19 recovery: a start or a verification of A makes an older read of B stale, and a fresh read offers B once', () => {
  const offerAgain: Action[] = [read, resume, pause, { do: 'arrive' }, { do: 'lookup' }, pause]
  const needs: [Action[], string, number][] = [[[], 'started', 1], [go('f1'), 'retried', 0], [offerAgain, 'offered again', 1]]
  for (const [before, offer, left] of needs) for (const [first, change] of [[[], { do: 'startA' }], [[{ do: 'startA' }], { do: 'verifyA' }]] as [Action[], Action][]) {
    const path = [...before, ...first, read, change, resume], late = run(path), fresh = run([...path, read, resume, read, resume])
    // The late host changes nothing: no attempt, no debit and no second offer.
    assert.deepEqual([late.answers.at(-1), late.state.b, late.state.retriesLeft], ['stale', run(before).state.b, 1])
    assert.deepEqual([fresh.answers.slice(-4), fresh.state.retriesLeft], [[{ started: 'start', retried: 'retry', 'offered again': 'offer' }[offer], offer, 'check', 'check'], left])
  }
  // Why group "gate" has more states: here B was offered from the old read before.
  assert.deepEqual(run([...go('verified'), { do: 'changeInput' }, read, { do: 'startA' }, resume, read, resume]).answers.slice(-4), ['started', 'stale', 'start', 'started'])
})

test('BO-19 recovery: a start of C that came too late needs a new admission before it is tried again', () => {
  const late: Action[] = [...approved, release, { do: 'deadlineC' }, arriveC], refused: Action = { do: 'release', admitted: false }, newer: Action = { do: 'arriveC', admission: 2 }
  // Release, deadline, arrival, release, arrival. The second arrival carries the second admission.
  assert.deepEqual(run([...late, release, newer]).answers.slice(-5), ['sent', 'done', 'overdue', 'sent', 'started'])
  // The same start again, also after the new release, and a try that nobody admitted.
  const again = run([...late, arriveC, refused, arriveC, release, arriveC])
  assert.deepEqual([again.answers.slice(-5), again.state.cStarts], [['stale', 'not admitted', 'stale', 'sent', 'stale'], 0])
  assert.equal(run([...late, arriveC], 'a refused start gets new time').state.cStarts, 1)
})

// Only "gate" and "agent" move A, and B cannot fail in them. So no group combines a start or verification of A with a retry of B. "gate" combines
// it with a first and a second offer, for one host and only after the input of B changed. The six paths above add the retry, and
// components/group-workflow/instance-comparison.test.ts plays twelve paths against the instance.
test('BO-19 bounded: every reachable state of five groups keeps every promise', () => {
  const all = (['race', 'input', 'repeat', 'gate', 'agent'] as const).map(group => explore(group))
  assert.deepEqual(all.flatMap(({ found }) => [...found]), [])
  assert.deepEqual(all.map(({ states, steps }) => [states, steps]), [[9_796, 81_578], [7_958, 69_678], [3_206, 26_438], [13_008, 200_368], [528, 4_408]])
  const answers = new Set(all.flatMap(item => [...item.answers]))
  for (const outcome of ['resume started', 'resume retried', 'resume offered again', 'resume held', 'resume overdue', 'resume stale', 'resume stop', 'resume check',
    'arrive refused', 'timeout unknown',
    'lookup running', 'lookup cancelled', 'lookup notStarted', 'receipt already known', 'read done', 'startA held',
    'release sent', 'release already sent', 'release waits for work', 'release waits for approval',
    'release waits for export', 'release held', 'release not admitted', 'arriveC started', 'arriveC held',
    'arriveC overdue', 'arriveC stale', 'arriveC waits for export']) assert.ok(answers.has(outcome), outcome)
})

test('BO-19 negative control: each weaker rule breaks the promise it was meant to keep', () => {
  const expected: Record<Weaker, [Group, string]> = {
    'a timeout is a failure': ['race', 'result of another attempt'], 'commit without the version': ['race', 'too many retries'], 'save the debit later': ['input', 'too many retries'],
    'restart refills the retries': ['input', 'too many retries'], 'restart repeats finished work': ['gate', 'finished work repeated'],
    'any receipt is for the current attempt': ['input', 'result of another attempt'],
    'restart every cancelled check': ['race', 'retry without a proven reason'], 'a late worker starts after the stop': ['race', 'start after the stop'],
    'a late worker starts after the deadline': ['race', 'start after the deadline'],
    'a late worker starts during a hold': ['race', 'start during a hold'], 'a late worker uses old input': ['input', 'old input used'], 'the first start skips the holds': ['race', 'start during a hold'],
    'a retry skips the holds': ['race', 'start during a hold'], 'a second offer skips the holds': ['race', 'start during a hold'], 'offer an overdue attempt again': ['race', 'start after the deadline'],
    'a second offer for everyone': ['race', 'offered while it may run'], 'repeat the same failure': ['repeat', 'same failure tried again'], 'count Commands': ['gate', 'C without approval'],
    'approval of any output': ['gate', 'C without approval'], 'an agent may approve': ['agent', 'C without approval'],
    'look at the pause only': ['gate', 'start during a hold'], 'look at the blocker only': ['gate', 'start during a hold'],
    'an old admission counts for new work': ['gate', 'C under an old admission'], 'a used admission counts again': ['gate', 'C under a used admission'],
    'any export counts': ['gate', 'C without export'], 'a refused start gets new time': ['gate', 'deadline forgotten'], 'any verified B releases': ['gate', 'C before its work'],
    'do not look at A': ['gate', 'C before its work'], 'do not look at the export': ['gate', 'C without export'],
    'C trusts the check at sending': ['gate', 'C without export'], 'C starts after its deadline': ['gate', 'start after the deadline'],
  }
  for (const [weaker, [group, fault]] of Object.entries(expected))
    assert.ok(explore(group, weaker as Weaker, fault).found.has(fault), weaker)
  // The visible harm: the first worker was only slow, and now two workers do the same step.
  const slow: Action[] = [read, resume, { do: 'arrive' }, { do: 'timeout' }, read, resume]
  assert.equal(run([...slow, { do: 'arrive' }], 'a timeout is a failure').state.b.filter(({ truth }) => truth === 'running').length, 2)
  assert.equal(run(slow).state.b.length, 1)
})
