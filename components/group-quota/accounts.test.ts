import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeReadings, type MeterSource } from './accounts.ts'

type Sample = MeterSource['readings'][number]
const week: Sample = { kind: 'weekly', revision: 5, usedPercent: 36, observedMs: 90, resetMs: 200 }
const short: Sample = { ...week, kind: 'five_hour', usedPercent: 50, resetMs: 130 }
const policy = { nowMs: 100, maxAgeMs: 50, required: [{ kind: 'weekly' }, { kind: 'five_hour' }] }
const main = { provider: 'P', alias: 'work', host: 'H1', accountRef: 'Q', permission: 'quota:read', rank: 2 }
const other = { ...main, host: 'H2', alias: 'second' }
const source = (readings: Sample[], binding: Partial<MeterSource> = {}): MeterSource => ({ ...main, ...binding, readings })

function project(sources: MeterSource[], request = policy) {
  const result = mergeReadings(request, sources)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('one account, two hosts, one limiting window and no inferred refill', () => {
  const samples = [source([week]), source([short], other)]
  const result = project(samples)
  assert.equal(result.pools.length, 1)
  assert.equal(result.combinedPercent, 50)
  const after = project(samples, { ...policy, nowMs: 130 })
  const row = after.pools[0].windows.find(w => w.kind === short.kind)!
  assert.deepEqual([row.freshness, row.usedPercent, row.ageMs, row.rank, row.revision], ['stale', 50, 40, 2, 5])
  assert.equal(after.combinedPercent, null)
})

test('neither report wins a same-revision conflict until a better observation arrives', () => {
  const low = source([week, { ...short, usedPercent: 20 }])
  const high = source([{ ...short, usedPercent: 90 }], other)
  const resolved = source([{ ...short, usedPercent: 93, revision: 6 }])
  for (const pair of [[low, high], [high, low]]) {
    const { pools, combinedPercent } = project(pair)
    assert.equal(combinedPercent, null)
    const row = pools[0].windows.find(w => w.kind === short.kind)!
    assert.deepEqual([row.freshness, row.usedPercent], ['conflict', null])
    assert.equal(project([...pair, resolved]).combinedPercent, 7)
  }
})

test('different limits in one period survive alias deduplication', () => {
  const a = { ...short, limitId: 'A', usedPercent: 90 }
  const b = { ...short, limitId: 'B', usedPercent: 20 }
  const rows = [source([a, b]), source([a], other)]
  const projected = project(rows, { ...policy, required: [a, b] })
  assert.equal(projected.pools.length, 1)
  assert.deepEqual(projected.pools[0].windows.map(w => [w.limitId, w.usedPercent]), [['A', 90], ['B', 20]])
  assert.equal(projected.combinedPercent, 10)
  assert.equal(project(rows, { ...policy, required: [b] }).combinedPercent, 80)
  assert.equal(project(rows, { ...policy, required: [short] }).combinedPercent, null)
})

test('never aggregate unidentified aliases, ambiguous logins, ungranted or missing evidence', () => {
  const withoutId = [source([week, short], { accountRef: undefined }),
    source([week, short], { accountRef: undefined, host: 'H2' })]
  assert.equal(project(withoutId).pools.length, 2)
  assert.equal(project(withoutId).combinedPercent, null)
  assert.equal(project([]).combinedPercent, null)
  assert.equal(mergeReadings(policy, [source([week]), source([short], { accountRef: 'R' })]), 'unavailable')
  assert.equal(mergeReadings(policy, [source([week]), withoutId[0]]), 'unavailable')
  let reads = 0
  const guarded = { ...main, get readings() { reads++; return [week] } }
  assert.equal(mergeReadings(policy, [guarded, { ...main, permission: 'other', readings: [] }]), 'forbidden')
  assert.equal(reads, 0)
  assert.equal(project([guarded]).combinedPercent, null)
  assert.equal(reads, 1)
  const mixed = project([source([week, short]), source([week, short], { provider: 'P2' })])
  assert.equal(mixed.pools.length, 2)
  assert.equal(mixed.combinedPercent, 100)
  assert.doesNotMatch(JSON.stringify(mixed), /work|H1|permission/)
})

test('a lower rank cannot hide a weekly outage or overrule a current conflicting revision', () => {
  const strong = source([short, { ...week, usedPercent: 84 }])
  const weak = source([{ ...week, revision: 99, usedPercent: 0 }], { ...other, rank: 1 })
  const newPeriod = source([{ ...week, resetMs: 250, revision: 0, usedPercent: 7 }], { ...other, rank: 1 })
  assert.equal(project([strong, weak]).combinedPercent, 16)
  assert.equal(project([weak, newPeriod, strong]).combinedPercent, 50)
  assert.equal(project([source([week, { ...short, freshness: 'stale' }]), weak]).combinedPercent, null)
  assert.equal(project([strong, source([{ ...week, observedMs: 91, resetMs: null }])]).combinedPercent, null)
  assert.equal(project([strong, source([{ ...week, observedMs: 89, resetMs: null }])]).combinedPercent, 16)
  assert.equal(project([source([{ ...week, observedMs: 50 }, short])]).combinedPercent, null)
  const uncertain = source([{ ...week, usedPercent: null, revision: 6 }])
  assert.equal(project([strong, uncertain]).combinedPercent, null)
})

test('a noisy host cannot set policy rank or leak adapter details through reading fields', () => {
  const reported = { ...short, rank: 20, usedPercent: 0, authError: 'secret' }
  const weaker = source([reported], { ...other, rank: 0 })
  const output = project([weaker, source([week, short])])
  assert.equal(output.combinedPercent, 50)
  assert.ok(!JSON.stringify(output).includes('secret'))
  for (const bad of [source([short], { rank: NaN }), source([{ ...week, revision: -1 }]),
    source([{ ...short, limitId: ' ' }]), source([week], { host: '' })]) {
    assert.equal(mergeReadings(policy, [bad]), 'unavailable')
  }
  assert.equal(mergeReadings({ ...policy, required: [] }, [source([week, short])]), 'unavailable')
})

test('three workflows and 550 requests see the same ten points, then one depletion', () => {
  const projects = ['one', 'two', 'three']
  const usages = Array.from({ length: 550 }, (_, i) => ({
    ...source([week, { ...short, usedPercent: 90 }], i % 2 ? main : other), project: projects[i % 3],
  }))
  assert.equal(project(usages).combinedPercent, 10)
  const exhausted = source([{ ...short, usedPercent: 100, revision: 6 }])
  const independent = source([week, short], { ...other, accountRef: 'R', alias: 'solo' })
  const final = project([exhausted, independent, ...usages])
  assert.equal(final.combinedPercent, 50)
  assert.deepEqual(final.pools.map(p => p.remaining_percent), [0, 50])
  assert.equal(project([...usages, exhausted]).combinedPercent, 0)
})

test('bounded pairs preserve the later period, stronger authority and newest revision in either order', () => {
  const options = [130, 150].flatMap(resetMs => [1, 2].flatMap(rank => [5, 6].flatMap(revision =>
    [20, 90, null].map(usedPercent => ({ rank, reading: { ...short, resetMs, revision, usedPercent } })))))
  let checked = 0, wrongLast = 0
  for (const a of options) for (const b of options) {
    const strength = (x: typeof a) => x.reading.resetMs * 100 + x.rank * 10 + x.reading.revision
    const tie = strength(a) === strength(b)
    const used = tie && a.reading.usedPercent !== b.reading.usedPercent ? null
      : (strength(a) > strength(b) ? a : b).reading.usedPercent
    const left = used === null ? null : 100 - used
    const pair = [source([a.reading], { rank: a.rank }), source([b.reading], { ...other, rank: b.rank })]
    const q = { ...policy, required: [short] }
    const first = project(pair, q)
    assert.deepEqual(project(pair.toReversed(), q), first)
    assert.equal(first.combinedPercent, left)
    if (b.reading.usedPercent !== used) wrongLast++
    checked++
  }
  assert.equal(checked, 576)
  assert.ok(wrongLast > 150)
})

test('read only normalized meter fields, even if the adapter carries local authentication details', () => {
  let unsafe = 0
  const row = { ...week, get credentials() { unsafe++; throw Error('unrelated') } }
  const result = mergeReadings(policy, [source([row, short])])
  assert.equal(unsafe, 0)
  assert.ok(typeof result === 'object' && result.combinedPercent === 50)
})
