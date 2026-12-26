import assert from 'node:assert/strict'
import test from 'node:test'
import { explore, play, type Action, type Revision, type Weaker, type Who } from './case.mts'

const take = (by: Who, revision: Revision = 3, key = by + 1): Action => ({ do: 'take', by, revision, key, saved: true })

test('BO-36 allowed: one of two gets the case, the retry returns the receipt, and only the owner closes it', () => {
  const { answers, state } = play([take('person'), take('executor'), take('person'), { do: 'list', by: 'executor' }, { do: 'answer', by: 'person', revision: 3 }, { do: 'answer arrives',
    by: 'executor', revision: 3 }])
  assert.deepEqual(answers, ['taken by you', 'taken', 'receipt', 'listed', 'answered', 'removed'])
  assert.deepEqual([state.panels.executor, play([take('person'), take('executor')]).state.answered], [{ row: null, gap: true }, []])
})

test('BO-36 refused: no access, an old revision, a silent owner, and an answer from the handler', () => {
  assert.deepEqual(play([{ do: 'edit' }, take('person', 3), { do: 'down' }, take('person', 4), { do: 'end access' }, take('person', 4)]).answers.filter(is => is !== 'done'), ['stale',
    'unavailable', 'denied'])
  assert.deepEqual(play([take('executor'), { do: 'answer', by: 'executor', revision: 3 }]).answers.at(-1), 'denied')
  assert.equal(play([take('person'), { do: 'reassign' }, take('person')]).answers.at(-1), 'taken')
  // Only the same person with the same key gets the receipt.
  for (const [by, key, answer] of [['person', 'person1', 'receipt'], ['person', 'person2', 'taken'], ['executor', 'person1', 'taken'], ['executor', 'executor1', 'taken']] as const) {
    assert.equal(play([{ do: 'take incident', by: 'person', key: 'person1' }, { do: 'take incident', by, key }]).answers.at(-1), answer)
    assert.equal(play([take('person'), take(by, 3, key)]).answers.at(-1), answer)
  }
  assert.deepEqual(play([{ do: 'down' }, { do: 'look', by: 'person' }, { do: 'answer', by: 'person', revision: 3 }]).answers.slice(1), ['unavailable', 'unavailable'])
  // The same person and key on another case is a new case, not the old receipt.
  assert.equal(play([take('person'), { do: 'take incident', by: 'person', key: 'person1' }]).answers.at(-1), 'taken by you')
  assert.deepEqual(play([{ do: 'list', by: 'person' }, { do: 'end access' }]).state.panels.person, null)
})

test('BO-36 recovery: a clean panel finds the case and its handler, and a late answer keeps the newer revision', () => {
  const { state } = play([take('person'), { do: 'list', by: 'person' }, { do: 'restart', by: 'person' }, { do: 'list', by: 'person' }])
  assert.deepEqual(state.panels.person, { row: { revision: 3, handler: 'person' }, gap: false })
  const late = play([{ do: 'answer', by: 'person', revision: 3 }, { do: 'edit' }, { do: 'list', by: 'person' }, { do: 'answer arrives', by: 'person', revision: 3 }, { do: 'down' }, { do: 'list',
    by: 'person' }])
  // Revision 3 was answered while revision 4 opened. The empty list after the late answer is not called complete.
  const hidden = play([{ do: 'list', by: 'person' }, { do: 'answer', by: 'person', revision: 3 }, { do: 'edit' }, { do: 'answer arrives', by: 'person', revision: 3 }])
  assert.deepEqual([hidden.state.panels.person, hidden.state.open], [{ row: null, gap: true }, true])
  assert.deepEqual([late.answers.at(-3), late.state.panels.person], ['other revision', { row: { revision: 4, handler: null }, gap: true }])
  assert.deepEqual(play([{ ...take('person'), saved: false } as Action, take('person')]).answers, ['uncertain', 'taken by you'])
})

test('BO-36 bounded: every order of two people, two revisions and a silent owner', () => {
  const { states, steps, answers, fault } = explore()
  assert.equal(fault, undefined)
  assert.deepEqual([states, steps], [17_752, 440_814])
  for (const answer of ['take taken by you', 'take receipt', 'take taken', 'take stale', 'take denied', 'take unavailable', 'take uncertain', 'reassign moved', 'answer answered', 'answer stale',
    'answer denied',
    'answer arrives removed', 'answer arrives other revision', 'list listed', 'list gap', 'list denied', 'repaint painted']) assert.ok(answers.has(answer), answer)
})

test('BO-36 negative control: each weaker rule for a case breaks the promise it should keep', () => {
  const expected: Record<Weaker, string> = {
    'trust an earlier look': 'handler replaced', 'a retry takes it back': 'handler replaced', 'a receipt of any case': 'false receipt', 'tell first': 'told without a saved seat',
    'take without access': 'taken without access',
    'take an old revision': 'old case taken', 'take an answered case': 'old case taken', 'take while the owner is silent': 'taken without the owner',
    'taking answers': 'answered without the right',
    'look without access': 'shown without access', 'answer without the owner': 'answered without the right', 'an answered list is complete': 'false empty list',
    'the handler may answer': 'answered without the right', 'silence clears the list': 'open case lost', 'any answer clears the row': 'open case lost', 'keep the private row': 'private row shown',
    'paint again reads': 'painting read an owner', 'hide the gap': 'gap hidden',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.equal(explore(weaker as Weaker, fault).fault, fault, weaker)
  // The visible harm: both looked, both saw a free case, and the second one replaced the first.
  const race: Action[] = [{ do: 'look', by: 'person' }, { do: 'look', by: 'executor' }, take('person'), take('executor')]
  assert.deepEqual([play(race).state.seat!.handler, play(race, 'trust an earlier look').state.seat!.handler], ['person', 'executor'])
})
