import assert from 'node:assert/strict'
import test from 'node:test'
import { exploreSpend, probeDue, spend, type Allowance, type Op, type Spend, type WeakerSpend } from './allowance.mts'

test('BO-02 bounded: five calls from two actors never spend an allowance that is not there', () => {
  const { states, steps, answers, found } = exploreSpend('one window'), slow = exploreSpend('slow replies')
  assert.deepEqual([...found, ...slow.found], [])
  assert.deepEqual([states, steps, slow.states, slow.steps], [25_830, 465_456, 22_769, 358_410])
  for (const outcome of ['admitted', 'duplicate', 'actor limit', 'empty', 'unknown', 'kept for people', 'unavailable', 'limited', 'settled', 'duplicate reply']) assert.ok(answers.has(outcome), outcome)
})

test('BO-02 negative control: each weaker allowance rule breaks its promise', () => {
  const expected: Record<WeakerSpend, string> = {
    'a header refunds': 'offered twice', 'a failed store grants': 'granted without the store', 'restart restores the allowance': 'forgotten',
    'unknown means free': 'second probe too early', 'one pool': 'mixed units', 'the sweep takes the last request': 'last request to a sweep',
    'an overdue call is written off': 'offered twice', 'a probe returns what it never reserved': 'offered twice', 'a second reply returns it again': 'offered twice',
    'an old header is complete': 'offered twice',
  }
  for (const [weaker, fault] of Object.entries(expected)) {
    const slow = ['an overdue call is written off', 'a probe returns what it never reserved', 'an old header is complete']
    const domain = slow.includes(weaker) ? 'slow replies' : 'one window'
    assert.ok(exploreSpend(domain, weaker as WeakerSpend, fault).found.has(fault), weaker)
  }
})

test('BO-02 recovery: a second probe goes at 60 seconds, and the first call stays charged until its late reply', () => {
  // The times of the merged code: the first probe at 0, a second at 59,999 waits, at 60,000 it goes.
  assert.deepEqual([59_999, 60_000, 60_001].map(now => probeDue(now, 0)), [false, true, true])
  assert.equal(probeDue(59_999, 0, 59_999), true)
  const go = (path: Spend[], weaker?: WeakerSpend) => {
    let state: Allowance = { github: { core: 2, points: 1 }, left: { core: null, points: 1 }, calls: {} }
    const answers = path.map(action => { const next = spend(state, action, weaker)!; state = next.state; return next.answer })
    return { answers, left: state.left.core }
  }
  const ask = (op: Op): Spend => ({ do: 'admit', op, store: true }), minute: Spend = { do: 'minute passes' }
  const second: Spend[] = [ask('a1'), ask('b1'), minute, ask('b1'), ask('sweep'), { do: 'handle', op: 'b1', cost: 1 }, { do: 'settle', op: 'b1', header: true }]
  // GitHub reports one request left. The first call may still need it, so nobody else gets it.
  assert.deepEqual(go([...second, ask('sweep')]), { answers: ['admitted', 'unknown', 'done', 'admitted', 'unknown', 'done', 'settled', 'empty'], left: 0 })
  assert.equal(go(second, 'an overdue call is written off').left, 1)
  // The late reply used one request. It returns nothing, and its copy returns nothing either.
  const late: Spend[] = [...second, { do: 'handle', op: 'a1', cost: 1 }, { do: 'settle', op: 'a1', header: false }, { do: 'settle', op: 'a1', header: false }]
  assert.deepEqual([go(late).answers.slice(-2), go(late).left], [['settled', 'duplicate reply'], 0])
  // GitHub has two. It handles a1, then b1. The reply of b1 has no header. The old header of a1 still shows one left.
  const old: Spend[] = [ask('a1'), minute, ask('b1'), { do: 'handle', op: 'a1', cost: 1 }, { do: 'handle', op: 'b1', cost: 1 },
    { do: 'settle', op: 'b1', header: false }, { do: 'settle', op: 'a1', header: true }, ask('sweep')]
  assert.deepEqual([go(old).answers.at(-1), go(old).left], ['empty', 0])
  assert.deepEqual([go(old, 'an old header is complete').answers.at(-1), go(old, 'an old header is complete').left], ['kept for people', 1])
  // Three probes a minute apart. Each one waits for the last one, not for the first.
  assert.deepEqual(go([ask('a1'), minute, ask('b1'), ask('sweep'), minute, ask('sweep')]).answers, ['admitted', 'done', 'admitted', 'unknown', 'done', 'admitted'])
})
