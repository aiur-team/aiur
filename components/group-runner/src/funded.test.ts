import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { fundedWorker, type FundedProvider } from './funded.ts'
import { openSession, type GuideReceipt, type Run, type Saved, type Store } from './public-session.ts'
import type { FundedChoice, RouteReport } from '../../group-providers/health.ts'

const route = {
  id: 'main', provider: 'vendor', account: 'A', host: 'desk', transport: 'cli',
  model: 'worker-2', family: 'worker', billing: 'subscription', billingRef: 'included',
} as const
const choice: FundedChoice = {
  attempt: 'run1', limitRef: 'reserved', operation: 'run', effort: 'high', windows: ['day'],
  preview: { route, login: 'work', generation: '1' },
}
const report: RouteReport = {
  attempt: 'run1', limitRef: 'reserved', effort: 'high', fresh: true, held: true, events: [],
  current: { ...choice.preview, granted: true, signedIn: true, operations: ['run'] },
}
const changed: RouteReport = { ...report, current: { ...report.current, route: { ...route, account: 'B' } } }
const guide = { body: 'Build instructions', digest: createHash('sha256').update('Build instructions').digest('hex') }

function machine() {
  const observed = {
    current: structuredClone(report) as RouteReport | undefined,
    reply: structuredClone(report) as RouteReport | undefined,
    afterCheck: () => {}, opens: 0, checks: 0, prompts: 0, delivered: [] as GuideReceipt[],
  }
  let saved: Saved | undefined
  const store: Store = {
    transact(_, decide) {
      const step = decide(structuredClone(saved))
      if (step.save) saved = structuredClone(step.save)
      return step.result
    },
  }
  const adapter: FundedProvider = {
    unsupported: [],
    async open() { observed.opens++; return 'worker' },
    async find() { return 'worker' },
    async restrict(session, rules) {
      observed.checks++
      observed.afterCheck()
      return { ...rules, session, role: 'author', model: 'worker-2', effort: 'high', revision: 'main',
        report: observed.reply }
    },
    async receipts() { return observed.delivered },
    async deliver(session, step, { digest }, scope) { observed.delivered.push({ session, step, digest, scope }) },
    async turn() { observed.prompts++; return { output: 'done' } },
  }
  function prepare(admission = choice) {
    const { binding, provider } = fundedWorker(admission, () => observed.current, adapter)
    const run: Run = {
      binding: { ...binding, role: 'author' }, step: 'build', revision: 'main', required: [guide],
      optional: [], maxGuideBytes: 128, tools: { required: [], permitted: [] }, hosted: false, progressIntervalMs: 0,
      limits: { turns: 3, callsPerTurn: 1, deadlineMs: 1000, spendCap: '1 unit' },
    }
    return { run, provider, start: () => openSession(run, provider, store, () => 0) }
  }
  return { observed, adapter, prepare, store, saved: () => saved }
}

test('a switched login cannot start, even before the first instruction', async () => {
  for (const detail of [changed, undefined, { ...report, held: false }, { ...report, fresh: false }, { ...report, attempt: 'late' },
    { ...report, effort: 'medium' }, { ...report, limitRef: 'different' }]) {
    const { observed, prepare } = machine()
    const worker = prepare()
    observed.current = detail
    assert.equal((await worker.start()).kind, 'unsupported')
    assert.equal(observed.opens, 0)
    assert.equal(observed.prompts, 0)
  }
})

test('independently verify the provider reply before sending a guide, even when preflight is still positive', async () => {
  for (const reply of [changed, undefined, { ...report, effort: undefined },
    { ...report, current: { ...report.current, route: { ...route, provider: 'other' } } }]) {
    const { observed, prepare } = machine()
    observed.reply = reply
    assert.equal((await prepare().start()).kind, 'unsupported')
    assert.equal(observed.opens, 1)
    assert.deepEqual(observed.delivered, [])
    assert.equal(observed.prompts, 0)
  }
})

test('one valid start. A switch before the next prompt or after a pause retires that handle', async () => {
  for (const transition of ['after restriction', 'in reply', 'on resume']) {
    const { observed, prepare, saved } = machine()
    const worker = prepare(), session = await worker.start()
    assert.equal(session.kind, 'ready')
    assert.equal((await session.turn('first')).kind, 'done')
    if (transition === 'on resume') {
      observed.reply = changed
      assert.equal((await worker.start()).kind, 'unsupported')
    } else if (transition === 'in reply') observed.reply = changed
    else observed.afterCheck = () => { observed.current = changed }
    assert.equal((await session.turn('later')).kind, 'stopped')
    assert.deepEqual([observed.opens, observed.delivered.length, observed.prompts, saved()?.turns], [1, 1, 1, 1])
  }
})

test('a resumed session cannot silently change its payer, login generation or allowance', async () => {
  const { observed, prepare, saved } = machine()
  const original = structuredClone(choice)
  const worker = prepare(original)
  original.preview.route.account = 'elsewhere'
  assert.equal((await worker.start()).kind, 'ready')
  assert.equal((await worker.start()).kind, 'ready')
  assert.equal(observed.opens, 1)
  for (const next of [
    { ...choice, limitRef: 'different' },
    { ...choice, preview: { ...choice.preview, generation: 'new' } },
    { ...choice, preview: { ...choice.preview, route: { ...route, billingRef: 'other' } } },
  ]) assert.equal((await prepare(next).start()).kind, 'conflict')
  assert.equal(observed.opens, 1)
  assert.equal(observed.delivered.length, 1)
  assert.doesNotMatch(JSON.stringify(saved()), /included|reserved/)
})

test('omitting either half of a funded binding cannot turn it into an ordinary worker', async () => {
  const { observed, prepare, store, adapter } = machine()
  const { run, provider } = prepare()
  const start = () => openSession(run, provider, store, () => 0)
  assert.equal((await openSession(run, adapter, store, () => 0)).kind, 'unsupported')
  run.binding.account = 'B'
  assert.equal((await start()).kind, 'unsupported')
  run.binding.account = 'A'
  delete run.binding.funding
  assert.equal((await start()).kind, 'unsupported')
  assert.equal(observed.opens, 0)
})

test('a funded route keeps the declared limits of its worker adapter', async () => {
  const { adapter, observed, prepare, saved } = machine()
  Object.assign(adapter, { unsupported: ['guides'] })
  assert.deepEqual(await prepare().start(), { kind: 'unsupported', unmet: ['receiver guides'] })
  assert.deepEqual([observed.opens, observed.checks, saved()], [0, 0, undefined])

  // The wrapper reads the current declaration. A false claim leaves the route and receipt checks in place.
  const worker = prepare()
  Object.assign(adapter, { unsupported: [] })
  observed.current = changed
  assert.deepEqual(await worker.start(), { kind: 'unsupported', unmet: ['permissions'] })
  assert.equal(observed.opens, 0)
  observed.current = structuredClone(report)
  adapter.deliver = async () => {}
  assert.equal((await worker.start()).kind, 'pending')
  assert.equal(observed.prompts, 0)
  Object.assign(adapter, { unsupported: ['funding'] })
  assert.deepEqual(await worker.start(), { kind: 'unsupported', unmet: ['receiver funding'] })
})

test('a funded adapter that declares nothing never opens a new session for a guide', async () => {
  const { adapter, observed, prepare, saved, store } = machine()
  Object.assign(adapter, { unsupported: undefined })
  assert.deepEqual(await prepare().start(), { kind: 'unsupported', unmet: ['receiver unknown'] })
  assert.deepEqual([observed.opens, observed.checks, observed.delivered, saved()], [0, 0, [], undefined])

  // Another wrapper that forgets the field cannot turn silence into support.
  Object.assign(adapter, { unsupported: [] })
  const { run, provider } = prepare()
  const { unsupported: _, ...forgetful } = provider
  assert.deepEqual(await openSession(run, forgetful, store, () => 0), { kind: 'unsupported', unmet: ['receiver unknown'] })
  assert.deepEqual([observed.opens, observed.prompts, saved()], [0, 0, undefined])

  // The refusal leaves the attempt free. A declared start can resume later, with every receipt checked again.
  Object.assign(adapter, { unsupported: [] })
  assert.equal((await prepare().start()).kind, 'ready')
  Object.assign(adapter, { unsupported: undefined })
  observed.delivered = []
  adapter.deliver = async () => {}
  assert.equal((await prepare().start()).kind, 'pending')
  assert.deepEqual([observed.opens, observed.prompts], [1, 0])
})

test('an unknown funded open is looked up, never opened again, even when the adapter now declares nothing', async () => {
  const { adapter, observed, prepare, saved } = machine()
  const { find } = adapter
  let lookups = 0
  adapter.open = async () => { observed.opens++; throw Error('Open reply lost') }
  adapter.find = async attempt => { lookups++; return find(attempt) }
  assert.equal((await prepare().start()).kind, 'uncertain')
  assert.equal(saved()?.session, undefined)
  Object.assign(adapter, { unsupported: undefined })
  const worker = await prepare().start()
  assert.ok(worker.kind === 'ready')
  assert.deepEqual([worker.session, lookups, observed.opens, observed.delivered.length], ['worker', 1, 1, 1])
})

test('a direct funded job without guides needs no declaration, hosted or local', async () => {
  for (const hosted of [false, true]) {
    const { adapter, observed, prepare, store } = machine(), { restrict } = adapter
    Object.assign(adapter, { unsupported: undefined })
    adapter.restrict = async (...input) => ({ ...await restrict(...input), uploadApproved: true })
    const { run, provider } = prepare()
    const worker = await openSession({ ...run, required: [], hosted }, provider, store, () => 0)
    assert.ok(worker.kind === 'ready')
    assert.equal((await worker.turn('Direct job')).kind, 'done')
    assert.deepEqual([observed.opens, observed.prompts], [1, 1])
  }
})
