// Real: coverLater, Intake, Tracker, Claims and Tickets over one SQLite file, which each new host opens again.
// Simulated: the tickets, the logins with their grants, the clock, lost calls, merges, holders, and a host that ends. No ticket leaves the file, and nobody receives a notice.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { deserialize, serialize } from 'node:v8'
import { closeIfCurrent } from '../../group-tickets/src/close.ts'
import { intakeTracker, type IntakeState } from '../../group-tracker/src/submission.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { commitEffect } from '../../work-claims/src/commit.ts'
import { coverOutcome, outcomeRecorded, readOutcomes, recordOutcomes, releaseOutcome, type Ledger, type OutcomeStore } from '../src/outcomes.ts'
import type { Desk } from '../src/submit.ts'
import { coverLater, type Later } from './later-cover.mts'

const project = 'game'
type Saved = { ledger: Ledger, intake: IntakeState<RepositoryState>, count: number }
type Fault = { notice?: 'lost' | 'reply lost', create?: 'lost' | 'reply lost', lookup?: boolean, search?: () => void, grant?: boolean, access?: 'publish' | 'history' | 'denied' | 'unknown', stop?: (saved: Saved) => boolean }

/** One SQLite file with all records. `host` opens it again, as a new process would. */
function world(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'later-cover-')), file = join(folder, 'records.sqlite')
  const opened: DatabaseSync[] = []
  t.after(() => { for (const database of opened) database.close(); rmSync(folder, { recursive: true }) })
  function open(fault: Fault = {}) {
    const database = new DatabaseSync(file, { timeout: 5000 })
    opened.push(database)
    database.exec('CREATE TABLE IF NOT EXISTS project (id TEXT PRIMARY KEY, saved BLOB NOT NULL)')
    return function keep<T>(step: (saved: Saved, next: () => string) => T): T {
      database.exec('BEGIN IMMEDIATE')
      try {
        const row = database.prepare('SELECT saved FROM project WHERE id = ?').get(project)
        const saved: Saved = row ? deserialize(row.saved as Uint8Array) : { ledger: { messages: new Map(), outcomes: new Map() }, count: 0,
          intake: { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } } }
        if (fault.stop?.(saved)) throw new Error('host ended')
        const result = step(saved, () => String(++saved.count))
        database.prepare('INSERT INTO project VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET saved = excluded.saved').run(project, serialize(saved))
        database.exec('COMMIT')
        return result
      } catch (error) {
        if (database.isTransaction) database.exec('ROLLBACK')
        throw error
      }
    }
  }
  const keep = open(), ms = 1000, lost = () => { throw new Error('call lost') }
  /** One login on its own connection. `calls` counts what it sends to the tracker. */
  function host(login = 'ann', fault: Fault = {}) {
    const own = open(fault), calls = { writes: 0, notices: 0, searches: 0 }
    const store: OutcomeStore = { transact: (_, decide) => own(({ ledger }, next) => decide(ledger, { ms, access: fault.access ?? 'publish', wording: false, release: true, next })) }
    const tracker = intakeTracker<RepositoryState>({ transact: (_, decide) => own(({ intake, ledger }, next) => decide(intake, { ms, access: 'publish', grant: '1', next, canReceive: () => true, idle: () => true,
      recorded: (command, revision) => outcomeRecorded(ledger, command, revision) ?? null })) },
    { claim: input => claim(input, { transact: (_, decide) => own(({ intake }) => decide(intake.claims, ms)) }), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: '1' })
    const sends = <A extends unknown[], R>(call: (...args: A) => Promise<R>, kind: 'writes' | 'notices', how: () => string | undefined) => async (...args: A) => {
      calls[kind]++
      if (how() === 'lost') lost()
      const answer = await call(...args)
      if (how() === 'reply lost') lost()
      return answer
    }
    const desk: Desk = {
      tracker: { ...tracker, create: sends(tracker.create, 'writes', () => fault.create), extend: sends(tracker.extend, 'writes', () => fault.create),
        resolve: async (...asked) => fault.lookup ? lost() : tracker.resolve(...asked), search: async where => { calls.searches++; fault.search?.(); return tracker.search(where) } },
      tell: sends(tracker.tell, 'notices', () => fault.notice), tellOnce: sends(tracker.tellOnce, 'notices', () => fault.notice),
      grant: () => fault.grant === false ? undefined : 1, approve: async () => true, covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)),
    }
    return { store, desk, calls,
      cover: (ref: string, version: number) => coverOutcome({ project, ref, version, actor: login }, store, desk),
      pass: (limit = 10, after?: string, messages?: string[]) => coverLater({ project, actor: login, limit, after, messages }, store, desk) }
  }
  const main = host()
  /** Save one version of the outcome with this name, in its own message. */
  function say(name: string, revision: number, check: string, release = true, steps: { workKey: string, needs: string[], conflicts?: { of: string, workKey: string }[] }[] = [{ workKey: 'key ' + name, needs: ['need ' + name] }]) {
    const quote = name + ' ' + check, answer = recordOutcomes({ project, source: 'chat ' + name, revision, by: 'tim', atMs: 1, text: quote, pieces: [{ part: 'one', kind: 'outcome', quote, summary: name, check, steps }] }, main.store)
    assert.ok(answer.kind === 'saved')
    const [{ ref, version }] = answer.outcomes
    if (release) assert.equal(releaseOutcome({ project, ref, version, by: 'sam', summary: name, check, steps }, main.store).kind, 'released')
    return { ref, version }
  }
  const withdraw = (name: string) => assert.equal(recordOutcomes({ project, source: 'chat ' + name, revision: 100, by: 'tim', atMs: 1, text: 'stop', pieces: [{ part: 'one', kind: 'withdrawal', quote: 'stop' }] }, main.store).kind, 'saved')
  const ticketOf = (name: string) => keep(({ intake }) => intake.keys.get(JSON.stringify([project, 'key ' + name])))!
  /** This person has the ticket from now on. Without a name nobody has it. */
  const hand = (name: string, holder?: string) => { const ref = ticketOf(name); keep(({ intake: { claims } }) => {
    const old = claims.leases.get(ref)
    if (old) Object.assign(old, holder ? { holder, generation: String(Number(old.generation) + 1), expiresAtMs: ms + 1e6 } : { expiresAtMs: 0 })
    else if (holder) claim({ repoId: project, workKey: ref, scopes: ['work ' + ref], holder, expectedGeneration: '0', op: 'hand ' + ref, action: 'acquire', ttlMs: 1e6 }, { transact: (_, decide) => decide(claims, ms) })
  }) }
  const merge = (name: string) => { const ref = ticketOf(name); keep(({ intake }) => Object.assign(intake.tickets.get(ref)!, { open: false, revision: 'merged' })) }
  /** The check changes while somebody has the ticket, and the notice is lost. Without `holder` nobody has it afterwards, so it never settles. */
  async function lostNotice(name: string, holder?: string) {
    const first = say(name, 1, 'old check')
    assert.equal((await main.cover(first.ref, first.version)).kind, 'covered')
    hand(name, 'ada')
    const changed = say(name, 2, 'new check')
    await host('ann', { notice: 'lost' }).cover(changed.ref, changed.version)
    hand(name, holder)
    return changed.ref
  }
  return { host, main, say, withdraw, hand, merge, lostNotice, ticketOf,
    told: () => keep(({ intake }) => [...intake.notices.values()].map(({ to }) => to)), tickets: () => keep(({ intake }) => intake.tickets.size),
    saved: (name: string) => { const list = readOutcomes(project, main.store, 'chat ' + name); assert.ok(list.kind === 'outcomes'); return list.outcomes[0] } }
}
function passed(answer: Later) { assert.ok(answer.kind === 'passed', answer.kind); return answer }
const refs = (answer: Later) => 'covered' in answer ? answer.covered.map(({ ref }) => ref) : []
const why = (answer: Later) => passed(answer).open.map(({ ref, state, why }) => [ref, state, ...why].join(' · '))

test('control: a lost notice stays open until somebody covers again, and one pass saves it once', async t => {
  const w = world(t), ref = await w.lostNotice('door', 'eve')
  assert.equal(w.saved('door').steps[0].notice, 'not confirmed')
  assert.deepEqual(w.told(), [])
  const answer = passed(await w.host().pass())
  assert.deepEqual(answer, { kind: 'passed', covered: [{ ref, version: 2, answer: 'covered' }], last: ref, endOfRound: true, resumed: false, open: [], noOutcomes: [], withdrawn: 'Withdrawn outcomes count only if their message was named.' })
  assert.deepEqual(w.told(), ['eve'])
  const next = w.host()
  assert.deepEqual(refs(await next.pass()), [])
  assert.deepEqual(next.calls, { writes: 0, notices: 0, searches: 0 })
})

test('a lost reply, a merged ticket and nobody on the ticket', async t => {
  const w = world(t)
  await w.lostNotice('door', 'eve')
  const lost = await w.host('ann', { notice: 'reply lost' }).pass()
  assert.deepEqual(why(lost), ['O1 · covered now · notice not confirmed'])
  assert.deepEqual(why(await w.host().pass()), [])
  assert.deepEqual(w.told(), ['eve'])
  const gate = await w.lostNotice('gate'), open = passed(await w.host().pass())
  assert.deepEqual(why(open), [gate + ' · covered now · notice not confirmed'])
  assert.match(open.open[0].next[0], /If nobody has the ticket, a person has to look/)
  w.hand('gate', 'dee')
  w.merge('gate')
  assert.deepEqual(why(await w.host().pass()), [])
  assert.deepEqual(w.told(), ['eve', 'dee'])
})

test('two hosts in the same round save one notice', async t => {
  const w = world(t)
  for (const name of ['a', 'b', 'c']) await w.lostNotice(name, 'eve')
  await Promise.all([w.host('ann').pass(), w.host('ben').pass()])
  assert.equal(w.told().length, 3)
  assert.deepEqual(why(await w.host().pass()), [])
})

test('the pass never makes the first cover of a version', async t => {
  const w = world(t), door = w.say('door', 1, 'red'), gate = w.say('gate', 1, 'tall', false), first = w.host()
  const answer = passed(await first.pass())
  assert.deepEqual(why(answer), [gate.ref + ' · left out · not released', door.ref + ' · left out · no cover of this version is saved'])
  assert.match(answer.open[1].next[0], new RegExp(`Make the first cover of ${door.ref} version 1`))
  assert.deepEqual([answer.covered, answer.endOfRound, first.calls.searches, w.tickets()], [[], true, 0, 0])
  // New words or a new check: the old open notice waits for the first cover of the new version.
  const ref = await w.lostNotice('lamp', 'eve'), { version } = w.say('lamp', 3, 'new check, other words'), later = w.host()
  assert.ok(why(await later.pass()).includes(ref + ' · left out · no cover of this version is saved'))
  assert.deepEqual([w.told(), later.calls.notices], [[], 0])
  await w.main.cover(ref, version)
  assert.deepEqual(w.told(), ['eve'])
})

test('a begun cover goes on: no grant, a failed lookup, a lost request, and a second step', async t => {
  for (const fault of [{ grant: false }, { lookup: true }, { create: 'lost' }, { stop: ({ intake }) => intake.tickets.size > 0 }] satisfies Fault[]) {
    const w = world(t), { ref, version } = w.say('door', 1, 'red')
    await w.host('ann', fault).cover(ref, version).catch(error => assert.match(String(error), /host ended/))
    if ('grant' in fault) {
      const without = w.host('ann', fault), answer = passed(await without.pass())
      assert.deepEqual([why(answer), answer.open[0].next, without.calls.writes, w.tickets()], [[ref + ' · covered now · no grant'], ['A login with its own grant covers again.'], 0, 0])
    }
    // A host that ended after the write cannot know whether somebody had the ticket, so Intake keeps that notice open.
    assert.deepEqual(why(await w.host('ben').pass()), 'stop' in fault ? [ref + ' · covered now · notice not confirmed'] : [], Object.keys(fault)[0])
    assert.equal(w.tickets(), 1)
  }
  const w = world(t), { ref, version } = w.say('pair', 1, 'both', true, [{ workKey: 'one', needs: ['n1'] }, { workKey: 'two', needs: ['n2'] }])
  await assert.rejects(w.host('ann', { stop: ({ ledger }) => !!ledger.outcomes.get(ref)!.versions[0].steps[0].ticket }).cover(ref, version), /host ended/)
  assert.deepEqual([w.saved('pair').steps.map(({ state, why }) => [state, why]), w.tickets()], [[['new', undefined], ['pending', undefined]], 1])
  assert.deepEqual([why(await w.host().pass()), w.tickets()], [[], 2])
})

test('a dispute stays open, and the pass does not settle it', async t => {
  const w = world(t)
  const red = { kind: 'outcome', summary: 'Red', check: 'red', steps: [{ workKey: 'red', needs: ['red'], conflicts: [{ of: 'blue', workKey: 'blue' }] }] } as const, blue = { kind: 'outcome', summary: 'Blue', check: 'blue', steps: [{ workKey: 'blue', needs: ['blue'] }] } as const
  const saved = recordOutcomes({ project, source: 'chat', revision: 1, by: 'tim', atMs: 1, text: 'red blue', pieces: [{ part: 'red', quote: 'red', ...red }, { part: 'blue', quote: 'blue', ...blue }] }, w.main.store)
  assert.ok(saved.kind === 'saved')
  for (const [i, { ref, version }] of saved.outcomes.entries()) releaseOutcome({ project, ref, version, by: 'sam', summary: ['Red', 'Blue'][i], check: ['red', 'blue'][i], steps: [[{ workKey: 'red', needs: ['red'] }], [{ workKey: 'blue', needs: ['blue'] }]][i] }, w.main.store)
  const answer = passed(await w.main.pass())
  assert.deepEqual(answer.open.map(({ why }) => why), [['no cover of this version is saved', 'disputed'], ['no cover of this version is saved', 'disputed']])
  assert.ok(answer.open.every(({ next }) => next.includes('A person settles the dispute.')))
  assert.equal(w.tickets(), 0)
})

test('a round goes from the newest to the oldest, and `last` skips nobody', async t => {
  const w = world(t), names = ['a', 'b', 'c', 'd', 'e']
  const [a, b, c, d, e] = await (async () => { const list = []; for (const name of names) list.push(await w.lostNotice(name, name === 'a' ? 'eve' : undefined)); return list })()
  // Control: without the name the newest ones that never settle use up the limit each time.
  for (let i = 0; i < 4; i++) assert.deepEqual(refs(await w.host().pass(2)), [e, d])
  assert.deepEqual(w.told(), [])
  const one = passed(await w.host().pass(2))
  assert.deepEqual([one.last, one.endOfRound, one.open.map(({ state }) => state)], [d, false, ['covered now', 'covered now', 'not reached', 'not reached', 'not reached']])
  // New ones before every pass are newer, so they wait for the next round.
  const f = await w.lostNotice('f'), two = passed(await w.host().pass(2, one.last))
  assert.deepEqual([refs(two), two.resumed, two.endOfRound], [[c, b], true, false])
  const g = await w.lostNotice('g'), three = passed(await w.host().pass(2, two.last))
  assert.deepEqual([refs(three), three.endOfRound, w.told()], [[a], true, ['eve']])
  // The end of the round does not mean that nothing is open.
  assert.deepEqual(three.open.map(({ ref }) => ref), [g, f, e, d, c, b])
  assert.deepEqual(refs(await w.host().pass(2, three.last)), [g, f])
})

test('the name still holds the place after its outcome was withdrawn, and an unknown name is reported', async t => {
  const w = world(t), list = []
  for (const name of ['a', 'b', 'c']) list.push(await w.lostNotice(name))
  const one = passed(await w.host().pass(1))
  w.withdraw('c')
  const two = passed(await w.host().pass(1, one.last))
  assert.deepEqual([refs(two), two.resumed], [[list[1]], true])
  const wrong = passed(await w.host().pass(1, 'O999'))
  assert.deepEqual([refs(wrong), wrong.resumed], [[list[1]], false])
  assert.equal(passed(await world(t).host().pass(1, 'O999')).last, undefined)
})

test('a host ends in the middle of a round: the next one goes on with the name, and without it nobody hears twice', async t => {
  for (const named of [true, false]) {
    const w = world(t), list: string[] = []
    for (const name of ['a', 'b', 'c', 'd']) list.push(await w.lostNotice(name, 'eve'))
    const one = passed(await w.host().pass(1))
    assert.deepEqual([one.last, w.told().length], [list[3], 1])
    // The second pass saves the notice for c and ends before it can answer, so its caller never gets a name.
    await assert.rejects(w.host('ann', { stop: ({ intake }) => intake.notices.size === 2 }).pass(3, one.last), /host ended/)
    assert.equal(w.told().length, 2)
    const next = w.host('ben'), rest = passed(await next.pass(10, named ? one.last : undefined))
    assert.deepEqual([refs(rest), rest.resumed, rest.open, w.told().length], [[list[2], list[1], list[0]], named, [], 4])
  }
})

test('a withdrawn outcome without an answer stays unsettled and names the human action', async t => {
  for (const arrived of [false, true]) {
    const w = world(t), { ref, version } = w.say('door', 1, 'red')
    // The host ends right after the ticket was made, or the request never arrives.
    if (arrived) await assert.rejects(w.host('ann', { stop: ({ intake }) => intake.tickets.size > 0 }).cover(ref, version), /host ended/)
    else await w.host('ann', { create: 'lost' }).cover(ref, version)
    assert.equal(w.saved('door').steps[0].why, arrived ? 'not confirmed' : 'outcome unknown')
    w.withdraw('door')
    const without = passed(await w.host().pass())
    assert.deepEqual([without.covered, without.open, without.withdrawn], [[], [], 'Withdrawn outcomes count only if their message was named.'])
    const named = w.host(), answer = passed(await named.pass(10, undefined, ['chat door', 'chat typo']))
    assert.deepEqual([answer.covered, answer.noOutcomes, named.calls.writes, w.tickets()], [[{ ref, version: 2, answer: 'withdrawn' }], ['chat typo'], 0, arrived ? 1 : 0])
    assert.deepEqual(why(answer), arrived ? [] : [ref + ' · covered now · unsettled earlier request'])
    if (!arrived) assert.match(answer.open[0].next[0], /Look in the tracker.*its owner decides.*nothing to stop.*stays unsettled/)
  }
})

test('an old request of a corrected outcome stays unsettled, and a named withdrawn outcome keeps its place in the order', async t => {
  const w = world(t), a = await w.lostNotice('a'), { ref, version } = w.say('b', 1, 'red')
  await w.host('ann', { create: 'lost' }).cover(ref, version)
  const next = w.say('b', 2, 'blue', true, [{ workKey: 'other key', needs: ['blue'] }]), c = await w.lostNotice('c')
  assert.equal((await w.main.cover(ref, next.version)).kind, 'covered')
  const answer = passed(await w.host().pass())
  assert.deepEqual([refs(answer), why(answer)[1]], [[c, ref, a], ref + ' · covered now · unsettled earlier request'])
  w.withdraw('b')
  assert.deepEqual(refs(await w.host().pass()), [c, a])
  assert.deepEqual(refs(await w.host().pass(10, undefined, ['chat b'])), [c, ref, a])
})

test('a failed call for one outcome does not hold up the older ones, and its answer stays open', async t => {
  const w = world(t), a = await w.lostNotice('a', 'eve'), b = await w.lostNotice('b', 'eve')
  assert.deepEqual(why(await w.host('ann', { lookup: true }).pass(1)), [b + ' · covered now · outcome unknown · notice not confirmed', a + ' · not reached · notice not confirmed'])
  let step = 0
  // The third use of the records is the first one of the cover of b.
  const answer = passed(await w.host('ann', { stop: () => ++step === 3 }).pass())
  assert.deepEqual([answer.covered, why(answer)], [[{ ref: b, version: 2, answer: 'no answer' }, { ref: a, version: 2, answer: 'covered' }], [b + ' · covered now · notice not confirmed']])
  assert.deepEqual([why(await w.host().pass()), w.told()], [[], ['eve', 'eve']])
})

test('an unreleased version is left out, and a release during the pass does not let it make the first cover', async t => {
  const blue = [{ workKey: 'other key', needs: ['blue'] }]
  for (const during of ['the cover of a newer outcome', 'its own look back']) {
    const w = world(t), { ref, version } = w.say('door', 1, 'red')
    await w.host('ann', { create: 'lost' }).cover(ref, version)
    const next = w.say('door', 2, 'blue', false, blue), newer = during === 'its own look back' ? [] : [await w.lostNotice('lamp', 'eve')], before = w.tickets()
    let asked = 0
    const release = () => { if (++asked === 1) assert.equal(releaseOutcome({ project, ...next, by: 'sam', summary: 'door', check: 'blue', steps: blue }, w.main.store).kind, 'released') }
    const host = w.host('ann', { search: release }), answer = passed(await host.pass())
    assert.deepEqual([refs(answer), host.calls.writes, w.tickets(), answer.endOfRound], [newer, 0, before, true], during)
    // Without a newer outcome there is no call at all, so no look back in which the release could land.
    assert.equal(asked > 0, newer.length > 0)
    assert.deepEqual(why(answer), [ref + ` · left out · ${newer.length ? 'no cover of this version is saved' : 'not released'} · unsettled earlier request`], during)
    assert.match(answer.open[0].next[1], /Look in the tracker/)
    // The normal first cover looks for the old request, too.
    if (!newer.length) release()
    const first = w.host()
    assert.equal((await first.cover(ref, next.version)).kind, 'covered')
    assert.ok(first.calls.searches > 1)
  }
})

test('a new version or a withdrawal during the pass stops the cover of the old one', async t => {
  for (const change of ['new version', 'withdrawal']) for (const at of [1, 2]) {
    const w = world(t), { ref, version } = w.say('door', 1, 'red')
    await w.host('ann', { create: 'lost' }).cover(ref, version)
    // The newer outcome is covered first, so the change lands before the call for door.
    const newer = await w.lostNotice('lamp', 'eve'), before = w.tickets()
    let asked = 0
    const host = w.host('ann', { search: () => { if (++asked === at) { if (change === 'withdrawal') w.withdraw('door'); else w.say('door', 2, 'blue', false) } } })
    const answer = passed(await host.pass())
    assert.ok(asked >= at)
    assert.deepEqual([refs(answer)[0], answer.covered[1], host.calls.writes, w.tickets()], [newer, { ref, version, answer: 'stale' }, 0, before], change + at)
  }
})

test('a right that ends between any two reads never looks like a finished round', async t => {
  for (const [access, kind] of [['denied', 'denied'], ['unknown', 'unavailable']] as const) for (const named of [false, true]) {
    const seen = new Set<string>()
    for (let end = 1, ended = true; ended; end++) {
      const w = world(t), list = [await w.lostNotice('a'), await w.lostNotice('b')], fault: Fault = {}, place = `${access} ${named} ${end}`
      let uses = 0
      ended = false
      fault.stop = () => { if (++uses === end) { fault.access = access; ended = true } return false }
      const answer = await w.host('ann', fault).pass(10, named ? list[1] : undefined)
      if (!ended) { assert.equal(passed(answer).open.length, 2); continue }
      assert.ok(answer.kind === kind, place)
      assert.equal('open' in answer, false, place)
      const count = answer.covered.length
      seen.add(count ? 'later' : 'start')
      // With a name only a is left in this round, so its end is reached once a is covered.
      assert.deepEqual([answer.last, answer.endOfRound], [answer.covered.at(-1)?.ref ?? (named ? list[1] : undefined), count === (named ? 1 : 2)], place)
    }
    assert.deepEqual([...seen], ['start', 'later'])
  }
})

test('without access nothing counts as covered or finished, and a wrong limit does nothing', async t => {
  const w = world(t), ref = await w.lostNotice('door', 'eve')
  for (const [access, kind] of [['history', 'denied'], ['denied', 'denied'], ['unknown', 'unavailable']] as const)
    assert.deepEqual(await w.host('ann', { access }).pass(2, ref), { kind, covered: [], last: ref, endOfRound: false, resumed: access === 'history' })
  for (const limit of [0, -1, 1.5, NaN, Infinity]) assert.deepEqual(await w.host().pass(limit), { kind: 'invalid' })
  assert.deepEqual([w.told(), w.saved('door').ref], [[], ref])
})

test('no more writes or notices than covering everything', async t => {
  let seed = 7
  const pick = <T,>(list: readonly T[]) => list[(seed = Math.imul(seed, 48271) % 2147483647 >>> 0) % list.length]
  for (let run = 0; run < 12; run++) {
    const names = ['a', 'b', 'c'], plan = Array.from({ length: 8 }, () => ({ name: pick(names), holder: pick(['ada', 'eve', undefined]), check: pick(['x', 'y', undefined]), notice: pick(['lost', 'reply lost', undefined] as const) }))
    const sum = []
    for (const all of [true, false]) {
      const w = world(t), revision = new Map(names.map(name => [name, 1])), total = { writes: 0, notices: 0 }
      let last: string | undefined
      for (const name of names) { const { ref, version } = w.say(name, 1, 'x'); await w.main.cover(ref, version) }
      for (const { name, holder, check, notice } of [...plan, ...Array.from({ length: 3 }, () => ({ name: 'a', holder: 'eve', check: undefined, notice: undefined }))]) {
        w.hand(name, holder)
        if (check) { revision.set(name, revision.get(name)! + 1); const { ref, version } = w.say(name, revision.get(name)!, check); await w.host('ann', { notice }).cover(ref, version) }
        const host = w.host()
        if (all) for (const one of names) { const { ref, version } = w.saved(one); await host.cover(ref, version) }
        else last = passed(await host.pass(2, last)).last
        total.writes += host.calls.writes
        total.notices += host.calls.notices
      }
      sum.push({ ...total, saved: w.told().length })
    }
    const [everything, later] = sum
    assert.ok(later.writes <= everything.writes && later.notices <= everything.notices && later.saved <= everything.saved, JSON.stringify(sum))
  }
})

test('the command works on the example host', t => {
  const folder = mkdtempSync(join(tmpdir(), 'later-command-')), at = (name: string) => join(folder, name)
  t.after(() => rmSync(folder, { recursive: true }))
  const run = (file: string, ...args: string[]) => { const { status, stdout } = spawnSync(process.execPath, [fileURLToPath(new URL(file, import.meta.url)), at('settings.json'), ...args], { encoding: 'utf8' }); return { status, answer: stdout ? JSON.parse(stdout) : undefined } }
  const settings = (ben: object) => writeFileSync(at('settings.json'), JSON.stringify({ file: at('records.sqlite'), project, logins: { ann: { access: 'publish', wording: true, release: true }, ben } }))
  settings({ access: 'publish', grant: 1 })
  const text = { summary: 'Red door', check: 'red', steps: [{ workKey: 'door', needs: ['red'] }] }
  writeFileSync(at('message.json'), JSON.stringify({ source: 'chat-1', revision: 1, by: 'kim', atMs: 1, text: 'red door', pieces: [{ part: 'door', quote: 'red door', kind: 'outcome', ...text }] }))
  writeFileSync(at('text.json'), JSON.stringify({ ref: 'O1', version: 1, ...text }))
  run('outcomes.mts', 'ann', 'record', at('message.json'))
  run('outcomes.mts', 'ann', 'release', at('text.json'))
  assert.equal(run('outcomes.mts', 'ann', 'cover', 'O1', '1').status, 3)
  const ann = run('later-cover.mts', 'ann', '5'), ben = run('later-cover.mts', 'ben', '5', 'O1', 'chat-1')
  assert.deepEqual([ann.status, ann.answer.open[0].why], [0, ['no grant']])
  assert.deepEqual([ben.status, ben.answer.covered, ben.answer.open, ben.answer.resumed], [0, [{ ref: 'O1', version: 1, answer: 'covered' }], [], true])
  // The right of ann ends after each number of reads of the settings. Only a pass that kept it to its end has status 0.
  const gate = { ...text, steps: [{ workKey: 'gate', needs: ['tall'] }] }
  writeFileSync(at('message.json'), JSON.stringify({ source: 'chat-2', revision: 1, by: 'kim', atMs: 1, text: 'tall gate', pieces: [{ part: 'gate', quote: 'tall gate', kind: 'outcome', ...gate }] }))
  const { ref } = run('outcomes.mts', 'ann', 'record', at('message.json')).answer.outcomes[0]
  writeFileSync(at('text.json'), JSON.stringify({ ref, version: 1, ...gate }))
  assert.equal(run('outcomes.mts', 'ann', 'release', at('text.json')).answer.kind, 'released')
  assert.equal(run('outcomes.mts', 'ann', 'cover', ref, '1').status, 3)
  const kinds: string[] = []
  for (let reads = 2; !kinds.at(-1)?.startsWith('passed') && reads < 60; reads++) {
    const ending = `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module'; const read = fs.readFileSync; let left = ${reads}
      fs.readFileSync = (file, ...rest) => { const text = read(file, ...rest); return String(file).endsWith('settings.json') && left-- <= 0 ? text.replace('"access":"publish"', '"access":"denied"') : text }; syncBuiltinESMExports()`
    const { status, stdout } = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(ending), fileURLToPath(new URL('later-cover.mts', import.meta.url)), at('settings.json'), 'ann', '5'], { encoding: 'utf8' }), answer = JSON.parse(stdout)
    assert.equal(status, answer.kind === 'passed' ? 0 : 3)
    if (answer.kind === 'passed') assert.equal(answer.open.length, 1)
    kinds.push(answer.kind + ' ' + answer.covered.length)
  }
  assert.deepEqual([...new Set(kinds)], ['denied 0', 'denied 1', 'passed 1'])
  settings({ access: 'history' })
  assert.deepEqual([run('later-cover.mts', 'eve', '5').status, run('later-cover.mts', 'ben', '0').answer], [3, { kind: 'invalid' }])
})
