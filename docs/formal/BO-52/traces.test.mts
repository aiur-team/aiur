import assert from 'node:assert/strict'
import test from 'node:test'
import { find, open, attach, target, type Event, start, step, pane, rules } from './rules.mts'

const run = (list: readonly Event[]) => list.reduce((world, event) => step(world, event), start)

test('allowed: a saved plan opens offline, and one awake pane is shown twice and left', () => {
  assert.equal(open({ access: true, there: true, readable: true }, 'built in'), 'built in')
  assert.equal(
    find(
      [
        { repository: 'repo-b', ticket: 42 },
        { repository: 'repo-a', ticket: 42 }
      ],
      'repo-a/42'
    ),
    1
  )
  const twice = run(['look', 'look'])
  assert.deepEqual([twice.view, twice.touched], ['live', 0])
  assert.deepEqual(step(twice, 'leave'), start)
})

test('refused: a missing file, a sleeping worker, a writable view, two matches and a reused pane number', () => {
  assert.equal(open({ access: true, there: false, readable: false }, 'less'), 'missing source')
  assert.equal(attach(target, [{ ...pane, state: 'asleep' }]), 'stay')
  for (const mode of ['writable', 'wakes the worker'] as const) assert.equal(attach(target, [{ ...pane, mode }]), 'unsupported')
  assert.equal(attach(target, [pane, pane]), 'ambiguous')
  assert.equal(
    attach(target, [
      { ...pane, host: 'other' },
      { ...pane, worker: 2 }
    ]),
    'stay'
  )
  assert.equal(find([{ repository: 'repo-a', ticket: 421 }], 'repo-a/42'), 'not found')
})

test('recovery: a dropped connection returns to the mark, and a lost Command is found once', () => {
  const dropped = run(['look', 'connection drops', 'worker is replaced', 'look'])
  assert.deepEqual([dropped.view, rules.mark(dropped), dropped.touched], ['saved', 'repo-a/42', 0])
  const lost = run(['command, reply lost', 'command'])
  assert.deepEqual([lost.sent, lost.told, step(lost, 'look up').told], [1, false, true])
  const other = step(lost, 'other account')
  assert.deepEqual([step(other, 'look up'), step(other, 'command')], [other, other])
})

test('recovery: a watched worker falls asleep, and only a new look is refused', () => {
  const asleep = run(['look', 'worker sleeps'])
  assert.deepEqual([asleep.view, asleep.state, asleep.touched], ['live', 'asleep', 0])
  assert.equal(step(asleep, 'look'), asleep)
  const left = step(asleep, 'leave')
  assert.equal(step(left, 'look'), left)
  assert.equal(left.view, 'saved')
})

test('refused: another account does not see the mark, and the first one finds it again', () => {
  const other = run(['look', 'other account'])
  assert.deepEqual([rules.mark(other), other.view], [null, 'saved'])
  assert.equal(rules.mark(step(other, 'other account')), 'repo-a/42')
  assert.equal(rules.mark(step(step(other, 'plan access ends'), 'other account')), null)
})
