import assert from 'node:assert/strict'
import test from 'node:test'
import { start, step, view, type Action, type Looser, type State } from './worker.mts'

// Written from the promises, on what the worker really applied. It never calls step or view.
function broken(before: State, action: Action, after: State, answer: string, shown: string) {
  const real = after.applied[after.boot], wish = after.overrideEnded ? after.slotsDefault : 3
  if (shown === 'confirmed' && (!real || after.sent?.boot !== after.boot || real.boot !== after.boot || real.issue !== after.sent!.issue || real.slots !== wish)) return 'false confirmation'
  if (shown !== 'refused' && wish > after.cap) return 'cap hidden'
  if (after.confirmed && after.confirmed !== before.confirmed && !Object.values(after.applied).includes(after.confirmed)) return 'invented answer'
  if (action.do === 'admit' && answer === 'starts') {
    const jobs = action.running + 1, now = before.applied[before.boot]
    if (jobs > before.cap) return 'above the cap'
    if (!now || jobs > now.slots) return 'more than the worker uses'
    if (wish <= before.cap && jobs > wish) return 'more than wanted'
  }
}

const actions: Action[] = [...(['send', 'hello', 'apply', 'restart', 'change default', 'override ends', 'cap drops'] as const).map(name => ({ do: name })),
  ...[0, 1, 2, 3, 4, 5].map(index => ({ do: 'answer' as const, index })),
  ...(['project', 'run', 'worker', 'revision'] as const).map(part => ({ do: 'foreign answer' as const, part })), ...[0, 1, 2, 3].map(running => ({ do: 'admit' as const, running }))]
function explore(looser?: Looser, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, looser)
    if (!next) continue
    steps++
    const shown = view(next.state, looser), fault = broken(before, action, next.state, next.answer, shown)
    answers.add(action.do + ' ' + next.answer).add('view ' + shown)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found }
    if (fault || action.do === 'admit') continue
    const key = JSON.stringify(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}
function run(...path: Action[]) {
  let state = start
  const answers = path.map((action, i) => {
    const next = step(state, action)
    assert.ok(next, i + ' ' + action.do)
    state = next.state
    return next.answer
  })
  return { state, answers, shown: view(state) }
}
const does = (...names: ('send' | 'apply' | 'restart' | 'hello' | 'change default' | 'override ends' | 'cap drops')[]): Action[] => names.map(name => ({ do: name }))
const answer = (index: number): Action => ({ do: 'answer', index }), admit = (running: number): Action => ({ do: 'admit', running })

test('BO-21 allowed: the worker confirms what it applied and takes no more jobs than that', () => {
  const { answers, shown } = run(...does('hello', 'apply'), admit(0), answer(0), admit(2), admit(3))
  assert.deepEqual([answers, shown], [['sent', 'applied', 'waits', 'confirmed', 'starts', 'waits'], 'confirmed'])
})

test('BO-21 recovery: a restart, a changed default and an ended override need a new answer, and a lower cap counts at once', () => {
  const ready = [...does('hello', 'apply'), answer(0)]
  // The same worker name comes back. Its old answer arrives again.
  const back = run(...ready, ...does('override ends', 'change default', 'restart', 'hello'), answer(0), admit(0), { do: 'apply' }, answer(1), admit(1), answer(0))
  assert.deepEqual(back.answers.slice(6), ['sent', 'ignored', 'waits', 'applied', 'confirmed', 'starts', 'ignored'])
  assert.deepEqual([back.shown, back.state.confirmed!.boot], ['confirmed', 2])
  // Boot 1 is gone. Its answer confirms nothing for boot 2, before or after the restart. The last proven answer stays as history.
  const late = run(...does('hello', 'apply', 'restart'), answer(0)), gone = run(...ready, { do: 'restart' })
  assert.deepEqual([late.answers.at(-1), late.shown, late.state.confirmed], ['ignored', 'disconnected', null])
  assert.deepEqual([gone.shown, gone.state.confirmed?.boot, run(...ready, { do: 'restart' }, admit(0)).answers.at(-1)], ['disconnected', 1, 'no worker'])
  const lower = run(...ready, { do: 'cap drops' }, { do: 'send' }, admit(1), admit(2))
  assert.deepEqual([lower.answers.slice(4), lower.shown, lower.state.confirmed!.slots], [['refused', 'starts', 'waits'], 'refused', 3])
  // The wanted number went from 3 to 1 and to 2. The worker may still use 1.
  const between = [...ready, ...does('override ends', 'send', 'apply', 'change default', 'send'), admit(0), admit(1)]
  assert.deepEqual(run(...between).answers.slice(-2), ['starts', 'waits'])
})

test('BO-21 bounded: every reachable history of one worker keeps every promise', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [11_060, 163_890])
  for (const outcome of ['send sent', 'send refused', 'send already sent', 'hello sent', 'hello refused', 'answer confirmed', 'answer ignored',
    'foreign answer ignored', 'admit starts', 'admit waits', 'admit no worker',
    'view disconnected', 'view confirmed', 'view pending', 'view refused']) assert.ok(answers.has(outcome), outcome)
})

test('BO-21 negative control: each weaker rule for the worker breaks the promise it was meant to keep', () => {
  const workers: Record<Looser, string> = {
    'ignore the project': 'invented answer', 'ignore the run': 'invented answer', 'ignore the worker': 'invented answer', 'ignore the boot': 'false confirmation', 'ignore the issue': 'false confirmation',
    'ignore the revision': 'invented answer', 'keep the old boot confirmed': 'false confirmation', 'an old confirmation is enough': 'false confirmation',
    'a higher number counts at once': 'more than the worker uses',
    'the cap waits for the worker': 'above the cap', 'a new boot uses the old number': 'more than the worker uses', 'forget what was sent between': 'more than the worker uses',
    'a confirmation outlives its connection': 'false confirmation', 'an answer counts after its connection': 'false confirmation',
  }
  for (const [looser, fault] of Object.entries(workers)) assert.ok(explore(looser as Looser, fault).found.has(fault), looser)
  // The visible harm: the old boot answers for the new one, and the page says that the new settings are in use.
  let state = start
  for (const action of [...does('hello', 'apply', 'restart', 'hello'), answer(0)]) state = step(state, action, 'ignore the boot')!.state
  assert.deepEqual([view(state, 'ignore the boot'), view(state), state.applied[2]], ['confirmed', 'pending', undefined])
})
