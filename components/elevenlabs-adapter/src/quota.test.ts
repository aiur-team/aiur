import assert from 'node:assert/strict'
import test from 'node:test'
import { quota } from '../../group-quota/windows.ts'
import { bindElevenLabs, type ProviderHost } from './bind.ts'
import { readSubscription } from './quota.ts'

const signal = new AbortController().signal
const selection = { accountRef: 'A', model: 'studio', purpose: 'quota' } as const
const body = { character_count: 25000, character_limit: 100000, next_character_count_reset_unix: 500 }
const response = { status: 200, body }

function fixture(source: unknown[] | ReturnType<ProviderHost['open']>, accountRef = 'A', session = 'S') {
  let calls = 0, allowed = true
  const host: ProviderHost = {
    session, offers: [{ provider: 'ElevenLabs', model: 'studio', purpose: 'quota' }],
    authorize: route => allowed && route.accountRef === accountRef && route.purpose === 'quota' ? 'allowed' : 'denied',
    open: () => (input, stop) => {
      calls++
      return typeof source === 'function' ? source(input, stop) : (async function* () { yield* source })()
    },
  }
  const binding = bindElevenLabs({ ...selection, accountRef }, host)
  assert.ok(typeof binding === 'object')
  return { binding, calls: () => calls, revoke: () => { allowed = false } }
}

test('one explicit subscription reading followed by timeout leaves the original, stale observation', async () => {
  let at = 100
  const now = () => at
  const first = fixture([response])
  assert.equal(first.calls(), 0)
  const observed = await readSubscription(first.binding, { now, signal })
  assert.ok(typeof observed === 'object')
  assert.deepEqual([observed.used, observed.limit, observed.remaining, observed.percent], [25000, 100000, 75000, 25])
  assert.deepEqual([observed.observed, observed.reset, observed.stale], [100, 500, false])
  at = 150
  assert.equal(first.calls(), 1)
  const retry = fixture(async function* () { throw Error('timeout') }, 'A', 'S2')
  const stale = await readSubscription(retry.binding, { now, signal, previous: observed })
  assert.deepEqual(stale, { ...observed, stale: true, remaining: null, percent: null })
  assert.equal(retry.calls(), 1)
  assert.equal(observed.remaining, 75000)
})

const options = { signal, now: () => 10 }

async function measure(data: unknown) {
  const { binding, calls } = fixture([{ status: 200, body: data }])
  const result = await readSubscription(binding, options)
  assert.ok(typeof result === 'object')
  assert.equal(calls(), 1)
  return result
}

test('known zero, missing limit and over-limit character counts produce no invented allowance', async () => {
  const zero = await measure({ character_count: 0, character_limit: 0 })
  assert.deepEqual([zero.used, zero.limit, zero.remaining, zero.percent], [0, 0, 0, null])
  const over = await measure({ character_count: 110, character_limit: 100 })
  assert.deepEqual([over.used, over.limit, over.remaining, over.percent], [110, 100, 0, 110])
  const missing = await measure({ character_count: 100 })
  assert.deepEqual([missing.used, missing.limit, missing.reset, missing.remaining, missing.percent], [100, null, null, null, null])
  const absent = await measure({})
  assert.deepEqual([absent.used, absent.limit, absent.remaining], [null, null, null])
})

test('fractional minutes, tokens and characters cannot be mixed, and account metadata cannot leak charges', async () => {
  for (const used of [20, 20.5]) {
    const result = await measure({ unit: 'minutes', used, character_limit: 100000,
      next_invoice: { amount_due_cents: 50 }, private: 'private diagnostic' })
    assert.deepEqual([result.unit, result.used, result.limit, result.compatible], ['minutes', used, 100000, false])
    assert.deepEqual([result.remaining, result.percent], [null, null])
    assert.deepEqual(Object.keys(result).sort(), ['accountRef', 'compatible', 'limit', 'model', 'observed', 'percent',
      'provider', 'remaining', 'reset', 'session', 'stale', 'unit', 'used'])
  }
  const tokens = await measure({ ...body, unit: 'tokens', used: 23 })
  assert.deepEqual([tokens.unit, tokens.used, tokens.remaining, tokens.compatible], ['unknown', null, null, false])
})

test('advancing time and asking a conversation-only port for quota make zero background or unsupported calls', async () => {
  let at = 10, calls = 0
  const chat = { provider: 'Realtime', purpose: 'converse', model: 'live' } as const
  const binding = bindElevenLabs({ ...chat, accountRef: 'B' }, {
    session: 'chat', offers: [chat], authorize: () => 'allowed',
    open: () => async function* () { calls++; yield response },
  })
  assert.ok(typeof binding === 'object')
  const eligible = fixture([response])
  const now = () => at
  await readSubscription(eligible.binding, { signal, now })
  at = 100000
  assert.equal(await readSubscription(binding, { signal, now }), 'unsupported')
  assert.equal(calls, 0)
  assert.equal(eligible.calls(), 1)
})

test('unknown fields and unsafe counts stay unknown across the character grid', async () => {
  const values = [undefined, null, -1, NaN, Infinity, 0.5, '1', 2 ** 53, 0, 5, 10]
  for (const used of values) for (const limit of values) {
    const reading = await measure({ character_count: used, character_limit: limit, next_character_count_reset_unix: -1 })
    const valid = [0, 5, 10]
    const known = valid.includes(Number(used)) && valid.includes(Number(limit)) &&
      typeof used === 'number' && typeof limit === 'number'
    assert.equal(reading.remaining, known ? Math.max(limit - used, 0) : null)
    assert.equal(reading.percent, known && limit > 0 ? used / limit * 100 : null)
    assert.equal(reading.reset, null)
  }
  const expired = await measure({ ...body, next_character_count_reset_unix: 10 })
  assert.deepEqual([expired.stale, expired.remaining, expired.percent], [true, null, null])
})

test('a delayed transport failure can keep a dated count but cannot expose another account or a revoked grant', async () => {
  let now = 10
  const original = fixture(async function* () {
    yield response
    now = 20
    throw Error('private timeout')
  })
  const previous = await readSubscription(original.binding, { signal, now: () => now })
  assert.ok(typeof previous === 'object')
  assert.deepEqual([previous.observed, previous.used, previous.remaining, previous.stale], [10, 25000, null, true])
  const late = { ...options, previous }
  assert.equal(await readSubscription(fixture([], 'B').binding, late), 'unavailable')
  assert.equal(await readSubscription(fixture([{ ...response, accountRef: 'B' }]).binding, late), 'unavailable')
  assert.equal(await readSubscription(fixture([response, response]).binding, late), 'unavailable')
  assert.equal(await readSubscription(fixture([{ status: 403 }]).binding, late), 'denied')
  const forbidden = fixture([response])
  forbidden.revoke()
  assert.equal(await readSubscription(forbidden.binding, late), 'denied')
  assert.equal(forbidden.calls(), 0)
  const cancelled = fixture([response])
  assert.equal(await readSubscription(cancelled.binding, { ...late, signal: AbortSignal.abort() }), 'unavailable')
  assert.equal(cancelled.calls(), 0)
})

test('the quota owner ages the window under its own grant with no second provider request', async () => {
  const { binding, calls } = fixture([response])
  const account = { provider: 'ElevenLabs', alias: 'speech', accountRef: 'A' }
  const observed = await readSubscription(binding, options)
  assert.ok(typeof observed === 'object')
  const grants = [{ ...account, permission: 'quota:read' }]
  const snapshot = { ...account, windows: [{
    kind: 'characters', usedPercent: observed.percent, observedMs: observed.observed * 1000,
    resetMs: observed.reset === null ? null : observed.reset * 1000,
  }] }
  const request = { ...account, snapshot, required: ['characters'], nowMs: 10000, maxAgeMs: 1000 }
  const fresh = quota.windows(request, grants)
  const expired = quota.windows({ ...request, nowMs: 11000 }, grants)
  assert.ok(typeof fresh === 'object' && typeof expired === 'object')
  assert.equal(fresh.remaining_percent, 75)
  assert.equal(expired.remaining_percent, null)
  assert.equal(quota.windows(request, []), 'forbidden')
  assert.equal(calls(), 1)
})

test('a deadline during an explicit read leaves the old timestamp intact and the allowance unknown', async () => {
  const previous = await measure(body)
  const controller = new AbortController()
  const interrupted = fixture(async function* () {
    controller.abort(new DOMException('deadline', 'TimeoutError'))
    yield response
  }, 'A', 'next')
  const result = await readSubscription(interrupted.binding, { now: () => 25, previous, signal: controller.signal })
  assert.deepEqual(result, { ...previous, remaining: null, percent: null, stale: true })
  assert.equal(interrupted.calls(), 1)
})
