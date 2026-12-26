import assert from 'node:assert/strict'
import test from 'node:test'
import { find, open, attach, target, type Event, start, step, pane } from './rules.mts'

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
  assert.deepEqual([dropped.view, dropped.mark, dropped.touched], ['saved', 'repo-a/42', 0])
  const lost = run(['command, reply lost', 'command'])
  assert.deepEqual([lost.sent, lost.told, step(lost, 'look up').told], [1, false, true])
  const other = step(lost, 'other account')
  assert.deepEqual([step(other, 'look up'), step(other, 'command')], [other, other])
})
