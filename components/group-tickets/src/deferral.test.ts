import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { story } from '../examples/deferral.mts'
import { decide, type DeferralEnd } from './decide.ts'
import { checkDeferrals, deferTicket, type DeferralAuthority, type DeferralJournal } from './deferral.ts'
import { mayStartStep, reconcileTicket, type TicketJournal } from './reconcile.ts'

// Simulated: one serial ticket store with its queue rank and grant, and the owners that look up releases, landings and answers.
const target = { scope: 'team/repo', ref: 'T', generation: '3', actor: 'planner' }
const minute = 60_000, release5 = { kind: 'release', target: 'prod', release: '5' } as const
const wanted = { ...target, key: 'K', revision: 'r1', reason: 'needs release 5', reviewAtMs: 1e9, end: release5 }

function world() {
  const work = (id: string) => ({ id, prerequisiteCoverage: 'complete' as const, prerequisites: [] })
  const state: DeferralJournal & TicketJournal = {
    scope: 'team/repo', ref: 'T', generation: '3', revision: 'r1', atMs: 1_000, attempt: null, publishedHead: null,
    evidence: { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'self', ready: true, automatic: true,
      granted: true, competingOffer: false, labels: [], steps: [work('build'), work('docs')], children: [], prs: [], proof: null },
    holds: {}, receipts: new Map(), notifications: new Map(), deferrals: [], deferralReceipts: new Map(), priority: { rank: 3, decision: 'p1' },
  }
  const facts = new Set<string>(), asked: string[] = []
  const w = {
    state, facts, asked, lose: false, next: 1 as number | null, before: () => {},
    grant: { ...target, actions: ['defer', 'end'], expiresAtMs: 1e12 } as Parameters<Parameters<DeferralAuthority['transact']>[1]>[1],
    authority: { transact(_, apply) {
      w.before()
      const draft = structuredClone(w.state), answer = apply(draft, w.grant, w.next === null ? null : 'v' + ++w.next)
      w.state = draft
      if (w.lose) throw Error('lost reply after commit')
      return answer
    } } satisfies DeferralAuthority as DeferralAuthority,
    /** An owner answers only for the exact end that it is asked about. */
    async observe(end: DeferralEnd): Promise<{ end: DeferralEnd, receipt: string } | null> {
      asked.push(JSON.stringify(end))
      return facts.has(JSON.stringify(end)) ? { end, receipt: 'seen' } : null
    },
    happens: (end: DeferralEnd) => { facts.add(JSON.stringify(end)) },
    defer: (changes: object = {}) => deferTicket({ ...wanted, revision: w.state.revision, ...changes }, w.authority),
    check: (settings = {}) => checkDeferrals(target, { observe: end => w.observe(end), ...settings }, w.authority),
    /** The simulated queue owns the rank. One version moves the ticket once, and only under the same decision. */
    moved: new Set<string>(),
    queue(result: Awaited<ReturnType<typeof checkDeferrals>>) {
      const restore = 'restore' in result ? result.restore : undefined
      if (!restore || w.moved.has(restore.version) || restore.decision !== w.state.priority.decision) return
      w.moved.add(restore.version)
      w.state.priority.rank = restore.rank
    },
    held: () => w.state.deferrals.map(({ version }) => version),
  }
  return w
}

test('the exact release ends the hold at the next catch-up, once, at the old priority, and starts nobody', async () => {
  const w = world()
  assert.deepEqual([w.defer(), w.state.revision], [{ status: 'held', version: 'v2' }, 'v2'])
  // The queue moves held work down. Nobody decided on it.
  w.state.priority.rank = 90
  w.happens({ kind: 'release', target: 'staging', release: '5' })
  w.happens({ kind: 'release', target: 'prod', release: '4' })
  const waits = await w.check()
  assert.deepEqual(waits, { status: 'checked', ended: [], waiting: [{ version: 'v2', state: 'not yet' }], nextCheckAtMs: 1_000 + 5 * minute })
  assert.equal(decide(w.state).action, 'none')
  // The right release goes live. Its event is missed, and the agent is gone. Only the stored state is left.
  w.happens(release5)
  w.state = structuredClone(w.state)
  w.state.atMs = 1_000 + 5 * minute
  const restore = { version: 'v2', rank: 3, decision: 'p1' }, found = await w.check()
  assert.deepEqual(found, { status: 'checked', ended: ['v2'], waiting: [], restore })
  w.queue(found)
  assert.deepEqual([w.held(), w.state.priority, w.state.evidence.attempt, w.state.attempt], [[], { rank: 3, decision: 'p1' }, 'none', null])
  assert.equal(decide(w.state).action, 'start')
  // A request that was prepared before the hold ended is stale now.
  assert.notEqual(w.state.revision, 'v2')
  // The event arrives after all, twice. A later rank stays.
  w.state.priority.rank = 7
  const after = structuredClone(w.state)
  for (let i = 0; i < 2; i++) {
    const again = await w.check()
    assert.deepEqual(again, { status: 'checked', ended: [], waiting: [], restore })
    w.queue(again)
  }
  assert.deepEqual(w.state, after)
  // A late retry of the old request finds its receipt and holds nothing again.
  assert.deepEqual([w.defer({ revision: 'r1' }), w.held()], [{ status: 'recovered', version: 'v2' }, []])
})

test('each kind of end needs its exact revision', async () => {
  const cases: [DeferralEnd, DeferralEnd[]][] = [
    [release5, [{ ...release5, target: 'staging' }, { ...release5, release: '6' }]],
    [{ kind: 'landing', target: 'team/repo:main', pull: '8', head: 'h1' }, [{ kind: 'landing', target: 'team/repo:next', pull: '8', head: 'h1' },
      { kind: 'landing', target: 'team/repo:main', pull: '8', head: 'h2' }, { kind: 'landing', target: 'team/repo:main', pull: '9', head: 'h1' }]],
    [{ kind: 'answer', request: 'q', revision: 2, choice: 'go' }, [{ kind: 'answer', request: 'q', revision: 1, choice: 'go' },
      { kind: 'answer', request: 'q', revision: 2, choice: 'wait' }, { kind: 'answer', request: 'other', revision: 2, choice: 'go' }]],
  ]
  for (const [end, wrong] of cases) {
    const w = world()
    w.defer({ end })
    // Also an owner that answers about something else proves nothing.
    for (const other of [...wrong, { kind: 'date', atMs: 1 } as const]) {
      w.observe = async () => ({ end: other, receipt: 'seen' })
      assert.deepEqual([(await w.check()).status, w.held()], ['checked', ['v2']], JSON.stringify(other))
    }
    for (const receipt of ['', ' ', undefined]) {
      w.observe = async () => ({ end, receipt: receipt as string })
      await w.check()
      assert.deepEqual(w.held(), ['v2'])
    }
    w.observe = async () => ({ end, receipt: 'seen' })
    await w.check()
    assert.deepEqual(w.held(), [])
  }
  // A date needs only the clock of the store, and brings the next check forward.
  const w = world()
  w.defer({ end: { kind: 'date', atMs: 5_000 } })
  assert.deepEqual(await w.check(), { status: 'checked', ended: [], waiting: [{ version: 'v2', state: 'not yet' }], nextCheckAtMs: 5_000 })
  w.state.atMs = 5_000
  assert.deepEqual([(await w.check()).status, w.held(), w.asked], ['checked', [], []])
})

test('an unread fact keeps only its own hold, and the check is asked for again', async () => {
  const w = world(), landing = { kind: 'landing', target: 'team/repo:main', pull: '8', head: 'h' } as const
  w.defer()
  w.defer({ key: 'L', end: landing, step: 'docs' })
  w.happens(landing)
  const { observe } = w
  w.observe = async end => { if (end.kind === 'release') throw Error('offline'); return observe(end) }
  assert.deepEqual(await w.check({ catchUpMs: minute }),
    { status: 'checked', ended: ['v3'], waiting: [{ version: 'v2', state: 'unknown' }], nextCheckAtMs: 1_000 + minute })
  assert.deepEqual([...w.state.deferralReceipts.values()].map(({ ended }) => !!ended), [false, true])
  for (const catchUpMs of [0, -1, NaN, 1.5]) assert.deepEqual(await w.check({ catchUpMs }), { status: 'withheld' })
})

test('only the named version is renewed, and a late reply about the old one clears nothing', async () => {
  const w = world(), release6 = { ...release5, release: '6' }
  w.defer()
  const { observe } = w
  // While release 5 is looked up, the hold is renewed: first to release 6, then to the same release again.
  for (const [i, end] of [release6, release5].entries()) {
    w.observe = async asked => {
      assert.deepEqual(w.defer({ key: 'N' + i, end, replaces: w.held()[0] }).status, 'held')
      return { end: asked, receipt: 'seen' }
    }
    const [old] = w.held()
    assert.deepEqual((await w.check()).status, 'checked')
    assert.equal(w.held().length, 1)
    assert.notEqual(w.held()[0], old)
  }
  w.observe = observe
  assert.deepEqual(w.defer({ key: 'late', replaces: 'v2' }), { status: 'withheld' })
  assert.deepEqual(w.defer({ key: 'scope', replaces: w.held()[0], step: 'docs' }), { status: 'withheld' })
  // Another person renews it only with the right to end it.
  w.grant = { ...w.grant!, actor: 'other', actions: ['defer'] }
  assert.deepEqual(w.defer({ key: 'other', actor: 'other', replaces: w.held()[0] }), { status: 'withheld' })
  w.grant.actions = ['defer', 'end']
  assert.equal(w.defer({ key: 'other', actor: 'other', replaces: w.held()[0] }).status, 'held')
})

test('the old priority returns with the last hold and never replaces a later decision', async () => {
  const w = world(), done = { kind: 'date', atMs: 2_000 } as const
  w.defer()
  w.state.priority.rank = 90
  // The second hold starts after the move down, and still knows the old rank.
  w.defer({ key: 'D', end: done })
  w.defer({ key: 'R', replaces: 'v2' })
  assert.deepEqual(w.held(), ['v3', 'v4'])
  w.state.atMs = 2_000
  assert.equal('restore' in await w.check(), false)
  w.happens(release5)
  // This proposal gets lost. A new hold still knows the rank, and the proposal of its own end names its own version.
  await w.check()
  assert.equal(w.state.priority.rank, 90)
  // Only the hold that ended last carries the rank, not the one that ended before it.
  assert.deepEqual([...w.state.deferralReceipts.values()].filter(({ ended }) => ended?.restore).map(({ version }) => version), ['v4'])
  w.defer({ key: 'again' })
  assert.equal('restore' in await w.check(), true)
  assert.deepEqual(w.held(), [])
  w.queue(await w.check())
  assert.deepEqual([w.state.priority, [...w.moved]], [{ rank: 3, decision: 'p1' }, [w.state.deferralReceipts.get('again')!.version]])

  const later = world()
  later.defer()
  later.state.priority = { rank: 1, decision: 'p2' }
  later.happens(release5)
  assert.equal('restore' in await later.check(), false)
  assert.deepEqual([later.held(), later.state.priority], [[], { rank: 1, decision: 'p2' }])

  // A decision between two holds. The queue moves the ticket down again, and the decided rank returns.
  const between = world()
  between.defer()
  between.state.priority = { rank: 5, decision: 'p2' }
  between.defer({ key: 'second' })
  between.state.priority.rank = 90
  between.happens(release5)
  between.queue(await between.check())
  assert.deepEqual(between.state.priority, { rank: 5, decision: 'p2' })
})

test('the end of a hold leaves every other stop in place', async () => {
  const w = world()
  w.defer()
  w.state.evidence = { ...w.state.evidence, labels: ['aiur:paused'] }
  const control = { ...target, claimGeneration: '1', expiresAtMs: 1e12 }
  const pause = (key: string, kind: 'pause' | 'block') => reconcileTicket({ ...target, kind, key, reason: key, revision: w.state.revision },
    { transact: (_, apply) => apply(w.state, { ...control, actions: ['pause', 'block'] }, 'c' + key) })
  assert.deepEqual([pause('P', 'pause').status, pause('B', 'block').status], ['applied', 'applied'])
  w.happens(release5)
  await w.check()
  const view = decide(w.state), start = { ...target, claimGeneration: '1', kind: 'start' as const, step: 'build' }
  assert.deepEqual([w.held(), view.pauses.map(c => c.reason), view.blockers.map(c => c.reason)], [[], ['aiur:paused', 'P'], ['B']])
  assert.equal(mayStartStep(w.state, { ...control, actions: ['start'] }, start), false)
})

test('a lost reply is uncertain, and the next check or retry finds the result', async () => {
  const w = world()
  w.lose = true
  assert.deepEqual(w.defer(), { status: 'uncertain' })
  w.lose = false
  assert.deepEqual(w.defer({ revision: 'r1' }), { status: 'recovered', version: 'v2' })
  assert.deepEqual(w.defer({ revision: 'r1', reason: 'other' }), { status: 'withheld' })
  w.happens(release5)
  w.state.priority.rank = 90
  const { observe } = w
  w.observe = async end => { w.lose = true; return observe(end) }
  assert.deepEqual(await w.check(), { status: 'uncertain' })
  w.lose = false
  assert.deepEqual(await w.check(), { status: 'checked', ended: [], waiting: [], restore: { version: 'v2', rank: 3, decision: 'p1' } })
  assert.deepEqual([w.held(), w.state.deferralReceipts.get('K')?.ended],
    [[], { atMs: 1_000, receipt: 'seen', restore: { rank: 3, decision: 'p1' } }])
  // A store that decides later, or twice, confirms nothing.
  const late: DeferralAuthority = { transact: (_, apply) => { void Promise.resolve().then(() => apply(w.state, w.grant, 'late')).catch(() => {}); return {} as never } }
  const twice: DeferralAuthority = { transact: (_, apply) => { apply(structuredClone(w.state), w.grant, 'x'); return apply(w.state, w.grant, 'y') } }
  const before = structuredClone(w.state)
  const other: DeferralAuthority = { transact: (_, apply) => { apply(structuredClone(w.state), w.grant, 'x'); return { status: 'held', version: 'y' } as never } }
  for (const broken of [late, twice, other]) assert.deepEqual(deferTicket({ ...wanted, key: 'new', revision: w.state.revision }, broken), { status: 'uncertain' })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(w.state, before)
})

test('a right that ended, another ticket generation or a missing revision changes nothing', async () => {
  const spoil: [string, (w: ReturnType<typeof world>) => void][] = [
    ['no grant', w => { w.grant = null }], ['other person', w => { w.grant!.actor = 'x' }], ['other ticket', w => { w.grant!.ref = 'x' }],
    ['expired', w => { w.grant!.expiresAtMs = w.state.atMs }], ['no action', w => { w.grant!.actions = [] }],
    ['reopened', w => { w.state.generation = '4' }], ['closed', w => { w.state.evidence = { ...w.state.evidence, closed: true } }],
    ['no revision', w => { w.next = null }], ['bad clock', w => { w.state.atMs = NaN }], ['clock before zero', w => { w.state.atMs = -1 }],
    ['unread priority', w => { w.state.priority = null as never }], ['no decision', w => { w.state.priority.decision = '' }],
    ['unread rank', w => { w.state.priority.rank = NaN }],
  ]
  for (const [name, change] of spoil) {
    const fresh = world()
    change(fresh)
    const empty = structuredClone(fresh.state)
    assert.deepEqual(fresh.defer(), { status: 'withheld' }, name)
    assert.deepEqual(fresh.state, empty, name)
    // The same change while the release is looked up.
    const w = world(), { observe } = w
    w.defer()
    w.happens(release5)
    let before
    w.observe = async end => { change(w); before = structuredClone(w.state); return observe(end) }
    assert.deepEqual(await w.check(), { status: 'withheld' }, name)
    assert.deepEqual(w.state, before, name)
  }
  // Without the right to end holds, nothing is looked up.
  const w = world()
  w.defer()
  w.grant!.actions = ['defer']
  assert.deepEqual([await w.check(), w.asked], [{ status: 'withheld' }, []])
})

test('a hold needs a testable end, a reason, a review time and a known step', () => {
  for (const change of [{ end: undefined }, { end: { kind: 'someday' } }, { end: { ...release5, orLater: true } }, { reason: ' ' }, { reviewAtMs: undefined },
    { reviewAtMs: 1_000 }, { reviewAtMs: Infinity }, { step: 'unknown' }, { step: '' }, { key: '' }, { revision: 'old' }, { replaces: 'v9' }, { note: 'also stop X' }]) {
    const w = world()
    assert.deepEqual(w.defer(change), { status: 'withheld' }, JSON.stringify(change))
    assert.deepEqual([w.held(), w.state.revision, w.state.deferralReceipts.size], [[], 'r1', 0])
  }
})

test('a version that was used before never names a new hold', () => {
  const same = world()
  assert.deepEqual(deferTicket(wanted, { transact: (_, apply) => apply(same.state, same.grant, 'r1') }), { status: 'withheld' })
  const w = world()
  w.defer()
  for (const used of ['v2', 'r1']) {
    const { transact } = w.authority
    w.authority.transact = (where, apply) => transact(where, (current, grant) => apply(current, grant, used))
    assert.deepEqual(w.defer({ key: 'again' + used }), { status: 'withheld' })
    w.authority.transact = transact
  }
})

test('the example host misses the event, and a new process finds the release in its files', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deferral-')), seen: unknown[] = []
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  await story(dir, (_, result) => { seen.push(result) })
  const [held, down, staging, , found, free, again] = seen
  assert.deepEqual(held, { status: 'held', version: 'r2' })
  assert.deepEqual(down, { action: 'none', reason: 'ticket held', rank: 40 })
  assert.deepEqual(staging, { status: 'checked', ended: [], waiting: [{ version: 'r2', state: 'not yet' }], nextCheckAtMs: 5 * minute })
  assert.deepEqual(found, { status: 'checked', ended: ['r2'], waiting: [], restore: { version: 'r2', rank: 3, decision: 'plan-1' } })
  assert.deepEqual(free, { action: 'start', reason: 'ready for admission', rank: 3 })
  assert.deepEqual(again, { status: 'checked', ended: [], waiting: [] })
})

test('two overlapping checks with a lost reply leave one rank to restore, and a newer decision wins', async () => {
  for (const newer of [false, true]) {
    const w = world(), both = Promise.withResolvers<void>()
    w.defer()
    w.state.priority.rank = 90
    // Release 5 is live and nobody heard it. Both checks look it up before either of them saves.
    w.happens(release5)
    const { observe } = w
    let looking = 0
    w.observe = async end => { if (++looking === 2) both.resolve(); await both.promise; return observe(end) }
    let saves = 0
    // The first save that ends the hold loses its reply. A person can decide on the rank right after it.
    w.before = () => { w.lose = looking === 2 && saves++ === 0; if (newer && saves === 2) w.state.priority = { rank: 1, decision: 'p2' } }
    const results = await Promise.all([w.check(), w.check()])
    const restore = { version: 'v2', rank: 3, decision: 'p1' }
    assert.deepEqual(results, [{ status: 'uncertain' }, { status: 'checked', ended: [], waiting: [], ...(!newer && { restore }) }])
    // The receipt keeps what the queue should restore. The ticket record itself moves nothing.
    const [receipt] = w.state.deferralReceipts.values()
    assert.deepEqual(receipt.ended, { atMs: 1_000, receipt: 'seen', restore: { rank: 3, decision: 'p1' } })
    assert.deepEqual(w.state.priority, newer ? { rank: 1, decision: 'p2' } : { rank: 90, decision: 'p1' })
    // A new process finds the same answer, and nothing more once the queue shows the rank.
    w.state = structuredClone(w.state)
    assert.deepEqual(await w.check(), results[1])
    w.state.priority.rank = 3
    assert.deepEqual(await w.check(), { status: 'checked', ended: [], waiting: [] })
  }
})
