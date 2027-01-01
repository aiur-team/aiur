import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fundedWorker, type FundedProvider } from './funded.ts'
import { openSession, type GuideReceipt, type Provider, type Run, type Saved, type Store } from './public-session.ts'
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

const unusable: [string, () => unknown][] = [
  ['unreadable', () => { throw Error('Private adapter state') }], ['null', () => null], ['a string', () => 'guides'],
  ['an unknown name', () => ['guide']], ['an inherited name', () => ['toString']],
]
for (const [label, get] of unusable) {
  test('limits that are ' + label + ' start nothing and keep existing work', async () => {
    const unknown = { kind: 'unsupported', unmet: ['receiver unknown'] }
    for (const required of [[guide], []]) {
      const { adapter, observed, prepare, saved, store } = machine()
      const { run, provider } = prepare()
      const { funding: _, ...local } = run.binding
      let grants = 0
      const counted = { ...adapter, funding: () => { grants++; return true } }
      for (const receiver of [adapter, counted]) Object.defineProperty(receiver, 'unsupported', { get })
      assert.deepEqual(await openSession({ ...run, required }, provider, store, () => 0), unknown)
      assert.deepEqual(await openSession({ ...run, required }, counted, store, () => 0), unknown)
      assert.deepEqual(await openSession({ ...run, required, binding: local }, adapter, store, () => 0), unknown)
      assert.deepEqual([grants, observed.opens, observed.prompts, saved()], [0, 0, 0, undefined])
    }

    // A saved attempt keeps its session and count. It gets no further turn, and an open turn stays for recovery.
    const { adapter, observed, prepare, saved } = machine()
    adapter.turn = async () => { observed.prompts++; throw Error('Reply lost') }
    const worker = await prepare().start(), checks = observed.checks
    assert.ok(worker.kind === 'ready')
    Object.defineProperty(adapter, 'unsupported', { get, configurable: true })
    assert.deepEqual(await prepare().start(), unknown)
    assert.partialDeepStrictEqual(saved(), { session: 'worker', turnOpen: false, turns: 0, retired: true })
    assert.equal(observed.checks, checks)
    Object.defineProperty(adapter, 'unsupported', { value: [], configurable: true })
    const again = await prepare().start()
    assert.ok(again.kind === 'ready')
    assert.equal((await again.turn('One')).kind, 'uncertain')
    Object.defineProperty(adapter, 'unsupported', { get })
    assert.deepEqual(await prepare().start(), { kind: 'uncertain' })
    assert.partialDeepStrictEqual(saved(), { session: 'worker', turnOpen: true, turns: 1 })
    assert.deepEqual([observed.opens, observed.prompts], [1, 1])
  })
}

test('limits that change during the grant check stop a new funded session', async () => {
  for (const [later, reason] of [[['guides'], 'guides'], [undefined, 'unknown'], [null, 'unknown']] as const) {
    const { adapter, observed, prepare, saved, store } = machine()
    const { run, provider } = prepare()
    const { funding } = provider
    const current = { ...provider, funding(binding: typeof run.binding) {
      Object.assign(adapter, { unsupported: later })
      return funding!(binding)
    } }
    Object.defineProperty(current, 'unsupported', { get: () => adapter.unsupported })
    assert.deepEqual(await openSession(run, current, store, () => 0), { kind: 'unsupported', unmet: ['receiver ' + reason] })
    assert.deepEqual([observed.opens, observed.prompts, saved()], [0, 0, undefined])
  }
})

test('the first limit check runs outside the store and leaves another worker alone', async () => {
  const { adapter, observed, prepare, saved, store } = machine()
  assert.equal((await prepare().start()).kind, 'ready')
  let busy = false
  const strict: Store = { transact(attempt, decide) {
    assert.ok(!busy, 'Nested transaction')
    busy = true
    try { return store.transact(attempt, decide) } finally { busy = false }
  } }
  // The adapter reads the same store. A resume must not do that inside its own transaction.
  Object.defineProperty(adapter, 'unsupported', { get: () => strict.transact('run1', () => ({ result: [] })), configurable: true })
  const { run, provider } = prepare()
  let inside = true
  Object.defineProperty(provider, 'unsupported', { get: () => { inside = busy; return adapter.unsupported } })
  assert.equal((await openSession(run, provider, strict, () => 0)).kind, 'ready')
  assert.equal(inside, false)

  Object.defineProperty(adapter, 'unsupported', { value: ['guides'] })
  const kept = saved()
  const other = { ...run, binding: { ...run.binding, role: 'reviewer' } }
  assert.deepEqual(await openSession(other, prepare().provider, store, () => 0), { kind: 'conflict', original: run.binding })
  assert.deepEqual(saved(), kept)
  assert.equal(observed.opens, 1)
})

test('unreadable limits on a saved attempt leave no live older handle and keep a conflict', async () => {
  const { adapter, observed, prepare, saved, store } = machine()
  const older = await prepare().start()
  assert.ok(older.kind === 'ready')
  Object.defineProperty(adapter, 'unsupported', { get: () => { throw Error('Private adapter state') } })
  const { run, provider, start } = prepare()
  const other = { ...run, binding: { ...run.binding, role: 'reviewer' } }
  assert.equal((await openSession(other, provider, store, () => 0)).kind, 'conflict')
  assert.deepEqual(await start(), { kind: 'unsupported', unmet: ['receiver unknown'] })
  assert.deepEqual(await older.turn('Late'), { kind: 'stopped', reason: 'stale' })
  assert.deepEqual([observed.opens, observed.prompts, saved()?.turns, saved()?.session], [1, 0, 0, 'worker'])
})

test('limits that start the same attempt while being read cannot open it twice', async () => {
  const { adapter, observed, prepare, saved } = machine()
  type Started = ReturnType<ReturnType<typeof prepare>['start']>
  let inner: Started | undefined, entered = false
  Object.defineProperty(adapter, 'unsupported', { get: () => {
    if (!entered) { entered = true; inner = prepare().start() }
    return []
  } })
  const outer = await prepare().start()
  assert.ok(outer.kind === 'ready')
  assert.equal((await inner)?.kind, 'uncertain')
  assert.equal((await outer.turn('One')).kind, 'done')
  assert.deepEqual([observed.opens, observed.prompts, saved()?.turns], [1, 1, 1])
})

test('limits that write or start again during any reading leave one session and no live older handle', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('CREATE TABLE sessions (attempt TEXT PRIMARY KEY, saved TEXT NOT NULL)')
  const load = (attempt: string) => {
    const row = db.prepare('SELECT saved FROM sessions WHERE attempt=?').get(attempt)
    return row && JSON.parse(String(row.saved)) as Saved
  }
  const sessions: Store = { transact(attempt, decide) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const { result, save } = decide(load(attempt))
      if (save) db.prepare('REPLACE INTO sessions VALUES (?, ?)').run(attempt, JSON.stringify(save))
      db.exec('COMMIT')
      return result
    } catch (error) { db.exec('ROLLBACK'); throw error }
  } }
  // Reading 1 comes before the store. A new attempt reads again inside its first save. Every start reads once more before it acts.
  const outcomes: Record<string, [outer: string, inner?: string]> = {
    'new 1 write': ['ready'], 'new 2 write': ['unsupported'], 'new 3 write': ['ready'], 'saved 1 write': ['ready'], 'saved 2 write': ['ready'],
    'new 1 start': ['ready', 'uncertain'], 'new 2 start': ['ready', 'failed'], 'new 3 start': ['uncertain', 'ready'],
    'saved 1 start': ['ready', 'uncertain'], 'saved 2 start': ['uncertain', 'ready'],
  }
  for (const [label, expected] of Object.entries(outcomes)) {
    const [state, reading, action] = label.split(' '), existing = state === 'saved'
    db.exec('DELETE FROM sessions')
    const { adapter, observed, prepare } = machine(), { run, provider } = prepare()
    const start = () => openSession(run, provider, sessions, () => 0)
    const older = existing ? await start() : undefined
    let reads = 0, opening = true, inner: Promise<string> | undefined
    Object.defineProperty(adapter, 'unsupported', { get: () => {
      if (opening && ++reads === Number(reading)) {
        if (action === 'start') inner = start().then(({ kind }) => kind, () => 'failed')
        else sessions.transact('other', () => ({ result: undefined, save: { binding: run.binding, delivered: [], turns: 0, turnOpen: false } }))
      }
      return []
    } })
    const outer = await start()
    opening = false
    assert.deepEqual([outer.kind, await inner], [expected[0], expected[1]], label)
    // SQLite rejects a nested transaction, so only the reading inside the save loses the other row.
    assert.equal(!!load('other'), action === 'write' && label !== 'new 2 write', label)
    if (outer.kind === 'ready') assert.equal((await outer.turn('One')).kind, 'done', label)
    if (existing) {
      assert.ok(older?.kind === 'ready', label)
      assert.deepEqual(await older.turn('Late'), { kind: 'stopped', reason: 'stale' }, label)
    }
    assert.ok(observed.opens <= 1 && observed.prompts === Number(outer.kind === 'ready'), label)
  }
})

test('an oversized guide asks for setup only at a receiver that could use it, and runs no host check otherwise', async () => {
  const cases: [unknown, boolean, boolean][] = [
    [['guides'], false, false], [null, false, false], [['guides', 'funding'], true, false], [undefined, true, false],
    [undefined, false, true], [[], false, true], [[], true, true],
  ]
  for (const [unsupported, paid, asks] of cases) {
    const { observed, prepare, saved, store } = machine(), { run, provider } = prepare(), calls: string[] = []
    const { funding: _, ...plain } = run.binding
    const result = await openSession({ ...run, maxGuideBytes: 1, binding: paid ? run.binding : plain },
      { ...provider, unsupported: unsupported as [], funding() { calls.push('funding'); return true } }, store, () => 0,
      () => { calls.push('access'); return true })
    assert.ok(result.kind === 'unsupported')
    // Count from here. An assertion inside a callback would be caught and read as a refusal.
    assert.deepEqual([result.unmet, !!result.setup, calls, observed.opens, saved()],
      [['guide size'], asks, asks ? ['access', 'funding'] : [], 0, undefined], JSON.stringify([unsupported, paid]))
  }
})

test('a refresh with unreadable or refusing limits retires the old handle, settles its turn and hides the reply', async () => {
  for (const get of [() => { throw Error('private') }, () => null, () => ['guides']]) {
    const { adapter, observed, prepare, saved, store } = machine(), { run, provider, start } = prepare(), name = String(get)
    const reply = Promise.withResolvers<{ output: string, spent: string }>()
    adapter.turn = () => { observed.prompts++; return reply.promise }
    const old = await start()
    assert.ok(old.kind === 'ready')
    const again = (more: Partial<Run> = {}) =>
      openSession({ ...run, ...more }, Object.defineProperty({ ...provider }, 'unsupported', { get }) as typeof provider, store, () => 0)
    const before = structuredClone(saved())
    assert.equal((await again({ binding: { ...run.binding, role: 'other' } })).kind, 'conflict', name)
    assert.deepEqual(saved(), before, name + ' leaves another binding alone')
    const turn = old.turn('first')
    await new Promise(setImmediate)
    assert.equal(saved()?.turnOpen, true)
    assert.deepEqual(await again(), { kind: 'uncertain' }, name)
    reply.resolve({ output: 'private', spent: '3' })
    assert.deepEqual(await turn, { kind: 'done', retired: true }, name)
    assert.deepEqual([saved()?.turnOpen, saved()?.spent, saved()?.turns], [false, '3', 1], name)
    assert.deepEqual(await old.turn('later'), { kind: 'stopped', reason: 'stale' }, name)
    assert.deepEqual([observed.opens, observed.prompts], [1, 1], name)
  }
})

test('an unknown entry never hides a known refusal, and neither reaches the lookup of a saved attempt', async () => {
  const both = { kind: 'unsupported', unmet: ['receiver guides', 'receiver unknown'] }
  for (const list of [['guides', 'new-name'], ['new-name', 'guides'], ['guides', null]]) for (const saves of [false, true]) {
    const { adapter, observed, prepare, saved } = machine()
    let lookups = 0
    adapter.find = async () => { lookups++; return 'worker' }
    if (saves) {
      adapter.open = async () => { observed.opens++; throw Error('Open reply lost') }
      assert.equal((await prepare().start()).kind, 'uncertain')
    }
    const opens = observed.opens
    Object.assign(adapter, { unsupported: list })
    assert.deepEqual(await prepare().start(), both)
    assert.deepEqual([lookups, observed.opens - opens, observed.checks, observed.prompts, saved()?.retired], [0, 0, 0, 0, saves || undefined])
  }
  const { run, provider } = machine().prepare(), { store } = machine()
  assert.deepEqual(await openSession({ ...run, required: [] }, { ...provider, unsupported: ['guides', 'new-name'] as never }, store, () => 0),
    { kind: 'unsupported', unmet: ['receiver unknown'] })
})

test('limits that change after opening stop the next turn before any provider call and keep the account', async () => {
  const cases: [() => unknown, string][] = [
    [() => { throw Error('private') }, 'receiver'], [() => null, 'receiver'], [() => ['guides'], 'receiver'], [() => ['guides', 'new-name'], 'receiver'],
    [() => undefined, 'receiver'], [() => ['generation'], 'done'], [() => [], 'done'],
  ]
  for (const [get, expected] of cases) for (const when of ['before the turn', 'during the last check']) {
    const { adapter, observed, prepare, saved, store } = machine(), { run, provider } = prepare(), calls: string[] = [], name = [get, when].join(' ')
    const { funding, receipts, restrict } = provider
    const watched = Object.defineProperty({ ...provider,
      funding: (binding: typeof run.binding) => { calls.push('funding'); return funding!(binding) },
      receipts: (...input: Parameters<typeof receipts>) => { calls.push('receipts'); return receipts(...input) },
      restrict: (...input: Parameters<typeof restrict>) => { calls.push('restrict'); return restrict(...input) },
    }, 'unsupported', { get: () => adapter.unsupported })
    adapter.turn = async () => { observed.prompts++; return { output: 'done', spent: '2' } }
    const worker = await openSession(run, watched, store, () => 0, () => { calls.push('access'); return true })
    assert.ok(worker.kind === 'ready')
    assert.equal((await worker.turn('One')).kind, 'done')
    const before = structuredClone(saved()), change = () => { Object.defineProperty(adapter, 'unsupported', { get, configurable: true }) }
    calls.length = 0
    if (when === 'before the turn') change()
    else observed.afterCheck = change
    const next = await worker.turn('Two')
    assert.equal(next.kind === 'stopped' ? next.reason : next.kind, expected, name)
    if (expected === 'done') { assert.equal(observed.prompts, 2, name); continue }
    assert.equal(observed.prompts, 1, name)
    assert.deepEqual(saved(), before, name + ' keeps the turns and the cost')
    if (when === 'before the turn') assert.deepEqual(calls, [], name)
    // The same handle works again once the receiver answers.
    observed.afterCheck = () => {}
    Object.defineProperty(adapter, 'unsupported', { value: [], configurable: true })
    assert.equal((await worker.turn('Three')).kind, 'done', name)
    assert.deepEqual([observed.prompts, saved()?.turns], [2, 2], name)
  }
})

// Every host check and provider effect in order. The answer can change inside any host check.
function switching({ guides = 2, optional = 1, paid = true } = {}) {
  const f = machine(), { run, provider } = f.prepare(), events: string[] = []
  const body = (text: string) => ({ body: text, digest: createHash('sha256').update(text).digest('hex') })
  const state = { answer: (): unknown => [], checks: 0, at: 0, to: (): unknown => ['guides'], find: null as string | null }
  const check = <T>(result: () => T) => { if (++state.checks === state.at) { state.answer = state.to; events.push('switch') } return result() }
  const { funding: _, ...plain } = run.binding, binding = paid ? run.binding : plain
  const input: Run = { ...run, binding, maxGuideBytes: 1000, required: Array.from({ length: guides }, (_, i) => body('required ' + i)),
    optional: Array.from({ length: optional }, (_, i) => ({ id: 'o' + i, digest: body('optional ' + i).digest, about: '',
      load: async () => { events.push('load'); return 'optional ' + i } })) }
  const watched: Provider = { ...provider, get unsupported() { return state.answer() as [] },
    funding: paid ? value => check(() => provider.funding!(value)) : undefined!,
    async open() { events.push('open'); return 'worker' }, async find() { events.push('find'); return state.find },
    restrict: async (...input) => ({ ...await f.adapter.restrict(...input) }),
    async deliver(...input) { events.push('deliver'); return f.adapter.deliver(...input) },
    async turn() { events.push('turn'); return { output: 'done', spent: String(events.filter(e => e === 'turn').length) } } }
  if (!paid) delete watched.funding
  const start = () => openSession(input, watched, f.store, () => check(() => 0), () => check(() => true))
  const life = async () => {
    const worker = await start()
    if (worker.kind !== 'ready') return worker
    await worker.loadOptional('o0')
    return worker.turn('go')
  }
  return { ...f, state, events, start, life, binding, after: () => events.slice(events.indexOf('switch') + 1) }
}
const denials: [string, () => unknown][] = [['guides', () => ['guides']], ['missing', () => undefined], ['unreadable', () => { throw Error('private') }]]

test('an answer that changes in any host check stops the next effect, before opening and through the turn', async () => {
  const plain = switching()
  assert.equal((await plain.life()).kind, 'done')
  assert.deepEqual(plain.events, ['open', 'deliver', 'deliver', 'load', 'deliver', 'turn'])
  let held = 0
  for (const [name, to] of denials) for (let at = 1; at <= plain.state.checks; at++) {
    const f = switching(), label = name + ' at check ' + at
    Object.assign(f.state, { at, to })
    const result = await f.life(), row = f.saved()
    assert.deepEqual(f.after(), [], label)
    // The checks after the turn only settle it.
    if (f.events.includes('turn')) { assert.deepEqual([result.kind, row?.turns, row?.spent], ['done', 1, '1'], label); continue }
    assert.notEqual(result.kind, 'done', label)
    if (row) assert.deepEqual([row.turns, row.turnOpen, row.spent, row.deadlineMs], [0, false, undefined, 1000], label)
    if (f.events.includes('open')) continue
    // Before the save nothing remains. After it the row is a safe hold: only a lookup may follow, never a second open.
    assert.equal(result.kind, row ? 'uncertain' : 'unsupported', label)
    if (!row) continue
    held++
    assert.deepEqual([row.binding, row.session], [f.binding, undefined], label)
    f.state.answer = () => []
    assert.deepEqual(await f.start(), { kind: 'uncertain' }, label)
    f.state.find = 'worker'
    assert.equal((await f.start()).kind, 'ready', label)
    assert.deepEqual(f.events.filter(event => event === 'open' || event === 'find'), ['find', 'find'], label)
  }
  assert.ok(held >= denials.length, 'the last clock before opening was covered')
})

test('an answer that changes in any host check of a resume stops the lookup and every later effect', async () => {
  const lost = async () => {
    const f = switching()
    assert.equal((await f.start()).kind, 'ready')
    f.store.transact('run1', saved => { const { session: _, ...row } = saved!; return { result: undefined, save: { ...row, spent: '7' } } })
    f.observed.delivered.length = f.events.length = f.state.checks = 0
    f.state.find = 'worker'
    return f
  }
  const plain = await lost()
  assert.equal((await plain.life()).kind, 'done')
  assert.deepEqual(plain.events, ['find', 'deliver', 'deliver', 'load', 'deliver', 'turn'])
  for (const [name, to] of denials) for (let at = 1; at <= plain.state.checks; at++) {
    // The first check comes before the first reading. A handle that never got an answer has no limit to keep.
    if (name === 'missing' && at === 1) continue
    const f = await lost(), label = name + ' at check ' + at
    Object.assign(f.state, { at, to })
    await f.life()
    assert.deepEqual(f.after(), [], label)
    const sent = f.events.includes('turn')
    assert.deepEqual([f.saved()?.turns, f.saved()?.turnOpen, f.saved()?.spent], sent ? [1, false, '1'] : [0, false, '7'], label)
    if (!f.events.includes('find')) assert.equal(f.saved()?.retired, true, label)
  }
})

test('a denial between two guides stops the second, and one inside the optional read stops its delivery', async () => {
  const f = switching()
  const { deliver } = f.adapter
  f.adapter.deliver = async (...input) => { await deliver(...input); f.state.answer = () => ['guides'] }
  assert.deepEqual(await f.start(), { kind: 'unsupported', unmet: ['receiver guides'] })
  assert.deepEqual([f.events, f.saved()?.retired, f.saved()?.turns], [['open', 'deliver'], true, 0])

  // Without a required guide the optional one is the need.
  for (const paid of [true, false]) {
    const g = switching({ guides: 0, paid })
    g.state.answer = () => ['guides']
    const worker = await g.start()
    assert.ok(worker.kind === 'ready')
    assert.equal(await worker.loadOptional('o0'), false)
    assert.deepEqual(g.events, ['open'])
    assert.equal((await worker.turn('direct')).kind, 'done')
  }
})

test('only a later usable answer lifts a limit, for one handle, and a new handle asks again', async () => {
  const f = switching({ guides: 1, paid: false }), kinds: string[] = [], worker = await f.start()
  assert.ok(worker.kind === 'ready')
  for (const answer of [() => ['guides'], () => undefined, () => { throw Error('private') }, () => null, () => undefined, () => [], () => ['generation']]) {
    f.state.answer = answer
    const result = await worker.turn('go')
    kinds.push(result.kind === 'stopped' ? result.reason : result.kind)
  }
  assert.deepEqual(kinds, ['receiver', 'receiver', 'receiver', 'receiver', 'receiver', 'done', 'done'])
  assert.deepEqual([f.saved()?.turns, f.saved()?.spent, f.saved()?.retired], [2, '2', false])

  // The limit lives in the handle. After a restart silence is unknown again and only the older rules apply.
  f.state.answer = () => ['guides']
  assert.equal((await worker.turn('go')).kind, 'stopped')
  f.state.answer = () => undefined
  const next = await f.start()
  assert.ok(next.kind === 'ready')
  assert.equal((await next.turn('go')).kind, 'done')
})

test('a known denial makes no host check for new work and leaves an open turn or another binding as it was', async () => {
  const f = switching()
  f.state.answer = () => ['guides']
  assert.deepEqual(await f.start(), { kind: 'unsupported', unmet: ['receiver guides'] })
  // One clock reading belongs to the local check of the limits of this run.
  assert.deepEqual([f.state.checks, f.events, f.saved()], [1, [], undefined])
})

test('undoing an unsent turn keeps a retirement that arrived meanwhile, and never touches another count', async () => {
  for (const [change, expected] of [
    [{}, { kind: 'stopped', reason: 'receiver' }], [{ retired: true }, { kind: 'stopped', reason: 'receiver' }], [{ handle: 'other' }, { kind: 'uncertain' }], [{ turns: 5 }, { kind: 'uncertain' }],
  ] as const) {
    const f = switching({ optional: 0 }), worker = await f.start()
    assert.ok(worker.kind === 'ready')
    f.state.answer = () => {
      const row = f.saved()!
      if (!row.turnOpen) return []
      f.store.transact('run1', saved => ({ result: undefined, save: { ...saved!, ...change } }))
      return ['guides']
    }
    assert.deepEqual(await worker.turn('go'), expected)
    assert.equal(f.events.includes('turn'), false)
    const undone = expected.kind === 'stopped'
    assert.partialDeepStrictEqual(f.saved(), { retired: false, ...change, turnOpen: !undone, ...(undone && { turns: 0 }) })
  }
})

test('a denial learned while the limits are being read survives a missing outer answer', async () => {
  const f = switching({ guides: 1, optional: 0, paid: false })
  // Without an earlier answer only the inner reading knows of the denial.
  f.state.answer = () => undefined
  const worker = await f.start()
  assert.ok(worker.kind === 'ready')
  let inner: ReturnType<typeof worker.turn> | undefined
  f.state.answer = () => {
    f.state.answer = () => ['guides']
    inner = worker.turn('inner')
    f.state.answer = () => undefined
    return undefined
  }
  assert.deepEqual(await worker.turn('outer'), { kind: 'stopped', reason: 'receiver' })
  assert.deepEqual(await inner, { kind: 'stopped', reason: 'receiver' })
  assert.deepEqual([f.events.includes('turn'), f.saved()?.turns, f.saved()?.turnOpen], [false, 0, false])
})

test('an optional guide blocks turns from its last limit reading on, and every outcome frees the handle', async () => {
  const outcomes: [string, () => unknown, boolean][] = [['delivered', () => [], true], ['failed', () => [], false],
    ...denials.map(([name, to]): [string, () => unknown, boolean] => [name, to, false])]
  for (const [name, last, loaded] of outcomes) {
    const f = switching({ guides: 1 }), worker = await f.start(), { deliver } = f.adapter
    assert.ok(worker.kind === 'ready')
    if (name === 'failed') f.adapter.deliver = async () => { throw Error('private') }
    let inner: ReturnType<typeof worker.turn> | undefined
    f.state.answer = () => {
      if (!f.events.includes('load')) return []
      f.state.answer = () => []
      inner = worker.turn('inner')
      return last()
    }
    assert.equal(await worker.loadOptional('o0'), loaded, name)
    assert.deepEqual(await inner, { kind: 'stopped', reason: 'busy' }, name)
    assert.equal(f.events.includes('turn'), false, name)
    Object.assign(f.adapter, { deliver })
    f.state.answer = () => []
    assert.equal(await worker.loadOptional('o0'), true, name)
    assert.equal((await worker.turn('next')).kind, 'done', name)
  }
})

test('silence after an answer stops only a job that the limits could touch', async () => {
  const generation = { generation: '1' }
  for (const first of [[], ['guides']]) for (const [name, options, extra, expected] of [
    ['direct', { guides: 0, paid: false }, {}, 'done'], ['guides', { guides: 1, paid: false }, {}, 'stopped'],
    ['funding', { guides: 0 }, {}, 'stopped'], ['generation', { guides: 0, paid: false }, generation, 'stopped'],
  ] as const) {
    if (name === 'guides' && first.length) continue
    const f = switching(options), label = name + ' after ' + JSON.stringify(first)
    Object.assign(f.binding, extra)
    if (name === 'generation') f.store.owns = () => true
    f.state.answer = () => first
    const worker = await f.start()
    assert.ok(worker.kind === 'ready', label)
    f.state.answer = () => undefined
    assert.equal((await worker.turn('silent')).kind, expected, label)
    // An optional guide is a need, so silence stops it in every one of these jobs.
    f.events.length = 0
    assert.equal(await worker.loadOptional('o0'), false, label)
    assert.deepEqual(f.events, [], label)
    // Silence does not repair an unusable answer. A usable one does.
    for (const [answer, kind] of [[() => null, 'stopped'], [() => undefined, 'stopped'], [() => [], 'done']] as const) {
      f.state.answer = answer
      assert.equal((await worker.turn('later')).kind, kind, label)
    }
  }
})
