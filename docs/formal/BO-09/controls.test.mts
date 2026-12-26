import assert from 'node:assert/strict'
import test from 'node:test'
import { applyControl, brokenControl, controls, free, type Control, type Holds, type Key, type WeakerControl } from './controls.mts'

const keys = Object.keys(controls) as Key[]
const actions: (Control | { do: 'revoke' })[] = [...keys.map(key => ({ do: 'control' as const, key, ticket: 'T' as const })), { do: 'control', key: 'p1', ticket: 'U' }, { do: 'revoke' }]
function explore(weaker?: WeakerControl) {
  const name = ({ receipts, ...rest }: Holds) => JSON.stringify([rest, keys.map(key => receipts[key] ?? 0)])
  const seen = new Set([name(free)]), queue = [free], found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    if (action.do === 'revoke' && !before.granted) continue
    steps++
    const after = { ...before, ...(action.do === 'revoke' ? { granted: false } : applyControl(before, action, weaker).change) }
    const fault = brokenControl(before, action, after)
    if (fault) found.add(fault)
    else if (!seen.has(name(after))) { seen.add(name(after)); queue.push(after) }
  }
  return { states: seen.size, steps, found }
}
const run = (...list: Key[]) => {
  let state = free
  const answers = list.map(key => { const { answer, change } = applyControl(state, { do: 'control', key, ticket: 'T' }); state = { ...state, ...change }; return answer })
  return { answers, state }
}

test('BO-09 refused: a stale resume and a stale unblock clear nothing', () => {
  const { answers, state } = run('p1', 'b1', 'p2', 'r1', 'r2', 'u1')
  assert.deepEqual([answers, state.pause.on], [['paused 1', 'blocked 1', 'paused 2', 'stale', 'resumed', 'unblocked'], false])
  assert.deepEqual(run('b1', 'b2', 'u1', 'u2').answers, ['blocked 1', 'blocked 2', 'stale', 'unblocked'])
})

test('BO-09 recovery: a lost pause reply is found again under its key', () => {
  assert.deepEqual(run('p1', 'p1', 'r1', 'p1').answers, ['paused 1', 'paused 1', 'resumed', 'paused 1'])
})

test('BO-09 bounded: every order of eight controls, one more ticket and an ended grant', () => {
  const { states, steps, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [676, 6_422])
})

test('BO-09 negative control: each weaker control breaks its promise', () => {
  const expected: Record<WeakerControl, string> = { 'resume any pause': 'newer pause cleared', 'unblock any block': 'blocker erased', 'resume clears all': 'blocker erased',
    'apply a key twice': 'applied twice', 'key without the ticket': 'receipt of another ticket', 'controls need no grant': 'control without a grant' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as WeakerControl).found.has(fault), weaker)
})
