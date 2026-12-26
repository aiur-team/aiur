import assert from 'node:assert/strict'
import test from 'node:test'
import { explore, play, type Move, type WeakerMove } from './handoff.mts'

const send: Move = { do: 'send', pr: 'p1', latest: 'read' }

test('BO-34 allowed: a second PR with the same fault is linked to the first thread', () => {
  assert.deepEqual(play([{ do: 'draft', pr: 'p1' }, send, { do: 'arrive' }, { do: 'draft', pr: 'p2' }, { do: 'send', pr: 'p2', latest: 'read' }, { do: 'arrive' }]).answers,
    ['drafted', 'sent', 'new thread', 'drafted', 'sent', 'linked'])
})

test('BO-34 recovery: a green second attempt keeps the draft as history, and silence is not sent again', () => {
  assert.equal(play([{ do: 'draft', pr: 'p1' }, { do: 'rerun', pr: 'p1', bug: null }, { do: 'send', pr: 'p1', latest: 'read' }]).answers.at(-1), 'history only')
  assert.deepEqual(play([{ do: 'draft', pr: 'p1' }, send, { do: 'lose' }, send]).answers.at(-1), 'uncertain')
  assert.deepEqual(play([{ do: 'draft', pr: 'p1' }, send, { do: 'arrive' }, send]).answers.at(-1), 'already there')
  // The run turned green, or access ended, while the message was on its way.
  assert.deepEqual(play([{ do: 'draft', pr: 'p1' }, send, { do: 'rerun', pr: 'p1', bug: null }, { do: 'arrive' }]).state.threads, [])
  assert.deepEqual(play([{ do: 'draft', pr: 'p1' }, send, { do: 'revoke' }, { do: 'arrive' }, send]).answers.slice(-2), ['denied', 'denied'])
})

test('BO-34 bounded: every order of two PRs, their runs and one message', () => {
  const { states, steps, answers, fault } = explore()
  assert.equal(fault, undefined)
  assert.deepEqual([states, steps], [3_700, 27_456])
  for (const answer of ['new thread', 'linked', 'history only', 'already there', 'uncertain', 'freshness unknown', 'no failure', 'denied']) assert.ok(answers.has(answer), answer)
})

test('BO-34 negative control: each weaker handoff breaks the promise it should keep', () => {
  const late: Record<WeakerMove, string> = {
    'skip the freshness check': 'old failure handed over', 'unknown freshness is fresh': 'old failure handed over', 'save without a second check': 'old failure handed over',
    'compare only the head': 'old failure handed over', 'compare only the attempt': 'old failure handed over', 'a thread for each PR': 'two threads for one fault',
    'send again after silence': 'same message twice', 'send after access ended': 'handed over without access', 'save after access ended': 'handed over without access',
    'draft after access ended': 'read without access',
  }
  for (const [weaker, fault] of Object.entries(late)) assert.equal(explore(weaker as WeakerMove, fault).fault, fault, weaker)
})
