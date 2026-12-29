// API-18 and API-04. Real admission, quota reconciler and Build meter. The store, clock, browser and GitHub replies are simulated.
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setImmediate as settled } from 'node:timers/promises'
import { planningInput, projectPlanning } from '../../build-activity-board/src/planning.ts'
import { admitCall, settleCall, type Pool, type QuotaState } from '../../github-access/src/admission.ts'
import { mergeReadings, type MeterSource } from '../../group-quota/accounts.ts'
import { snapshot } from '../examples/build/owner.mts'
import { mountBuild } from '../src/build.ts'
import { buildUsage, type UsageSample } from '../src/build-usage.ts'
import { simulatedDOM } from './simulated-dom.ts'

const second = 1000, minute = 60 * second, hour = 60 * minute
const limits = { actorPerHour: 100, idlePerHour: 0, keepForForeground: 0 }
const names = { core: 'REST', graphql: 'GraphQL' }
// The parts of one GitHub reply that the host reads. Reset and retry are in seconds of this trace.
type Reply = { limited?: boolean, limit: number, remaining: number, reset?: number, retry?: number }

// One GitHub account with its saved ledger and readings, and one viewer with a quota:read grant.
async function fixture(t: TestContext, guessReset: boolean) {
  const root = simulatedDOM(t), frame = await snapshot({ planningInput, projectPlanning })
  const start = frame.now, ledger = new Map<string, string>(), readings: MeterSource['readings'][number][] = []
  const counts = { decisions: 0, calls: 0, reads: 0 }, sent = new Map<string, Pool>()
  let now = start, permission = 'quota:read', probing = false, pausedUntil: number | undefined
  let change = (sample: UsageSample) => sample
  const store = {
    // Kept as text, so each decision acts like a new process.
    transact<T>(quotaRef: string, decide: (state: QuotaState, nowMs: number) => T) {
      counts.decisions++
      const state: QuotaState = JSON.parse(ledger.get(quotaRef) ?? '{"cooldownUntilMs":0,"windows":{},"debits":[]}')
      const result = decide(state, now)
      ledger.set(quotaRef, JSON.stringify(state))
      return result
    },
  }
  // A call goes out only after admission. The answer is what is left, or each cause with the second it ends.
  function send(actor: string, pool: Pool, op: string, quotaRef = 'account') {
    const receipt = admitCall({ quotaRef, op, actor, pool, units: 1, background: false, limits }, store)
    if (receipt.kind === 'deferred') return receipt.causes.map(({ cause, untilMs }) => cause + ' ' + (untilMs - start) / second)
    if (receipt.kind !== 'admitted') return receipt.kind
    counts.calls++
    sent.set(op, pool)
    return { left: receipt.remaining }
  }
  // The host reads each reply twice: as hints for the ledger and as a dated percentage for the meter of the pool it called.
  function reply(op: string, { limited = false, limit, remaining, reset, retry }: Reply) {
    const pool = sent.get(op)
    if (!pool) assert.fail('No such call')
    const resetAtMs = reset === undefined ? undefined : start + reset * second
    const retryAfterMs = retry === undefined ? undefined : retry * second
    const result = settleCall({ quotaRef: 'account', op, hints: { limited, remaining, resetAtMs, retryAfterMs } }, store)
    if (result.kind !== 'settled') return result.kind
    // The broker returns the shared deadline with any reply. A later one replaces it.
    if (result.cooldownUntilMs) pausedUntil = Math.max(pausedUntil ?? 0, result.cooldownUntilMs)
    readings.push({ kind: names[pool], revision: readings.length, observedMs: now,
      resetMs: resetAtMs ?? (guessReset ? now + hour : null), usedPercent: 100 * (limit - remaining) / limit })
    return result.kind
  }

  // The viewer's access ends before either GitHub window.
  const stamp = { ...frame.stamp, expiresAtMs: start + 30 * minute }
  // The host projection uses saved readings and the grant. It never opens the ledger or asks for a call.
  function project() {
    counts.reads++
    if (probing) send('viewer', 'core', 'view-' + counts.reads)
    const result = mergeReadings({ nowMs: now, maxAgeMs: minute, required: Object.values(names).map(kind => ({ kind })) },
      [{ provider: 'GitHub', host: 'local', alias: 'Bot', accountRef: 'private', permission, rank: 1, readings }])
    if (typeof result === 'string') return result
    const windows = result.pools[0].windows.map(({ kind, observedMs, resetMs, usedPercent, freshness }) =>
      ({ kind, observedMs, resetMs, usedPercent, freshness }))
    return change({ stamp, expiresAtMs: stamp.expiresAtMs, accounts: [{ type: 'api', provider: 'GitHub', alias: 'Bot', windows,
      ...(pausedUntil !== undefined && { cooldownUntilMs: pausedUntil }) }] })
  }
  const life = new AbortController(), usage = buildUsage(project)
  t.after(() => life.abort())
  function mount() {
    const view = mountBuild(root as unknown as HTMLElement, {
      path: '/build', view: 'Kanban', signal: life.signal, binding: frame.binding,
      now: () => now, current: () => stamp, panels: { usage },
      read(filter) {
        const answer = frame.answers.find(({ result }) => result.kind === 'ready' &&
          JSON.stringify(result.state.scope) === JSON.stringify(filter))
        return answer ? { ...answer, stamp } : null
      },
    })
    if (view === 'invalidRoute') assert.fail('Invalid mount')
    return view
  }
  // Every saved charge: who pays, the units, whether its reply came and when its known window resets.
  const debits = () => (JSON.parse(ledger.get('account')!) as QuotaState).debits.map(({ op, actor, units, settled, windowMs }) =>
    [op, actor, units, settled ? 'done' : 'out', windowMs && (windowMs - start) / second])
  let view = mount()
  await settled()

  // Build moves the panel to the top. The simulated page then lists it in both places.
  const text = (name: string) => [...new Set(root.querySelectorAll('.' + name))].map(item => item.textContent)
  // What the viewer can read for each window: balance, reset and date.
  const meter = () => text('ax-acc').map((date, i) => [text('ax-pc')[i], text('ax-rs')[i], date].join(' | '))
  // The accessible name of each reading.
  const spoken = () => [...new Set(root.querySelectorAll('.ax-ln'))].map(row => row.getAttribute('aria-label')!)
  const heading = () => root.querySelector('.api')?.querySelector('.ax-uh')
  const summary = () => heading()?.children[0].textContent
  // The pause is visible once, in the closed heading and in the accessible name of each reading.
  function shows(expected: string[] | 'Usage locked' | 'Usage unavailable', when: string, pause = '') {
    if (typeof expected !== 'string') {
      assert.deepEqual([meter(), text('ax-no')], [expected, ['No models observed']], when)
      assert.deepEqual(text('ax-hold'), pause ? ['Bot · ' + pause] : [], when)
      assert.equal(summary(), pause ? '1 of 1 account paused' : '1 API', when)
      return assert(spoken().every(name => (/calls paused.*/.exec(name)?.[0] ?? '') === pause), when + ' accessible name')
    }
    const page = root.all().map(item => [item.textContent, item.title, ...item.attrs.values()].join(' ')).join('\n')
    assert.deepEqual([text('ax-no'), meter(), heading()], [[expected], [], undefined], when)
    assert.doesNotMatch(page, /\bBot\b|% left|reset unknown| ago|paused/, when)
  }
  // Repaint, open, hide and mount again. Check the page after each one. None may decide, call or change the ledger.
  async function look(expected: Parameters<typeof shows>[0], pause?: string) {
    const reads: Record<string, number> = {}
    async function step(name: string, act: () => void) {
      const before = { ...counts }, saved = [...ledger]
      act()
      await settled()
      assert.deepEqual({ ...counts, reads: 0 }, { ...before, reads: 0 }, name + ' spends nothing')
      assert.deepEqual([...ledger], saved, name)
      reads[name] = counts.reads - before.reads
      shows(expected, name, pause)
    }
    await step('repaint', () => assert(view.refresh()))
    if (typeof expected !== 'string') {
      const expanded = () => heading()?.attrs.get('aria-expanded')
      assert.equal(expanded(), 'false')
      await step('open', () => heading()!.dispatchEvent(new Event('click')))
      assert.equal(expanded(), 'true')
      assert.equal(reads.open, 0)
    }
    await step('hide and show', () => {
      for (const hidden of [true, false]) {
        Object.assign(document, { hidden, visibilityState: hidden ? 'hidden' : 'visible' })
        document.dispatchEvent(new Event('visibilitychange'))
      }
    })
    await step('mount again', () => { view.dispose(); view = mount() })
    assert.deepEqual([reads.repaint, reads['hide and show'], reads['mount again']], [1, 0, 1])
  }
  async function repaint() {
    assert(view.refresh())
    await settled()
  }
  return { counts, debits, text, spoken, summary, repaint, send, reply, look, shows,
    asOfMs: () => now, at: (seconds: number) => { now = start + seconds * second },
    allow: (value: boolean) => { permission = value ? 'quota:read' : 'none' }, probe: () => { probing = true },
    alter: (edit: typeof change) => { change = edit } }
}

const spent = (left: string, age: string) => '0% left | ' + left + ' ↻ | Bot · GraphQL · ' + age
const unknown = (age: string) => 'unknown | reset unknown | Bot · REST · unknown · ' + age
const rest = (balance: string, left: string, age: string) => balance + '% left | ' + left + ' ↻ | Bot · REST · ' + age

// GraphQL is spent until second 2400. The first REST reply reports 7,999 of 8,000 left and no reset.
async function missingReset(t: TestContext, guessReset = false) {
  const f = await fixture(t, guessReset)
  assert.deepEqual(f.send('A', 'graphql', 'g1'), { left: undefined })
  assert.equal(f.reply('g1', { limited: true, limit: 5000, remaining: 0, reset: 2400 }), 'settled')
  assert.deepEqual(f.send('A', 'core', 'c1'), { left: undefined })
  assert.equal(f.reply('c1', { limit: 8000, remaining: 7999 }), 'settled')
  f.at(5)
  return f
}
const early = [['g1', 'A', 1, 'done', undefined], ['c1', 'A', 1, 'done', undefined], ['c2', 'A', 1, 'done', undefined]]
const first = [spent('39m', 'fresh · 5s ago'), unknown('5s ago')]

// A's recovery read has no reply for a minute, so B may send one. Then A's reply arrives with a reset.
async function recovered(t: TestContext) {
  const f = await missingReset(t)
  await f.look(first)
  assert.deepEqual(f.send('A', 'core', 'c2'), { left: undefined })
  assert.deepEqual([f.send('B', 'core', 'c3'), f.send('C', 'core', 'c4')], [['unknown 65'], ['unknown 65']])
  assert.equal(f.counts.calls, 3, 'one recovery read in these 60 seconds')
  f.at(65)
  assert.deepEqual(f.send('B', 'core', 'c3'), { left: undefined })
  assert.deepEqual(f.send('C', 'core', 'c4'), ['unknown 125'])
  // An old unknown keeps its date.
  await f.look([spent('38m', 'stale · 1m ago'), unknown('1m ago')])
  f.at(70)
  assert.equal(f.reply('c2', { limit: 8000, remaining: 6400, reset: 3600 }), 'settled')
  assert.equal(f.reply('c2', { limit: 8000, remaining: 7200, reset: 3600 }), 'duplicate')
  await f.look([spent('38m', 'stale · 1m ago'), rest('80', '58m', 'fresh · 0s ago')])
  return f
}

test('A missing reset stays a dated unknown. One late reply restores the meter and the next admission', async t => {
  const f = await recovered(t)
  // B's read is still out and C takes one, so the ledger offers two less than GitHub reported.
  assert.deepEqual(f.send('C', 'core', 'c4'), { left: 6398 })
  assert.deepEqual(f.send('C', 'graphql', 'g2'), ['pool 2400'], 'GraphQL stays on hold')
  // One charge for each call that went out. Waiting, viewing and asking again add none.
  const charges = [...early, ['c3', 'B', 1, 'out', undefined], ['c4', 'C', 1, 'out', 3600]]
  assert.deepEqual(f.debits(), charges)
  assert.deepEqual([f.send('B', 'core', 'c3'), f.send('C', 'core', 'c4')], ['duplicate', 'duplicate'])
  assert.deepEqual([f.debits(), f.counts.calls], [charges, 5])
  // Two replies at the same time stay unknown if one has no reset, even if the other was saved later.
  f.at(71)
  assert.equal(f.reply('c3', { limit: 8000, remaining: 6395 }), 'settled')
  assert.equal(f.reply('c4', { limit: 8000, remaining: 6390, reset: 3600 }), 'settled')
  await f.look([spent('38m', 'stale · 1m ago'), unknown('0s ago')])
  assert.deepEqual(f.send('C', 'core', 'c5'), { left: 6389 })
  f.at(72)
  assert.equal(f.reply('c5', { limit: 8000, remaining: 6389, reset: 3600 }), 'settled')
  await f.look([spent('38m', 'stale · 1m ago'), rest('79.9', '58m', 'fresh · 0s ago')])
})

test('A shared cooldown holds both pools for every client. A spent pool holds only itself', async t => {
  const f = await recovered(t)
  f.at(80)
  assert.equal(f.reply('c3', { limited: true, limit: 8000, remaining: 6390, reset: 3600, retry: 120 }), 'settled')
  const { calls } = f.counts
  assert.deepEqual(f.send('C', 'core', 'c5'), ['cooldown 200'])
  assert.deepEqual(f.send('C', 'graphql', 'g2'), ['cooldown 200', 'pool 2400'])
  const charges = [...early, ['c3', 'B', 1, 'done', undefined]]
  assert.deepEqual([f.debits(), f.counts.calls], [charges, calls])
  // The balance stays. The pause next to it says why no call starts.
  await f.look([spent('38m', 'stale · 1m ago'), rest('79.9', '58m', 'fresh · 0s ago')], 'calls paused · 2m left')
  f.at(139)
  await f.look([spent('37m', 'stale · 2m ago'), rest('79.9', '57m', 'fresh · 59s ago')], 'calls paused · 61s left')
  f.at(141)
  await f.look([spent('37m', 'stale · 2m ago'), rest('79.9', '57m', 'stale · 1m ago')], 'calls paused · 59s left')
  f.at(199.5)
  await f.look([spent('36m', 'stale · 3m ago'), rest('79.9', '56m', 'stale · 1m ago')], 'calls paused · 1s left')
  assert.deepEqual(f.send('C', 'core', 'o1', 'another account'), { left: undefined })
  f.at(200)
  await f.look([spent('36m', 'stale · 3m ago'), rest('79.9', '56m', 'stale · 2m ago')])
  assert.deepEqual(f.send('C', 'core', 'c5'), { left: 6389 }, 'a stale meter does not hold a call')
  assert.deepEqual(f.debits(), [...charges, ['c5', 'C', 1, 'out', 3600]], 'the retry adds one charge')
  assert.deepEqual(f.send('C', 'graphql', 'g2'), ['pool 2400'])
  f.at(2400)
  assert.deepEqual(f.send('C', 'graphql', 'g2'), { left: undefined })
})

// Only the simulated quota:read permission changes. A host that loses all access ends Build and returns with a new epoch.
test('Age alone reads nothing. Without quota:read every reading is hidden until the permission returns', async t => {
  const f = await recovered(t), before = { ...f.counts }
  f.at(400)
  await settled()
  f.shows([spent('38m', 'stale · 1m ago'), rest('80', '58m', 'fresh · 0s ago')], 'nothing repaints')
  assert.deepEqual(f.counts, before)
  f.allow(false)
  await f.look('Usage locked')
  f.allow(true)
  await f.look([spent('33m', 'stale · 6m ago'), rest('80', '53m', 'stale · 5m ago')])
  assert.deepEqual({ ...f.counts, reads: 0 }, { ...before, reads: 0 })
})

test('A refusal without a reset pauses REST too, before any REST reading exists', async t => {
  const f = await fixture(t, false)
  f.send('A', 'graphql', 'g1')
  assert.equal(f.reply('g1', { limited: true, limit: 5000, remaining: 0 }), 'settled')
  assert.deepEqual(f.send('B', 'core', 'c1'), ['cooldown 60'])
  const rows = ['unknown | reset unknown | Bot · GraphQL · unknown · 0s ago', 'unknown | not observed | Bot · REST · unavailable · age unknown']
  await f.look(rows, 'calls paused · 60s left')
})

test('A pause belongs to one API account. A wrong, foreign or hidden one shows nothing', async t => {
  const f = await recovered(t)
  f.at(80)
  f.reply('c3', { limited: true, limit: 8000, remaining: 6390, reset: 3600, retry: 120 })
  const rows = [spent('38m', 'stale · 1m ago'), rest('79.9', '58m', 'fresh · 0s ago')], pause = 'calls paused · 2m left'
  await f.look(rows, pause)
  const pair = (deadline: (first?: number) => number | undefined, first = (until?: number) => until) => f.alter(sample => {
    const [bot] = sample.accounts, until = bot.cooldownUntilMs
    return { ...sample, accounts: [{ ...bot, cooldownUntilMs: first(until) },
      { ...bot, alias: 'Other', cooldownUntilMs: deadline(until) }] }
  })
  pair(until => until)
  await f.repaint()
  assert.deepEqual([f.summary(), f.text('ax-hold')], ['2 of 2 accounts paused', ['Bot · ' + pause, 'Other · ' + pause]])
  pair(() => undefined, () => 0)
  await f.repaint()
  assert.deepEqual([f.summary(), f.text('ax-hold')], ['1 API', []])
  pair(() => undefined)
  await f.repaint()
  assert.equal(f.summary(), '1 of 2 accounts paused')
  assert.deepEqual([f.text('ax-hold'), f.spoken().map(name => [/Bot|Other/.exec(name)![0], name.includes('paused')])],
    [['Bot · ' + pause], [['Bot', true], ['Other', false], ['Bot', true], ['Other', false]]])
  f.alter(sample => ({ ...sample, accounts: sample.accounts.map(({ cooldownUntilMs, ...account }) => account) }))
  await f.look(rows)
  // The broker saves zero when nothing is paused.
  f.alter(sample => ({ ...sample, accounts: [{ ...sample.accounts[0], cooldownUntilMs: 0 }] }))
  await f.look(rows)
  for (const cooldownUntilMs of [NaN, Infinity, -1, 1.5, null, 'soon'] as number[]) {
    f.alter(sample => ({ ...sample, accounts: [{ ...sample.accounts[0], cooldownUntilMs }] }))
    await f.look('Usage unavailable')
  }
  f.alter(sample => ({ ...sample, accounts: [{ ...sample.accounts[0], type: 'model' }] }))
  await f.look('Usage unavailable')
  f.alter(sample => ({ ...sample, stamp: { ...sample.stamp, account: 'someone else' } }))
  await f.look('Usage unavailable')
  f.alter(sample => sample)
  f.allow(false)
  await f.look('Usage locked')
  f.allow(true)
  await f.look(rows, pause)
})

test('A pause never looks shorter than it is, also after a day', async t => {
  const f = await missingReset(t), { asOfMs } = f
  const hours = 3600, day = 24 * hours
  for (const [seconds, shown] of [[0, ''], [0.001, '1s'], [59, '59s'], [60, '60s'], [119, '119s'], [119.001, '2m'], [120, '2m'],
    [120.001, '3m'], [hours - 60, '59m'], [hours - 59, '1h 00m'], [hours + 1, '1h 01m'], [day - 60, '23h 59m'], [day - 59, '1d'],
    [day, '1d'], [day + 1, '1d 1h'], [day + 59 * 60, '1d 1h'], [day + hours, '1d 1h'], [day + hours + 1, '1d 2h'],
    [2 * day - 1, '2d'], [2 * day, '2d']] as const) {
    f.alter(sample => ({ ...sample, accounts: [{ ...sample.accounts[0], cooldownUntilMs: asOfMs() + seconds * second }] }))
    await f.repaint()
    assert.deepEqual(f.text('ax-hold'), shown ? ['Bot · calls paused · ' + shown + ' left'] : [], String(seconds))
    assert.equal(f.text('ax-rs')[0], '39m ↻', 'a reset keeps its own rounding')
  }
})

test('Two host mistakes fail the same trace', async t => {
  await assert.rejects((await missingReset(t, true)).look(first), /100% left/)
  const f = await missingReset(t)
  await f.look(first)
  f.probe()
  await assert.rejects(f.look(first), /repaint spends nothing/)
  assert.deepEqual(f.send('A', 'core', 'c2'), ['unknown 65'], 'the repaint took the recovery read')
})
