import assert from 'node:assert/strict'
import test from 'node:test'
import { begin, plan, step, type Action, type Log, type Plan, type State, type Weaker, type WeakerPlan } from './diagnosis.mts'

// Run the whole plan against probes that always answer. native holds results that existed before.
function diagnose(group: string, probe: (key: string) => 'red' | 'green' | 'other' | 'sent', budget: number, weaker?: WeakerPlan, native: Log = {}) {
  let log: Log = { [group + '#1']: 'red', ...native }
  const sent: string[] = []
  for (;;) {
    const what: Plan = plan(group, log, budget - sent.length, weaker)
    if (!('next' in what)) return { ...('alone' in what ? what : { alone: [], unresolved: [group] }), sent, waits: 'wait' in what ? what.wait : '' }
    sent.push(what.next)
    log = { ...log, [what.next]: probe(what.next) }
  }
}
const causedBy = (...causes: string[]) => (key: string) => causes.some(cause => [...cause].every(pr => key.split('#')[0].includes(pr))) ? 'red' as const : 'green' as const

test('BO-11 allowed: a red group is confirmed, split in order, and names C after seven more attempts', () => {
  const only = diagnose('abcd', causedBy('c'), 13)
  assert.deepEqual([only.sent, only.alone, only.unresolved], [['abcd#2', 'ab#1', 'cd#1', 'cd#2', 'c#1', 'c#2', 'd#1'], ['c'], []])
  // A result that already exists for the same inputs is used again.
  assert.deepEqual(diagnose('abcd', causedBy('c'), 13, undefined, { 'ab#1': 'green' }).sent, ['abcd#2', 'cd#1', 'cd#2', 'c#1', 'c#2', 'd#1'])
  const all = diagnose('abcd', causedBy('a', 'b', 'c', 'd'), 13)
  assert.deepEqual([all.sent.length, all.alone.join('')], [13, 'abcd'])
})

test('BO-11 refused: an interaction, a small budget, no budget, a failure that does not repeat and another failure blame nobody', () => {
  const both = diagnose('abcd', causedBy('bc'), 13)
  assert.deepEqual([both.sent, both.alone, both.unresolved], [['abcd#2', 'ab#1', 'cd#1'], [], ['abcd']])
  const small = diagnose('abcd', causedBy('a', 'd'), 3)
  assert.deepEqual([small.sent, small.alone, small.unresolved], [['abcd#2', 'ab#1', 'ab#2'], [], ['cd', 'a', 'b']])
  assert.deepEqual(diagnose('abcd', causedBy('a'), 0), { alone: [], unresolved: ['abcd'], sent: [], waits: '' })
  for (const second of ['green', 'other'] as const) {
    const root = diagnose('abcd', key => key === 'abcd#2' ? second : 'red', 13)
    assert.deepEqual([root.sent, root.alone, root.unresolved], [['abcd#2'], [], ['abcd']])
    const single = diagnose('ab', key => key === 'a#2' ? second : causedBy('a')(key), 13)
    assert.deepEqual([single.alone, single.unresolved], [[], ['a']])
  }
})

test('BO-11 bounded: every split of four members with up to two causes, one lost reply or one second try with another end', () => {
  const causes = ['a', 'b', 'c', 'd', 'ab', 'ac', 'ad', 'bc', 'bd', 'cd'], tally = { runs: 0, alone: 0, unresolved: 0, waits: 0 }
  const keys = ['abcd', 'ab', 'cd', ...'abcd'], odd: [string, 'sent' | 'green' | 'other'][] = [['', 'sent'], ...keys.map((part): [string, 'sent'] => [part + '#1', 'sent']),
    ...keys.flatMap(part => (['sent', 'green', 'other'] as const).map((end): [string, typeof end] => [part + '#2', end]))]
  for (const [i, one] of causes.entries()) for (const other of causes.slice(i)) for (let budget = 0; budget <= 13; budget++) for (const [strange, end] of odd) {
    const truth = causedBy(one, other), { alone, unresolved, sent, waits } = diagnose('abcd', key => key === strange ? end : truth(key), budget)
    tally.runs++; tally.alone += alone.length; tally.unresolved += unresolved.length; tally.waits += waits ? 1 : 0
    assert.ok(sent.length <= budget && new Set(sent).size === sent.length)
    assert.ok(alone.every(pr => truth(pr) === 'red' && sent.includes(pr + '#1') && sent.includes(pr + '#2') && !strange.startsWith(pr + '#')), 'false blame')
    assert.ok(alone.length + unresolved.length > 0, 'nothing said')
    // With enough probes and every answer the report is exact.
    if (budget === 13 && !strange) {
      assert.equal(alone.join(''), [...'abcd'].filter(pr => truth(pr) === 'red').join(''))
      if (one === other && one.length === 2) assert.deepEqual(unresolved, [one === 'ab' || one === 'cd' ? one : 'abcd'])
    }
  }
  assert.deepEqual(tally, { runs: 22_330, alone: 4_160, unresolved: 25_912, waits: 3_595 })
})

// Written from the promises, on what the destination really ran. It never calls step or plan.
function broken(before: State, a: Action, after: State, answer: string) {
  const keys = Object.keys(after.runs), sent = (s: State) => Object.values(s.runs).reduce((sum, run) => sum + run.sent, 0)
  if (keys.some(key => after.runs[key].sent > 1 || after.runs[key].runs > 1)) return 'sent twice'
  if (sent(after) > after.budget) return 'over budget'
  if (sent(after) > sent(before)) {
    if (before.inputs !== 1) return 'sent for changed inputs'
    if (!before.permitted) return 'sent without permission'
    if (Object.keys(before.runs).some(key => ['travelling', 'running', 'lost'].includes(before.runs[key].at) || before.log[key] === 'sent')) return 'second probe beside an open one'
  }
  if (keys.some(key => after.runs[key].runs > (before.runs[key]?.runs ?? 0)) && (before.inputs !== 1 || !before.permitted)) return 'ran against the present rules'
  if (a.do !== 'report' || !answer.startsWith('blame')) return
  const named = answer.slice(6)
  if (named && before.inputs !== 1) return 'blame on old inputs'
  // Two real red runs of exactly this member alone, and a group that failed twice.
  if ([...named].some(pr => ['ab#2', pr + '#1', pr + '#2'].some(key => before.runs[key]?.at !== 'red'))) return 'false blame'
}
const actions: Action[] = [...(['probe', 'look', 'restart', 'change inputs', 'end permission', 'report', 'arrive', 'lose'] as const).map(name => ({ do: name })),
  ...(['red', 'green', 'other'] as const).map(result => ({ do: 'finish' as const, result }))]
function explore(weaker?: Weaker, stopAt?: string) {
  const queue = [0, 3, 5].map(begin), seen = new Set(queue.map(state => JSON.stringify(state))), answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found, all: queue }
    else if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found, all: queue }
}
const everything = explore()
function run(names: (Exclude<Action['do'], 'finish'> | 'red' | 'green' | 'other')[], weaker?: Weaker, budget = 5) {
  let state = begin(budget)
  const answers = names.map(name => {
    const next = step(state, name === 'red' || name === 'green' || name === 'other' ? { do: 'finish', result: name } : { do: name }, weaker)
    assert.ok(next, name)
    state = next.state
    return next.answer
  })
  return { state, answers }
}

test('BO-11 recovery: a lost probe is found by its key after a restart, and a vanished one blocks every other probe', () => {
  const found = run(['probe', 'arrive', 'restart', 'probe', 'red', 'look', 'probe'])
  assert.deepEqual([found.answers.filter((_, i) => [0, 3, 5, 6].includes(i)), found.state.left], [['sent ab#2', 'wait', 'found', 'sent a#1'], 3])
  assert.deepEqual(run(['probe', 'lose', 'restart', 'look', 'probe', 'report']).answers.slice(-3), ['uncertain', 'wait', 'not finished'])
  // A budget of three is spent, also after a restart.
  const spent = run(['probe', 'arrive', 'red', 'look', 'probe', 'arrive', 'red', 'look', 'probe', 'arrive', 'red', 'look', 'restart', 'probe', 'report'], undefined, 3)
  assert.deepEqual(spent.answers.slice(-2), ['no probe', 'blame a'])
})

test('BO-11 refused: changed inputs or an ended permission send no probe, stop the one on its way, and drop the plan', () => {
  for (const event of ['change inputs', 'end permission'] as const) {
    assert.deepEqual(run([event, 'probe']).answers.at(-1), 'hold')
    const late = run(['probe', event, 'arrive', 'look', 'probe'])
    assert.deepEqual([late.answers.slice(-2), late.state.runs['ab#2'].runs], [['found', 'hold'], 0])
  }
  const whole = ['probe', 'arrive', 'red', 'look', 'probe', 'arrive', 'red', 'look', 'probe', 'arrive', 'red', 'look', 'probe', 'arrive', 'green', 'look'] as const
  assert.deepEqual(run([...whole, 'report', 'change inputs', 'report']).answers.slice(-3), ['blame a', 'done', 'discarded'])
})

test('BO-11 bounded: every reachable state of the probes for one red pair', () => {
  const { states, steps, answers, found } = everything
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [768, 3_882])
  for (const outcome of ['probe sent b#2', 'probe wait', 'probe hold', 'probe no probe', 'look found', 'look uncertain', 'report blame ', 'report blame ab', 'report not finished', 'report discarded'])
    assert.ok(answers.has(outcome), outcome)
})

test('BO-11 progress: when nothing changes and every probe answers, the diagnosis ends within its budget', () => {
  let ended = 0
  for (const from of everything.all) {
    if (from.inputs !== 1 || !from.permitted || Object.values(from.runs).some(run => run.at === 'lost')) continue
    let state = from
    // Each round moves the one open probe on, or sends the next one.
    for (let round = 0; round < 4 * from.budget + 3; round++) for (const action of [{ do: 'arrive' }, { do: 'finish', result: 'red' }, { do: 'look' }, { do: 'probe' }] as Action[])
      state = step(state, action)?.state ?? state
    assert.match(step(state, { do: 'report' })!.answer, /^blame/)
    ended++
  }
  assert.equal(ended, 147)
})

test('BO-11 negative control: each weaker diagnosis breaks its promise', () => {
  const expected: Record<Weaker, string> = { 'one red is enough': 'false blame', 'any failure is the same failure': 'false blame', 'two green halves blame all': 'false blame',
    'go on beside an unknown probe': 'second probe beside an open one', 'send an unknown probe again': 'sent twice', 'send before the record': 'sent twice',
    'a restart restores the budget': 'over budget', 'send for changed inputs': 'sent for changed inputs', 'send without permission': 'sent without permission',
    'the destination trusts the plan': 'ran against the present rules', 'an absent probe was green': 'second probe beside an open one', 'blame after a change': 'blame on old inputs' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  // The visible harm: a failed once by chance, and the owner of a gets the blame for the group.
  const chance = ['probe', 'arrive', 'red', 'look', 'probe', 'arrive', 'green', 'look', 'report'] as const
  assert.deepEqual([run([...chance]).answers.at(-1), run([...chance], 'one red is enough').answers.at(-1)], ['not finished', 'blame a'])
})
