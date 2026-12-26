import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { openSession, type Effective, type Guide, type Provider, type Run, type Saved, type Store, type TurnInput } from './session.ts'

const guide = (body: string): Guide => ({ body, digest: createHash('sha256').update(body).digest('hex') })
const H1 = guide('Role: read and report'), H2 = guide('Brief: Ann owns the parser. Start with the failing test.'), H3 = guide('Optional layout advice')
const binding = { attempt: 'a1', route: 'local', account: 'team', model: 'm1', role: 'reviewer' }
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
    receipts: [] as { session: string, step: string, digest: string }[], silent: [] as string[],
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
    async deliver(session, step, { digest, body }) {
      f.log.push('deliver ' + body)
      if (f.expireOnGuide) f.now = run.limits.deadlineMs
      if (!f.silent.includes(digest)) f.receipts.push({ session, step, digest })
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
  return f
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

test('a missing tool starts no turn, and the exact required guides unlock one', async () => {
  const f = fixture()
  f.inherited = ['search']
  assert.deepEqual(await f.open(), { kind: 'unsupported', unmet: ['missing tool read'] })
  assert.equal(disclosed(f), 0)
  f.inherited = ['read', 'search']
  // H1 is confirmed twice and an optional guide once. Three receipts do not stand in for H2.
  f.silent = [H2.digest]
  f.receipts = [H1, H1, H3].map(({ digest }) => ({ session: 's1', step: 'review', digest }))
  assert.deepEqual(await f.open(), { kind: 'pending', session: 's1', missing: [H2.digest] })
  assert.deepEqual([f.turns.length, f.saved().delivered], [0, []])
  f.silent = []
  const session = await ready(f)
  assert.deepEqual(f.saved().delivered, [H1.digest, H2.digest])
  assert.deepEqual(await session.turn('Review it'), { kind: 'done', output: 'ok' })
  assert.deepEqual(f.turns, [{ prompt: 'Review it', remainingMs: 10_000, spendCap: '5 USD', spent: 'unknown' }])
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
    assert.deepEqual(await f.open(more), { kind: 'unsupported', unmet: [unmet] })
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
    assert.deepEqual(await g.open(more), { kind: 'unsupported', unmet: [unmet] })
    assert.deepEqual(g.log, [])
  }
})

test('one shared guide is sent once, and another session needs its own receipt', async () => {
  const f = fixture()
  const shared = { required: [H1, H3, H3], optional: run.optional }
  const a = await ready(f, shared)
  assert.deepEqual([disclosed(f), a.optional], [2, []])
  const b = fixture()
  b.sessions = ['s2']
  b.receipts = [...f.receipts, { session: 's2', step: 'plan', digest: H1.digest }]
  b.silent = [H1.digest]
  assert.deepEqual(await b.open(shared), { kind: 'pending', session: 's2', missing: [H1.digest] })
  assert.equal(b.turns.length, 0)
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
  const active = stale.turn('one')
  f.inherited.push('remote-write')
  f.canRestrict = false
  assert.deepEqual(await f.open(), { kind: 'uncertain' })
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
