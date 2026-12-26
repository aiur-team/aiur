import assert from 'node:assert/strict'
import test from 'node:test'
import { explore, play, receive, type Action, type Call, type Weaker } from './call.mts'

const send: Action = { do: 'send', content: 'x' }, find: Action = { do: 'look up', caller: 'me', project: 'P', content: 'x' }

test('BO-38 allowed: one pause, one receipt, and the same receipt for a repeat', () => {
  const { answers, state } = play(['discover', send, 'arrive', 'reply', send, find])
  assert.deepEqual([answers, state.acted], [['seen', 'sent', 'applied', 'receipt', 'receipt', 'receipt'], { A: 1, Y: 0, B: 0 }])
  // Version 2 of pause does not disturb another operation that is still at version 1.
  const at = { gateway: 'A', instance: 'X', projects: ['P'], boot: 1, ops: { pause: 2, note: 1 }, generation: 3 }, call = { ...play(['discover', send]).state.call! }
  assert.deepEqual([receive(at, call, { grant: true, expired: false }), receive(at, { ...call, op: 'note' }, { grant: true, expired: false })], ['other version', 'apply'])
})

test('BO-38 refused: no grant, other content, a new boot, a new version and an operation that was not selected', () => {
  assert.deepEqual(play(['discover', send, 'arrive', 'end grant', 'reply', find]).answers.slice(-2), ['denied', 'denied'])
  assert.equal(play(['discover', send, { do: 'send', content: 'y' }]).answers.at(-1), 'conflict')
  for (const [change, answer] of [['end grant', 'denied'], ['reboot', 'new boot'], ['upgrade', 'other version'], ['local change', 'stale'], ['deadline', 'expired'], ['deselect', 'not selected'],
    ['replace',
    'wrong-target']] as const)
    assert.deepEqual([play(['discover', send, change, 'arrive']).answers.at(-1), play(['discover', send, change, 'arrive']).state.acted.A], [answer, 0])
  const at = { gateway: 'A', instance: 'X', projects: ['P'], boot: 1, ops: { pause: 1 }, generation: 3 }, call = play(['discover', send]).state.call!
  const now = { grant: true, expired: false }
  for (const field of Object.keys(call)) {
    const { [field as 'key']: _, ...rest } = call
    assert.equal(receive(at, rest as Call, now), 'invalid', field)
  }
  // A grant for project P permits nothing for a project that this machine does not serve.
  assert.deepEqual([receive(at, { ...call, project: 'Q' }, now), receive(at, { ...call, project: 'Q' }, now, 'ignore the project')], ['denied', 'apply'])
  for (const op of ['preview.capture', 'toString']) assert.equal(receive(at, { ...call, op }, { grant: true, expired: false }), 'not selected')
})

test('BO-38 refused: an inspection without a grant shows nothing', () => {
  assert.deepEqual([play(['end grant', 'discover']).answers.at(-1), play(['end grant', 'replace', 'discover']).answers.at(-1)], ['denied', 'denied'])
  assert.equal(play(['end grant', 'discover']).state.seen, null)
})

test('BO-38 refused: an inspection of a removed operation says so, and another machine is still the wrong target', () => {
  assert.deepEqual([play(['deselect', 'discover']).answers.at(-1), play(['deselect', 'discover']).state.seen], ['not selected', null])
  assert.equal(play(['deselect', 'replace', 'discover']).answers.at(-1), 'wrong-target')
})

test('BO-38 refused: a first call after its deadline is not sent', () => {
  const { answers, state } = play(['discover', 'deadline', send])
  assert.deepEqual([answers.at(-1), state.sent, state.call], ['expired', 0, null])
})

test('BO-38 recovery: a host that cannot be reached gives unknown, and the receipt when it is back', () => {
  assert.deepEqual(play(['discover', send, 'arrive', 'offline', find, 'online', find]).answers.slice(-3), ['unknown', 'done', 'receipt'])
})

test('BO-38 recovery: the reply is lost, B takes the address, and A still has the receipt', () => {
  const { answers, state } = play(['discover', send, 'arrive', 'lose reply', 'gateway restarts', 'replace', find, send, 'restore', find])
  assert.deepEqual([answers.slice(6, 10), state.acted], [['unknown', 'unknown', 'done', 'receipt'], { A: 1, Y: 0, B: 0 }])
  assert.equal(play(['discover', send, 'arrive', 'lose reply', 'deadline', 'lose proof', find]).answers.at(-1), 'unknown')
  // B refused the first copy. The second copy still reaches A, so that refusal was no result.
  const copies = play(['discover', send, 'repeat', 'replace', 'arrive', send, 'restore', 'arrive'])
  assert.deepEqual([copies.answers.slice(-4), copies.state.acted.A], [['wrong-target', 'unknown', 'done', 'applied'], 1])
  // The call for instance X is routed to Y on the same machine, with the same project, boot and key.
  const routed = play(['discover', send, 'repeat', 'route to Y', 'arrive', find, 'restore', 'arrive', 'route to Y', find])
  assert.deepEqual([routed.answers.slice(4), routed.state.acted], [['wrong-target', 'unknown', 'done', 'applied', 'done', 'unknown'], { A: 1, Y: 0, B: 0 }])
  assert.deepEqual(play(['discover', send, 'route to Y', 'arrive'], 'ignore the instance').state.acted, { A: 0, Y: 1, B: 0 })
  // The operation was removed and selected again. The refusal of the first copy was no result.
  const again: Parameters<typeof play>[0] = ['discover', send, 'repeat', 'deselect', 'arrive', send, 'select', 'arrive']
  assert.deepEqual([play(again).answers.slice(-4), play(again).state.acted.A], [['not selected', 'unknown', 'done', 'applied'], 1])
  // Offline before the call left: nothing waits, and A stays untouched when it is back.
  const off = play(['discover', 'offline', send, 'online'])
  assert.deepEqual([off.answers.at(-2), off.state.wire, off.state.call], ['offline', 0, null])
})

test('BO-38 bounded: every order of one remote pause, its losses and a replacement', () => {
  const { states, steps, answers, fault } = explore()
  assert.equal(fault, undefined)
  assert.deepEqual([states, steps], [42_960, 648_684])
  for (const answer of ['arrive applied', 'arrive already done', 'arrive wrong-target', 'arrive denied', 'arrive expired', 'arrive new boot', 'arrive other version', 'arrive stale',
    'arrive not selected', 'discover not selected',
    'send offline', 'send conflict',
    'send receipt', 'send refused', 'send unknown', 'look up receipt', 'look up unknown', 'look up denied', 'discover wrong-target', 'discover unreachable', 'reply receipt', 'reply refused',
    'reply denied']) assert.ok(answers.has(answer), answer)
})

test('BO-38 negative control: each weaker rule for a call breaks the promise it should keep', () => {
  const expected: Record<Weaker, string> = {
    'the address is the machine': 'acted on another machine', 'ignore the grant': 'acted without a grant', 'ignore the deadline': 'acted after the deadline',
    'ignore the boot': 'acted on changed facts',
    'ignore the version': 'acted on changed facts', 'ignore the generation': 'acted on changed facts', 'every delivery acts': 'acted twice', 'ask the address': 'receipt of another target',
    'not found means not done': 'sent again',
    'any content is a repeat': 'false receipt', 'any caller': 'false receipt', 'any key': 'false receipt', 'any project': 'false receipt', 'any content has the receipt': 'false receipt',
    'show a result without a grant': 'shown without a grant',
    'keep it for later': 'offline but sent', 'every refusal is final': 'false refusal', 'not selected is final': 'false refusal', 'ignore the instance': 'acted on another instance',
    'any instance': 'receipt of another target', 'ignore the selection': 'acted without a selection', 'save the call after sending': 'sent without a record', 'silence is success': 'false receipt',
    'look without a grant': 'inspected without a grant', 'send after the deadline': 'sent after the deadline', 'a receipt without the host': 'receipt from a silent host',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.equal(explore(weaker as Weaker, fault).fault, fault, weaker)
  // The visible harm: B took the address while the call was on its way, and the wrong machine pauses.
  assert.deepEqual(play(['discover', send, 'replace', 'arrive'], 'the address is the machine').state.acted, { A: 0, Y: 0, B: 1 })
})
