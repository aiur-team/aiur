import assert from 'node:assert/strict'
import test from 'node:test'
import { quota, readingStatus, type MeterReading, type MeterSnapshot, type QuotaGrant } from './windows.ts'

// Synthetic account and first-party meter. The clock and reset times are milliseconds.
const account = { provider: 'codex', alias: 'review', accountRef: 'stable-id' }
const grant: QuotaGrant = { ...account, permission: 'quota:read' }
const now = { provider: 'codex', alias: 'review', nowMs: 100, maxAgeMs: 50 }
const week: MeterReading = { kind: 'weekly', usedPercent: 36, observedMs: 90, resetMs: 200 }
const short: MeterReading = { kind: 'five_hour', usedPercent: 50, observedMs: 95, resetMs: 130 }
const snapshot: MeterSnapshot = { ...account, windows: [week, short] }

function read(windows: readonly MeterReading[], nowMs = 100, required?: readonly string[]) {
  const answer = quota.windows({ ...now, nowMs, snapshot: { ...account, windows }, required }, [grant])
  assert.ok(typeof answer === 'object', String(answer))
  return answer
}

test('the tighter of two complete windows binds, including genuine zero and exhausted capacity', () => {
  const seen = read([week, short])
  assert.deepEqual([seen.weekly_percent, seen.five_hour_percent, seen.remaining_percent], [36, 50, 50])
  assert.deepEqual(seen.windows, [{ ...week, ageMs: 10, freshness: 'fresh' }, { ...short, ageMs: 5, freshness: 'fresh' }])
  const zero = { ...week, usedPercent: 0 }
  const full = read([{ ...short, usedPercent: 100 }, zero])
  assert.deepEqual([full.weekly_percent, full.five_hour_percent, full.remaining_percent], [0, 100, 0])
  assert.equal(read([zero, { ...short, usedPercent: null }]).remaining_percent, null)
  assert.equal(read([zero, { ...short, usedPercent: 0 }]).remaining_percent, 100)
  assert.equal(read([{ ...week, usedPercent: 104 }, short]).remaining_percent, 0)
  assert.equal(read([{ ...week, usedPercent: 62.5 }, short]).remaining_percent, 37.5)
})

test('resolve the exact quota:read grant before touching the snapshot, even on ambiguous bindings', () => {
  let reads = 0
  const request = { ...now, get snapshot() { reads++; return snapshot } }
  for (const denied of [[], [{ ...grant, provider: 'claude' }], [{ ...grant, alias: 'Review' }],
    [{ ...grant, alias: 'review ' }], [{ ...grant, permission: 'usage:read' }]]) {
    assert.equal(quota.windows(request, denied), 'forbidden')
  }
  assert.equal(quota.windows(request, [grant, { ...grant, accountRef: 'another' }]), 'unavailable')
  assert.equal(quota.windows(request, [{ ...grant, accountRef: '' }]), 'unavailable')
  assert.equal(reads, 0)
  assert.ok(typeof quota.windows(request, [grant]) === 'object')
  assert.equal(reads, 1)
})

test('a passing provider request cannot refresh a weekly meter that failed at reset', () => {
  const retained = { ...week, resetMs: 100 }
  assert.equal(read([retained, short], 99).remaining_percent, 50)
  const after = read([retained, { ...short, observedMs: 100 }])
  assert.deepEqual(after.windows[0], { ...retained, ageMs: 10, freshness: 'stale' })
  assert.equal(after.remaining_percent, null)
  const missing = read([short])
  assert.deepEqual(missing.windows.find(row => row.kind === 'weekly'), {
    kind: 'weekly', observedMs: null, ageMs: null, usedPercent: null, resetMs: null, freshness: 'unknown',
  })
  assert.equal(missing.remaining_percent, null)
  assert.equal(read([{ ...week, observedMs: 101, usedPercent: 1 }, short], 101).remaining_percent, 50)
})

test('a moved account, missing source or other provider reveals no usage or diagnostics', () => {
  let reads = 0
  for (const mismatch of [{ provider: 'broker' }, { alias: 'personal' }, { accountRef: 'moved' }, { accountRef: '' }]) {
    const wrong = { ...account, ...mismatch, get windows() { reads++; return [short, week] } }
    assert.equal(quota.windows({ ...now, snapshot: wrong }, [grant]), 'unavailable')
  }
  assert.equal(reads, 0)
  assert.equal(quota.windows({ ...now, snapshot: null }, [grant]), 'unavailable')
  const failed = { ...now, get snapshot(): never { throw Error('could not sign in to stable-id') } }
  assert.equal(quota.windows(failed, [grant]), 'unavailable')
  const internal = { ...week, alias: 'personal', diagnostic: 'sign in to stable-id', host: 'private' }
  const result = read([internal, short])
  assert.equal(result.provider, 'codex')
  assert.doesNotMatch(JSON.stringify(result), /personal|stable-id|private|review|diagnostic/)
})

test('unreliable readings retain their individual dates without making capacity available', () => {
  for (const [change, freshness] of [
    [{ observedMs: 50 }, 'stale'], [{ observedMs: 101 }, 'partial'], [{ observedMs: null }, 'unknown'],
    [{ resetMs: null }, 'partial'], [{ resetMs: 100 }, 'stale'], [{ usedPercent: null }, 'partial'],
    [{ freshness: 'stale' }, 'stale'], [{ freshness: 'partial' }, 'partial'], [{ freshness: 'unknown' }, 'unknown'],
  ] as const) {
    const row = { ...week, ...change }, result = read([row, short])
    assert.equal(result.remaining_percent, null, JSON.stringify(change))
    assert.equal(result.windows[0].freshness, freshness)
    assert.deepEqual([result.windows[0].observedMs, result.windows[0].resetMs], [row.observedMs, row.resetMs])
    assert.equal(result.windows[1].freshness, 'fresh')
  }
  assert.equal(read([{ ...week, observedMs: 51 }, short]).remaining_percent, 50)
  for (const field of ['observedMs', 'resetMs', 'usedPercent']) {
    for (const bad of [NaN, -1, Infinity, undefined, '0']) {
      const result = read([{ ...week, [field]: bad }, short])
      assert.equal(result.remaining_percent, null)
      assert.equal(result.windows[0][field as keyof MeterReading], null)
    }
  }
})

test('a local reading turns stale at exactly the maximum age, and a granted account gets the same answer', () => {
  const nowMs = 10_000_000, maxAgeMs = 300_000, reading = { observedMs: nowMs, resetMs: nowMs + 1, usedPercent: 20 }
  const aged = (ms: number) => ({ observedMs: nowMs - ms })
  const cases: readonly [Partial<MeterReading>, string, number | null][] = [
    [{}, 'fresh', 0], [aged(299_999), 'fresh', 299_999], [aged(300_000), 'stale', 300_000], [aged(300_001), 'stale', 300_001],
    [{ observedMs: null }, 'unknown', null], [aged(-1), 'partial', null], [{ resetMs: nowMs }, 'stale', 0], [{ resetMs: null }, 'partial', 0],
    [{ usedPercent: null }, 'partial', 0], [{ freshness: 'fresh' }, 'fresh', 0], [{ freshness: 'partial' }, 'partial', 0],
    [{ freshness: 'stale' }, 'stale', 0], [{ freshness: 'unknown' }, 'unknown', 0],
    // A source that calls its old reading fresh does not renew it.
    [{ ...aged(300_000), freshness: 'fresh' }, 'stale', 300_000],
  ]
  for (const [change, freshness, ageMs] of cases) {
    const input = { ...reading, ...change }, status = readingStatus(input, nowMs, maxAgeMs), name = JSON.stringify(change)
    assert.deepEqual(status, { ...input, ageMs, freshness }, name)
    const windows = [{ kind: 'weekly', limitId: 'plan', ...input }]
    const answer = quota.windows({ ...now, nowMs, maxAgeMs, required: ['weekly'], snapshot: { ...account, windows } }, [grant])
    assert.ok(typeof answer === 'object', name)
    assert.deepEqual([answer.windows, answer.remaining_percent], [[{ kind: 'weekly', limitId: 'plan', ...status }], freshness === 'fresh' ? 80 : null], name)
  }
  for (const bad of [NaN, Infinity, -1, 0.5]) {
    const clock = readingStatus(reading, bad, maxAgeMs), limit = readingStatus(reading, nowMs, bad)
    assert.deepEqual([clock.freshness, clock.ageMs, limit.freshness], ['unknown', null, 'unknown'], String(bad))
  }
  // Extra fields of a provider's reading never come back.
  assert.deepEqual(Object.keys(readingStatus({ ...reading, kind: 'weekly', alias: 'personal' } as MeterReading, nowMs, maxAgeMs)).sort(),
    ['ageMs', 'freshness', 'observedMs', 'resetMs', 'usedPercent'])
})

test('additional limits matter only when required, and an ambiguous bucket has no single value', () => {
  const model = { ...week, kind: 'model', limitId: 'review-tasks', usedPercent: 95 }
  assert.equal(read([model, week, short]).remaining_percent, 50)
  const required = ['weekly', 'five_hour', 'model']
  assert.equal(read([week, short, model], 100, required).remaining_percent, 5)
  assert.equal(read([week, short], 100, required).remaining_percent, null)
  assert.equal(read([week, { ...short, resetMs: 90 }], 100, ['weekly']).remaining_percent, 64)
  const conflict = { ...week, usedPercent: 80 }
  for (const readings of [[week, conflict, short], [short, conflict, week]]) {
    const answer = read(readings)
    assert.deepEqual([answer.weekly_percent, answer.five_hour_percent, answer.remaining_percent], [null, 50, null])
    assert.equal(answer.windows.length, 3)
  }
})

test('capture the required limits before reading a snapshot and reject malformed policy', () => {
  const required = ['weekly', 'five_hour']
  const input = { ...now, required, get snapshot() { required.pop(); return snapshot } }
  const result = quota.windows(input, [grant])
  assert.ok(typeof result === 'object')
  assert.equal(result.remaining_percent, 50)
  for (const policy of [{ required: [] }, { required: [' '] }, { required: new Array<string>(1) },
    { nowMs: NaN }, { maxAgeMs: Infinity }, { maxAgeMs: -1 }]) {
    assert.equal(quota.windows({ ...now, snapshot, ...policy }, [grant]), 'unavailable')
  }
  const expired = quota.windows({ ...now, snapshot, maxAgeMs: 0 }, [grant])
  assert.ok(typeof expired === 'object')
  assert.equal(expired.remaining_percent, null)
})

test('an exhausted weekly route and a short route have separate resets and require independent refreshes', () => {
  const a = { ...week, usedPercent: 100, resetMs: 120 }, b = { ...short, usedPercent: 100, resetMs: 110 }
  function remaining(provider: string, nowMs: number, windows: MeterReading[]) {
    const request = { ...now, provider, nowMs, snapshot: { ...account, provider, windows } }
    const result = quota.windows(request, [grant, { ...grant, provider: 'claude' }])
    assert.ok(typeof result === 'object')
    return result.remaining_percent
  }
  const routes = (nowMs: number, shortB = b) =>
    [remaining('codex', nowMs, [a, short]), remaining('claude', nowMs, [week, shortB])]
  for (let task = 0; task < 12; task++) assert.deepEqual(routes(100), [0, 0])
  assert.deepEqual(routes(110), [0, null])
  assert.deepEqual(routes(120), [null, null])
  assert.deepEqual(routes(121, { ...b, usedPercent: 3, observedMs: 121, resetMs: 180 }), [null, 64])
})

test('bounded: two required windows in either order with independently specified headroom', () => {
  const cases: readonly [Partial<MeterReading> | null, number | null][] = [
    [null, null], [{ usedPercent: null }, null], [{ resetMs: null }, null], [{ observedMs: null }, null],
    [{ observedMs: 101 }, null], [{ observedMs: 50 }, null], [{ resetMs: 100 }, null],
    [{ freshness: 'partial' }, null], [{ usedPercent: 0 }, 100], [{ usedPercent: 36 }, 64],
    [{ usedPercent: 50 }, 50], [{ usedPercent: 100 }, 0],
  ]
  let total = 0, known = 0
  for (const [a, leftA] of cases) for (const [b, leftB] of cases) {
    const rows: MeterReading[] = []
    if (a) rows.push({ ...week, ...a })
    if (b) rows.push({ ...short, ...b })
    const expected = leftA === null || leftB === null ? null : leftA < leftB ? leftA : leftB
    for (const order of [rows, rows.toReversed()]) {
      const result = read(order)
      assert.equal(result.remaining_percent, expected, JSON.stringify(order))
      assert.equal(result.windows.length, 2)
      if (result.remaining_percent !== null) known++
      total++
    }
  }
  assert.deepEqual([total, known], [288, 32])
})
