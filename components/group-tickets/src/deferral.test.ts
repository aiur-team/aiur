import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { applyRestore, story } from '../examples/deferral.mts'
import { decide, type DeferralEnd } from './decide.ts'
import { checkDeferrals, currentProposal, deferTicket, type DeferralAuthority, type DeferralJournal, type DeferralReceipt } from './deferral.ts'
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
    /** The simulated queue of the example owns the rank and its record. */
    queue(result: Awaited<ReturnType<typeof checkDeferrals>>, where = target) {
      return applyRestore(w.state, where, 'restore' in result ? result.restore : undefined)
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
  assert.deepEqual(found, { status: 'checked', ended: ['v2'], waiting: [], restore, nextCheckAtMs: 1_000 + 10 * minute })
  w.queue(found)
  const { rank, applied } = w.state.priority
  assert.deepEqual([w.held(), rank, applied?.version, w.state.evidence.attempt, w.state.attempt], [[], 3, 'v2', 'none', null])
  assert.equal(decide(w.state).action, 'start')
  // A request that was prepared before the hold ended is stale now.
  assert.notEqual(w.state.revision, 'v2')
  // The queue moves the ticket by itself. Then the event arrives after all, twice, and the old proposal reaches the queue again.
  w.state.priority.rank = 7
  assert.deepEqual(await w.check(), { status: 'checked', ended: [], waiting: [] })
  const after = structuredClone(w.state)
  assert.deepEqual(await w.check(), { status: 'checked', ended: [], waiting: [] })
  w.queue(found)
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
  // Each ended hold keeps the rank that it had saved. The renewed one never ended.
  assert.deepEqual([...w.state.deferralReceipts.values()].map(({ ended }) => ended?.restore), [undefined, { rank: 3, decision: 'p1' }, { rank: 3, decision: 'p1' }])
  w.defer({ key: 'again' })
  assert.equal('restore' in await w.check(), true)
  assert.deepEqual(w.held(), [])
  w.queue(await w.check())
  assert.deepEqual([w.state.priority.rank, w.state.priority.applied?.version], [3, w.state.deferralReceipts.get('again')!.version])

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
  assert.deepEqual([between.state.priority.rank, between.state.priority.decision], [5, 'p2'])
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
  assert.deepEqual(await w.check(), { status: 'checked', ended: [], waiting: [], restore: { version: 'v2', rank: 3, decision: 'p1' },
    nextCheckAtMs: 1_000 + 5 * minute })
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

test('the example host misses the event and finds the release after it opens its ticket store again', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deferral-')), seen: unknown[] = []
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  await story(dir, (_, result) => { seen.push(result) })
  const [held, down, staging, , found, applied, free, repeated, again, last] = seen
  assert.deepEqual(held, { status: 'held', version: 'r2' })
  assert.deepEqual(down, { action: 'none', reason: 'ticket held', rank: 40 })
  assert.deepEqual(staging, { status: 'checked', ended: [], waiting: [{ version: 'r2', state: 'not yet' }], nextCheckAtMs: 5 * minute })
  assert.deepEqual(found, { status: 'checked', ended: ['r2'], waiting: [], restore: { version: 'r2', rank: 3, decision: 'plan-1' },
    nextCheckAtMs: 10 * minute })
  assert.deepEqual(free, { action: 'start', reason: 'ready for admission', rank: 3 })
  assert.deepEqual([applied, repeated], ['applied r2', 'nothing to apply'])
  assert.deepEqual(last, { ...Object(free), rank: 7 })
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
    assert.deepEqual(results, [{ status: 'uncertain' }, { status: 'checked', ended: [], waiting: [], ...(!newer && { restore, nextCheckAtMs: 1_000 + 5 * minute }) }])
    // The receipt keeps what the queue should restore. The ticket record itself moves nothing.
    const [receipt] = w.state.deferralReceipts.values()
    assert.deepEqual(receipt.ended, { atMs: 1_000, receipt: 'seen', restore: { rank: 3, decision: 'p1' } })
    assert.deepEqual(w.state.priority, newer ? { rank: 1, decision: 'p2' } : { rank: 90, decision: 'p1' })
    // The saved record alone gives the same answer, also at the old rank, and nothing more once the queue has recorded it.
    w.state = structuredClone(w.state)
    assert.deepEqual(await w.check(), results[1])
    w.state.priority.rank = 3
    assert.deepEqual(await w.check(), results[1])
    assert.equal(w.queue(results[1]), newer ? 'nothing to apply' : 'applied v2')
    assert.deepEqual(await w.check(), { status: 'checked', ended: [], waiting: [] })
  }
})

test('a ticket object that changes during the lookup, or an edited end, never moves the check to something else', async () => {
  const w = world(), u = world(), ticket = { ...target }
  w.defer()
  u.defer()
  // Both tickets have a version v2, and only the caller's object changes.
  const authority: DeferralAuthority = { transact: (where, apply) => (where.ref === 'U' ? u : w).authority.transact(where, apply) }
  u.state.ref = 'U'
  u.grant!.ref = 'U'
  const result = await checkDeferrals(ticket, { observe: async end => { ticket.ref = 'U'; return { end, receipt: 'seen' } } }, authority)
  assert.deepEqual(['ended' in result && result.ended, w.held(), u.held()], [['v2'], [], ['v2']])

  const edited = world()
  edited.defer()
  edited.observe = async end => {
    edited.state.deferrals = edited.state.deferrals.map(hold => ({ ...hold, end: { ...release5, release: '6' } }))
    return { end, receipt: 'seen' }
  }
  await edited.check()
  assert.deepEqual(edited.held(), ['v2'])
})

test('one check ends each hold on its own fact', async () => {
  const w = world(), release6 = { ...release5, release: '6' }
  w.defer()
  w.defer({ key: 'six', end: release6 })
  w.happens(release5)
  w.happens(release6)
  const result = await w.check()
  assert.deepEqual('ended' in result && result.ended, ['v2', 'v3'])
})

test('a hold that ends first keeps the rank of the newest decision', async () => {
  const setup = () => {
    const w = world()
    w.defer()
    w.state.priority = { rank: 5, decision: 'p2' }
    w.defer({ key: 'B', end: { kind: 'date', atMs: 2_000 } })
    w.state.priority.rank = 90
    w.state.atMs = 2_000
    return w
  }
  const w = setup(), restore = { version: 'v3', rank: 5, decision: 'p2' }, propose = (result: object) => 'restore' in result && result.restore
  const first = await w.check()
  assert.deepEqual([propose(first), w.held()], [false, ['v2']])
  w.happens(release5)
  assert.deepEqual(propose(await w.check()), restore)
  // Both end in one check. The older decision is never proposed, also after a third one.
  const together = setup()
  together.happens(release5)
  assert.deepEqual(propose(await together.check()), restore)
  together.state.priority = { rank: 8, decision: 'p3' }
  assert.equal(propose(await together.check()), false)
  // B ends before the queue has moved anything. Its rank must still be known when A ends.
  const early = setup()
  early.state.priority.rank = 5
  await early.check()
  early.state.priority.rank = 90
  early.happens(release5)
  assert.deepEqual(propose(await early.check()), restore)
})

test('a rank that the queue recorded is used up, and a new hold saves the current one. The same place alone proves nothing', async () => {
  const propose = (result: object) => 'restore' in result && result.restore
  const proposed = async () => {
    const w = missed('K')
    assert.deepEqual(propose(await w.check()), { version: 'v2', rank: 3, decision: 'p1' })
    return w
  }
  const id = { scope: 'team/repo', ref: 'T', generation: '3' }, applied = { ...id, version: 'v2', decision: 'p1' }
  const saves = async (w: Awaited<ReturnType<typeof proposed>>) => {
    w.defer({ key: 'new', end: { kind: 'date', atMs: 5_000 } })
    return w.state.deferrals[0].priority
  }
  // The queue moves the ticket to its old rank by itself, and away again. Without a record, the proposal and a new hold keep that rank.
  const seen = await proposed(), restore = { version: 'v2', rank: 3, decision: 'p1' }
  for (const rank of [3, 7]) {
    seen.state.priority.rank = rank
    assert.deepEqual([propose(await seen.check()), currentProposal(seen.state)], [restore, restore])
  }
  assert.deepEqual(await saves(seen), { rank: 3, decision: 'p1' })
  // The queue records it at the same place. Then the ticket can move freely.
  const recorded = await proposed()
  recorded.state.priority.rank = 3
  assert.equal(recorded.queue(await recorded.check()), 'applied v2')
  recorded.state.priority.rank = 7
  assert.equal(propose(await recorded.check()), false)
  assert.deepEqual(await saves(recorded), { rank: 7, decision: 'p1' })
  // The queue applied the version and moved on before anyone looked. Its acknowledgment is enough, for a check and for a new hold.
  const acked = await proposed(), direct = await proposed()
  for (const w of [acked, direct]) w.state.priority = { rank: 7, decision: 'p1', applied }
  assert.equal(propose(await acked.check()), false)
  for (const w of [acked, direct]) {
    assert.deepEqual(await saves(w), { rank: 7, decision: 'p1' })
    // The new hold has its own proposal. The old acknowledgment does not answer it.
    w.state.priority.rank = 90
    w.state.atMs = 5_000
    const own = { version: w.held()[0], rank: 7, decision: 'p1' }
    assert.deepEqual(propose(await w.check()), own)
    assert.deepEqual(propose(await w.check()), own)
  }
  // An acknowledgment of anything else changes nothing.
  for (const other of [{ ref: 'U' }, { scope: 'x' }, { generation: '2' }, { version: 'v9', decision: 'p0' }, { decision: 'p0' }]) {
    const w = await proposed()
    w.state.priority = { rank: 7, decision: 'p1', applied: { ...applied, ...other } }
    assert.deepEqual(propose(await w.check()), { version: 'v2', rank: 3, decision: 'p1' }, JSON.stringify(other))
    assert.deepEqual(await saves(w), { rank: 3, decision: 'p1' })
  }
  // Injected: a late acknowledgment of the first version appears while a second hold is open. `applyRestore` would refuse that
  // delivery, but a real queue could still report it. It must not answer the second hold, so that rank still returns.
  const second = await proposed()
  assert.deepEqual(await saves(second), { rank: 3, decision: 'p1' })
  const [version] = second.held()
  second.state.priority = { rank: 90, decision: 'p1', applied }
  second.state.atMs = 5_000
  assert.deepEqual(propose(await second.check()), { version, rank: 3, decision: 'p1' })
  second.state.priority.applied = { ...applied, version }
  assert.equal(propose(await second.check()), false)
  // The queue applies only the newer proposal. The older lost one is answered too.
  const newest = await proposed()
  await saves(newest)
  const [last] = newest.held()
  newest.state.atMs = 5_000
  await newest.check()
  newest.state.priority = { rank: 7, decision: 'p1', applied: { ...applied, version: last } }
  assert.equal(propose(await newest.check()), false)
})

type World = ReturnType<typeof world>
/** The store reloads the receipts in another order. */
const reload = (w: World, order: (rows: [string, DeferralReceipt][]) => [string, DeferralReceipt][] = rows => rows.reverse()) => {
  w.state.deferralReceipts = new Map(order([...w.state.deferralReceipts]))
}
const orders = <T>(rows: T[]): T[][] => rows.length < 2 ? [rows] : rows.flatMap((row, i) => orders(rows.toSpliced(i, 1)).map(rest => [row, ...rest]))
/** These holds overlap, the queue moves the ticket down, and release 5 goes live. */
const missed = (...keys: string[]) => {
  const w = world()
  for (const key of keys) w.defer({ key })
  w.state.priority.rank = 90
  w.happens(release5)
  return w
}
/** Each hold ends before the next one starts. */
const apart = async (...keys: string[]) => {
  const w = world()
  w.happens(release5)
  for (const key of keys) { w.defer({ key }); await w.check() }
  return w
}
const none = { status: 'checked', ended: [], waiting: [] }, again = { ...none, nextCheckAtMs: 1_000 + 5 * minute }
const row = (w: World, key: string) => w.state.deferralReceipts.get(key)!
const mark = (version: string) => ({ scope: 'team/repo', ref: 'T', generation: '3', version, decision: 'p1' })
const inOrder = (w: World, keys: string[]) => reload(w, all => keys.map(key => all.find(([other]) => other === key)!))
/** Receipts from before `position` was saved. */
const old = (w: World, ...keys: string[]) => { for (const key of keys) delete w.state.deferralReceipts.get(key)!.position }

test('every short history returns each rank once, in every order in which the receipts can reload', async () => {
  const events = ['hold', 'renew', 'end one', 'end all', 'apply', 'move', 'decide'] as const
  type Event = typeof events[number]
  // Written from what a person expects, with a list of the real events. It never reads a receipt or a position.
  type Plan = { rank: number, decision: number, owed: number | null, holds: { version: string, decision: number, state: 'held' | 'ended' | 'gone' }[] }
  const expected = ({ holds, owed, decision }: Plan) => {
    const last = holds.findLast(hold => hold.state === 'ended' && hold.decision === decision)
    return owed === null || !last || holds.some(hold => hold.state === 'held') ? undefined : { version: last.version, rank: owed, decision: 'p' + decision }
  }
  let steps = 0, exact = 0, unclear = 0
  async function go(before: DeferralJournal & TicketJournal, plan: Plan, path: Event[]) {
    if (path.length === 5) return
    for (const event of events) {
      const w = world(), p = structuredClone(plan), open = p.holds.filter(hold => hold.state === 'held'), n = path.length
      w.state = structuredClone(before)
      w.next = 10 + 10 * n
      w.observe = async end => end.kind === 'release' && facts.has(end.release) ? { end, receipt: 'seen' } : null
      const facts = new Set<string>()
      if (event === 'hold' || event === 'renew') {
        if (event === 'renew' && !open.length) continue
        const saved = w.defer({ key: 'k' + (9 - n), end: { ...release5, release: String(n) }, ...(event === 'renew' && { replaces: open[0].version }) })
        assert.ok(saved.status === 'held', path.join())
        if (event === 'renew') open[0].state = 'gone'
        p.owed ??= p.rank
        p.holds.push({ version: saved.version, decision: p.decision, state: 'held' })
      } else if (event === 'move') w.state.priority.rank = p.rank = 50 + n
      else if (event === 'decide') {
        Object.assign(p, { rank: 80 + n, decision: p.decision + 1, owed: null })
        w.state.priority = { ...w.state.priority, rank: p.rank, decision: 'p' + p.decision }
      } else if (event === 'apply') {
        const proposal = currentProposal(w.state)
        if (!proposal) continue
        assert.match(applyRestore(w.state, target, proposal), /^applied/)
        p.rank = proposal.rank
        p.owed = null
      } else {
        if (!open.length) continue
        for (const hold of event === 'end one' ? open.slice(0, 1) : open) {
          hold.state = 'ended'
          facts.add((w.state.deferrals.find(({ version }) => version === hold.version)!.end as typeof release5).release)
        }
        await w.check()
      }
      steps++
      const story = [...path, event], want = expected(p)
      for (const rows of orders([...w.state.deferralReceipts])) {
        w.state.deferralReceipts = new Map(rows)
        assert.deepEqual(currentProposal(w.state), want, story.join())
        // The same history without positions gives the same answer or none, and never another one.
        const legacy = world()
        legacy.state = structuredClone(w.state)
        old(legacy, ...legacy.state.deferralReceipts.keys())
        const found = await legacy.check({ catchUpMs: minute })
        assert.ok('waiting' in found)
        if (found.unclear) { unclear++; assert.ok(!found.restore && found.nextCheckAtMs); continue }
        exact++
        assert.deepEqual(found.restore, want, 'legacy ' + story.join())
      }
      await go(w.state, p, story)
    }
  }
  await go(world().state, { rank: 3, decision: 1, owed: null, holds: [] }, [])
  assert.deepEqual([steps, exact, unclear], [1_684, 9_259, 150])
})

test('receipts from before the position was saved settle only what their links prove', async () => {
  const both = async (between = false) => {
    const w = missed('z', 'a')
    // Another change of the ticket cuts the link from one request to the version before it.
    if (between) row(w, 'a').intent.revision = 'c1'
    old(w, 'z', 'a')
    return w
  }
  // The request of the second hold names the first one, so the order is known.
  const linked = await both()
  reload(linked)
  assert.equal(linked.queue(await linked.check()), 'applied v3')
  linked.state.priority.rank = 7
  reload(linked)
  assert.deepEqual(await linked.check(), none)

  // Without the link nobody knows. No rank is proposed, no hold is saved with a guess, and the ticket stays on the list of checks.
  const cut = await both(true)
  assert.deepEqual(await cut.check(), { ...again, ended: ['v2', 'v3'], unclear: ['v2', 'v3'] })
  for (let i = 0; i < 2; i++) {
    reload(cut)
    const before = structuredClone(cut.state)
    assert.deepEqual([currentProposal(cut.state), cut.defer({ key: 'new' })], [undefined, { status: 'uncertain' }])
    assert.deepEqual(cut.state, before)
    assert.deepEqual((await cut.check() as { unclear?: string[] }).unclear?.toSorted(), ['v2', 'v3'])
  }
  // An exact retry still finds its receipt, and a decision of a person ends the question.
  assert.deepEqual(cut.defer({ key: 'z', revision: 'r1' }), { status: 'recovered', version: 'v2' })
  const decided = structuredClone(cut.state)
  cut.state.priority = { rank: 1, decision: 'p2' }
  assert.deepEqual([await cut.check(), cut.defer({ key: 'new' }).status], [none, 'held'])
  // The queue applied one of the two. The other one stays unclear, whichever it was.
  for (const version of ['v2', 'v3']) {
    cut.state = structuredClone(decided)
    cut.state.priority.applied = mark(version)
    // Neither a refused hold nor an unclear check saves a part of the answer.
    const before = structuredClone(cut.state)
    assert.deepEqual([cut.defer({ key: 'new' }), cut.state], [{ status: 'uncertain' }, before])
    await cut.check()
    assert.deepEqual(cut.state, before)
    assert.deepEqual(await cut.check(), { ...again, unclear: [version === 'v2' ? 'v3' : 'v2'] })
  }
  // The owner of the record shows the order, and the ticket is done.
  cut.state.deferralReceipts.get('z')!.position = 1
  assert.deepEqual(await cut.check(), none)
})

test('a new hold is newer than all receipts that it found, and a position that cannot be true proves nothing', async () => {
  const setup = () => apart('z', 'm', 'a')
  const versions = (w: World) => ['z', 'm', 'a'].map(key => w.state.deferralReceipts.get(key)!.version)
  const w = await setup(), last = versions(w)[2]
  old(w, 'z', 'm')
  reload(w)
  // Two receipts from before. Only the last one is a proposal, and it answers both.
  assert.equal(currentProposal(w.state)?.version, last)
  assert.equal(w.queue(await w.check()), 'applied ' + last)
  w.state.priority.rank = 7
  assert.deepEqual(await w.check(), none)
  // An older version of this code adds a receipt after the numbered one, for example after a rollback.
  const back = await setup()
  old(back, 'a')
  reload(back)
  assert.equal(currentProposal(back.state)?.version, last)
  old(back, 'z')
  assert.equal(currentProposal(back.state), undefined)
  for (const position of [2, 0, -1, 1.5, NaN, '3', null]) {
    const spoiled = await setup()
    old(spoiled, 'z')
    spoiled.state.deferralReceipts.get('a')!.position = position as number
    const found = await spoiled.check()
    assert.ok('unclear' in found && !found.restore, String(position))
  }
  // If only one place is free, a value that cannot be true counts as missing, and the receipt has that place.
  for (const position of [0, -1, 1.5, '1', null]) {
    const spoiled = await setup(), found = versions(spoiled)[2]
    spoiled.state.deferralReceipts.get('a')!.position = position as number
    reload(spoiled)
    assert.equal(currentProposal(spoiled.state)?.version, found, String(position))
  }
  // A receipt got lost. The next hold still gets a place of its own.
  const gap = await setup()
  gap.state.deferralReceipts.delete('z')
  gap.defer({ key: 'next' })
  assert.equal(gap.state.deferralReceipts.get('next')!.position, 4)
  // Another incarnation has its own count.
  Object.assign(w.state, { generation: '4' })
  w.grant!.generation = '4'
  w.defer({ generation: '4', key: 'reopened' })
  assert.equal(w.state.deferralReceipts.get('reopened')!.position, 1)
})

test('a lost receipt of the applied version leaves the older one unclear', async () => {
  const w = missed('z', 'a'), found = { ...again, unclear: ['v2', 'v3'] }
  assert.equal(w.queue(await w.check()), 'applied v3')
  w.state.priority.rank = 7
  w.state.deferralReceipts.delete('a')
  assert.deepEqual([await w.check(), currentProposal(w.state), w.defer({ key: 'new' })], [found, undefined, { status: 'uncertain' }])
  // Also if no other ended hold is left. An applied mark of something else, or of an older decision, is no gap.
  w.state.deferralReceipts.delete('z')
  const { applied } = w.state.priority
  assert.deepEqual(await w.check(), { ...found, unclear: ['v3'] })
  for (const other of [{ ref: 'U' }, { scope: 'x' }, { generation: '2' }, { decision: 'p0' }]) {
    w.state.priority.applied = { ...applied!, ...other }
    assert.deepEqual(await w.check(), none, JSON.stringify(other))
  }
  w.state.priority = { rank: 1, decision: 'p2', applied }
  assert.deepEqual([await w.check(), w.defer({ key: 'new' }).status], [none, 'held'])
})

test('a hold whose receipt got lost ends on its fact, and its rank stays unclear until someone reconciles it', async () => {
  for (const other of [false, true]) for (const way of ['record', 'decision']) {
    const w = missed('z'), lost = row(w, 'z'), found = { ...again, unclear: ['v2'] }
    w.state.deferralReceipts.delete('z')
    // A receipt of an earlier incarnation has the same version. It is neither proof nor changed.
    if (other) w.state.deferralReceipts.set('z', { ...lost, intent: { ...lost.intent, generation: '2' } })
    const kept = structuredClone(row(w, 'z'))
    assert.deepEqual(await w.check(), { ...found, ended: ['v2'] })
    // The hold is over, so the ticket can go on. Its rank stays visible after a reload, and nothing moves.
    assert.deepEqual([w.held(), decide(w.state).action, w.state.priority.rank], [[], 'start', 90])
    for (let i = 0; i < 2; i++) {
      reload(w)
      assert.deepEqual([await w.check(), currentProposal(w.state), w.queue(await w.check())], [found, undefined, 'nothing to apply'])
      assert.deepEqual([w.defer({ key: 'new' }), w.defer({ key: 'z', revision: 'r1' })], [{ status: 'uncertain' }, { status: 'withheld' }])
    }
    assert.deepEqual(w.state.deferralReceipts.get('z'), kept)
    // The rebuilt receipt answers no request, not even one with its own fields, and it blocks no key.
    const [name, { intent }] = [...w.state.deferralReceipts].find(([, receipt]) => receipt.rebuilt)!, before = structuredClone(w.state)
    for (const revision of ['', 'r1', w.state.revision]) assert.deepEqual(deferTicket({ ...intent, key: name, revision }, w.authority), { status: revision === w.state.revision ? 'uncertain' : 'withheld' }, revision)
    assert.deepEqual(w.state, before)
    if (way === 'decision') {
      w.state.priority = { rank: 1, decision: 'p2' }
      assert.deepEqual([await w.check(), w.defer({ key: 'new' }).status], [none, 'held'])
      continue
    }
    // The owner of the record puts the original request and its position back. The rank returns once.
    const [key, saved] = [...w.state.deferralReceipts].find(([, receipt]) => receipt.rebuilt)!
    assert.deepEqual([saved.version, saved.ended], ['v2', { atMs: 1_000, receipt: 'seen', restore: { rank: 3, decision: 'p1' } }])
    w.state.deferralReceipts.delete(key)
    w.state.deferralReceipts.set(other ? 'z again' : 'z', { ...lost, ended: saved.ended })
    assert.equal(w.queue(await w.check()), 'applied v2')
    w.state.priority.rank = 7
    assert.deepEqual(await w.check(), none)
  }
  // Another hold still holds. Its own end does not hide the gap.
  const w = missed('z')
  w.defer({ key: 'later', end: { kind: 'date', atMs: 5_000 } })
  w.state.deferralReceipts = new Map([['rebuilt v2', row(w, 'later')]])
  assert.deepEqual([(await w.check()).status, w.held(), w.state.deferralReceipts.size], ['checked', ['v3'], 2])
  w.state.atMs = 5_000
  const last = await w.check()
  assert.deepEqual(['unclear' in last && last.unclear?.toSorted(), 'restore' in last], [['v2', 'v3'], false])
})

test('a rebuilt receipt has no place in the order, so an applied version never settles it', async () => {
  for (const newer of [false, true]) {
    const w = missed('z', 'a'), later = { kind: 'date', atMs: 5_000 } as const
    assert.equal(w.queue(await w.check()), 'applied v3')
    w.state.priority = { ...w.state.priority, rank: 7, ...(newer && { decision: 'p2' }) }
    assert.equal(w.defer({ key: 'b', end: later }).status, 'held')
    const [version] = w.held()
    // The first place is free again, but the lost receipt of the active hold had the third one.
    for (const key of ['z', 'b']) w.state.deferralReceipts.delete(key)
    w.state.priority.rank = 90
    w.state.atMs = 5_000
    const found = { ...none, unclear: [version], nextCheckAtMs: 5_000 + 5 * minute }
    assert.deepEqual(await w.check(), { ...found, ended: [version] })
    reload(w)
    assert.deepEqual([await w.check(), w.defer({ key: 'new' }), currentProposal(w.state)], [found, { status: 'uncertain' }, undefined])
    assert.deepEqual([...w.state.deferralReceipts.values()].filter(receipt => receipt.rebuilt).map(({ ended }) => ended?.settled), [undefined])
  }
})

test('evidence that contradicts itself is refused before anything is settled, and only for its own decision', async () => {
  const setup = async () => {
    const w = world()
    w.happens(release5)
    // x belongs to an older decision.
    for (const key of ['x', 'a', 'b', 'c']) {
      w.state.priority.decision = key === 'x' ? 'p0' : 'p1'
      w.defer({ key })
      await w.check()
    }
    const saved = (key: string) => row(w, key)
    w.state.priority = { rank: 90, decision: 'p1', applied: mark(saved('b').version) }
    return { w, saved }
  }
  type Saved = Awaited<ReturnType<typeof setup>>['saved']
  const spoil: [string, (saved: Saved) => void][] = [
    ['a link against the positions', saved => { saved('a').intent.revision = saved('c').version }],
    ['the same through a renewal', saved => { saved('a').intent.replaces = saved('c').version }],
    ['a link to itself', saved => { saved('a').intent.revision = saved('a').version }],
    ['an older decision that names a newer hold', saved => { saved('x').intent.revision = saved('a').version }],
    ['a link to an older decision with a later position', saved => { saved('a').intent.revision = saved('x').version; saved('x').position = 9 }],
    ['a circle of links without positions', saved => {
      for (const [key, before] of [['a', 'c'], ['b', 'a'], ['c', 'b']]) { delete saved(key).position; saved(key).intent.revision = saved(before).version }
    }],
    ['one position twice', saved => { saved('a').position = 4 }],
    ['the position of the applied one twice', saved => { saved('a').position = 3 }],
    ['an applied one that never ended', saved => { delete saved('b').ended }],
    ['one version twice', saved => { saved('a').version = saved('c').version }],
  ]
  const intact = await setup()
  assert.equal(currentProposal(intact.w.state)?.version, intact.saved('c').version)
  // Also if nothing else is open: a broken link settles no older one, and a version on two receipts settles neither.
  for (const twice of [false, true]) for (const turned of [false, true]) {
    const { w, saved } = await setup(), a = saved('a')
    w.state.deferralReceipts.delete('c')
    if (twice) { a.ended!.settled = true; a.version = saved('b').version } else a.intent.revision = a.version
    if (turned) reload(w)
    const before = structuredClone(w.state), found = await w.check()
    assert.deepEqual(['unclear' in found && found.unclear, w.state], [[a.version], before])
  }
  for (const [name, change] of spoil) for (const rows of orders(['x', 'a', 'b', 'c'])) {
    const { w, saved } = await setup()
    change(saved)
    inOrder(w, rows)
    const before = structuredClone(w.state), found = await w.check()
    assert.ok('unclear' in found && !found.restore && found.nextCheckAtMs, name)
    assert.deepEqual([w.defer({ key: 'new' }), currentProposal(w.state), w.state], [{ status: 'uncertain' }, undefined, before], name)
    // A later decision does not need that history, and its own rank returns.
    w.state.priority = { ...w.state.priority, rank: 1, decision: 'p2' }
    assert.equal(w.defer({ key: 'new' }).status, 'held', name)
    const [version] = w.held(), next = await w.check()
    assert.deepEqual('restore' in next && next.restore, { version, rank: 1, decision: 'p2' }, name)
    // Another incarnation with the same broken receipts does not count either.
    for (const receipt of w.state.deferralReceipts.values()) receipt.intent.generation = '2'
    w.state.priority = { rank: 4, decision: 'p1' }
    assert.deepEqual(await w.check(), none, name)
  }
})

test('a link to one version on two receipts proves nothing, in any order, and never disturbs a later decision', async () => {
  // Another change cuts one direct link: with positions the link from x to a, and without them the one from b to a.
  const setup = (legacy: boolean) => {
    const w = missed('u')
    for (const more of [{ key: 'a', replaces: 'v2' }, { key: 'x' }, { key: 'b', replaces: 'v4' }]) w.defer(more)
    row(w, legacy ? 'b' : 'x').intent.revision = 'c1'
    if (legacy) old(w, 'u', 'a', 'x', 'b')
    return w
  }
  for (const legacy of [true, false]) {
    const intact = await setup(legacy).check()
    assert.equal('restore' in intact && intact.restore?.version, 'v5')
    for (const rows of orders(['u', 'a', 'x', 'b'])) {
      const w = setup(legacy)
      row(w, legacy ? 'u' : 'x').version = legacy ? 'v4' : 'v2'
      inOrder(w, rows)
      const found = await w.check()
      assert.deepEqual('unclear' in found && found.unclear?.toSorted(), ['v3', 'v5'], rows.join())
      w.state.priority = { rank: 1, decision: 'p2' }
      for (const key of ['one', 'two']) w.defer({ key })
      row(w, 'one').intent.revision = 'v2'
      const last = w.held()[1], next = await w.check()
      assert.deepEqual('restore' in next && next.restore, { version: last, rank: 1, decision: 'p2' }, rows.join())
    }
  }
})

test('a rank that a check or a new hold saw as used stays used, also if the mark of the queue disappears', async () => {
  for (const first of ['check', 'hold']) {
    const w = missed('z')
    assert.equal(w.queue(await w.check()), 'applied v2')
    w.state.priority.rank = 7
    if (first === 'check') assert.deepEqual(await w.check(), none)
    else assert.equal(w.defer({ key: 'a', end: { kind: 'date', atMs: 5_000 } }).status, 'held')
    delete w.state.priority.applied
    if (first === 'hold') w.state.deferrals = []
    assert.deepEqual([currentProposal(w.state), await w.check()], [undefined, none], first)
  }
})

test('a huge position costs no space, never overflows and proves no wrong order', async () => {
  const most = Number.MAX_SAFE_INTEGER
  for (const [position, next, cutLink] of [[most, 2, 'v3'], [2 ** 53, 2, 'v3'], [Infinity, 2, 'v3'], [most - 1, most, 'unclear'], [2 ** 40, 2 ** 40 + 1, 'v3']] as const) {
    for (const cut of [false, true]) {
      const w = world()
      w.defer({ key: 'z' })
      w.state.deferralReceipts.get('z')!.position = position
      if (cut) w.state.revision = 'c1'
      assert.equal(w.defer({ key: 'a' }).status, 'held')
      assert.equal(w.state.deferralReceipts.get('a')!.position, next)
      w.happens(release5)
      reload(w)
      const found = await w.check()
      assert.ok('ended' in found)
      assert.equal(found.unclear ? 'unclear' : found.restore?.version, cut ? cutLink : 'v3', JSON.stringify({ position, cut }))
    }
  }
  // Without the lost receipt, nobody can say which place an old one had.
  const w = await apart('z', 'm', 'a')
  w.state.deferralReceipts.delete('z')
  old(w, 'm')
  assert.deepEqual((await w.check() as { unclear?: string[] }).unclear?.length, 2)
})

test('a proposal that reaches the queue late never replaces a newer rank or a new hold', async () => {
  const date = (key: string, atMs: number) => ({ key, end: { kind: 'date', atMs } })
  for (const olderFirst of [false, true]) {
    const w = world()
    w.defer()
    w.state.priority.rank = 90
    w.happens(release5)
    const older = await w.check()
    assert.equal('restore' in older && older.restore?.version, 'v2')
    if (olderFirst) w.queue(older)
    // A new hold is open when the older proposal arrives, for the first time or again.
    w.defer(date('second', 5_000))
    w.state.priority.rank = 90
    const held = structuredClone(w.state)
    w.queue(older)
    assert.deepEqual(w.state, held)
    // It ends. The older proposal arrives before the newer one, and again after the queue applied that and moved on.
    w.state.atMs = 5_000
    const newer = await w.check(), ended = structuredClone(w.state)
    w.queue(older)
    assert.deepEqual(w.state, ended)
    // The right version for another ticket or generation, or with another rank, is refused too.
    for (const other of [{ ref: 'U' }, { scope: 'x' }, { generation: '2' }]) w.queue(newer, { ...target, ...other })
    assert.ok('restore' in newer && newer.restore)
    w.queue({ ...newer, restore: { ...newer.restore, rank: 1 } })
    assert.deepEqual(w.state, ended)
    w.queue(newer)
    assert.deepEqual([w.state.priority.rank, w.state.priority.applied?.version], [3, newer.restore.version])
    w.state.priority.rank = 7
    const moved = structuredClone(w.state)
    w.queue(older)
    w.queue(newer)
    assert.deepEqual(w.state, moved)
  }
})

test('a ticket that closed after the check, or that cannot be read, takes no late proposal', async () => {
  const w = world()
  w.defer()
  w.state.priority.rank = 90
  w.happens(release5)
  const found = await w.check()
  assert.ok('restore' in found && found.restore)
  for (const evidence of [{ closed: true }, { closed: undefined }, { closed: null }, { closed: 'no' }, undefined]) {
    const { state } = w, unsafe = { ...state, evidence: evidence && { ...state.evidence, ...evidence } }
    w.state = unsafe as typeof state
    const before = structuredClone(w.state)
    assert.deepEqual([currentProposal(w.state), w.queue(found)], [undefined, 'nothing to apply'])
    assert.deepEqual(w.state, before)
    w.state = state
  }
  // The same request still works on the open ticket.
  assert.deepEqual([currentProposal(w.state), w.queue(found)], [found.restore, 'applied v2'])
})

test('an owner that is an object with its own state is asked as that object', async () => {
  class Releases {
    #live = new Set([JSON.stringify(release5)])
    async observe(end: DeferralEnd) { return this.#live.has(JSON.stringify(end)) ? { end, receipt: 'seen' } : null }
  }
  const w = world()
  w.defer()
  const result = await checkDeferrals(target, new Releases(), w.authority)
  assert.deepEqual('ended' in result && result.ended, ['v2'])
})

test('a proposal that the queue missed comes back at the named time without an event, until it is answered', async () => {
  for (const answer of ['applied', 'decided']) {
    const w = world(), restore = { version: 'v2', rank: 3, decision: 'p1' }
    w.defer()
    w.state.priority.rank = 90
    w.happens(release5)
    let found = await w.check()
    for (let i = 0; i < 3; i++) {
      const next = w.state.atMs + 5 * minute
      assert.deepEqual(found, { status: 'checked', ended: i ? [] : ['v2'], waiting: [], restore, nextCheckAtMs: next })
      // Nothing happens but time. Only the saved record is left.
      w.state = structuredClone(w.state)
      w.state.atMs = next
      found = await w.check()
    }
    if (answer === 'applied') w.queue(found)
    else w.state.priority = { rank: 1, decision: 'p2' }
    assert.deepEqual(await w.check(), { status: 'checked', ended: [], waiting: [] })
  }
})

test('receipts of another generation or ticket never return a rank', async () => {
  for (const other of [{ generation: '4' }, { ref: 'U' }, { scope: 'x' }]) {
    const w = world(), moved = { ...target, ...other }
    w.defer()
    w.state.priority.rank = 90
    w.happens(release5)
    assert.equal('restore' in await w.check(), true)
    // The proposal was lost. A host keeps the old receipts, for example when the ticket opens again, against the contract.
    Object.assign(w.state, other)
    Object.assign(w.grant!, other)
    assert.equal(currentProposal(w.state), undefined)
    assert.deepEqual(await checkDeferrals(moved, w, w.authority), { status: 'checked', ended: [], waiting: [] })
    assert.equal(w.defer({ ...moved, key: 'new' }).status, 'held')
    assert.deepEqual(w.state.deferrals[0].priority, { rank: 90, decision: 'p1' })
  }
})

test('a grant whose actions are not a list grants nothing', async () => {
  const w = world()
  w.defer()
  w.happens(release5)
  const before = structuredClone(w.state)
  for (const actions of ['defer,end', { includes: () => true }, null, undefined]) {
    w.grant = { ...w.grant!, actions: actions as unknown as ['end'] }
    assert.deepEqual([w.defer({ key: 'more' }), await w.check()], [{ status: 'withheld' }, { status: 'withheld' }])
    assert.deepEqual(w.state, before)
  }
})

// This one also passed before the guide was corrected. It keeps the documented limit of a renewal.
test('an old fact never ends a renewed hold, but its own date can end it in the same check', async () => {
  for (const [atMs, over] of [[1_500, true], [9_000, false]] as const) {
    const w = world()
    w.defer()
    w.observe = async end => {
      w.defer({ key: 'renewed', replaces: 'v2', end: { kind: 'date', atMs } })
      w.state.atMs = 2_000
      return { end, receipt: 'seen' }
    }
    const result = await w.check(), renewed = w.state.deferralReceipts.get('renewed')!
    assert.deepEqual('ended' in result && result.ended, over ? [renewed.version] : [])
    assert.deepEqual([renewed.ended?.receipt, w.state.deferralReceipts.get('K')!.ended], [over ? 'date' : undefined, undefined])
  }
})

test('the next check counts from the first look, and is never in the past or out of range', async () => {
  for (const [slow, next] of [[4 * minute, 1_000 + 5 * minute], [9 * minute, 1_000 + 9 * minute]]) {
    const w = world()
    w.defer()
    w.observe = async () => { w.state.atMs = 1_000 + slow; return null }
    const result = await w.check()
    assert.equal('nextCheckAtMs' in result && result.nextCheckAtMs, next)
  }
  const w = world()
  w.defer()
  // The clock of the store went back during the lookup.
  w.observe = async () => { w.state.atMs = 400; return null }
  const back = await w.check()
  assert.equal('nextCheckAtMs' in back && back.nextCheckAtMs, 400 + 5 * minute)
  const far = await w.check({ catchUpMs: Number.MAX_SAFE_INTEGER })
  assert.equal('nextCheckAtMs' in far && far.nextCheckAtMs, Number.MAX_SAFE_INTEGER)
})
