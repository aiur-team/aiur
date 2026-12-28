import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { openSession, type Effective, type Guide, type GuideReceipt, type Provider, type Run, type Saved, type Store, type TurnInput } from './session.ts'

const guide = (body: string): Guide => ({ body, digest: createHash('sha256').update(body).digest('hex') })
const H1 = guide('Role: read and report'), H2 = guide('Brief: Ann owns the parser. Start with the failing test.'), H3 = guide('Optional layout advice')
const binding = { attempt: 'a1', route: 'local', account: 'team', model: 'm1', role: 'reviewer' }
// Native receipt for ["a1","local","team","m1","reviewer","R"].
const scope = '481713008733043a7c02c4474b020526ce19a7bf5a4c323389176fc36296d406'
const run: Run = {
  binding, step: 'review', revision: 'R', required: [H1, H2], maxGuideBytes: 1000, hosted: false, progressIntervalMs: 0,
  optional: [{ id: 'layout', digest: H3.digest, about: 'Layout advice', load: async () => H3.body }],
  tools: { required: ['read'], permitted: ['read', 'search'] },
  limits: { turns: 2, callsPerTurn: 2, deadlineMs: 10_000, spendCap: '5 USD' },
}

// Simulated provider and store. No agent, model or tool runs.
function fixture() {
  const saved = new Map<string, string>()
  const f = {
    now: 0, expireOnGuide: false, opened: 0, inherited: ['read'] as string[], canRestrict: true, effective: {} as Partial<Effective>, sessions: ['s1', 's2'],
    receipts: [] as GuideReceipt[], silent: [] as string[],
    log: [] as string[], turns: [] as TurnInput[], lose: '' as '' | 'open' | 'turn', spent: undefined as string | undefined,
    saved: () => JSON.parse(saved.get('a1')!) as Saved,
    open: (more: Partial<Run> = {}) => openSession({ ...run, ...more }, provider, store, () => f.now),
  }
  const provider: Provider = {
    async open() { f.log.push('open'); f.opened++; if (f.lose === 'open') throw new Error('reply lost'); return f.sessions[0] },
    async find() { f.log.push('find'); return f.opened ? f.sessions[0] : null },
    async restrict(session, rules) {
      f.log.push('restrict')
      const tools = f.canRestrict ? f.inherited.filter(tool => rules.tools.includes(tool)) : f.inherited
      return { session, role: 'reviewer', model: 'm1', revision: 'R', tools, callsPerTurn: rules.callsPerTurn, ...f.effective }
    },
    async receipts() { return f.receipts },
    async deliver(session, step, { digest, body }, scope) {
      f.log.push('deliver ' + body)
      if (f.expireOnGuide) f.now = run.limits.deadlineMs
      if (!f.silent.includes(digest)) f.receipts.push({ session, step, digest, scope })
    },
    async turn(session, input) {
      assert.deepEqual([f.saved().session, f.saved().turnOpen], [session, true], 'saved before the turn')
      f.turns.push(input)
      if (f.lose === 'turn') throw new Error('reply lost')
      return { output: 'ok', spent: f.spent }
    },
  }
  const store: Store = { transact(attempt, decide) {
    const { result, save } = decide(saved.has(attempt) ? JSON.parse(saved.get(attempt)!) : undefined)
    if (save) saved.set(attempt, JSON.stringify(save))
    return result
  } }
  return Object.assign(f, { provider, store })
}
async function ready(f: ReturnType<typeof fixture>, more: Partial<Run> = {}) {
  const session = await f.open(more)
  assert.ok(session.kind === 'ready', JSON.stringify(session))
  return session
}
const disclosed = (f: ReturnType<typeof fixture>) => f.log.filter(line => line.startsWith('deliver')).length

test('invalid preload caps never open a session or disclose instructions', async () => {
  for (const maxGuideBytes of [NaN, Infinity, -Infinity, -1, 0.5, 500.5, Number.MAX_SAFE_INTEGER + 1, null, undefined, '512']) {
    const f = fixture()
    assert.deepEqual(await f.open({ maxGuideBytes: maxGuideBytes as number }),
      { kind: 'unsupported', unmet: ['guide size'] }, String(maxGuideBytes))
    assert.deepEqual(f.log, [])
    assert.equal(f.opened, 0)
  }
})

test('count the UTF-8 bytes of each required guide once, including the exact boundary', async () => {
  const one = guide('π'), two = guide('✔')
  for (const cap of [0, 1, 2, 3, 4, 5, 6]) {
    const f = fixture()
    const result = await f.open({ required: [one, two, one], maxGuideBytes: cap })
    assert.equal(result.kind, cap >= 5 ? 'ready' : 'unsupported')
    assert.equal(disclosed(f), cap >= 5 ? 2 : 0)
    assert.equal(f.opened, cap >= 5 ? 1 : 0)
  }
})

test('the worker gets exactly the guide bytes checked before provider startup', async () => {
  const f = fixture(), item = guide('é')
  const opening = f.open({ required: [item], maxGuideBytes: 2 })
  item.body = 'changed during startup'
  assert.equal((await opening).kind, 'ready')
  assert.deepEqual(f.log.filter(line => line.startsWith('deliver')), ['deliver é'])

  const empty = fixture()
  assert.equal((await empty.open({ required: [], maxGuideBytes: 0 })).kind, 'ready')
  assert.equal(disclosed(empty), 0)

  const mismatch = fixture(), copy = guide('é')
  assert.deepEqual(await mismatch.open({ required: [item, copy], maxGuideBytes: 2 }),
    { kind: 'unsupported', unmet: ['guide ' + item.digest] })
  assert.equal(mismatch.opened, 0)
})

test('editing the caller’s tool list during open cannot authorize an inherited writer', async () => {
  const f = fixture(), permitted = ['read']
  f.inherited.push('write')
  f.canRestrict = false
  const opening = f.open({ tools: { required: ['read'], permitted } })
  assert.deepEqual(f.log, ['open'])
  permitted.push('write')
  assert.deepEqual(await opening, { kind: 'unsupported', unmet: ['extra tool write'] })
  assert.deepEqual([disclosed(f), f.turns.length], [0, 0])
})

test('a hosted flag supplied by a getter still requires upload approval on open and resume', async () => {
  let reads = 0
  class Hosted {
    get hosted() { reads++; return true }
  }
  const { hosted, ...settings } = run
  const f = fixture(), input = Object.assign(new Hosted(), settings)
  const open = () => openSession(input, f.provider, f.store, () => f.now)
  f.effective.uploadApproved = false
  assert.deepEqual(await open(), { kind: 'unsupported', unmet: ['upload'] })
  assert.equal(disclosed(f), 0)
  f.effective.uploadApproved = true
  assert.equal((await open()).kind, 'ready')
  assert.equal(disclosed(f), 2)
  assert.equal(reads, 2)
})

test('getter-backed attempt and deadline are read once and retain their values', async () => {
  const reads = { attempt: 0, deadline: 0 }
  class Lease {
    get attempt() { reads.attempt++; return 'a1' }
  }
  class Budget {
    get deadlineMs() { reads.deadline++; return 500 }
  }
  const { attempt, ...identity } = binding
  const { deadlineMs, ...caps } = run.limits
  const f = fixture()
  const session = await ready(f, { binding: Object.assign(new Lease(), identity), limits: Object.assign(new Budget(), caps) })
  assert.deepEqual(f.saved().binding, binding)
  f.now = 500
  assert.deepEqual(await session.turn('late'), { kind: 'stopped', reason: 'deadline' })
  assert.deepEqual(reads, { attempt: 1, deadline: 1 })
})

test('open and resume compare the provider to the original role, checkout, upload and tool requirements', async () => {
  for (const resume of [false, true]) {
    const f = fixture()
    if (resume) await ready(f)
    f.log.length = 0
    f.effective = { role: 'writer', model: 'other', revision: 'S', tools: [], callsPerTurn: 3 }
    const input = {
      ...run, binding: { ...binding }, hosted: true, required: [guide('private')],
      tools: { required: ['read'], permitted: ['read'] }, limits: { ...run.limits },
    }
    const opening = openSession(input, f.provider, f.store, () => f.now)
    Object.assign(input.binding, { role: 'writer', model: 'other' })
    input.revision = 'S'
    input.hosted = false
    input.tools.required.pop()
    input.limits.callsPerTurn = 3
    const result = await opening
    assert.ok(result.kind === 'unsupported' && result.setup)
    assert.deepEqual(result.unmet, ['missing tool read', 'call limit', 'role', 'model', 'checkout', 'upload'])
    assert.deepEqual(result.setup.problem, { field: 'model', reason: 'changed', required: 'm1' })
    assert.deepEqual([disclosed(f), f.turns.length], [0, 0])
  }
})

test('a ready handle uses its original budget and progress interval with the current clock', async () => {
  const f = fixture(), input = { ...run, limits: { ...run.limits, turns: 1 }, progressIntervalMs: 100 }
  const opening = openSession(input, f.provider, f.store, () => f.now)
  Object.assign(input.limits, { deadlineMs: 20_000, spendCap: '20 USD', turns: 2 })
  input.progressIntervalMs = 0
  const session = await opening
  assert.equal(session.kind, 'ready')
  f.now = 100
  assert.equal((await session.turn('once')).kind, 'done')
  assert.deepEqual(f.turns, [{ prompt: 'once', deadlineMs: 10_000, remainingMs: 9900, spendCap: '5 USD', spent: 'unknown', progressRequest: 'a1/1' }])
  assert.deepEqual(await session.turn('extra'), { kind: 'stopped', reason: 'turns' })
  f.now = 10_000
  assert.equal(await session.loadOptional('layout'), false)
  assert.deepEqual(await session.turn('late'), { kind: 'stopped', reason: 'deadline' })
  assert.equal(f.turns.length, 1)
})

test('extending the caller’s deadline while the provider opens cannot release a guide', async () => {
  const f = fixture(), limits = { ...run.limits }
  const opening = f.open({ limits })
  f.now = limits.deadlineMs
  limits.deadlineMs++
  assert.deepEqual(await opening, { kind: 'unsupported', unmet: ['deadline'] })
  assert.equal(disclosed(f), 0)
})

test('optional guides keep the approved identities and loaders, including across a pending read', async () => {
  const f = fixture(), other = guide('unapproved')
  const approved = { ...run.optional[0] }
  const pending = { ...approved, id: 'pending', load: async () => other.body }
  const optional = [approved, pending]
  const opening = f.open({ optional })
  Object.assign(approved, { about: 'changed', digest: other.digest, load: async () => other.body })
  optional.push({ ...approved, id: 'added' })
  const session = await opening
  assert.equal(session.kind, 'ready')
  assert.deepEqual(session.optional, [{ id: 'layout', about: 'Layout advice' }, { id: 'pending', about: 'Layout advice' }])
  assert.equal(await session.loadOptional('added'), false)
  assert.equal(await session.loadOptional('layout'), true)
  const loading = session.loadOptional('pending')
  pending.digest = other.digest
  assert.equal(await loading, false)
  assert.equal(f.log.at(-1), 'deliver ' + H3.body)
})

test('a loader using this.id reads only the approved guide on each request', async () => {
  const f = fixture(), reads: string[] = []
  const advice = {
    id: 'approved', digest: guide('approved').digest, about: 'Advice',
    async load() {
      const id = this.id
      reads.push(id)
      this.id = 'changed by loader'
      return id
    },
  }
  const opening = f.open({ optional: [advice] })
  advice.id = 'changed by caller'
  const session = await opening
  assert.equal(session.kind, 'ready')
  const first = await session.loadOptional('approved')
  const second = await session.loadOptional('approved')
  assert.deepEqual(reads, ['approved', 'approved'])
  assert.deepEqual([first, second], [true, true])
  assert.equal(advice.id, 'changed by caller')
})

test('an adapter cannot approve its own extra tool by editing the restriction request', async () => {
  const f = fixture(), permitted = ['read']
  const restrict = f.provider.restrict
  f.provider.restrict = async (session, rules, pinned) => {
    const requested = rules.tools as string[]
    requested.push('write')
    return restrict(session, rules, pinned)
  }
  f.inherited.push('write')
  assert.deepEqual(await f.open({ tools: { required: ['read'], permitted } }),
    { kind: 'unsupported', unmet: ['extra tool write'] })
  assert.deepEqual(permitted, ['read'])
  assert.equal(disclosed(f), 0)
})

test('the worker cannot pass by reporting two different tool sets or call ceilings', async () => {
  const f = fixture()
  let tools = 0, calls = 0
  f.provider.restrict = async session => ({
    session, role: 'reviewer', model: 'm1', revision: 'R',
    get tools() { return ++tools === 1 ? ['read', 'write'] : ['read'] },
    get callsPerTurn() { return ++calls === 1 ? 5 : 1 },
  })
  assert.deepEqual(await f.open(), { kind: 'unsupported', unmet: ['extra tool write', 'call limit'] })
  assert.deepEqual([tools, calls, disclosed(f)], [1, 1, 0])
})

test('a missing tool starts no turn, and the exact required guides unlock one', async () => {
  const f = fixture()
  f.inherited = ['search']
  assert.deepEqual(await f.open(), { kind: 'unsupported', unmet: ['missing tool read'] })
  assert.equal(disclosed(f), 0)
  f.inherited = ['read', 'search']
  // H1 is confirmed twice and an optional guide once. Three receipts do not stand in for H2.
  f.silent = [H2.digest]
  f.receipts = [H1, H1, H3].map(({ digest }) => ({ session: 's1', step: 'review', digest, scope }))
  assert.deepEqual(await f.open(), { kind: 'pending', session: 's1', missing: [H2.digest] })
  assert.equal(disclosed(f), 1, 'reuse the native receipt for H1')
  assert.deepEqual([f.turns.length, f.saved().delivered], [0, []])
  f.silent = []
  const session = await ready(f)
  assert.deepEqual(f.saved().delivered, [H1.digest, H2.digest])
  assert.deepEqual(await session.turn('Review it'), { kind: 'done', output: 'ok' })
  assert.deepEqual(f.turns, [{ prompt: 'Review it', deadlineMs: 10_000, remainingMs: 10_000, spendCap: '5 USD', spent: 'unknown' }])
  assert.equal(f.opened, 1)
})

test('an inherited writer is removed before any content is shown, on open and on resume', async () => {
  const f = fixture()
  f.inherited = ['read', 'remote-write']
  await ready(f)
  assert.deepEqual(f.log, ['open', 'restrict', 'deliver ' + H1.body, 'deliver ' + H2.body])
  f.canRestrict = false
  f.log.length = 0
  const changed = { required: [H1, guide('New brief')] }
  assert.deepEqual(await f.open(changed), { kind: 'unsupported', unmet: ['extra tool remote-write'] })
  assert.deepEqual(f.log, ['restrict'])
  const fresh = fixture()
  Object.assign(fresh, { inherited: ['read', 'remote-write'], canRestrict: false })
  assert.equal((await fresh.open()).kind, 'unsupported')
  assert.deepEqual([disclosed(fresh), fresh.turns.length], [0, 0])
})

test('content is withheld without proof of role, model, checkout, upload and call limit', async () => {
  for (const [effective, unmet, more] of [
    [{ role: 'writer' }, 'role'], [{ model: 'm2' }, 'model'], [{ revision: 'old' }, 'checkout'], [{ session: 's9' }, 'permissions'],
    [{ callsPerTurn: undefined }, 'call limit'], [{ callsPerTurn: 3 }, 'call limit'], [{}, 'upload', { hosted: true }],
  ] as [Partial<Effective>, string, Partial<Run>?][]) {
    const f = fixture()
    f.effective = effective
    assert.partialDeepStrictEqual(await f.open(more), { kind: 'unsupported', unmet: [unmet] })
    assert.equal(disclosed(f), 0)
  }
  const f = fixture()
  f.effective = { uploadApproved: true }
  await ready(f, { hosted: true })
  for (const [more, unmet] of [
    [{ required: [{ ...H1, body: 'edited' }] }, 'guide ' + H1.digest], [{ maxGuideBytes: 10 }, 'guide size'], [{ limits: { ...run.limits, deadlineMs: 0 } }, 'deadline'],
    [{ limits: { ...run.limits, turns: -1 } }, 'limits'], [{ progressIntervalMs: 0.5 }, 'limits'], [{ tools: { required: ['write'], permitted: ['read'] } }, 'tool write'],
    [{ binding: { ...binding, role: ' ' } }, 'binding'],
  ] as [Partial<Run>, string][]) {
    const g = fixture()
    assert.partialDeepStrictEqual(await g.open(more), { kind: 'unsupported', unmet: [unmet] })
    assert.deepEqual(g.log, [])
  }
})

test('one shared guide is sent once, and another session needs its own receipt', async () => {
  const f = fixture()
  const shared = { required: [H1, H3, H3], optional: run.optional }
  const a = await ready(f, shared)
  assert.deepEqual([disclosed(f), a.optional], [2, []])
  assert.equal(await a.loadOptional('layout'), false)
  assert.equal(disclosed(f), 2)
  const b = fixture()
  b.sessions = ['s2']
  b.receipts = [...f.receipts, { session: 's2', step: 'plan', digest: H1.digest, scope }]
  b.silent = [H1.digest]
  assert.deepEqual(await b.open(shared), { kind: 'pending', session: 's2', missing: [H1.digest] })
  assert.equal(b.turns.length, 0)
})

test('the same session, step and digest under a different binding cannot unlock a turn', async () => {
  for (const change of [{ attempt: 'a0' }, { route: 'cloud' }, { account: 'other' }, { model: 'm2' }, { role: 'builder' }]) {
    const previous = fixture(), current = fixture()
    previous.effective = { model: change.model ?? binding.model, role: change.role ?? binding.role }
    await ready(previous, { binding: { ...binding, ...change } })
    current.receipts = previous.receipts.slice()
    current.silent = [H2.digest]
    assert.deepEqual(await current.open(), { kind: 'pending', session: 's1', missing: [H2.digest] }, JSON.stringify(change))
    assert.deepEqual([disclosed(current), current.turns.length], [2, 0])
    current.silent = []
    const resumed = await ready(current)
    assert.equal(disclosed(current), 3, 'only H2 still needs delivery')
    assert.equal((await resumed.turn('go')).kind, 'done')
  }
})

test('a new revision requires fresh receipts even for unchanged instructions', async () => {
  const f = fixture(), first = await ready(f)
  assert.equal(await first.loadOptional('layout'), true)
  const next = { revision: 'S', required: [H1, H3] }
  f.effective.revision = 'S'
  f.silent = [H1.digest, H3.digest]
  assert.deepEqual(await f.open(next), { kind: 'pending', session: 's1', missing: f.silent })
  assert.deepEqual(f.receipts.map(row => row.scope), [scope, scope, scope])
  assert.deepEqual(f.saved().delivered, [])
  assert.deepEqual(await first.turn('stale'), { kind: 'stopped', reason: 'stale' })
  assert.deepEqual([f.opened, disclosed(f), f.turns.length], [1, 5, 0])
  f.silent = []
  const latest = await ready(f, next)
  assert.equal((await latest.turn('go')).kind, 'done')
  assert.deepEqual([f.opened, disclosed(f), f.turns.length], [1, 7, 1])
})

test('exact current native receipts skip delivery, but a missing scope cannot be trusted', async () => {
  const f = fixture()
  f.receipts = [H1, H2].map(({ digest }) => ({ session: 's1', step: 'review', digest, scope }))
  const first = await ready(f)
  assert.equal(disclosed(f), 0)
  assert.equal((await first.turn('go')).kind, 'done')
  Reflect.deleteProperty(f.receipts[1], 'scope')
  f.silent = [H2.digest]
  assert.deepEqual(await f.open(), { kind: 'pending', session: 's1', missing: [H2.digest] })
  assert.deepEqual([disclosed(f), f.turns.length], [1, 1])
})

test('resume sends only what changed or was lost and keeps the turn count', async () => {
  const f = fixture()
  await (await ready(f)).turn('one')
  f.log.length = 0
  const brief = guide('Brief: Ann published head h2.')
  const again = await ready(f, { required: [H1, brief] })
  assert.deepEqual(f.log, ['restrict', 'deliver ' + brief.body])
  f.receipts = []
  f.log.length = 0
  const latest = await ready(f)
  assert.equal(disclosed(f), 2, 'compaction lost both')
  assert.deepEqual(await again.turn('old brief'), { kind: 'stopped', reason: 'stale' })
  f.now = 4000
  f.spent = '1 USD'
  assert.equal((await latest.turn('two')).kind, 'done')
  assert.equal(f.turns[1].remainingMs, 6000)
  assert.deepEqual(await (await ready(f)).turn('three'), { kind: 'stopped', reason: 'turns' })
  const more = await ready(f, { limits: { ...run.limits, turns: 5 } })
  await more.turn('three')
  assert.equal(f.turns[2].spent, '1 USD')
  f.now = 10_000
  assert.deepEqual(await more.turn('late'), { kind: 'stopped', reason: 'deadline' })
  assert.equal(f.turns.length, 3)
})

test('a lost reply keeps the original route and never repeats an open or a turn', async () => {
  const f = fixture()
  f.lose = 'open'
  assert.deepEqual(await f.open(), { kind: 'uncertain' })
  f.lose = ''
  for (const change of [{ model: 'm2' }, { role: 'builder' }, { route: 'cloud' }, { account: 'other' }])
    assert.deepEqual(await f.open({ binding: { ...binding, ...change } }), { kind: 'conflict', original: binding })
  const session = await ready(f)
  assert.deepEqual([f.opened, session.session], [1, 's1'])
  f.lose = 'turn'
  assert.deepEqual(await session.turn('edit'), { kind: 'uncertain' })
  f.lose = ''
  assert.deepEqual(await session.turn('edit'), { kind: 'stopped', reason: 'busy' })
  assert.deepEqual(await f.open(), { kind: 'uncertain' })
  assert.equal(f.turns.length, 1)
  const gone = fixture()
  gone.lose = 'open'
  await gone.open()
  gone.opened = 0
  assert.deepEqual(await gone.open(), { kind: 'uncertain' }, 'an unfound session is not created again')
  assert.equal(gone.log.filter(line => line === 'open').length, 1)
})

test('optional advice is loaded on request and its absence never stops work', async () => {
  const f = fixture()
  const session = await ready(f)
  assert.deepEqual(session.optional, [{ id: 'layout', about: 'Layout advice' }])
  assert.equal(disclosed(f), 2)
  assert.equal(await session.loadOptional('layout'), true)
  assert.equal(f.log.at(-1), 'deliver ' + H3.body)
  assert.equal(await session.loadOptional('unknown'), false)
  for (const load of [async () => 'changed text', async () => { throw new Error('offline') }]) {
    const other = await ready(fixture(), { optional: [{ ...run.optional[0], load }] })
    assert.equal(await other.loadOptional('layout'), false)
    assert.equal((await other.turn('go')).kind, 'done')
  }
})

test('missed progress intervals leave one request on the next ordinary turn', async () => {
  const f = fixture(), more = { progressIntervalMs: 100, limits: { ...run.limits, turns: 9 } }
  const session = await ready(f, more)
  await session.turn('one')
  assert.equal(f.turns[0].progressRequest, undefined)
  f.now = 250
  await session.turn('two')
  await session.turn('three')
  assert.deepEqual(f.turns.map(turn => turn.progressRequest), [undefined, 'a1/2', undefined])
  f.now = 350
  await session.turn('four')
  const reply = { attempt: 'a1', request: 'a1/4', percent: 40, step: 'tests' }
  for (const bad of [{ attempt: 'a2' }, { request: 'a1/2' }, { percent: 101 }, { percent: 1.5 }, { step: ' ' }]) assert.equal(session.report({ ...reply, ...bad }), false)
  assert.equal(session.progress(), undefined)
  assert.equal(session.report(reply), true)
  assert.deepEqual([session.report(reply), session.report({ ...reply, percent: 90 })], [true, false], 'a repeat must agree')
  assert.deepEqual(session.progress(), { ...reply, atMs: 350 })
  f.now = 450
  await session.turn('five')
  assert.equal(session.report({ ...reply, request: 'a1/5', percent: null }), true)
  f.now = 9000
  await session.turn('six')
  assert.equal(f.turns.at(-1)!.remainingMs, 1000, 'an estimate adds no time')
  const off = await ready(fixture())
  for (const request of ['a1/1', undefined as unknown as string]) assert.equal(off.report({ ...reply, request }), false, 'nothing was requested')
})

test('a failed permission check retires every earlier handle, including an optional load in flight', async () => {
  const f = fixture()
  const stale = await ready(f, { progressIntervalMs: 1 })
  f.now = 2
  await stale.turn('first')
  const loading = stale.loadOptional('layout')
  f.inherited.push('remote-write')
  f.canRestrict = false
  const resumed = await f.open()
  assert.equal(resumed.kind, 'unsupported')
  assert.deepEqual(await stale.turn('must stay private'), { kind: 'stopped', reason: 'stale' })
  assert.equal(await loading, false)
  assert.equal(await stale.loadOptional('layout'), false)
  assert.equal(stale.report({ attempt: 'a1', request: 'a1/1', percent: 80, step: 'late' }), false)
  assert.equal(f.turns.length, 1)
  assert.equal(disclosed(f), 2)
  f.canRestrict = true
  assert.equal((await (await ready(f)).turn('allowed')).kind, 'done')
  assert.equal(f.opened, 1)
})

test('a locally rejected refresh retires the matching handle before any provider call', async () => {
  const cases: [Partial<Run>, string][] = [
    [{ required: [{ ...H2, body: 'updated brief' }] }, 'guide ' + H2.digest],
    [{ maxGuideBytes: 1 }, 'guide size'],
    [{ limits: { ...run.limits, turns: -1 } }, 'limits'],
    [{ limits: { ...run.limits, deadlineMs: 1 } }, 'deadline'],
    [{ tools: { required: ['write'], permitted: ['read'] } }, 'tool write'],
  ]
  for (const [change, reason] of cases) {
    let loads = 0
    const advice = { ...run.optional[0], async load() { loads++; return H3.body } }
    const f = fixture(), stale = await ready(f, { progressIntervalMs: 1, optional: [advice] })
    f.now = 2
    await stale.turn('first')
    const before = f.saved(), loading = stale.loadOptional('layout')
    f.log.length = 0
    const noCalls = new Proxy(f.provider, { get() { assert.fail('invalid refresh contacted the provider') } })
    assert.partialDeepStrictEqual(await openSession({ ...run, ...change }, noCalls, f.store, () => f.now), { kind: 'unsupported', unmet: [reason] })
    assert.deepEqual(f.saved(), { ...before, retired: true }, reason)
    assert.equal(await loading, false)
    assert.equal(await stale.loadOptional('layout'), false)
    assert.equal(loads, 1, 'the retired handle cannot start another read')
    assert.equal(stale.report({ attempt: 'a1', request: 'a1/1', percent: 80, step: 'late' }), false)
    assert.deepEqual(await stale.turn('private'), { kind: 'stopped', reason: 'stale' })
    assert.deepEqual(f.log, [])
    const updated = guide('updated brief')
    const resumed = await ready(f, { required: [H1, updated] })
    assert.deepEqual(f.log, ['restrict', 'deliver ' + updated.body])
    assert.equal((await resumed.turn('second')).kind, 'done')
    assert.deepEqual(f.turns.map(t => t.prompt), ['first', 'second'])
  }
})

test('an invalid request neither creates an attempt nor retires another binding', async () => {
  const f = fixture(), current = await ready(f), before = f.saved()
  for (const change of [{ attempt: 'a2' }, { route: 'cloud' }, { account: 'other' }, { model: 'm2' }, { role: 'builder' }]) {
    assert.deepEqual(await f.open({ binding: { ...binding, ...change }, maxGuideBytes: NaN }),
      { kind: 'unsupported', unmet: ['guide size'] })
  }
  assert.equal(f.store.transact('a2', saved => ({ result: saved })), undefined)
  assert.deepEqual(f.saved(), before)
  assert.equal((await current.turn('still current')).kind, 'done')
})

function pauseTurn(f: ReturnType<typeof fixture>) {
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const send = f.provider.turn
  f.provider.turn = async (...args) => {
    const result = await send(...args)
    started.resolve()
    await release.promise
    return result
  }
  return { started: started.promise, finish: release.resolve }
}

test('an invalid refresh with a turn in flight withholds the reply and keeps its cost', async () => {
  const f = fixture(), stale = await ready(f)
  f.spent = '2 USD'
  const pause = pauseTurn(f), active = stale.turn('one')
  await pause.started
  assert.deepEqual(await f.open({ maxGuideBytes: NaN }), { kind: 'unsupported', unmet: ['guide size'] })
  pause.finish()
  assert.deepEqual(await active, { kind: 'done', retired: true })
  assert.deepEqual([f.saved().turns, f.saved().turnOpen, f.saved().spent], [1, false, '2 USD'])
  assert.deepEqual(await stale.turn('private'), { kind: 'stopped', reason: 'stale' })
  assert.equal((await (await ready(f)).turn('two')).kind, 'done')
  assert.equal(f.turns[1].spent, '2 USD')
  assert.deepEqual(f.turns.map(t => t.prompt), ['one', 'two'])
})

test('a different account cannot evict a valid session and a late optional load discloses nothing', async () => {
  const f = fixture()
  const handle = await ready(f, { optional: [{ ...run.optional[0], load: async () => {
    f.now = run.limits.deadlineMs
    return H3.body
  } }] })
  assert.equal((await f.open({ binding: { ...binding, account: 'other' } })).kind, 'conflict')
  assert.equal((await handle.turn('still current')).kind, 'done')
  assert.equal(await handle.loadOptional('layout'), false)
  assert.equal(disclosed(f), 2)
})

test('a resume during a live turn retires the sender without losing accounting for that turn', async () => {
  const f = fixture()
  const stale = await ready(f)
  f.spent = '2 USD'
  const pause = pauseTurn(f), active = stale.turn('one')
  await pause.started
  f.inherited.push('remote-write')
  f.canRestrict = false
  assert.deepEqual(await f.open(), { kind: 'uncertain' })
  pause.finish()
  assert.deepEqual(await active, { kind: 'done', retired: true }, 'do not resend or expose the reply')
  assert.deepEqual([f.saved().turnOpen, f.saved().spent], [false, '2 USD'])
  assert.deepEqual(await stale.turn('two'), { kind: 'stopped', reason: 'stale' })
  assert.equal(await stale.loadOptional('layout'), false)
  assert.deepEqual(await f.open(), { kind: 'unsupported', unmet: ['extra tool remote-write'] })
  f.canRestrict = true
  const resumed = await ready(f)
  assert.equal((await resumed.turn('new check')).kind, 'done')
  assert.deepEqual(f.turns.map(t => t.prompt), ['one', 'new check'])
  assert.equal(f.turns[1].spent, '2 USD')
  assert.equal(f.opened, 1)
})

test('a lost turn reply prevents optional disclosure, including a load already in flight', async () => {
  const f = fixture()
  const session = await ready(f)
  const loading = session.loadOptional('layout')
  f.lose = 'turn'
  assert.deepEqual(await session.turn('one'), { kind: 'uncertain' })
  assert.equal(await loading, false)
  assert.equal(await session.loadOptional('layout'), false)
  assert.equal(disclosed(f), 2)
})

test('a deadline reached during required delivery blocks both the next guide and readiness', async () => {
  for (const required of [[H1], [H1, H2]]) {
    const f = fixture()
    f.expireOnGuide = true
    assert.deepEqual(await f.open({ required }), { kind: 'unsupported', unmet: ['deadline'] })
    assert.equal(disclosed(f), 1)
  }
})

test('loading optional advice cannot evict a required guide and still admit a turn', async () => {
  const f = fixture(), session = await ready(f)
  const send = f.provider.deliver, started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>()
  f.provider.deliver = async (...args) => {
    started.resolve()
    await finish.promise
    await send(...args)
    if (args[2].digest === H3.digest) f.receipts = f.receipts.filter(row => row.digest !== H2.digest)
  }
  const loading = session.loadOptional('layout')
  await started.promise
  assert.deepEqual(await session.turn('too early'), { kind: 'stopped', reason: 'busy' })
  finish.resolve()
  assert.equal(await loading, true)
  assert.deepEqual(await session.turn('hold this task'), { kind: 'stopped', reason: 'instructions' })
  assert.deepEqual([f.saved().turns, f.turns.length, f.saved().turnOpen], [0, 0, false])
  f.log = []
  const refreshed = await ready(f)
  assert.deepEqual(f.log, ['restrict', 'deliver ' + H2.body])
  assert.equal((await refreshed.turn('ok')).kind, 'done')
  assert.deepEqual(f.turns.map(t => t.prompt), ['ok'])
})

test('an unavailable receipt or a deadline during validation costs no turns', async () => {
  const f = fixture(), session = await ready(f)
  f.provider.receipts = async () => { throw new Error('offline') }
  assert.deepEqual(await session.turn('wait'), { kind: 'stopped', reason: 'instructions' })
  f.provider.receipts = async () => {
    f.now = run.limits.deadlineMs
    return f.receipts
  }
  assert.deepEqual(await session.turn('too late'), { kind: 'stopped', reason: 'deadline' })
  assert.deepEqual([f.saved().turns, f.turns.length], [0, 0])
})

test('a new handle supersedes an outstanding receipt check before a task is disclosed', async () => {
  const f = fixture(), session = await ready(f)
  const wait = Promise.withResolvers<readonly GuideReceipt[]>()
  const read = f.provider.receipts
  f.provider.receipts = () => wait.promise
  const pending = session.turn('withhold')
  assert.deepEqual(await session.turn('concurrent'), { kind: 'stopped', reason: 'busy' })
  assert.equal(await session.loadOptional('layout'), false)
  f.provider.receipts = read
  const next = await ready(f)
  wait.resolve(f.receipts)
  assert.deepEqual(await pending, { kind: 'stopped', reason: 'stale' })
  assert.equal((await next.turn('current')).kind, 'done')
  assert.deepEqual(f.turns.map(t => t.prompt), ['current'])
})

test('the native receipt lookup gets the current step and scope, never the missing content', async () => {
  const f = fixture(), seen: unknown[] = []
  f.provider.receipts = async (session, query) => {
    seen.push({ session, ...query })
    return [H1, H2].map(({ digest }) => ({ session, scope, step: 'review', digest }))
  }
  const worker = await ready(f)
  assert.equal((await worker.turn('ok')).kind, 'done')
  assert.ok(seen.length >= 2)
  for (const row of seen) assert.deepEqual(row, { session: 's1', step: 'review', scope })
  assert.equal(disclosed(f), 0)
})

test('an incomplete identity cannot retire a matching account or disclose content', async () => {
  const f = fixture(), current = await ready(f), before = f.saved()
  for (const bad of [null, undefined, 0, '  ']) {
    assert.deepEqual(await f.open({ binding: { ...binding, role: bad as string } }),
      { kind: 'unsupported', unmet: ['binding'] })
  }
  assert.deepEqual(f.saved(), before)
  assert.equal((await current.turn('still current')).kind, 'done')
})

test('a failed guide read closes only the matching handle before disclosure', async () => {
  const unreadable = { digest: H2.digest, get body(): string { throw new Error('private path') } }
  for (const required of [[H1, unreadable], Array<Guide>(1), [{ digest: H2.digest, body: null as unknown as string }]]) {
    const f = fixture(), old = await ready(f)
    f.log = []
    const rejected = { kind: 'unsupported', unmet: ['instructions'] }
    assert.deepEqual(await f.open({ required, binding: { ...binding, account: 'unrelated' } }), rejected)
    assert.equal(f.saved().retired, false)
    assert.deepEqual(await f.open({ required }), rejected)
    assert.deepEqual(await old.turn('previous'), { kind: 'stopped', reason: 'stale' })
    assert.deepEqual([f.turns, f.log], [[], []])
    assert.equal((await (await ready(f)).turn('new')).kind, 'done')
  }
})

test('an unreadable identity grants no retirement and a valid identity is captured only once', async () => {
  const f = fixture(), old = await ready(f)
  const request = { ...run, get binding(): Run['binding'] { throw new Error('not available') } }
  assert.deepEqual(await openSession(request, f.provider, f.store, () => 0), { kind: 'unsupported', unmet: ['binding'] })
  assert.equal((await old.turn('current')).kind, 'done')
  let reads = 0
  const next = { ...run, get binding() { return reads++ ? { ...binding, account: 'other' } : binding } }
  assert.equal((await openSession(next, f.provider, f.store, () => 0)).kind, 'ready')
  assert.equal(reads, 1)
})

test('a broken brief during an active turn settles once and withholds the private reply', async () => {
  for (const field of ['tools', 'limits', 'required']) {
    const f = fixture(), old = await ready(f), pause = pauseTurn(f)
    f.spent = '1 USD'
    const active = old.turn('in progress')
    await pause.started
    assert.deepEqual(await f.open({ [field]: undefined }), { kind: 'unsupported', unmet: ['instructions'] })
    pause.finish()
    assert.deepEqual(await active, { kind: 'done', retired: true })
    assert.deepEqual([f.saved().turns, f.saved().turnOpen, f.saved().spent], [1, false, '1 USD'])
  }
})

test('the deadline can pass while waiting for the attempt store to admit a launch', async () => {
  const f = fixture(), original = f.store.transact
  f.store.transact = (id, decide) => {
    f.now = run.limits.deadlineMs
    return original(id, decide)
  }
  assert.deepEqual(await f.open(), { kind: 'unsupported', unmet: ['deadline'] })
  assert.deepEqual(f.log, [])
})

test('reserve the turn with the time observed inside the store, including expiry', async () => {
  for (const time of [run.limits.deadlineMs - 1, run.limits.deadlineMs, NaN]) {
    const f = fixture(), session = await ready(f, { required: [] })
    const original = f.store.transact
    f.store.transact = (id, decide) => {
      f.now = time
      return original(id, decide)
    }
    const result = await session.turn('work')
    if (time < run.limits.deadlineMs) {
      assert.equal(result.kind, 'done')
      assert.equal(f.turns[0].remainingMs, 1)
    } else {
      assert.deepEqual(result, { kind: 'stopped', reason: 'deadline' })
      assert.deepEqual([f.turns.length, f.saved().turns, f.saved().turnOpen], [0, 0, false])
    }
  }
})

test('an accepted model alone cannot cover lost effort on resume or on a later turn', async () => {
  const f = fixture()
  const binding = { ...run.binding, effort: 'high' }
  f.effective = { effort: 'high' }
  const first = await ready(f, { binding })
  assert.equal((await first.turn('first')).kind, 'done')
  f.effective.effort = 'low'
  assert.equal((await f.open({ binding })).kind, 'unsupported')
  assert.deepEqual(await first.turn('old'), { kind: 'stopped', reason: 'stale' })
  f.effective.effort = 'high'
  const next = await ready(f, { binding })
  f.effective.effort = 'low'
  assert.equal((await next.turn('wrong')).kind, 'stopped')
  assert.deepEqual([f.opened, f.saved().turns, f.turns.map(t => t.prompt)], [1, 1, ['first']])
})

test('a voluntary estimate needs no turn, survives refresh and preserves the original observation', async () => {
  const f = fixture(), first = await ready(f)
  const event = { attempt: binding.attempt, key: 'build', step: 'tests', percent: 100 }
  f.now = 30
  assert.equal(first.milestone(event), true)
  f.now = 60
  const next = await ready(f)
  assert.equal(next.milestone(event), true)
  assert.deepEqual(next.progress(), { ...event, atMs: 30 })
  assert.equal(first.milestone({ ...event, key: 'late' }), false)
  assert.equal(next.milestone({ ...event, percent: 40 }), false)
  assert.equal(next.milestone({ ...event, key: 'correction', percent: 40 }), true)
  assert.equal(next.milestone(event), true)
  assert.equal(next.progress()?.percent, 40)
  assert.deepEqual([f.turns, f.saved().turns], [[], 0])
})

test('required release and effort distinguish missing, unsupported and conflicting acknowledgements', async () => {
  const pinned = { ...binding, effort: 'high' }
  for (const field of ['model', 'effort'] as const) {
    for (const [value, reason] of [[undefined, 'unreported'], [null, 'unsupported'], ['other', 'changed']] as const) {
      const f = fixture()
      f.effective = { effort: 'high', [field]: value }
      const result = await f.open({ binding: pinned })
      assert.ok(result.kind === 'unsupported' && result.setup)
      assert.deepEqual(result.unmet, [field])
      assert.deepEqual(result.setup.problem, { field, reason, required: pinned[field] })
      assert.deepEqual(await f.open({ binding: pinned }), result)
      assert.deepEqual([f.opened, disclosed(f), f.turns.length], [1, 0, 0])
      f.effective = { effort: 'high' }
      const fixed = await ready(f, { binding: pinned })
      for (const change of [{ effort: undefined }, { effort: 'low' }, { route: 'paid' }, { account: 'other' }]) {
        assert.deepEqual(await f.open({ binding: { ...pinned, ...change } }), { kind: 'conflict', original: pinned })
      }
      assert.equal((await fixed.turn('retry')).kind, 'done')
      assert.equal(f.opened, 1)
    }
  }
})

test('the adapter receives a fresh copy of the chosen release and effort every turn', async () => {
  const f = fixture(), requested = { ...binding, effort: 'high' }
  const restrict = f.provider.restrict, turn = f.provider.turn
  f.effective = { effort: 'high' }
  f.provider.restrict = (session, rules, pin) => {
    assert.deepEqual(pin, { ...binding, effort: 'high' })
    pin.effort = 'low'
    return restrict(session, rules, pin)
  }
  f.provider.turn = (session, input, worker) => {
    assert.deepEqual(worker.binding, { ...binding, effort: 'high' })
    worker.binding.model = 'other'
    return turn(session, input, worker)
  }
  const first = await ready(f, { binding: requested, required: [] })
  requested.effort = 'low'
  assert.equal((await first.turn('1')).kind, 'done')
  f.effective.model = 'different'
  assert.partialDeepStrictEqual(await first.turn('2'), {
    kind: 'stopped', setup: { problem: { field: 'model', reason: 'changed', required: binding.model } },
  })
  assert.equal(f.turns.length, 1)
  assert.equal(f.saved().retired, true)
})

test('local progress requires the right handle, live grant, current generation and time at commit', async () => {
  const f = fixture(), pinned = { ...binding, generation: 'g1' }
  const event = { attempt: binding.attempt, key: 'done', step: 'tests', percent: null }
  assert.deepEqual(await f.open({ binding: pinned }), { kind: 'unsupported', unmet: ['permissions'] })
  let current = 'g1', granted = true
  f.store.owns = (attempt, generation) => attempt === binding.attempt && generation === current
  const handle = await openSession({ ...run, binding: pinned }, f.provider, f.store, () => f.now, () => granted)
  assert.ok(handle.kind === 'ready')
  assert.deepEqual(await f.open(), { kind: 'conflict', original: pinned })
  assert.equal(handle.milestone(event), true)
  assert.equal(handle.progress()?.percent, null)
  for (const bad of [{ key: '' }, { key: ' ' }, { attempt: 'a2' }, { key: 'extra', request: 'a1/1' },
    { percent: NaN }, { percent: -1 }, { percent: 101 }, { percent: 1.5 }, { step: ' ' }])
    assert.equal(handle.milestone({ ...event, key: 'x', ...bad }), false)
  const late = { ...event, key: 'late' }
  granted = false
  assert.equal(handle.milestone(late), false)
  assert.equal(handle.progress(), undefined)
  granted = true
  f.now = run.limits.deadlineMs
  assert.equal(handle.milestone(late), false)
  f.now = 10
  const transact = f.store.transact
  f.store.transact = (id, decide) => {
    current = 'g2'
    return transact(id, decide)
  }
  assert.equal(handle.milestone(late), false)
  assert.equal(handle.progress(), undefined)
  assert.equal(f.saved().progress?.length, 1)
  assert.equal((await handle.turn('no')).kind, 'stopped')
})

test('a voluntary estimate cannot satisfy or overwrite the pending request with the same key', async () => {
  const f = fixture(), handle = await ready(f, { progressIntervalMs: 1 })
  f.now = 2
  await handle.turn('go')
  const reply = { attempt: 'a1', step: 'tools', request: 'a1/1', percent: 80 }
  assert.equal(handle.milestone({ attempt: 'a1', step: 'tools', key: reply.request, percent: 10 }), true)
  assert.equal(handle.report(reply), true)
  assert.equal(handle.report({ ...reply, percent: 50 }), false)
  await handle.turn('again')
  assert.equal(handle.report(reply), false)
  assert.deepEqual(f.saved().progress?.map(e => e.percent), [10, 80])
})

test('losing authority during a turn settles it once without returning the answer', async () => {
  for (const source of ['claim', 'access', 'deadline']) {
    const f = fixture(), owned = { ...run, binding: { ...binding, generation: 'first' } }
    let allowed = true
    f.store.owns = () => allowed || source !== 'claim'
    const h = await openSession(owned, f.provider, f.store, () => f.now, () => allowed || source !== 'access')
    assert.ok(h.kind === 'ready')
    f.spent = '1 USD'
    const pause = pauseTurn(f), turn = h.turn('work')
    await pause.started
    allowed = false
    if (source === 'deadline') f.now = owned.limits.deadlineMs
    pause.finish()
    assert.deepEqual(await turn, { kind: 'done', retired: true })
    assert.deepEqual([f.saved().turns, f.saved().turnOpen, f.saved().spent], [1, false, '1 USD'])
    allowed = true
    assert.deepEqual(await h.turn('repeat'), { kind: 'stopped', reason: 'stale' })
    assert.equal(f.turns.length, 1)
  }
})

test('a worker callback belongs only to the turn that carried its request', async () => {
  for (const first of [0, 10]) {
    const f = fixture(), h = await ready(f, { progressIntervalMs: 10 })
    const send = f.provider.turn, workers: Parameters<Provider['turn']>[2][] = []
    f.provider.turn = async (session, input, worker) => {
      workers.push(worker)
      return send(session, input, worker)
    }
    f.now = first
    await h.turn('start')
    f.now += 10
    await h.turn('resume')
    const reply = { attempt: 'a1', request: f.turns[1].progressRequest!, step: 'test', percent: 45 }
    assert.equal(workers[0].report({ ...reply, percent: 100 }), false)
    assert.equal(workers[1].report(reply), true)
    assert.equal(h.progress()?.percent, 45)
  }
})

test('a revoked generation cannot ask for setup changes', async () => {
  const more = { binding: { ...binding, generation: 'g', effort: 'high' } }
  for (const at of ['preflight', 'open', 'turn']) {
    const f = fixture()
    let owns = at !== 'preflight'
    f.store.owns = () => owns
    f.effective.effort = 'high'
    const h = at === 'turn' ? await ready(f, more) : undefined
    const restrict = f.provider.restrict
    f.provider.restrict = async (...args) => {
      owns = false
      return { ...await restrict(...args), effort: 'low' }
    }
    const result = h ? await h.turn('stale') : await f.open({ ...more, maxGuideBytes: at === 'preflight' ? 1 : 1000 })
    assert.equal('setup' in result, false, at)
    assert.equal(f.turns.length, 0)
  }
})

test('one setup decision retains the other unmet requirements without launching work', async () => {
  const f = fixture(), more = { binding: { ...binding, effort: 'high' } }
  f.effective = { effort: 'medium', callsPerTurn: undefined }
  const reply = await f.open(more)
  assert.ok(reply.kind === 'unsupported' && reply.setup)
  assert.deepEqual(reply.unmet, ['call limit', 'effort'])
  assert.deepEqual(reply.setup.problem, { field: 'effort', reason: 'changed', required: 'high' })
  assert.deepEqual(await f.open(more), reply)
  assert.equal(disclosed(f), 0)
  assert.equal(f.turns.length, 0)
})

test('coordinated setup checks ownership inside the attempt transaction', async () => {
  for (const required of [[], [H1]]) {
    const f = fixture(), transact = f.store.transact
    let locked = false
    f.store.owns = () => locked
    f.store.transact = (id, decide) => {
      locked = true
      try { return transact(id, decide) } finally { locked = false }
    }
    const h = await ready(f, { binding: { ...binding, generation: 'g' }, required })
    assert.equal((await h.turn('go')).kind, 'done')
  }
})

test('losing a claim at any setup boundary prevents further provider calls and hides missing receipts', async () => {
  for (const phase of ['open', 'restrict', 'receipts', 'deliver', 'confirm']) {
    const f = fixture(), p = f.provider, calls: string[] = []
    let owns = true
    f.store.owns = () => owns
    const mark = (name: string) => { calls.push(name); if (phase === name) owns = false }
    const original = { ...p }
    p.open = async b => { mark('open'); return original.open(b) }
    p.restrict = async (...args) => { mark('restrict'); return original.restrict(...args) }
    p.receipts = async () => { mark(calls.includes('deliver') ? 'confirm' : 'receipts'); return [] }
    p.deliver = async () => { mark('deliver') }
    const result = await f.open({ binding: { ...binding, generation: 'g' }, required: [H1] })
    assert.deepEqual(result, { kind: 'unsupported', unmet: ['permissions'] })
    assert.equal(calls.at(-1), phase)
    assert.equal(f.saved().session, 's1')
    assert.ok(f.saved().retired)
  }
})
