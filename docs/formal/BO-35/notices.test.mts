import assert from 'node:assert/strict'
import test from 'node:test'
import { exploreNotices, notify, quiet, type Act, type Notices, type WeakerNotice } from './notices.mts'

test('BO-35 recovery: a crash after the service accepted needs a receipt, and never a second page', () => {
  const play = (...path: Act[]) => path.reduce<{ state: Notices, answers: string[] }>((at, act) => {
    const next = notify(at.state, act)
    assert.ok(next, act.do)
    return { state: next.state, answers: [...at.answers, next.answer] }
  }, { state: quiet, answers: [] })
  const what = 'recovery', sent: Act[] = [{ do: 'fail' }, { do: 'recover' }, { do: 'send', what }]
  const { answers, state } = play(...sent, { do: 'arrive', what }, { do: 'crash' }, { do: 'send', what }, { do: 'look up', what, reachable: false }, { do: 'look up', what, reachable: true })
  assert.deepEqual([answers.slice(-3), state.accepted.recovery], [['already sent', 'uncertain', 'confirmed'], 1])
  assert.equal(play(...sent, { do: 'arrive', what }, { do: 'reply', what }).state.mail.recovery, 'confirmed')
  assert.deepEqual(play(...sent, { do: 'lose', what }, { do: 'look up', what, reachable: true }).state.mail.recovery, 'calling')
})

test('BO-35 bounded: every order of two notices, crashes, losses and lookups', () => {
  const { states, steps, answers, found } = exploreNotices()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps], [62, 413])
  for (const answer of ['send calling', 'send already sent', 'send not allowed', 'lose silence', 'look up uncertain', 'look up confirmed', 'reply confirmed']) assert.ok(answers.has(answer), answer)
})

test('BO-35 negative control: each weaker rule for a notice breaks the promise it should keep', () => {
  const mail: Record<WeakerNotice, string> = { 'save the notice later': 'nobody is told', 'send again after a crash': 'paged twice', 'not found means not sent': 'paged twice',
    'sent means confirmed': 'false confirmation',
    'an unreachable service confirms': 'false confirmation', 'send without the right': 'paged without the right' }
  for (const [weaker, fault] of Object.entries(mail)) assert.ok(exploreNotices(weaker as WeakerNotice).found.includes(fault), weaker)
})
