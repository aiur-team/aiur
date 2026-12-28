import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { openSession, type GuideReceipt, type Provider, type Run, type Saved, type Store, type TurnInput } from './public-session.ts'

function fixture() {
  const rows = new Map<string, string>()
  const receipts: GuideReceipt[] = []
  const owner = {
    now: 0, loseOpen: false, calls: [] as string[], turns: [] as TurnInput[],
    afterSave(_row: Saved) {},
    afterRead() {},
    read(attempt = 'a'): Saved { return JSON.parse(rows.get(attempt)!) },
    resume(deadlineMs: number, attempt = 'a', change: Partial<Run> = {}) {
      const store: Store = {
        transact(key, decide) {
          const { result, save } = decide(rows.has(key) ? owner.read(key) : undefined)
          if (save) {
            rows.set(key, JSON.stringify(save))
            owner.afterSave(save)
          } else owner.afterRead()
          return result
        },
      }
      return openSession({
        binding: { attempt, route: 'local', role: 'reviewer', model: 'm', account: 'demo' },
        revision: 'R', step: 'review', tools: { required: [], permitted: [] },
        required: [], optional: [], maxGuideBytes: 200, progressIntervalMs: 0, hosted: false,
        limits: { deadlineMs, turns: 3, callsPerTurn: 1, spendCap: 'limit' }, ...change,
      }, provider, store, () => owner.now)
    },
  }
  const provider: Provider = {
    async open(binding) {
      owner.calls.push('open')
      if (owner.loseOpen) throw Error('lost reply')
      return binding.attempt
    },
    async find(attempt) { owner.calls.push('find'); return attempt },
    async restrict(session, rules, { model, role }) {
      owner.calls.push('restrict')
      return { session, ...rules, model, role, revision: 'R' }
    },
    async receipts() { return receipts },
    async deliver(session, step, { digest }, scope) {
      owner.calls.push('guide')
      receipts.push({ session, step, digest, scope })
    },
    async turn(_, input) {
      owner.calls.push('turn')
      owner.turns.push(input)
      return { output: 'ok' }
    },
  }
  return { owner, provider, rows }
}

test('reconnecting after eight seconds retains only two seconds on the original ten-second grant', async () => {
  const { owner } = fixture()
  assert.equal((await owner.resume(10_000)).kind, 'ready')
  owner.now = 8_000
  const body = 'Review the new change'
  const required = [{ body, digest: createHash('sha256').update(body).digest('hex') }]
  const limits = Object.freeze({ deadlineMs: 18_000, turns: 3, callsPerTurn: 1, spendCap: 'limit' })
  const handle = await owner.resume(18_000, 'a', { required, progressIntervalMs: 100, limits })
  assert.equal(handle.kind, 'ready')
  assert.equal(limits.deadlineMs, 18_000)
  assert.equal((await handle.turn('resume')).kind, 'done')
  assert.equal(owner.turns[0].remainingMs, 2_000)
  assert.equal(owner.turns[0].deadlineMs, 10_000)
  assert.ok(owner.calls.includes('guide'))
  owner.now = 8_100
  await handle.turn('update')
  assert.equal(owner.turns[1].progressRequest, 'a/2')
  owner.now = 10_000
  assert.deepEqual(await handle.turn('late'), { kind: 'stopped', reason: 'deadline' })
  assert.equal(owner.turns.length, 2)
})

for (const stage of ['load', 'deliver']) {
  test(`a slow store read cannot authorize an optional guide ${stage} after expiry`, async () => {
    const { owner } = fixture()
    await owner.resume(10_000)
    owner.now = 8_000
    const body = 'Optional notes'
    const optional = [{
      id: 'notes', about: 'Notes', digest: createHash('sha256').update(body).digest('hex'),
      async load() { owner.calls.push('load'); return body },
    }]
    const handle = await owner.resume(18_000, 'a', { optional })
    assert.equal(handle.kind, 'ready')
    owner.calls.length = 0
    owner.afterRead = () => {
      if (stage === 'load' || owner.calls.includes('load')) owner.now = 10_000
    }
    assert.equal(await handle.loadOptional('notes'), false)
    assert.deepEqual(owner.calls, stage === 'load' ? [] : ['load'])
  })
}

for (const stage of ['receipts', 'restrict']) {
  test(`a slow admission read stops before the provider's ${stage} call`, async () => {
    const { owner, provider } = fixture()
    const body = 'Required notes'
    const required = [{ body, digest: createHash('sha256').update(body).digest('hex') }]
    const handle = await owner.resume(10_000, 'a', { required })
    assert.equal(handle.kind, 'ready')
    owner.calls.length = 0
    const receipts = provider.receipts
    provider.receipts = (...args) => {
      owner.calls.push('receipts')
      return receipts(...args)
    }
    owner.afterRead = () => {
      if (stage === 'receipts' || owner.calls.includes('receipts')) owner.now = 10_000
    }
    assert.deepEqual(await handle.turn('work'), { kind: 'stopped', reason: 'deadline' })
    assert.deepEqual(owner.calls, stage === 'receipts' ? [] : ['receipts'])
    assert.equal(owner.read().turns, 0)
  })
}

test('a lost open pins the deadline before submission. A late lookup can record identity only', async () => {
  const { owner, provider } = fixture()
  let atOpen: number | undefined
  const open = provider.open
  provider.open = binding => {
    atOpen = owner.read(binding.attempt).deadlineMs
    return open(binding)
  }
  owner.loseOpen = true
  assert.deepEqual(await owner.resume(10_000), { kind: 'uncertain' })
  assert.equal(atOpen, 10_000)
  owner.now = 8_000
  const find = provider.find
  provider.find = async attempt => {
    const id = await find(attempt)
    owner.now = 10_000
    return id
  }
  const expired = { kind: 'unsupported', unmet: ['deadline'] }
  assert.deepEqual(await owner.resume(18_000), expired)
  assert.equal(owner.read().session, 'a')
  assert.equal(owner.read().deadlineMs, 10_000)
  assert.deepEqual(await owner.resume(18_000), expired)
  assert.deepEqual(owner.calls, ['open', 'find'])
})

test('a previous journal row without a usable expiry permits no new work or fresh deadline', async () => {
  for (const deadlineMs of [undefined, null, '10000', 10.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
    const { owner, rows } = fixture()
    await owner.resume(10_000)
    const before = owner.read()
    rows.set('a', JSON.stringify({ ...before, deadlineMs }))
    const saved = owner.read()
    owner.calls.length = 0
    assert.deepEqual(await owner.resume(18_000), { kind: 'unsupported', unmet: ['deadline'] })
    assert.deepEqual(owner.calls, [])
    assert.deepEqual(owner.read(), { ...saved, retired: true })
  }
})

test('a slow journal commit cannot start work after expiry or inflate the time sent to a worker', async () => {
  for (const stage of ['open', 'lookup', 'identity', 'dispatch', 'expired']) {
    const { owner } = fixture()
    if (stage === 'lookup') {
      owner.loseOpen = true
      assert.equal((await owner.resume(10_000)).kind, 'uncertain')
      owner.now = 8_000
      owner.calls.length = 0
    }
    owner.afterSave = saved => {
      if (stage === 'open' || stage === 'lookup' || (stage === 'identity' && saved.session)) owner.now = 10_000
      if (saved.turnOpen) owner.now = stage === 'dispatch' ? 9_500 : 10_000
    }
    const handle = await owner.resume(stage === 'lookup' ? 18_000 : 10_000)
    if (stage === 'open' || stage === 'lookup' || stage === 'identity') {
      assert.deepEqual(handle, { kind: 'unsupported', unmet: ['deadline'] })
      assert.deepEqual(owner.calls, stage === 'identity' ? ['open'] : [])
      continue
    }
    assert.equal(handle.kind, 'ready')
    owner.now = 8_000
    const response = await handle.turn('work')
    if (stage === 'dispatch') {
      assert.equal(response.kind, 'done')
      assert.equal(owner.turns[0].remainingMs, 500)
    } else {
      assert.deepEqual(response, { kind: 'stopped', reason: 'deadline' })
      assert.deepEqual(owner.turns, [])
      assert.equal(owner.read().turns, 0)
      assert.equal(owner.read().turnOpen, false)
    }
  }
})

test('the original attempt bounds each dispatch across a serialized refresh and independent callers', async () => {
  let cases = 0
  for (const lost of [false, true]) for (const attempt of ['a', 'b']) {
    for (const requested of [6, 10, 18]) for (const resume of [5, 9, 10, 11]) {
      for (const dispatch of new Set([resume, 10, 17].filter(time => time >= resume))) {
        const { owner, provider } = fixture()
        owner.loseOpen = lost
        assert.equal((await owner.resume(10)).kind, lost ? 'uncertain' : 'ready')
        owner.loseOpen = false
        owner.calls.length = 0
        owner.now = resume
        const until = attempt === 'a' && requested === 18 ? 10 : requested
        const resumed = await owner.resume(requested, attempt)
        if (resume >= until) {
          assert.deepEqual(resumed, { kind: 'unsupported', unmet: ['deadline'] })
          assert.deepEqual(owner.calls, [])
        } else {
          assert.equal(resumed.kind, 'ready')
          const restrict = provider.restrict
          provider.restrict = async (...args) => {
            const result = await restrict(...args)
            owner.now = dispatch
            return result
          }
          const reply = await resumed.turn('next')
          if (dispatch >= until) {
            assert.deepEqual(reply, { kind: 'stopped', reason: 'deadline' })
            assert.deepEqual(owner.turns, [])
          } else {
            assert.equal(reply.kind, 'done')
            assert.equal(owner.turns.length, 1)
            assert.equal(owner.turns[0].deadlineMs, until)
            assert.equal(owner.turns[0].remainingMs, until - dispatch)
          }
        }
        assert.equal(owner.read().deadlineMs, 10)
        cases++
      }
    }
  }
  assert.equal(cases, 120)
})
