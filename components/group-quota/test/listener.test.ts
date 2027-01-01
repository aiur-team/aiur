// Real: mergeReadings, orderedWindows, tick, allowance, readingStatus and previewAttention.
// Simulated: both hosts and their readings, the names and lengths of the periods, the settled totals, the clock and the
// donor's setup. No provider supplies such a name or total today. Nothing is contacted or started.
import assert from 'node:assert/strict'
import test from 'node:test'
import { tick, type Host } from '../../donate/examples/listener.mts'
import { mergeReadings } from '../accounts.ts'
import { orderedWindows, type Limit, type PeriodReading, type PeriodSource, type Request } from '../examples/ordered-windows.mts'

const now = Date.parse('2026-12-21T12:00Z'), minute = 60_000, hour = 60 * minute, week = 7 * 24 * 60
const iso = (ms: number) => new Date(ms).toISOString()
const plan = { kind: 'weekly', limitId: 'plan' }, family = { kind: 'weekly', limitId: 'family' }
const base = { revision: 1, observedMs: now - minute, usedPercent: 50, minutes: week }
const planned: PeriodReading = { ...base, ...plan, resetMs: now + 96 * hour, window: 'plan 52' }
const other: PeriodReading = { ...base, ...family, resetMs: now + 24 * hour, window: 'family 9' }
const source = (host: string, readings: readonly PeriodReading[], more: Partial<PeriodSource> = {}): PeriodSource =>
  ({ provider: 'demo', host, alias: 'login', permission: 'quota:read', rank: 1, accountRef: 'mine', readings, ...more })
const pair = (a: Partial<PeriodReading> = {}, b: Partial<PeriodReading> = {}) => [source('one', [{ ...planned, ...a }]), source('two', [{ ...other, ...b }])]
const request = (required: readonly Limit[] = [plan, family]): Request => ({ provider: 'demo', accountRef: 'mine', nowMs: now, maxAgeMs: 5 * minute, required })

function read(sources: readonly PeriodSource[], ask = request()) {
  const result = orderedWindows(ask, sources)
  assert(typeof result === 'object', String(result))
  return result
}
type Reading = ReturnType<typeof read>['reading']

/** One real check of the listener. The donor agreed to two weekly windows and the default steps. */
function check(reading: Reading, points: Record<string, number> = { 'plan 52': 0, 'family 9': 0 }, account = 'mine') {
  const host: Host = {
    now: () => now, device: () => 'ready', checkouts: () => ['old'],
    listener: () => ({ attention: 'immediate', target: 'idle', adapter: { verified: true, ping: false, wake: true, queue: false, steer: false } }),
    terms: () => ({ active: true, untilMs: now + 200 * hour, account: 'mine', windows: [week, week],
      periods: [{ startMs: now - hour, endMs: now + 200 * hour }], everyMs: hour, limits: {} }),
    usage: async () => reading ? { account, reading: { ...reading, paidFallback: false },
      total: { account, settled: ['old'], points: new Map(Object.entries(points)) } } : undefined,
  }
  return tick(host)
}
const wait = (reason: string, nextCheckMs: number) => ({ status: 'wait', reason, nextCheckMs })
const closed = wait('no spare allowance', now + 24 * hour), unknown = wait('usage unknown', now + hour)
const open = { status: 'check queue', stopAtMs: now + 15 * minute, notice: 'next safe boundary' }

/** The listener waits. The states of the other facts stay visible. */
async function unusable(name: string, sources: readonly PeriodSource[], states: readonly string[], ask?: Request) {
  const { windows, reading } = read(sources, ask)
  assert.deepEqual([reading, windows.map(({ freshness }) => freshness)], [null, states], name)
  assert.deepEqual(await check(reading), unknown, name)
}
const fresh = ['fresh', 'fresh']

test('the agreed window sets the schedule in every order of the sources and names', async () => {
  // Also with names that sort the other way round.
  for (const [first, second] of [['plan', 'family'], ['a', 'b']]) {
    const a = { ...plan, limitId: first }, b = { ...family, limitId: second }, ask = request([a, b])
    for (const [resetMs, answer] of [[now + 96 * hour, closed], [now + 24 * hour, open]] as const) {
      const sources = pair({ ...a, resetMs }, b)
      const together = [...sources[0].readings, ...sources[1].readings]
      for (const input of [sources, sources.toReversed(), [source('one', together)], [source('one', together.toReversed())]])
        assert.deepEqual(await check(read(input, ask).reading), answer)
    }
  }
  // The other window can also stop the work, but never start it.
  assert.deepEqual(await check(read(pair({ resetMs: now + 24 * hour }, { usedPercent: 90 })).reading), closed)
})

test('without the list of exact limits the same evidence opens the queue too early', async () => {
  const sources = pair(), merged = mergeReadings(request(), sources)
  assert(typeof merged === 'object')
  // The merge alone: its own order, and the names joined afterwards.
  assert.deepEqual(merged.pools[0].windows.map(({ limitId }) => limitId), ['family', 'plan'])
  const { reading } = read(sources), { otherWindows, ...main } = reading!
  assert.deepEqual(await check({ ...otherWindows[0], otherWindows: [main] }), open)
  assert.deepEqual(await check(reading), closed)
  // Only the donor's list decides, so the other list gives the other answer.
  assert.deepEqual(await check(read(sources, request([family, plan])).reading), open)
})

test('each window keeps its own facts, also with equal resets', () => {
  const resetMs = now + 24 * hour
  const { account, windows, reading } = read(pair({ resetMs, usedPercent: 49.5 }, { resetMs, observedMs: now, usedPercent: 120, minutes: 300 }))
  assert.equal(account, 'mine')
  const row = { rank: 1, revision: 1, resetMs, freshness: 'fresh' }
  assert.deepEqual(windows, [
    { ...row, ...plan, observedMs: now - minute, ageMs: minute, usedPercent: 49.5, period: { window: 'plan 52', minutes: week } },
    { ...row, ...family, observedMs: now, ageMs: 0, usedPercent: 120, period: { window: 'family 9', minutes: 300 } },
  ])
  assert.deepEqual(reading, {
    window: 'plan 52', minutes: week, observedAt: iso(now - minute), reset: iso(resetMs), remainingPercent: 50,
    otherWindows: [{ window: 'family 9', minutes: 300, observedAt: iso(now), reset: iso(resetMs), remainingPercent: 0 }],
  })
})

test('a period that is absent, shared or named twice gives no reading', async () => {
  const twin = (change: Partial<PeriodReading>, more: Partial<PeriodSource> = {}) => [...pair(), source('three', [{ ...planned, ...change }], more)]
  for (const window of [undefined, '', ' ', '\ud800']) await unusable('no name', pair({ window }), fresh)
  await unusable('no length', pair({ minutes: undefined }), fresh)
  await unusable('no name for the other window', pair({}, { window: undefined }), fresh)
  await unusable('one name for both', pair({ window: 'same' }, { window: 'same' }), fresh)
  await unusable('one limit twice', pair().slice(0, 1), fresh, request([plan, plan]))
  await unusable('two names in one observation', twin({ window: 'plan 53' }), fresh)
  await unusable('name missing in the same observation', twin({ window: undefined }), fresh)
  await unusable('two lengths', twin({ minutes: 300 }), fresh)
  await unusable('an older name for this period', twin({ window: 'plan 53', revision: 0 }), fresh)
  await unusable('a name from a lower rank', twin({ window: 'plan 53' }, { rank: 0 }), fresh)
  await unusable('this name on an older row of another limit', twin({ ...family, resetMs: now - hour }), fresh)
  // A row that was not chosen takes nothing away without a name, and it never lends its name either.
  const nameless = { window: undefined }
  for (const sources of [twin({ ...nameless, revision: 0 }), twin({ ...nameless, observedMs: now - 2 * minute }), twin(nameless, { rank: 0 }),
    twin({ revision: 0 }), twin({ window: 'plan 51', resetMs: now - hour })]) assert.deepEqual(await check(read(sources).reading), closed)
  await unusable('only an older row has the name', [...pair({ window: undefined, revision: 2 }), source('three', [planned])], fresh)
})

test('missing, stale, partial or conflicting evidence stays visible and gives no reading', async () => {
  await unusable('missing', pair().slice(0, 1), ['fresh', 'missing'])
  await unusable('stale', pair({ observedMs: now - 5 * minute }), ['stale', 'fresh'])
  await unusable('ended', pair({}, { resetMs: now }), ['fresh', 'stale'])
  await unusable('future', pair({ observedMs: now + 1 }), ['partial', 'fresh'])
  await unusable('no reset', pair({ resetMs: null }), ['partial', 'fresh'])
  await unusable('no numbers', pair({ usedPercent: null }), ['partial', 'fresh'])
  await unusable('conflict', [...pair(), source('three', [{ ...planned, usedPercent: 10 }])], ['conflict', 'fresh'])
  assert.equal(orderedWindows(request(), pair({ resetMs: Number.MAX_SAFE_INTEGER })), 'unavailable')
  // The same ID of another kind is another limit, and so is a limit without an ID.
  await unusable('other kind', pair(), ['missing', 'fresh'], request([{ ...plan, kind: 'monthly' }, family]))
  assert.deepEqual(await check(read(pair({}, { ...plan, kind: 'monthly' }), request([plan, { ...plan, kind: 'monthly' }])).reading), closed)
  await unusable('no exact ID', pair(), ['missing', 'fresh'], request([{ kind: 'weekly' }, family]))
})

test('a limit that is not listed gives no reading and is named', async () => {
  // Without it the plan is open.
  const near = pair({ resetMs: now + 24 * hour }), third = { ...other, limitId: 'third', window: 'third 1' }
  assert.deepEqual([read(near).unlisted, await check(read(near).reading)], [[], open])
  for (const [change, freshness] of [[{ usedPercent: 100 }, 'fresh'], [{ observedMs: now - hour }, 'stale'], [{}, 'fresh']] as const) {
    const sources = [...near, source('three', [{ ...third, ...change }])]
    await unusable(freshness, sources, fresh)
    assert.deepEqual(read(sources).unlisted.map(row => [row.limitId, row.freshness]), [['third', freshness]])
  }
  // The same limit of another account does not block.
  assert.deepEqual(await check(read([...near, source('three', [third], { alias: 'far', accountRef: 'theirs' })]).reading), open)
  // A listed one counts like every other window. Here the donor's own list still has two.
  const listed = read([...near, source('three', [third])], request([plan, family, { kind: 'weekly', limitId: 'third' }]))
  assert.deepEqual([listed.unlisted, await check(listed.reading)], [[], wait('reading has other windows than the subscription', now + hour)])
})

test('only the named account of the named provider counts', async () => {
  const strange = (more: Partial<PeriodSource>) => [...pair(),
    source('far', [{ ...planned, revision: 9, resetMs: now + 24 * hour }], { alias: 'far', ...more })]
  for (const more of [{ accountRef: 'theirs' }, { accountRef: undefined }, { provider: 'other' }])
    assert.deepEqual(await check(read(strange(more)).reading), closed)
  // Nor can its names block this account.
  const theirs = source('far', [{ ...planned, window: 'plan 99' }, { ...other, window: 'plan 52' }], { alias: 'far', accountRef: 'theirs' })
  assert.deepEqual(await check(read([...pair(), theirs]).reading), closed)
  assert.equal(orderedWindows({ ...request(), accountRef: 'theirs' }, pair()), 'unavailable')
  assert.equal(orderedWindows({ ...request(), provider: 'other' }, pair()), 'unavailable')
  const unnamed = pair().map(row => ({ ...row, accountRef: undefined }))
  assert.equal(orderedWindows({ ...request(), accountRef: undefined! }, unnamed), 'unavailable')
  assert.equal(orderedWindows(request(), pair().map(row => ({ ...row, permission: 'none' }))), 'forbidden')
  assert.equal(orderedWindows(request([]), pair()), 'unavailable')
  assert.equal(orderedWindows(request(), null!), 'unavailable')
  // The reading carries its account, and the listener compares it with the agreed one.
  const { account, reading } = read(pair().map(row => ({ ...row, accountRef: 'theirs' })), { ...request(), accountRef: 'theirs' })
  assert.deepEqual(await check(reading, undefined, account), wait('usage of another account', now + hour))
})

test('a moved reset without a new period or a refill gives no new allowance', async () => {
  const used = { 'plan 52': 30, 'family 9': 0 }
  const before = pair({ resetMs: now + 24 * hour }), moved = source('three', [{ ...planned, revision: 2, resetMs: now + 25 * hour }])
  const old = read(before).reading, next = read([...before, moved]).reading
  assert.deepEqual([old?.window, next?.window, next?.reset], ['plan 52', 'plan 52', iso(now + 25 * hour)])
  // Nothing donated would open the queue in both cases, so the kept name alone holds it.
  assert.deepEqual([await check(old), await check(old, used)], [open, closed])
  assert.deepEqual([await check(next), await check(next, used)], [open, wait('no spare allowance', now + hour)])
  // A really new period has its own name, and waits until its own total is known.
  const fresher = source('three', [{ ...planned, revision: 1, resetMs: now + 25 * hour, window: 'plan 53' }])
  assert.deepEqual(await check(read([...before, fresher]).reading, used), wait('source confirms no total for this window', now + hour))
})

test('the name and the numbers come from one read', () => {
  let reads = 0
  const live = { ...source('one', []), get readings() { return [{ ...planned, window: 'plan ' + ++reads }, other] } }
  assert.equal(read([live]).reading?.window, 'plan 1')
  assert.equal(reads, 1)
})
