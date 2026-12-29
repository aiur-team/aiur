import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { timed } from '../scripts/ci/timing.mts'

function capture(t) {
  const events = []
  const write = process.stdout.write.bind(process.stdout)
  t.mock.method(process.stdout, 'write', (line, ...args) => {
    if (typeof line !== 'string' || !line.startsWith('ci-stage ')) return write(line, ...args)
    const event = JSON.parse(line.slice('ci-stage '.length))
    if (event.status === 'started') assert.deepEqual(Object.keys(event).sort(), ['stage', 'status'])
    else {
      assert.deepEqual(Object.keys(event).sort(), ['ms', 'stage', 'status'])
      assert(Number.isSafeInteger(event.ms) && event.ms >= 0)
    }
    events.push([event.stage, event.status])
    args.at(-1)()
    return true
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

test('an immediate exit after a large selection leaves the active stage visible on a pipe', () => {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { timed } from './scripts/ci/timing.mts'
    process.stdout.cork()
    console.log('x'.repeat(64 * 1024))
    setImmediate(() => process.stdout.uncork())
    await timed('components', () => process.exit(71))
  `], { cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 10000 })
  assert.ifError(child.error)
  assert.equal(child.status, 71)
  assert(child.stdout.endsWith('\nci-stage {"stage":"components","status":"started"}\n'))
})
