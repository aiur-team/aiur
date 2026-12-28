import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseProvider } from '@aiur/group-providers/choose'
import { fundedWorker } from '@aiur/group-runner/funded'
import { openSession } from '@aiur/group-runner/session'

test('installed Registry and Runner keep one funded login from choice through resume', async () => {
  const route = { id: 'main', provider: 'vendor', host: 'local', account: 'A', model: 'release-1',
    transport: 'cli', family: 'worker', billing: 'subscription', billingRef: 'original' }
  const grant = { route, granted: true, operations: ['run'], efforts: ['high'], funding: 'funded' }
  const choice = chooseProvider({ host: 'local', minimum: 'high', operation: 'run', candidates: [grant] })
  assert.equal(choice.status, 'chosen')
  const preview = { route: choice.route, login: 'worker', generation: '1' }
  const scope = { attempt: 'work', limitRef: 'hold-1', effort: choice.effort }
  const decision = { ...scope, preview, operation: 'run', windows: ['week'] }
  const current = { ...preview, signedIn: true, operations: grant.operations, granted: true }
  const observed = { ...scope, current, events: [], held: true, fresh: true }
  const changed = { ...observed, current: { ...current, route: { ...route, account: 'B' } } }
  const sends = []
  let saved, report = observed, latest = changed, opens = 0
  const store = { transact(_, step) {
    const { result, save } = step(structuredClone(saved))
    if (save) saved = structuredClone(save)
    return result
  } }
  const { binding, provider } = fundedWorker(decision, () => latest, {
    async open() { opens++; return 'worker' },
    async find() { return 'worker' },
    async restrict(session, rules) {
      return { session, ...rules, role: 'writer', revision: 'main', model: route.model, effort: scope.effort, report }
    },
    async receipts() { return [] },
    async deliver() { assert.fail('no guide requested') },
    async turn(_, input) { sends.push(input.prompt); return { output: 'done' } },
  })
  const run = { binding: { ...binding, role: 'writer' }, step: 'build', revision: 'main',
    required: [], optional: [], maxGuideBytes: 0, hosted: false, progressIntervalMs: 0,
    tools: { required: [], permitted: [] }, limits: { turns: 2, callsPerTurn: 1, deadlineMs: 100, spendCap: '1' } }
  const start = () => openSession(run, provider, store, () => 0)
  assert.equal((await start()).kind, 'unsupported')
  assert.equal(opens, 0)
  latest = observed
  const handle = await start()
  assert.equal(handle.kind, 'ready')
  assert.equal((await handle.turn('accepted')).kind, 'done')
  report = changed
  assert.equal((await handle.turn('wrong account')).kind, 'stopped')
  assert.equal((await start()).kind, 'unsupported')
  assert.deepEqual(sends, ['accepted'])
  assert.equal(opens, 1)
})
