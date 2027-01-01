// The same readings go through the BO-23 model and through the real merge of Quota. All readings are made up, and no provider is asked.
// Bounds: one or two logins with readings, at most one reading of each window per login, one provider, one rank and one time.
// Every reading has a use and a reset. Without them the details of a window can differ.
// The model knows a login only from its readings. One without any is checked for Quota alone and is in no count.
// A login that names two accounts is outside them: Quota then refuses the whole request, and the model gives both pools an amount that only `view` hides.
import assert from 'node:assert/strict'
import test from 'node:test'
import { combined, decide, type Reading, type Weaker } from '../../../docs/formal/BO-23/pools.mts'
import { mergeReadings, type MeterSource } from '../accounts.ts'

const nowMs = 100, maxAgeMs = 50
type Row = [window: string, used: number | null, resetMs: number | null, observedMs: number | null, freshness: string]
/** `account` is null for an unidentified pool. With at most two logins, the accounts and the number of pools say who is together. */
type Answer = { pools: { account: string | null, left: number | null, windows: Row[] }[], total: number | null }
const sorted = (answer: Answer): Answer => ({ ...answer, pools: answer.pools.sort((a, b) => String(a.account) < String(b.account) ? -1 : 1) })

function model(readings: readonly Reading[], required: readonly string[], weaker?: Weaker): Answer {
  const pools = decide(readings, required, nowMs, maxAgeMs, weaker)
  assert(typeof pools === 'object', String(pools))
  return sorted({ total: combined(pools), pools: pools.map(({ account, left, windows }) => ({ account: account ?? null, left,
    windows: windows.map(({ window, used, resetMs, observedMs, freshness }): Row => [window, used, resetMs, observedMs, freshness]) })) })
}

function real(readings: readonly Reading[], required: readonly string[]): Answer {
  const sources = [...Map.groupBy(readings, ({ host, login }) => JSON.stringify([host, login])).values()].map((rows): MeterSource => {
    const [{ provider, host, login: alias, account: accountRef, rank }] = rows
    return { provider, host, alias, accountRef, rank, permission: 'quota:read',
      readings: rows.map(({ window: kind, used: usedPercent, resetMs, observedMs, revision }) => ({ kind, usedPercent, resetMs, observedMs, revision })) }
  })
  const result = mergeReadings({ nowMs, maxAgeMs, required: required.map(kind => ({ kind })) }, sources)
  assert(typeof result === 'object', String(result))
  return sorted({ total: result.combinedPercent, pools: result.pools.map(({ accountRef, remaining_percent: left, windows }) => ({ account: accountRef ?? null, left,
    windows: windows.map(({ kind, usedPercent, resetMs, observedMs, freshness }): Row => [kind, usedPercent, resetMs, observedMs, freshness]) })) })
}

type Login = Pick<Reading, 'host' | 'login' | 'account'>
const first = { host: 'm1', login: 'a' }, accounts = ['Q', undefined]
const ones = accounts.map((account): Login[] => [{ ...first, account }])
// The same login name at two hosts, other names at two hosts, and two logins at one host.
const twos = [{ host: 'm2', login: 'a' }, { host: 'm2', login: 'b' }, { host: 'm1', login: 'b' }].flatMap(second =>
  [['Q', 'Q'], ['Q', 'R'], ['Q', undefined], [undefined, 'Q'], [undefined, undefined]].map((pair): Login[] => [{ ...first, account: pair[0] }, { ...second, account: pair[1] }]))

type Use = Pick<Reading, 'used' | 'revision' | 'observedMs'>
// No reading, a real zero, some use, a newer reading and one that is too old.
const uses: (Use | null)[] = [null, { used: 0, revision: 5, observedMs: 90 }, { used: 36, revision: 5, observedMs: 90 }, { used: 50, revision: 6, observedMs: 95 }, { used: 20, revision: 5, observedMs: 50 }]
/** What one login read: every choice for both windows, except nothing at all. */
const read = (login: Login) => uses.flatMap(week => uses.flatMap(short => {
  const rows = [['week', week, 200], ['five hours', short, 130]] as const
  const readings = rows.flatMap(([window, use, resetMs]): Reading[] => use ? [{ provider: 'P', ...login, window, resetMs, rank: 2, ...use }] : [])
  return readings.length ? [readings] : []
}))

/** Every case of the bounds on both sides, and how many differ. `once` stops at the first difference. */
function compare(weaker?: Weaker, once = false) {
  const count = { cases: 0, unidentified: 0, known: 0, unknown: 0, differ: 0, differVerified: 0, differTotal: 0 }
  for (const required of [['week'], ['week', 'five hours']]) for (const logins of [...ones, ...twos]) {
    const [left, right] = logins.map(read)
    for (const readings of right ? left.flatMap(a => right.flatMap(b => [[...a, ...b], [...b, ...a]])) : left) {
      const said = model(readings, required, weaker), saw = real(readings, required), verified = logins.every(({ account }) => account)
      count.cases++
      if (!verified) count.unidentified++
      count[saw.total === null ? 'unknown' : 'known']++
      if (said.total !== saw.total) count.differTotal++
      try { assert.deepEqual(said, saw) } catch {
        if (!weaker) throw Error('differs: ' + JSON.stringify({ required, readings, said, saw }))
        count.differ++
        if (once) return count
        if (verified) count.differVerified++
      }
    }
  }
  return count
}

test('the model and Quota agree on each pool, its amount, its windows and the total', () => {
  assert.deepEqual(compare(), { cases: 34_656, unidentified: 20_784, known: 5_172, unknown: 29_484, differ: 0, differVerified: 0, differTotal: 0 })
})

test('a login without an account has no amount, also with a full, a zero or a newer reading', () => {
  const week: Reading = { provider: 'P', ...first, account: undefined, window: 'week', used: 36, resetMs: 200, observedMs: 90, rank: 2, revision: 5 }
  const short = { ...week, window: 'five hours', used: 50, resetMs: 130 }, both = ['week', 'five hours']
  for (const [readings, required, number] of [[[week], ['week'], 64], [[week, short], both, 50], [[{ ...week, used: 0 }], ['week'], 100], [[{ ...week, used: 40, revision: 6, observedMs: 99 }], ['week'], 60]] as const) {
    const answers = [model(readings, required), real(readings, required), model(readings, required, 'an unknown account has an amount')]
    assert.deepEqual(answers.map(({ pools, total }) => [pools.map(({ left }) => left), total]), [[[null], null], [[null], null], [[number], null]])
    // The same readings of a verified account do have that amount.
    const named = readings.map(row => ({ ...row, account: 'Q' }))
    assert.deepEqual([model(named, required), real(named, required)].map(({ pools, total }) => [pools.map(({ left }) => left), total]), [[[number], number], [[number], number]])
  }
})

test('a verified login without readings is a pool without an amount in Quota, and the model has no such input', () => {
  const required = ['week', 'five hours'], ask = { nowMs, maxAgeMs, required: required.map(kind => ({ kind })) }
  const login = { provider: 'P', host: 'm1', alias: 'a', permission: 'quota:read', rank: 2 }
  const other: MeterSource = { ...login, alias: 'b', accountRef: 'R', readings: required.map(kind => ({ kind, usedPercent: 30, resetMs: 200, observedMs: 90, revision: 5 })) }
  const answer = mergeReadings(ask, [{ ...login, accountRef: 'Q', readings: [] }, other])
  assert(typeof answer === 'object')
  assert.deepEqual([answer.pools.map(({ accountRef, remaining_percent, windows }) => [accountRef, remaining_percent, windows.map(({ freshness }) => freshness)]), answer.combinedPercent],
    [[['Q', null, ['missing', 'missing']], ['R', 70, ['fresh', 'fresh']]], null])
  assert.deepEqual(decide([], required, nowMs, maxAgeMs), [])
})

test('controls: each of these wrong models differs, and a number for an unknown account leaves every total equal', () => {
  const { differ, differVerified, differTotal } = compare('an unknown account has an amount')
  assert.deepEqual({ differ, differVerified, differTotal }, { differ: 12_012, differVerified: 0, differTotal: 0 })
  for (const weaker of ['each login is a pool', 'equal login names are one account', 'skip a missing window', 'zero use is no reading', 'the last report wins', 'ignore the revision',
    'the better report wins', 'ignore the age', 'average the windows', 'every window ever seen counts'] as const)
    assert(compare(weaker, true).differ, weaker)
})
