import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyRead, type GhRequest, type Invocation } from './access.ts'

const issue = 'repos/o/r/issues/7'
const display: Invocation = {
  repo: 'o/r', visibilityRef: 'team', purpose: 'display', argv: ['api', issue],
}

test('dashboard accepts only unambiguous issue GETs and has no live capability', () => {
  const forms = [
    ['snapshot', 'api', issue],
    ['snapshot', 'api', '-X', 'GET', issue],
    ['snapshot', 'api', issue, '--method=GET'],
    ['snapshot', 'api', issue, '--method', 'GET'],
    ['deny', 'api', issue, '--method', 'DELETE'],
    ['deny', 'api', issue, '-XGET', '-XPOST'],
    ['deny', 'api', '-X', 'POST', issue, '--method=GET'],
    ['deny', 'api', issue, '-f', 'title=new'],
    ['deny', 'api', issue, '--field=state=closed'],
    ['deny', 'api', '--input', '-', issue],
    ['deny', 'api', issue, '--hostname', 'other'],
    ['deny', 'api', 'repos/o/other/issues/7'],
    ['deny', 'api', issue + '/comments'],
    ['deny', 'api', 'graphql'],
    ['deny', 'issue', 'edit', '7'],
  ]
  for (const [expected, ...argv] of forms) {
    const plan = classifyRead({ ...display, argv })
    assert.equal(plan.kind, expected, argv.join(' '))
    assert.equal('run' in plan, false)
  }
})

test('only matching authorized workers can share an issue refresh', async () => {
  const argv = ['api', 'repos/o/r/issues/1']
  const refresh = { ...display, argv, purpose: 'refresh' } as const
  assert.equal(classifyRead({ ...display, argv }).kind, 'snapshot')
  assert.equal(classifyRead({ ...refresh, visibilityRef: null }).kind, 'deny')
  assert.equal(classifyRead({ ...refresh, purpose: 'write' }).kind, 'deny')
  const workers = ['team', 'team', 'other'].map(visibilityRef =>
    classifyRead({ ...refresh, visibilityRef }))
  argv.push('-XDELETE')
  const requests: GhRequest[] = []
  for (const worker of workers) {
    assert.equal(worker.kind, 'shared')
    await worker.run(async request => { requests.push(request) })
  }
  assert.deepEqual(requests[0], requests[1])
  assert.notDeepEqual(requests[0], requests[2])
  assert.deepEqual(requests[0].argv, ['api', 'repos/o/r/issues/1', '--method', 'GET'])
})

test('a decision bypasses pending context and never falls back on failure', async () => {
  const refresh = classifyRead({ ...display, purpose: 'refresh' })
  const decision = classifyRead({ ...display, purpose: 'decision' })
  assert.equal(refresh.kind, 'shared')
  assert.equal(decision.kind, 'independent')
  const context = Promise.withResolvers<string>()
  const pending = refresh.run(() => context.promise)
  let attempts = 0
  const broker = async ({ mode }: { mode: string }) => {
    if (mode === 'shared') return context.promise
    if (++attempts === 2) throw new Error('budget exhausted')
    return 'paused'
  }
  assert.deepEqual(await decision.run(broker), { kind: 'ok', value: 'paused' })
  const failed = decision.run(broker)
  context.resolve('active')
  assert.deepEqual(await pending, { kind: 'ok', value: 'active' })
  assert.deepEqual(await failed, { kind: 'unavailable' })
  assert.equal(attempts, 2)
})
