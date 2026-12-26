import assert from 'node:assert/strict'
import test from 'node:test'
import { type Child, advise, type Event, start, step, recover, rules } from './rules.mts'

const run = (events: readonly Event[]) => events.reduce((world, event) => step(world, event), start)

const free: Child = {
  allowed: true,
  complete: true,
  budget: true,
  ticket: 'Open',
  attempt: 'none',
  paused: null,
  blocked: false,
  claim: 'free',
  question: 'none'
}

const unlock: Event[] = [{ type: 'answer', by: 'user', to: 1 }, { type: 'clear block' }, { type: 'resume' }]

test('allowed: a running child is inspected, a held one names its owner, and free work is delegated once', () => {
  assert.deepEqual(advise({ ...free, ticket: 'Active', attempt: 'running' }), {
    next: 'inspect',
    target: 'attempt',
    holds: []
  })
  assert.deepEqual(advise({ ...free, paused: 'user' }), { next: 'refer', target: 'pause', holds: ['pause by user'] })
  assert.deepEqual(advise(free), { next: 'delegate', target: 'child', holds: [] })
  assert.deepEqual(run([...unlock, { type: 'delegate', key: 'X', reply: 'kept' }]).attempts, { X: 'running', Y: null })
})

test('refused: a child outside the grant, a missing record, a human question and a restricted login', () => {
  assert.equal(advise({ ...free, allowed: false }), 'denied')
  assert.equal(advise({ ...free, complete: false }), 'unknown')
  assert.deepEqual(advise({ ...free, question: 'human only', blocked: true, paused: 'another agent' }), {
    next: 'refer',
    target: 'person',
    // The pause has its own owner, whatever happens to the question.
    holds: ['block', 'pause by another agent']
  })
  assert.deepEqual(advise({ ...free, question: 'replaced' }), { next: 'inspect', target: 'question', holds: [] })
  const restricted = run([...unlock, { type: 'close' }, { type: 'reopen', right: 'read' }])
  assert.equal(step(restricted, { type: 'delegate', key: 'X', reply: 'kept' }), restricted)
  assert.deepEqual(recover(restricted), { attempts: { X: null, Y: null }, answer: 'not shown' })
  assert.equal(rules.respond(restricted, 'coordinator', 1), 'denied')
})

test('refused: each responder hears why its answer did not count', () => {
  const won = run([{ type: 'answer', by: 'coordinator', to: 1 }])
  assert.deepEqual(
    [rules.respond(start, 'coordinator', 1), rules.respond(won, 'user', 1), rules.respond(won, 'coordinator', 1)],
    ['won', 'lost', 'already yours']
  )
  // Both saved revision 1. Then the question was replaced.
  const newer = run([{ type: 'question replaced' }])
  for (const by of ['user', 'coordinator'] as const) {
    assert.equal(rules.respond(newer, by, 1), 'old question')
    assert.equal(step(newer, { type: 'answer', by, to: 1 }), newer)
    assert.equal(step(newer, { type: 'answer', by, to: 2 }).answer, by)
  }
  const personal = run([{ type: 'question replaced, for a person' }])
  assert.deepEqual([rules.respond(personal, 'coordinator', 2), rules.respond(personal, 'user', 2)], ['for a person', 'won'])
})

test('recovery: after a lost start and a closed session both results are found and nothing starts again', () => {
  const lost = run([
    ...unlock,
    { type: 'delegate', key: 'X', reply: 'lost' },
    { type: 'listener starts', key: 'Y' },
    { type: 'close' },
    { type: 'worker finishes', key: 'X' }
  ])
  const back = step(lost, { type: 'reopen', right: 'read' })
  assert.deepEqual(recover(back), { attempts: { X: 'finished', Y: 'running' }, answer: 'not shown' })
  const full = step(lost, { type: 'reopen', right: 'full' })
  assert.equal(step(full, { type: 'delegate', key: 'X', reply: 'kept' }), full)
  assert.deepEqual(recover(full), { attempts: { X: 'finished', Y: 'running' }, answer: 'user' })
  // The pause ends, but the block waits for the current question.
  const resumed = run([{ type: 'answer', by: 'user', to: 1 }, { type: 'question replaced' }, { type: 'resume' }])
  assert.deepEqual([resumed.paused, step(resumed, { type: 'clear block' }).blocked], [false, true])
})
