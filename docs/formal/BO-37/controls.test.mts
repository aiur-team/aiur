import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, explore, fresh, play, start, step, type Action, type Id, type Weaker } from './controls.mts'

const [pauseX, , resumeX, breakX, reloadX, , unbound] = controls.map((control): Action => ({ do: 'control', ...control }))
const run = (on: Id): Action[] => [{ do: 'reserve', on }, { do: 'start', on }]

test('BO-37 allowed: a pause at 3 gives 4 once, and the other instance goes on', () => {
  const { answers, state, last } = play([pauseX, ...run('Y'), pauseX])
  assert.deepEqual([answers, last!.generation, state.Y.attempt!.alive], [['applied', 'reserved', 'started', 'receipt'], 4, true])
  // The answer does not call a running worker stopped.
  assert.deepEqual([play([...run('X'), pauseX]).last!.worker, play([...run('X'), { do: 'goes silent', on: 'X' }, pauseX]).last!.worker], ['runs', 'unknown'])
  assert.deepEqual(play([pauseX, reloadX, { do: 'restart' }]).state.X, { ...fresh, paused: true, generation: 6, boot: 2, receipts: play([pauseX, reloadX]).state.X.receipts, applied: 'r8' })
})

test('BO-37 refused: no instance, an old generation, broken settings, a full machine and a lost claim', () => {
  assert.deepEqual(play([unbound, pauseX, { do: 'control', instance: 'X', action: 'resume', expected: 3, key: 'k9' }]).answers, ['ambiguous', 'applied', 'stale'])
  const { state, answers } = play([breakX])
  assert.deepEqual([answers, state.X.applied, state.X.pending, state.X.generation], [['invalid-settings'], 'r7', 'r9 broken', 3])
  assert.deepEqual(play([{ do: 'reserve', on: 'X' }, { do: 'reserve', on: 'Y' }, pauseX, { do: 'start', on: 'X' }, ...run('Y')]).answers.slice(1), ['no slot', 'applied', 'held', 'reserved',
    'started'])
  // A reload names its settings. Another person with the same key gets no receipt.
  for (const bad of [{ action: 'reload' }, { action: 'pause', settings: 'r8' }, { action: 'pause', key: '' }] as const)
    assert.deepEqual(step(start, { do: 'control', instance: 'X', expected: 3, key: 'k9', ...bad }), { state: start, answer: { is: 'invalid' } })
  assert.equal(play([pauseX, { ...pauseX, by: 'second' } as Action]).answers.at(-1), 'conflict')
  assert.equal(play([{ do: 'reserve', on: 'X' }, { do: 'lose claim' }, { do: 'start', on: 'X' }]).answers.at(-1), 'claim lost')
  // A resume clears the pause of X, not the outside hold.
  assert.deepEqual(play([pauseX, { do: 'hold' }, resumeX, { do: 'reserve', on: 'X' }]).answers.slice(-2), ['applied', 'held'])
})

test('BO-37 recovery: after a restart X stays paused, its old report is stale and a silent worker keeps the slot', () => {
  const { state, answers } = play([...run('X'), pauseX, { do: 'restart' }, { do: 'old report', on: 'X', boot: 1, paused: false }, { do: 'goes silent', on: 'X' }, { do: 'reserve', on: 'Y' }])
  assert.deepEqual([answers.slice(-3), state.X.paused], [['stale', 'unknown', 'no slot'], true])
  const again = play([...run('X'), { do: 'dies', on: 'X' }, { do: 'exited', on: 'X', n: 1 }, ...run('X'), { do: 'exited', on: 'X', n: 1 }])
  assert.deepEqual([again.answers.at(-1), again.state.X.attempt!.n], ['history', 2])
  // A reservation from before the restart is stale. A new one starts.
  assert.deepEqual(play([{ do: 'reserve', on: 'X' }, { do: 'restart' }, { do: 'start', on: 'X' }, ...run('X')]).answers.slice(-3), ['stale', 'reserved', 'started'])
})

test('BO-37 bounded: every order of two instances that share one slot', () => {
  const { states, steps, answers, fault } = explore()
  assert.equal(fault, undefined)
  assert.deepEqual([states, steps], [37_392, 627_904])
  for (const answer of ['control applied', 'control receipt', 'control conflict', 'control stale', 'control denied', 'control ambiguous', 'control invalid-settings', 'reserve no slot',
    'reserve held',
    'start started', 'start held', 'start stale', 'start claim lost', 'start denied', 'exited slot free', 'exited history', 'old report stale']) assert.ok(answers.has(answer), answer)
})

test('BO-37 negative control: each weaker control breaks the promise it should keep', () => {
  const expected: Record<Weaker, string> = {
    'apply to every instance': 'sibling changed', 'an exit by ticket number': 'sibling changed', 'ignore the grant': 'changed without a grant', 'ignore the generation': 'old request applied',
    'a repeat is a new request': 'receipt not found', 'a receipt for any request': 'false receipt', 'a receipt of any instance': 'false receipt',
    'apply unchecked settings': 'broken settings applied',
    'resume ends every hold': 'outside hold ended', 'check only when reserving': 'started while held', 'start without a claim': 'started without a claim',
    'start with an old reservation': 'started from an old reservation',
    'start without the grant': 'started without a grant', 'restart forgets the pause': 'restart lost something', 'restart frees the slot': 'restart lost something',
    'an old report resumes': 'changed by a report',
    'silence frees the slot': 'slot freed under a live worker', 'an exit of any attempt': 'slot freed under a live worker', 'a slot for each instance': 'more workers than slots',
    'paused means stopped': 'false stop',
    'keep the unused slot': 'unused slot kept', 'reserve without the grant': 'slot taken without permission', 'reserve without a claim': 'slot taken without permission',
    'check only when starting': 'slot taken without permission', 'an inherited name is a receipt': 'false conflict',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.equal(explore(weaker as Weaker, fault).fault, fault, weaker)
  // The visible harm: X was paused, its old process reports late, and X starts a worker again.
  const late: Action[] = [pauseX, { do: 'restart' }, { do: 'old report', on: 'X', boot: 1, paused: false }, { do: 'reserve', on: 'X' }]
  assert.deepEqual([play(late).answers.at(-1), play(late, 'an old report resumes').answers.at(-1)], ['held', 'reserved'])
})
