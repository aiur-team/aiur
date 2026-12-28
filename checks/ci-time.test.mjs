import assert from 'node:assert/strict'
import test from 'node:test'
import { timed } from '../scripts/ci/timing.mts'

function capture(t) {
  const events = []
  t.mock.method(console, 'log', (tag, json) => {
    assert.equal(tag, 'ci-stage')
    const event = JSON.parse(json)
    if (event.status === 'started') assert.deepEqual(Object.keys(event).sort(), ['stage', 'status'])
    else {
      assert.deepEqual(Object.keys(event).sort(), ['ms', 'stage', 'status'])
      assert(Number.isSafeInteger(event.ms) && event.ms >= 0)
    }
    events.push([event.stage, event.status])
  })
  return events
}

test('time only selected stages and never log their inputs or returned values', async t => {
  const events = capture(t)
  const value = { context: 'private' }
  assert.equal(await timed('verification', () => timed('types', () => value)), value)
  assert.deepEqual(events, [
    ['verification', 'started'], ['types', 'started'], ['types', 'passed'], ['verification', 'passed'],
  ])
})

test('a rejected or throwing check leaves both the stage and the run failed', async t => {
  const events = capture(t)
  const problem = new Error('private error')
  for (const fail of [() => { throw problem }, async () => { throw problem }]) {
    events.length = 0
    await assert.rejects(timed('verification', () => timed('models', fail)), error => error === problem)
    assert.deepEqual(events, [
      ['verification', 'started'], ['models', 'started'], ['models', 'failed'], ['verification', 'failed'],
    ])
  }
})
