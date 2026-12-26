import assert from 'node:assert/strict'
import test from 'node:test'
import { start, step, type Action, type State, type Weaker } from './message.mts'

// Written from the promises, on what the providers really received. It never calls step or chooseRoute.
function broken(before: State, action: Action, after: State) {
  const delivered = after.sent.filter(({ truth }) => truth === 'accepted')
  if (delivered.length > 1) return 'two copies'
  if (after.sent.length > before.sent.length) {
    if (action.do !== 'submit') return 'a check sent something'
    if (before.sent.some(({ truth }) => truth === 'refused')) return 'sent around a refusal'
    if (before.sent.some(({ truth }) => truth !== 'unsupported')) return 'sent again without proof'
    if (before.login !== 'P') return 'sent as another account'
    if (!before.granted) return 'sent without permission'
    const { by } = after.sent.at(-1)!
    if (before.sent.some(old => old.by === by && old.truth === 'unsupported')) return 'sent again by a route that cannot do it'
    if (!before.listing || before.listing.ended || !before.listing.open[by] || (by === 'native' && before.listing.native !== 'fits')) return 'sent without current support'
    if (by === 'bridge' && before.listing.native === 'fits' && before.listing.open.native) return 'bridge without need'
  }
  const now = after.sent.at(-1)
  if (now?.truth === 'accepted' && before.sent.at(-1)?.truth === 'travelling' && (!before.open[now.by] || (now.by === 'native' && before.native !== 'fits'))) return 'delivered without access'
  if (after.prior !== before.prior && after.prior !== 'unknown' && after.prior !== before.sent.at(-1)?.truth) return 'false result'
}

const actions: Action[] = [...(['list', 'end', 'choose', 'submit', 'arrive', 'lose', 'reply', 'upgrade', 'withdraw', 'grant', 'login',
   'own history', 'original receipt', 'old reply'] as const).map(name => ({ do: name })),
  { do: 'toggle', kind: 'native' }, { do: 'toggle', kind: 'bridge' }]
function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0, most = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, most, answers, found: [fault] }
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state); most = Math.max(most, next.state.sent.length) }
  }
  return { states: seen.size, steps, most, answers, found: [...found].sort() }
}
function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map((action, i) => {
    const next = step(state, action, weaker)
    assert.ok(next, i + ' ' + action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const does = (...names: Exclude<Action['do'], 'toggle'>[]): Action[] => names.map(name => ({ do: name }))
const bridge: Action = { do: 'toggle', kind: 'bridge' }, native: Action = { do: 'toggle', kind: 'native' }

test('BO-20 allowed: the bridge carries the only copy when the feature is missing before the message is sent', () => {
  const { answers, state } = run([bridge, { do: 'upgrade' }, ...does('list', 'choose', 'submit', 'arrive', 'reply')])
  assert.deepEqual([answers.slice(3), state.sent], [['bridge', 'submitted', 'silence', 'accepted'], [{ by: 'bridge', truth: 'accepted' }]])
})

test('BO-20 recovery: M7 has no reply, the login changes and a bridge appears, and still one copy exists', () => {
  const sent = does('list', 'choose', 'submit')
  const { answers, state } = run([...sent, ...does('original receipt', 'login'), bridge, ...does('list', 'choose', 'own history', 'arrive', 'original receipt', 'choose')])
  assert.deepEqual(answers.slice(3), ['unknown', 'done', 'done', 'listed', 'check receipt', 'nothing found', 'silence', 'accepted', 'check receipt'])
  assert.deepEqual(state.sent, [{ by: 'native', truth: 'accepted' }])
  // Access ended while the message travelled. The refusal is final, also when a bridge opens.
  assert.deepEqual(run([...sent, native, ...does('arrive', 'reply'), native, bridge, ...does('list', 'choose')]).answers.slice(5), ['refused', 'done', 'done', 'listed', 'stop'])
  // The client was upgraded while the message travelled. Nothing was delivered, so the bridge may carry it.
  assert.deepEqual(run([...sent, { do: 'upgrade' }, bridge, ...does('arrive', 'reply', 'list', 'choose', 'submit')]).answers.slice(6), ['unsupported', 'listed', 'bridge', 'submitted'])
  // The bridge now carries the only copy. The first answer arrives again, and it must not free the bridge for a second one.
  const twice = run([...sent, { do: 'upgrade' }, bridge, ...does('arrive', 'reply', 'list', 'choose', 'submit', 'old reply', 'choose', 'arrive', 'reply')])
  assert.deepEqual([twice.answers.slice(10), twice.state.sent.length], [['about an earlier one', 'check receipt', 'silence', 'accepted'], 2])
  assert.deepEqual(run([...does('list', 'choose', 'end', 'submit')]).answers.at(-1), 'choose again')
  // The client changed while the message travelled. The old listing is refuted, so nothing is sent before a new one is read.
  for (const change of ['upgrade', 'withdraw'] as const)
    assert.deepEqual(run([...sent, ...does(change, 'arrive', 'reply', 'choose', 'list', 'choose')]).answers.slice(5), ['unsupported', 'unavailable', 'listed', 'unavailable'])
  // The permission ended, or a newer listing no longer has the operation, between the choice and the submission.
  assert.equal(run(does('list', 'choose', 'grant', 'submit')).answers.at(-1), 'choose again')
  assert.equal(run(does('list', 'choose', 'withdraw', 'list', 'submit')).answers.at(-1), 'choose again')
  // After the message left, only the provider can still stop it.
  assert.equal(run([...sent, ...does('grant', 'arrive', 'reply')]).answers.at(-1), 'accepted')
})

test('BO-20 bounded: every reachable history of one message keeps every promise', () => {
  const { states, steps, most, answers, found } = explore()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps, most], [12_272, 108_728, 2])
  for (const outcome of ['choose native', 'choose bridge', 'choose check receipt', 'choose stop', 'choose unavailable', 'submit submitted', 'submit choose again', 'reply accepted', 'reply refused',
    'reply unsupported', 'original receipt unknown', 'original receipt accepted', 'own history nothing found']) assert.ok(answers.has(outcome), outcome)
})

test('BO-20 negative control: each weaker rule breaks the promise it was meant to keep', () => {
  const expected: Record<Weaker, string> = {
    'resend by the bridge after a timeout': 'sent again without proof', 'another route after a refusal': 'sent around a refusal', 'empty history means not sent': 'false result',
    'submit the old choice': 'sent without current support', 'keep the choice after a new login': 'sent as another account', 'a listing is a test message': 'a check sent something',
    'the provider trusts the listing': 'delivered without access', 'an accepted message may be sent again': 'sent again without proof',
    'any reply settles the message': 'false result', 'keep a refuted listing': 'sent again by a route that cannot do it',
    'the permission of the choice still counts': 'sent without permission',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.includes(fault), weaker)
  // The visible harm: the first message was only slow, and the recipient reads it twice.
  const slow: Action[] = [...does('list', 'choose', 'submit'), bridge, { do: 'upgrade' }, ...does('list', 'choose')]
  assert.equal(run(slow).answers.at(-1), 'check receipt')
  assert.deepEqual(run([...slow, { do: 'submit' }], 'resend by the bridge after a timeout').state.sent.map(({ by }) => by), ['native', 'bridge'])
})
