import assert from 'node:assert/strict'
import test from 'node:test'
import { health } from './health.ts'
import { observeTip, type Page, type Policy, type Reader } from './observe.ts'

const build = { kind: 'check', context: 'build', producer: 'app-X' } as const
const lint = { ...build, context: 'lint' }
const deploy = { kind: 'status', context: 'deploy', producer: 'bot' } as const
const row = (rule: typeof build | typeof lint | typeof deploy, result = 'success', more = {}) =>
  ({ ...rule, sha: 'B', attempt: rule.context + '-1', order: 1, result, ...more })
const target = { repo: 'o/r', branch: 'main' }

// Recorded pages in memory. Values listed for tip and policy are returned in turn, then the last one repeats.
function fixture() {
  const f = {
    tips: ['B'] as (string | null)[], policies: [{ revision: 'p1', required: [build, lint] }] as (Policy | null)[],
    check: { '': { rows: [row(build)], next: '2' }, 2: { rows: [row(lint)] } } as Record<string, Page | null>,
    status: { '': { rows: [row(deploy)] } } as Record<string, Page | null>,
    calls: [] as string[], flaky: '', clock: 0,
  }
  const take = <T>(list: T[]) => list.length > 1 ? list.shift()! : list[0]
  const reader: Reader = {
    async tip() { f.calls.push('tip'); return take(f.tips) },
    async policy() { f.calls.push('policy'); return take(f.policies) },
    async page(kind, repo, sha, cursor = '') {
      assert.deepEqual([repo, sha], ['o/r', 'B'])
      const name = kind + cursor
      f.calls.push(name)
      if (f.flaky === name) { f.flaky = ''; throw new Error('timeout') }
      return f[kind][cursor] ?? null
    },
    now: () => ++f.clock,
  }
  return Object.assign(f, { see: (more = {}) => observeTip({ ...target, ...more }, reader) })
}
async function seen(f: ReturnType<typeof fixture>) {
  const result = await f.see()
  assert.ok(result.kind === 'observed')
  return { ...result, verdict: health(result.snapshot).verdict }
}

test('every page of one commit and policy reaches the verdict', async () => {
  const f = fixture()
  const good = await seen(f)
  assert.deepEqual([good.verdict, good.gaps, good.snapshot.tip, good.snapshot.policyRev, good.snapshot.observedAtMs], ['pass', [], 'B', 'p1', 1])
  assert.deepEqual(f.calls, ['tip', 'policy', 'check', 'check2', 'policy', 'tip'], 'statuses are not read unless required')
  f.check[2] = { rows: [row(lint, 'failure')] }
  assert.equal((await seen(f)).verdict, 'fail', 'a failure on page two is kept')
  // A pass left from the previous head is history only.
  f.check[2] = { rows: [row(lint, 'success', { sha: 'A' })] }
  assert.equal((await seen(f)).verdict, 'missing')
})

test('a tip that moves before or during the read returns no observations', async () => {
  const f = fixture()
  f.tips = ['B', 'C']
  assert.deepEqual(await f.see(), { kind: 'tipChanged', from: 'B', to: 'C' })
  f.calls.length = 0
  assert.deepEqual(await f.see({ tip: 'B' }), { kind: 'tipChanged', from: 'B', to: 'C' })
  assert.deepEqual(f.calls, ['tip'])
  f.tips = ['B']
  assert.equal((await f.see({ tip: 'B' })).kind, 'observed')
  for (const tips of [[null], ['B', null]]) {
    const started = tips[0] !== null
    f.tips = tips
    f.calls.length = 0
    assert.deepEqual(await f.see(), { kind: 'unavailable' })
    assert.equal(f.calls.includes('policy'), started, 'nothing else is read without a tip')
  }
})

test('results read across a policy change are discarded and read again a limited number of times', async () => {
  const f = fixture()
  const first = { revision: 'p1', required: [build] }, second = { revision: 'p2', required: [build, deploy] }
  f.policies = [first, second]
  const settled = await seen(f)
  assert.deepEqual([settled.snapshot.policyRev, settled.snapshot.observations.length, settled.verdict, settled.snapshot.observedAtMs], ['p2', 3, 'pass', 2])
  f.policies = [first, second, null]
  assert.deepEqual(await f.see(), { kind: 'policyUnknown' })
  f.policies = [first, null]
  assert.deepEqual(await f.see(), { kind: 'policyUnknown' })
  // The rules could not be read once at the end, then came back unchanged.
  f.policies = [first, null, null, first]
  assert.equal((await seen(f)).verdict, 'pass')
  f.policies = [first, second, first, second, first]
  f.calls.length = 0
  assert.deepEqual(await f.see(), { kind: 'policyUnknown' })
  assert.equal(f.calls.filter(call => call === 'policy').length, 4)
  // Same revision name, different rules.
  f.policies = [first, { ...second, revision: 'p1' }]
  assert.equal((await seen(f)).snapshot.required?.length, 2)
  for (const policy of [null, { revision: ' ', required: [] }]) {
    f.policies = [policy]
    assert.deepEqual(await f.see(), { kind: 'policyUnknown' })
  }
})

test('an unreadable status page keeps the green checks but proves no pass', async () => {
  const f = fixture()
  f.policies = [{ revision: 'p1', required: [build, deploy] }]
  // A check with the same name cannot stand in for the status.
  f.check[2] = { rows: [row(build, 'success', { context: 'deploy', attempt: 'd' })] }
  f.status[''] = { rows: [], next: 's2' }
  const partial = await seen(f)
  assert.deepEqual([partial.verdict, partial.gaps, partial.snapshot.observations.length], ['unknown', ['status page 2 unreadable'], 2])
  assert.equal(f.calls.filter(call => call === 'statuss2').length, 2)
  f.status.s2 = { rows: [row(deploy)] }
  assert.equal((await seen(f)).verdict, 'pass')
  f.check = { '': { rows: [row(build, 'failure')], next: '2' } }
  const early = await seen(f)
  assert.deepEqual([early.gaps, early.snapshot.observations[0].result], [['check page 2 unreadable'], 'failure'])
  f.check = { '': { rows: [row(build)], next: '2' }, 2: { rows: [] } }
  f.flaky = 'check2'
  assert.equal((await seen(f)).verdict, 'pass', 'one failed read is tried again')
})

test('a page limit, repeated cursor or changed count keeps failures and withholds a pass', async () => {
  const f = fixture()
  f.check = Object.fromEntries(Array.from({ length: 12 }, (_, i) =>
    [i ? String(i) : '', { rows: i === 9 ? [row(lint, 'failure')] : [row(build)], next: String(i + 1) }]))
  const capped = await seen(f)
  assert.deepEqual([capped.gaps, capped.snapshot.observations.at(-1)?.result, capped.verdict], [['check page limit'], 'failure', 'unknown'])
  assert.equal(f.calls.filter(call => call.startsWith('check')).length, 10)
  f.check = { '': { rows: [row(build), row(lint)], next: '2' }, 2: { rows: [], next: '2' } }
  assert.deepEqual((await seen(f)).gaps, ['check page 2 repeats'])
  for (const [totals, gaps] of [[[2, 2], []], [[3, 3], ['check count changed']], [[2, 3], ['check count changed']]] as const) {
    f.check = { '': { rows: [row(build)], next: '2', total: totals[0] }, 2: { rows: [row(build), row(lint)], total: totals[1] } }
    assert.deepEqual((await seen(f)).gaps, gaps)
  }
})

test('count each qualified attempt across pages and discard a read if its trigger policy changes', async () => {
  const trigger = { workflow: 'ci-1', event: 'push', ref: 'refs/heads/main' }
  const queued = { ...trigger, event: 'merge_group' }
  const f = fixture()
  const rule = { ...build, trigger }
  const policy = { revision: 'new', required: [rule] }
  f.policies = [{ revision: 'prior', required: [{ ...build, trigger: queued }] }, policy]
  const first = row(build, 'failure', { trigger: queued, attempt: 'queue-job' })
  f.check = { '': { rows: [first], total: 2, next: '2' },
    2: { rows: [first, row(build, 'success', { trigger })], total: 2 } }
  const result = await seen(f)
  assert.deepEqual([result.snapshot.policyRev, result.gaps, result.verdict], ['new', [], 'pass'])
  assert.equal(f.calls.filter(call => call === 'check').length, 2)
  f.check[2] = { rows: [first], total: 2 }
  assert.equal((await seen(f)).verdict, 'unknown')
})

test('changing a repeated job’s metadata cannot hide a missing attempt on another page', async () => {
  const trigger = { workflow: 'ci-1', event: 'push', ref: 'refs/heads/main' }
  const first = row(lint, 'success', { trigger })
  const current = row(build, 'success', { trigger })
  const later = row(build, 'failure', { trigger, attempt: 'build-2', order: 2 })
  for (const rule of [build, { ...build, trigger }]) {
    const f = fixture()
    f.policies = [{ revision: 'rules-1', required: [rule] }]
    for (const seenAgain of [row(lint), row(lint, 'success', { trigger: { ...trigger, event: '' } }),
      row(lint, 'success', { trigger: { ...trigger, event: 'merge_group' } })]) {
      for (const [one, two] of [[first, seenAgain], [seenAgain, first]]) {
        f.check = { '': { rows: [current, one], total: 3, next: '2' }, 2: { rows: [two], total: 3 } }
        const lost = await seen(f)
        assert.deepEqual([lost.gaps, lost.verdict], [['check count changed'], 'unknown'])
        f.check[2] = { rows: [two, later], total: 3 }
        assert.equal((await seen(f)).verdict, 'fail')
      }
    }
  }
})
