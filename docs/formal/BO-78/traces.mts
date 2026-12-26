import assert from 'node:assert/strict'
import test from 'node:test'
import { type Child, advise, type Event, start, step, recover } from './rules.mts'

const run = (events: readonly Event[]) => events.reduce((world, event) => step(world, event), start)

const free: Child = {
  allowed: true,
  complete: true,
  budget: true,
  ticket: 'Open',
  attempt: 'none',
  paused: false,
  blocked: false,
  claim: 'free',
  question: 'none'
}

const unlock: Event[] = [{ type: 'user answers' }, { type: 'clear block' }, { type: 'resume' }]

test('allowed: a running child is inspected, a held one names its owner, and free work is delegated once', () => {
  assert.deepEqual(advise({ ...free, ticket: 'Active', attempt: 'running' }), { next: 'inspect', target: 'attempt' })
  assert.deepEqual(advise({ ...free, paused: true }), { next: 'refer', target: 'owner of the pause' })
  assert.deepEqual(advise(free), { next: 'delegate', target: 'child' })
  assert.deepEqual(run([...unlock, { type: 'delegate', key: 'X', reply: 'kept' }]).attempts, { X: 'running', Y: null })
})

test('refused: a child outside the grant, a missing record, a human question and a restricted login', () => {
  assert.equal(advise({ ...free, allowed: false }), 'denied')
  assert.equal(advise({ ...free, complete: false }), 'unknown')
  assert.deepEqual(advise({ ...free, question: 'human only' }), { next: 'refer', target: 'person' })
  assert.deepEqual(advise({ ...free, question: 'replaced' }), { next: 'inspect', target: 'question' })
  const restricted = run([...unlock, { type: 'close' }, { type: 'reopen', right: 'read' }])
  assert.equal(step(restricted, { type: 'delegate', key: 'X', reply: 'kept' }), restricted)
  const replaced = run([{ type: 'question replaced, for a person' }, { type: 'reads the question' }])
  assert.equal(step(replaced, { type: 'coordinator answers' }), replaced)
  // Anyone may answer the newer question, but only after reading it.
  const newer = run([{ type: 'question replaced' }])
  assert.equal(step(newer, { type: 'coordinator answers' }), newer)
  assert.equal(step(step(newer, { type: 'reads the question' }), { type: 'coordinator answers' }).answer, 'coordinator')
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
  assert.deepEqual(recover(back), { X: 'finished', Y: 'running' })
  const full = step(lost, { type: 'reopen', right: 'full' })
  assert.equal(step(full, { type: 'delegate', key: 'X', reply: 'kept' }), full)
  // The pause ends, but the block waits for the current question.
  const resumed = run([{ type: 'user answers' }, { type: 'question replaced' }, { type: 'resume' }])
  assert.deepEqual([resumed.paused, step(resumed, { type: 'clear block' }).blocked], [false, true])
})
