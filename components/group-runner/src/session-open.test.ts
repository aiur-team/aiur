import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { reserveAttempt } from './attempt.ts'
import { openSession, type Provider, type Run, type Saved, type Store } from './session.ts'
import { recoverAttempt } from './recovery.ts'

const binding = { attempt: 'a1', route: 'local', account: 'team', model: 'm1', role: 'reviewer' }
const run: Run = {
  binding, step: 'review', revision: 'R', required: [], optional: [], maxGuideBytes: 0, hosted: false, progressIntervalMs: 0,
  tools: { required: ['read'], permitted: ['read'] }, limits: { turns: 2, callsPerTurn: 2, deadlineMs: 10_000, spendCap: '5 USD' },
}

// Simulated provider and store. The store runs each decision alone and keeps only serialized rows.
function fixture() {
  let row: string | undefined
  const store: Store = { transact(_, decide) {
    const { result, save } = decide(row && JSON.parse(row))
    if (save) row = JSON.stringify(save)
    return result
  } }
  const f = { now: 0, turns: [] as string[], log: [] as string[], store, saved: () => JSON.parse(row!) as Saved,
    open: (more: Partial<Run> = {}) => openSession({ ...run, ...more }, f.provider, store, () => f.now),
    provider: {
      async open() { f.log.push('open'); return 's1' },
      async find() { f.log.push('find'); return null },
      async restrict(session, rules) { f.log.push('restrict'); return { session, role: 'reviewer', model: 'm1', revision: 'R', ...rules } },
      async receipts() { return [] }, async deliver() {},
      async turn(session, { prompt }) { f.turns.push(session + ' ' + prompt); return { output: 'ok' } },
    } as Provider }
  return f
}

// Hold the reply to the first open. Count and reject another one at once, so that it cannot wait for the held reply.
function holdOpen(f: ReturnType<typeof fixture>) {
  const reply = Promise.withResolvers<void>(), { open } = f.provider
  let opens = 0
  f.provider.open = async b => {
    const first = ++opens === 1, id = await open(b)
    if (!first) throw Error('Opened again')
    await reply.promise
    return id
  }
  return () => {
    assert.equal(opens, 1, 'the attempt opens once')
    reply.resolve()
  }
}

// A second caller refreshes while the first open is accepted but unanswered.
async function lateOpen(f: ReturnType<typeof fixture>, during: () => unknown, more: Partial<Run> = {}) {
  const release = holdOpen(f), first = f.open(more)
  await during()
  const before = f.saved()
  release()
  return { first: await first, before }
}

test('an opener that lost its handle can only name its session, and the next refresh sends the one turn', async () => {
  const f = fixture()
  const { first, before } = await lateOpen(f, async () => assert.deepEqual(await f.open(), { kind: 'uncertain' }))
  assert.deepEqual(first, { kind: 'uncertain' })
  assert.deepEqual(f.saved(), { ...before, session: 's1' })
  assert.deepEqual(f.log, ['open', 'find'], 'the late opener makes no further provider call')
  const resumed = await f.open()
  assert.ok(resumed.kind === 'ready')
  assert.equal((await resumed.turn('edit')).kind, 'done')
  assert.deepEqual([f.log.filter(call => call === 'open').length, f.turns], [1, ['s1 edit']])
})

test('a late session never replaces another, whichever answer is saved first', async () => {
  const found = fixture()
  found.provider.find = async () => 'other'
  const { first, before } = await lateOpen(found, () => found.open())
  assert.deepEqual(first, { kind: 'uncertain' })
  assert.equal(before.session, 'other')
  assert.deepEqual(found.saved(), before)

  const f = fixture(), looked = Promise.withResolvers<string>()
  f.provider.find = () => looked.promise
  let refresh: ReturnType<typeof f.open>
  await lateOpen(f, () => { refresh = f.open() })
  const saved = f.saved()
  assert.equal(saved.session, 's1')
  looked.resolve('other')
  assert.deepEqual(await refresh!, { kind: 'uncertain' })
  assert.deepEqual(f.saved(), saved)
  assert.equal(f.log.includes('restrict'), false)
})

test('a late session revives no retired, expired or replaced attempt, and a late lookup records nothing', async () => {
  const retired = fixture()
  const stopped = await lateOpen(retired, () => retired.open({ maxGuideBytes: NaN }))
  assert.deepEqual(retired.saved(), { ...stopped.before, session: 's1', retired: true })
  retired.now = run.limits.deadlineMs
  assert.deepEqual(await retired.open({ limits: { ...run.limits, deadlineMs: 90_000 } }), { kind: 'unsupported', unmet: ['deadline'] })
  assert.deepEqual([retired.saved().deadlineMs, retired.log], [run.limits.deadlineMs, ['open']])

  for (const change of [{ account: 'other' }, { model: 'm2' }]) {
    const f = fixture()
    const { before } = await lateOpen(f, async () => {
      await f.open()
      f.store.transact('a1', saved => ({ result: undefined, save: { ...saved!, binding: { ...binding, ...change } } }))
    })
    assert.deepEqual(f.saved(), before)
  }

  const f = fixture(), looked = Promise.withResolvers<string>()
  const open = f.provider.open
  f.provider.open = async b => { await open(b); throw Error('reply lost') }
  await f.open()
  f.provider.find = () => looked.promise
  const slow = f.open()
  f.provider.find = async () => null
  await f.open()
  const before = f.saved()
  looked.resolve('s1')
  assert.deepEqual(await slow, { kind: 'uncertain' })
  assert.deepEqual(f.saved(), before)
})

test('a late session is recorded after access, funding or time is lost, and permits nothing', async () => {
  for (const [loss, unmet] of [['access', 'permissions'], ['funding', 'permissions'], ['deadline', 'deadline']]) {
    const f = fixture()
    let live = true
    const canUse = () => loss !== 'access' || live
    f.provider.funding = () => loss !== 'funding' || live
    const open = () => openSession(run, f.provider, f.store, () => f.now, canUse)
    const release = holdOpen(f), first = open()
    assert.deepEqual(await open(), { kind: 'uncertain' })
    live = false
    if (loss === 'deadline') f.now = run.limits.deadlineMs
    const before = f.saved()
    release()
    assert.deepEqual(await first, { kind: 'uncertain' }, loss)
    assert.deepEqual(f.saved(), { ...before, session: 's1' }, loss)
    assert.deepEqual(await open(), { kind: 'unsupported', unmet: [unmet] }, loss)
    assert.deepEqual([f.saved().session, f.saved().retired, f.turns], ['s1', true, []], loss)
    assert.deepEqual(f.log, ['open', 'find'], loss + ' allows no further provider call')
  }
})

test('a late saved session makes a claim that the worker never started uncertain', async t => {
  const reservations = new DatabaseSync(':memory:'), key = 'job', payload = { inputHash: 'i', revision: 'R', deadlineMs: 10_000, limitRef: 'l' }
  t.after(() => reservations.close())
  const intent = { key, intentDigest: 'd' }, reserved = reserveAttempt(intent, reservations)
  assert.ok(typeof reserved === 'object')
  const { attempt } = reserved, own = { ...binding, attempt }
  reserveAttempt(intent, reservations, { attempt, payload })
  const f = fixture(), recover = () => recoverAttempt(key, 0, {
    reservations, sessions: f.store, access: () => 'result', async cancel() {},
    refusal: () => assert.fail('a recorded attempt never consults the fenced refusal'),
    async lookup() { return { binding: own, turn: 0, ...payload, disposition: 'ProvenNonStart', nonStart: 'denied', events: [] } },
  })
  const { first } = await lateOpen(f, async () => {
    await f.open({ binding: own })
    assert.partialDeepStrictEqual(await recover(), { attempt, disposition: 'ProvenNonStart' })
  }, { binding: own })
  assert.deepEqual(first, { kind: 'uncertain' })
  assert.equal(f.saved().session, 's1')
  assert.equal(await recover(), 'uncertain')
})

test('a late saved session never reads as a turn, and the one permitted turn remains', async t => {
  const reservations = new DatabaseSync(':memory:'), key = 'job', payload = { inputHash: 'i', revision: 'R', deadlineMs: 10_000, limitRef: 'l' }
  t.after(() => reservations.close())
  const intent = { key, intentDigest: 'd' }, reserved = reserveAttempt(intent, reservations)
  assert.ok(typeof reserved === 'object')
  const { attempt } = reserved, own = { binding: { ...binding, attempt }, limits: { ...run.limits, turns: 1 } }
  reserveAttempt(intent, reservations, { attempt, payload })
  const f = fixture()
  await lateOpen(f, () => f.open(own), own)
  assert.partialDeepStrictEqual(f.saved(), { session: 's1', turns: 0, turnOpen: false, delivered: [] })
  assert.equal(f.saved().spent, undefined)
  const recover = (receipt?: { turn: number, disposition: 'Started' | 'Terminal', exit?: number }) => recoverAttempt(key, 0, {
    reservations, sessions: f.store, access: () => 'result', async cancel() {},
    async lookup() { return receipt && { ...payload, ...receipt, binding: own.binding, session: 's1', events: [] } },
  })
  assert.equal(await recover(), 'uncertain', 'an ID alone reports no outcome')
  assert.equal(await recover({ turn: 1, disposition: 'Started' }), 'uncertain', 'no turn was claimed')
  assert.equal(await recover({ turn: 1, disposition: 'Terminal', exit: 0 }), 'uncertain')
  assert.deepEqual(await recover({ turn: 0, disposition: 'Started' }), { attempt, disposition: 'Started', events: [] })
  const next = await f.open(own)
  assert.ok(next.kind === 'ready')
  assert.equal((await next.turn('edit')).kind, 'done')
  assert.deepEqual([f.turns, f.saved().turns], [['s1 edit'], 1])
})

test('retiring a handle leaves its attempt open, and only refused access or ended ownership cancels it', async () => {
  for (const reply of ['late', 'timely']) for (const end of ['none', 'access', 'ownership']) {
    const f = fixture(), name = reply + ' reply, ended: ' + end
    let live = true
    f.store.owns = () => end !== 'ownership' || live
    const own = { binding: { ...binding, generation: 'g1' } }
    const open = (more: Partial<Run> = {}) =>
      openSession({ ...run, ...own, ...more }, f.provider, f.store, () => f.now, () => end !== 'access' || live)
    const retire = async () => assert.equal((await open({ maxGuideBytes: NaN })).kind, 'unsupported')
    const gate = Promise.withResolvers<void>(), original = f.provider.open
    f.provider.open = async b => { const id = await original(b); if (reply === 'late') await gate.promise; return id }
    const first = open()
    if (reply === 'timely') await first
    await retire()
    gate.resolve()
    const handle = await first
    assert.equal(handle.kind, reply === 'late' ? 'uncertain' : 'ready', name)
    if (handle.kind === 'ready') assert.deepEqual(await handle.turn('old'), { kind: 'stopped', reason: 'stale' }, name)
    assert.deepEqual([f.saved().session, f.saved().retired], ['s1', true], name)
    live = false
    for (let i = 0; i < 2; i++) {
      const next = await open()
      if (end !== 'none') assert.deepEqual(next, { kind: 'unsupported', unmet: ['permissions'] }, name)
      else if (i === 0) {
        assert.ok(next.kind === 'ready', name)
        assert.equal((await next.turn('edit')).kind, 'done', name)
      }
    }
    assert.deepEqual([f.turns, f.log.filter(call => call === 'open').length], [end === 'none' ? ['s1 edit'] : [], 1], name)
  }
})

test('a late reply without a usable session changes nothing', async () => {
  for (const id of ['', ' ', 7, null]) {
    const f = fixture()
    f.provider.open = async () => id as string
    const { first, before } = await lateOpen(f, () => f.open())
    assert.deepEqual(first, { kind: 'uncertain' }, String(id))
    assert.deepEqual(f.saved(), before, String(id))
  }
})

test('a replacement refused by the receiver limits loses no late session, and a usable answer recovers it', async () => {
  for (const [limits, reason] of [[null, 'unknown'], [['generation'], 'generation']] as const) {
    const f = fixture(), own = { binding: { ...binding, generation: 'g1' } }
    f.store.owns = () => true
    const answer = (unsupported: unknown) => Object.assign(f.provider, { unsupported })
    answer([])
    const { first, before } = await lateOpen(f, async () => {
      answer(limits)
      assert.deepEqual(await f.open(own), { kind: 'unsupported', unmet: ['receiver ' + reason] })
    }, own)
    assert.deepEqual(first, { kind: 'uncertain' }, reason)
    assert.deepEqual(f.saved(), { ...before, session: 's1', retired: true }, reason)
    assert.equal((await f.open(own)).kind, 'unsupported', reason + ' still applies')
    assert.deepEqual([f.log, f.turns], [['open'], []], reason)
    answer([])
    const next = await f.open(own)
    assert.ok(next.kind === 'ready', reason)
    assert.equal((await next.turn('edit')).kind, 'done', reason)
    assert.deepEqual([f.log.filter(call => call === 'open').length, f.turns], [1, ['s1 edit']], reason)
  }
})

test('a caller with another identity, session, checkout or grant gets nothing from a late saved session', async () => {
  const own = { ...binding, effort: 'high', generation: 'g1', funding: 'hold' }
  const late = async () => {
    const f = fixture(), { restrict } = f.provider
    f.store.owns = () => true
    f.provider.funding = () => true
    f.provider.restrict = async (...input) => ({ ...await restrict(...input), effort: 'high' })
    await lateOpen(f, () => f.open({ binding: own }), { binding: own })
    assert.equal(f.saved().session, 's1')
    f.log.length = 0
    return f
  }
  for (const field of ['route', 'account', 'model', 'role', 'effort', 'generation', 'funding']) {
    const f = await late(), before = f.saved()
    assert.deepEqual(await f.open({ binding: { ...own, [field]: 'other' } }), { kind: 'conflict', original: own }, field)
    assert.deepEqual([f.saved(), f.log, f.turns], [before, [], []], field)
  }
  for (const [reply, reason] of [[{ session: 's2' }, 'permissions'], [{ revision: 'other' }, 'checkout']] as const) {
    const f = await late(), { restrict } = f.provider
    f.provider.restrict = async (...input) => ({ ...await restrict(...input), ...reply })
    assert.deepEqual(await f.open({ binding: own }), { kind: 'unsupported', unmet: [reason] })
    assert.deepEqual([f.saved().session, f.saved().retired, f.turns], ['s1', true, []], reason)
  }
  const f = await late()
  f.provider.funding = () => false
  assert.deepEqual(await f.open({ binding: own }), { kind: 'unsupported', unmet: ['permissions'] })
  assert.deepEqual([f.saved().session, f.log, f.turns], ['s1', [], []])
})
