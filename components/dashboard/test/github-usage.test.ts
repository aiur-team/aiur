// API-18. Real admission, quota reconciler and Build meter. The store, clock, browser and GitHub replies are simulated.
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setImmediate as settled } from 'node:timers/promises'
import { planningInput, projectPlanning } from '../../build-activity-board/src/planning.ts'
import { admitCall, settleCall, type Pool, type QuotaState } from '../../github-access/src/admission.ts'
import { mergeReadings, type MeterSource } from '../../group-quota/accounts.ts'
import { snapshot } from '../examples/build/owner.mts'
import { mountBuild } from '../src/build.ts'
import { buildUsage } from '../src/build-usage.ts'
import { simulatedDOM } from './simulated-dom.ts'

const second = 1000, minute = 60 * second, hour = 60 * minute
const limits = { actorPerHour: 100, idlePerHour: 0, keepForForeground: 0 }
const names = { core: 'REST', graphql: 'GraphQL' }
// Two host errors that this trace must notice.
type Mistake = 'guess a missing reset' | 'probe for a view'
// The parts of one GitHub reply that the host reads. Reset and retry are in seconds of this trace.
type Reply = { limited?: boolean, remaining: number, reset?: number, retry?: number }

// One GitHub account with its saved ledger and readings, and one viewer with a quota:read grant.
async function fixture(t: TestContext, mistake?: Mistake) {
  const root = simulatedDOM(t), frame = await snapshot({ planningInput, projectPlanning })
  const start = frame.now, ledger = new Map<string, string>(), readings: MeterSource['readings'][number][] = []
  const counts = { decisions: 0, calls: 0, reads: 0 }
  let now = start, permission = 'quota:read'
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
    return { left: receipt.remaining }
  }
  // The host reads each reply twice: as hints for the ledger and as a dated percentage for the meter.
  function reply(pool: Pool, op: string, { limited = false, remaining, reset, retry }: Reply) {
    const resetAtMs = reset === undefined ? undefined : start + reset * second
    const retryAfterMs = retry === undefined ? undefined : retry * second
    const { kind } = settleCall({ quotaRef: 'account', op, hints: { limited, remaining, resetAtMs, retryAfterMs } }, store)
    const guess = mistake === 'guess a missing reset' ? now + hour : null
    if (kind === 'settled') readings.push({ kind: names[pool], revision: readings.length, observedMs: now,
      resetMs: resetAtMs ?? guess, usedPercent: (5000 - remaining) / 50 })
    return kind
  }

  // The viewer's access ends before either GitHub window.
  const stamp = { ...frame.stamp, expiresAtMs: start + 30 * minute }
  // The host projection uses saved readings and the grant. It never opens the ledger or asks for a call.
  function project() {
    counts.reads++
    if (mistake === 'probe for a view') send('viewer', 'core', 'view-' + counts.reads)
    const result = mergeReadings({ nowMs: now, maxAgeMs: minute, required: Object.values(names).map(kind => ({ kind })) },
      [{ provider: 'GitHub', host: 'local', alias: 'Bot', accountRef: 'private', permission, rank: 1, readings }])
    if (typeof result === 'string') return result
    const windows = result.pools[0].windows.map(({ kind, observedMs, resetMs, usedPercent, freshness }) =>
      ({ kind, observedMs, resetMs, usedPercent, freshness }))
    return { stamp, expiresAtMs: stamp.expiresAtMs, accounts: [{ type: 'api' as const, provider: 'GitHub', alias: 'Bot', windows }] }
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
  let view = mount()
  await settled()

  // Build moves the panel to the top. The simulated page then lists it in both places.
  const text = (name: string) => [...new Set(root.querySelectorAll('.' + name))].map(item => item.textContent)
  // What the viewer can read for each window: balance, reset and date.
  const meter = () => text('ax-acc').map((date, i) => [text('ax-pc')[i], text('ax-rs')[i], date].join(' | '))
  // Repaint, open, hide and mount again, each counted apart. None may decide, call or change the ledger.
  async function look() {
    const reads: Record<string, number> = {}
    async function step(name: string, act: () => void) {
      const before = { ...counts }, saved = [...ledger]
      act()
      await settled()
      assert.deepEqual({ ...counts, reads: 0 }, { ...before, reads: 0 }, name + ' spends nothing')
      assert.deepEqual([...ledger], saved, name)
      reads[name] = counts.reads - before.reads
    }
    await step('repaint', () => assert(view.refresh()))
    await step('open', () => root.querySelector('.ax-uh')?.dispatchEvent(new Event('click')))
    await step('hide and show', () => {
      for (const hidden of [true, false]) {
        Object.assign(document, { hidden, visibilityState: hidden ? 'hidden' : 'visible' })
        document.dispatchEvent(new Event('visibilitychange'))
      }
    })
    await step('mount again', () => { view.dispose(); view = mount() })
    assert.deepEqual(reads, { repaint: 1, open: 0, 'hide and show': 0, 'mount again': 1 })
    return meter()
  }
  return { counts, send, reply, look, meter, text, at: (seconds: number) => { now = start + seconds * second },
    allow: (value: boolean) => { permission = value ? 'quota:read' : 'none' } }
}

// GraphQL is spent until second 2400. The first REST reply reports 4,999 left and no reset.
async function missingReset(t: TestContext, mistake?: Mistake) {
  const f = await fixture(t, mistake)
  assert.deepEqual(f.send('A', 'graphql', 'g1'), { left: undefined })
  assert.equal(f.reply('graphql', 'g1', { limited: true, remaining: 0, reset: 2400 }), 'settled')
  assert.deepEqual(f.send('A', 'core', 'c1'), { left: undefined })
  assert.equal(f.reply('core', 'c1', { remaining: 4999 }), 'settled')
  f.at(5)
  assert.deepEqual(await f.look(), ['0% left | 39m ↻ | Bot · GraphQL · fresh · 5s ago',
    'unknown | reset unknown | Bot · REST · unknown · 5s ago'])
  return f
}

// A's recovery read has no reply for a minute, so B may send one. Then A's reply arrives with a reset.
async function recovered(t: TestContext) {
  const f = await missingReset(t)
  assert.deepEqual(f.send('A', 'core', 'c2'), { left: undefined })
  assert.deepEqual([f.send('B', 'core', 'c3'), f.send('C', 'core', 'c4')], [['unknown 65'], ['unknown 65']])
  assert.equal(f.counts.calls, 3, 'one recovery read is out')
  f.at(65)
  assert.deepEqual(f.send('B', 'core', 'c3'), { left: undefined })
  assert.deepEqual(f.send('C', 'core', 'c4'), ['unknown 125'])
  assert.equal((await f.look())[1], 'unknown | reset unknown | Bot · REST · unknown · 1m ago', 'an old unknown keeps its date')
  f.at(70)
  assert.equal(f.reply('core', 'c2', { remaining: 4000, reset: 3600 }), 'settled')
  assert.equal(f.reply('core', 'c2', { remaining: 4500, reset: 3600 }), 'duplicate')
  return f
}

test('A missing reset stays a dated unknown. One late reply restores the meter and the next admission', async t => {
  const f = await recovered(t)
  assert.deepEqual(await f.look(), ['0% left | 38m ↻ | Bot · GraphQL · stale · 1m ago',
    '80% left | 58m ↻ | Bot · REST · fresh · 0s ago'])
  // B's read is still out and C takes one, so the ledger offers two less than GitHub reported.
  assert.deepEqual(f.send('C', 'core', 'c4'), { left: 3998 })
  assert.deepEqual(f.send('C', 'graphql', 'g2'), ['pool 2400'], 'GraphQL stays on hold')
  assert.equal(f.counts.calls, 5)
})

test('A shared cooldown holds both pools for every client. A spent pool holds only itself', async t => {
  const f = await recovered(t)
  f.at(80)
  assert.equal(f.reply('core', 'c3', { limited: true, remaining: 3990, reset: 3600, retry: 120 }), 'settled')
  const { calls } = f.counts
  assert.deepEqual(f.send('C', 'core', 'c5'), ['cooldown 200'])
  assert.deepEqual(f.send('C', 'graphql', 'g2'), ['cooldown 200', 'pool 2400'])
  assert.equal(f.counts.calls, calls)
  assert.equal((await f.look())[1], '79.8% left | 58m ↻ | Bot · REST · fresh · 0s ago', 'a balance, not permission')
  assert.deepEqual(f.send('C', 'core', 'o1', 'another account'), { left: undefined })
  f.at(200)
  assert.equal((await f.look())[1], '79.8% left | 56m ↻ | Bot · REST · stale · 2m ago')
  assert.deepEqual(f.send('C', 'core', 'c5'), { left: 3989 }, 'a stale meter does not hold a call')
  assert.deepEqual(f.send('C', 'graphql', 'g2'), ['pool 2400'])
  f.at(2400)
  assert.deepEqual(f.send('C', 'graphql', 'g2'), { left: undefined })
})

test('Age alone reads nothing. A revoked grant hides every reading until it returns', async t => {
  const f = await recovered(t)
  const shown = await f.look(), before = { ...f.counts }
  f.at(400)
  await settled()
  assert.deepEqual([f.meter(), f.counts], [shown, before])
  f.allow(false)
  assert.deepEqual([await f.look(), f.text('ax-no')], [[], ['Usage locked']])
  f.allow(true)
  assert.equal((await f.look())[1], '80% left | 53m ↻ | Bot · REST · stale · 5m ago')
  assert.deepEqual({ ...f.counts, reads: 0 }, { ...before, reads: 0 })
})

test('Two host mistakes fail the same trace', async t => {
  await assert.rejects(missingReset(t, 'guess a missing reset'), /100% left/)
  // The first view takes the only recovery read, so client A cannot start.
  await assert.rejects(missingReset(t, 'probe for a view'), /unknown 60/)
})
