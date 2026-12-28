// Two watchdogs, a listener that is replaced, and a fresh reader. The incident owner, the event journal (BO-16) and the Inbox (BO-36) are the real ones.
// The store that holds the owner's bytes, the evidence behind a reference, the transport of a page and the paging service are simulated.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { inbox, type CasePage } from '../../attention-inbox/src/inbox.ts'
import { read as readJournal } from '../../event-journal/cursor.ts'
import { appendFact } from '../../event-journal/retained.ts'
import { commitObservation, followStream, type CoverageState, type CoverageStore, type Journal } from '../src/coverage.ts'
import { commitNotice, type Delivery, type Notice, type Receipt } from '../src/notices.ts'
import { readOpen, restoreOpen, type EpisodeReader, type OpenPage } from '../src/open.ts'
import type { Recovery } from '../src/recovery.ts'
import type { Signal } from '../src/signal.ts'

type Event = Signal | Recovery
type Fact = Parameters<typeof followStream>[2] extends (ref: string) => infer F ? F : never
type Site = { project: string, origin: string, topic: string, resource: string }
const A: Site = { project: 'orchard', origin: 'watchdog', topic: 'health', resource: 'runner' }, B: Site = { ...A, project: 'harbor' }, disk: Site = { ...A, resource: 'disk' }
/** The first failure names the episode. */
const episode = ({ project, origin, topic }: Site, event: string) => JSON.stringify([project, origin, topic, event])
const failure = (site: Site, event: string): Fact => ({ kind: 'failure', resource: site.resource, code: 'no-heartbeat', run: 'run-' + event, owner: 'operator', nextAction: 'restart it', evidenceRef: 'proof-' + event })
const recovery = (site: Site, event: string, first: string): Fact => ({ kind: 'recovered', resource: site.resource, code: 'no-heartbeat', evidenceRef: 'proof-' + event, episode: episode(site, first) })

function world(keep = 100) {
  let bytes = serialize({ episodes: new Map(), seen: new Map(), deployments: new Map(), notices: new Map(), heard: new Map(), refused: new Map(), checkpoints: new Map() } satisfies CoverageState)
  const facts = new Map<string, Fact>(), arrived = new Map<string, string>()
  const w = {
    db: new DatabaseSync(':memory:'), granted: new Set(['orchard', 'harbor']), closed: new Set<string>(), facts, writes: 0, stop: Infinity,
    sent: [] as Notice[], loseReply: false, mayPage: true, streams: [A, B], bytes: () => bytes.toString('hex'), saved: () => deserialize(bytes) as CoverageState,
    store: { transact(decide) {
      const state = deserialize(bytes) as CoverageState, result = decide(state, (project, resource) => w.granted.has(project) && !w.closed.has(resource)), next = serialize(state)
      if (!next.equals(bytes)) {
        // The host stops before this save.
        if (++w.writes >= w.stop) throw new Error('host stopped')
        bytes = next
      }
      return result
    } } as CoverageStore,
    delivery: {
      allowed: (notice: Notice): boolean => w.mayPage && w.granted.has(notice.project),
      async send(notice: Notice): Promise<Receipt> {
        w.sent.push(notice)
        arrived.set(notice.noticeKey, 'receipt-' + arrived.size)
        if (w.loseReply) { w.loseReply = false; throw new Error('no reply') }
        return { noticeKey: notice.noticeKey, receipt: arrived.get(notice.noticeKey)! }
      },
      async lookup({ noticeKey }: Notice): Promise<Receipt | null> { return arrived.has(noticeKey) ? { noticeKey, receipt: arrived.get(noticeKey)! } : null },
    } as Delivery,
    publish(site: Site, event: string, fact: Fact) {
      const ref = [site.project, site.topic, event].join('/')
      facts.set(ref, fact)
      appendFact({ project: site.project, origin: site.origin, topic: site.topic, eventId: event, digest: 'd-' + event, ref }, w.db, keep)
    },
    fail: (site: Site, ...events: string[]) => { for (const event of events) w.publish(site, event, failure(site, event)) },
    recover: (site: Site, event: string, first: string) => w.publish(site, event, recovery(site, event, first)),
    journal: { read: request => readJournal(request, w.db, ({ project }) => w.granted.has(project)) } as Journal,
    /** A new host. It first resumes the notices that were saved and not confirmed. */
    async host(limit = 2) {
      for (const [noticeKey, { status }] of w.saved().notices) if (status !== 'confirmed') await commitNotice({ noticeKey }, { transact: decide => w.store.transact(state => decide(state, undefined!)) }, w.delivery)
      const stops: string[] = []
      for (const stream of w.streams) {
        const { stopped, gap } = await followStream(stream, w.journal, ref => { const fact = facts.get(ref); if (fact === undefined) throw new Error('no evidence'); return fact }, w.store, w.delivery, limit)
        stops.push(gap ? stopped + ' after a gap' : stopped)
      }
      return stops
    },
    reader: { read: select => select(w.saved()), allowed: project => w.granted.has(project) } as EpisodeReader,
    /** What the owner knows of the deliveries, without the random names of the journals. */
    evidence: () => { const { heard, refused, checkpoints } = w.saved(); return [[...heard.values()], refused.size, [...checkpoints.values()].map(({ sequence }) => sequence)] },
    history: ({ project, resource }: Site) => (w.saved().episodes.get(JSON.stringify([project, resource, 'no-heartbeat'])) ?? []).map(item => [JSON.parse(item.id)[3], item.active, item.runs.size]),
    pages: () => w.sent.map(({ kind, project, resource, episode }) => [kind, project, resource, JSON.parse(episode)[3]].join(' ')),
  }
  return w
}
/** The disk reports on the topic of the runner, so both share one row of positions. */
function story(w: ReturnType<typeof world>) {
  w.fail(A, 'a1'); w.fail(B, 'b1'); w.fail(disk, 'd1'); w.fail(A, 'a2'); w.fail(B, 'b2'); w.publish(A, 'note', null)
  w.recover(A, 'a3', 'a1'); w.recover(A, 'a4', 'a1'); w.fail(A, 'a5')
}
const wanted = ['opening orchard runner a1', 'opening orchard disk d1', 'recovery orchard runner a1', 'opening orchard runner a5', 'opening harbor runner b1']

test('two watchdogs page once each, only the recovered one clears, and a host that stops anywhere loses nothing', async () => {
  const whole = world()
  story(whole)
  assert.deepEqual([await whole.host(), whole.pages()], [['end', 'end'], wanted])
  assert.deepEqual([whole.history(A), whole.history(disk), whole.history(B)], [[['a1', false, 2], ['a5', true, 1]], [['d1', true, 1]], [['b1', true, 2]]])
  assert.deepEqual(whole.evidence(), [[[{ from: 1, through: 7 }], [{ from: 1, through: 2 }]], 0, [7, 2]])
  const bytes = whole.bytes()
  assert.deepEqual([await whole.host(), whole.bytes() === bytes, whole.sent.length], [['end', 'end'], true, 5])
  for (let stop = 1; stop <= whole.writes; stop++) {
    const w = world()
    story(w)
    w.stop = stop
    await assert.rejects(w.host(), /host stopped/)
    // Half of the hosts lose their place, too. The saved incidents alone prevent a second page.
    w.stop = Infinity
    if (stop % 2) w.store.transact(state => { state.checkpoints.clear() })
    await w.host()
    assert.deepEqual([w.pages().sort(), [A, disk, B].map(w.history), w.evidence()], [[...wanted].sort(), [A, disk, B].map(whole.history), whole.evidence()], 'stop ' + stop)
    assert.ok([...w.saved().notices.values()].every(({ status }) => status === 'confirmed'))
  }
  const lost = world()
  lost.fail(A, 'a1')
  lost.loseReply = true
  await lost.host()
  assert.equal([...lost.saved().notices.values()][0].status, 'pending')
  await lost.host()
  assert.deepEqual([lost.sent.length, [...lost.saved().notices.values()][0].status], [1, 'confirmed'])
})

test('events out of order open once, and a recovery counts only when no position is missing before it', async () => {
  const w = world(), place = { project: A.project, origin: A.origin, topic: A.topic, streamGeneration: 'g1' }
  const at = (sequence: number, event: string, fact: Fact) => commitObservation({ ...fact!, ...place, sequence, eventId: event } as Event, w.store, w.delivery)
  const status = async (answer: ReturnType<typeof at>) => { const result = await answer; return typeof result === 'string' ? result : result.status }
  assert.equal(await status(at(1, 'a1', failure(A, 'a1'))), 'confirmed')
  assert.equal(await status(at(4, 'a4', failure(A, 'a4'))), 'noNotice')
  assert.equal(await status(at(5, 'a5', recovery(A, 'a5', 'a1'))), 'gap')
  assert.equal(await status(at(3, 'd3', failure(disk, 'd3'))), 'confirmed')
  assert.deepEqual([...w.saved().heard.values()], [[{ from: 1, through: 1 }, { from: 3, through: 5 }]])
  assert.equal(await status(at(5, 'a5', recovery(A, 'a5', 'a1'))), 'gap')
  assert.equal(await status(at(2, 'a2', failure(A, 'a2'))), 'noNotice')
  assert.deepEqual([w.history(A), [...w.saved().heard.values()]], [[['a1', true, 3]], [[{ from: 1, through: 5 }]]])
  assert.equal(await status(at(5, 'a5', recovery(A, 'a5', 'a1'))), 'confirmed')
  for (const [sequence, event] of [[2, 'a2'], [1, 'a1'], [4, 'a4']] as const) assert.equal(await status(at(sequence, event, failure(A, event))), 'noNotice')
  assert.deepEqual([w.history(A), w.pages()], [[['a1', false, 3]], ['opening orchard runner a1', 'opening orchard disk d3', 'recovery orchard runner a1']])
  // Nothing of this moved the place of the listener.
  assert.equal(w.saved().checkpoints.size, 0)
})

test('a disputed event holds its own resource, an unreadable one holds the stream, and no other stream waits', async () => {
  const w = world()
  w.fail(A, 'a1'); w.fail(disk, 'd1'); w.fail(B, 'b1')
  await w.host()
  // The same event comes again with other content.
  const place = { project: A.project, origin: A.origin, topic: A.topic, streamGeneration: [...w.saved().checkpoints.values()][0].streamGeneration }
  assert.equal(await commitObservation({ ...failure(disk, 'other')!, ...place, sequence: 3, eventId: 'd1' } as Event, w.store), 'conflict')
  assert.equal(await commitObservation({ ...recovery(disk, 'd4', 'd1')!, ...place, sequence: 4, eventId: 'd4' } as Event, w.store), 'gap')
  await commitObservation({ ...recovery(A, 'a4', 'a1')!, ...place, sequence: 5, eventId: 'a4' } as Event, w.store)
  assert.deepEqual([w.history(A), w.history(disk)], [[['a1', false, 1]], [['d1', true, 1]]])
  // The right event arrives at that position after all.
  await commitObservation({ ...failure(disk, 'd3')!, ...place, sequence: 3, eventId: 'd3' } as Event, w.store)
  await commitObservation({ ...recovery(disk, 'd6', 'd1')!, ...place, sequence: 6, eventId: 'd6' } as Event, w.store)
  assert.deepEqual([w.saved().refused.size, w.history(disk)], [0, [['d1', false, 2]]])

  const bad = world()
  bad.fail(A, 'a1'); bad.publish(A, 'broken', { ...failure(A, 'x')!, owner: '' } as Fact); bad.recover(A, 'a3', 'a1'); bad.fail(B, 'b1'); bad.recover(B, 'b2', 'b1')
  assert.deepEqual([await bad.host(), bad.history(A), bad.history(B)], [['end', 'end'], [['a1', true, 1]], [['b1', false, 1]]])
  // Evidence that cannot be read stops this stream at its place. The other one goes on.
  const missing = world()
  missing.fail(A, 'a1', 'a2'); missing.fail(B, 'b1'); missing.facts.delete('orchard/health/a2')
  assert.deepEqual([await missing.host(), missing.history(A), missing.history(B)], [['unavailable', 'end'], [['a1', true, 1]], [['b1', true, 1]]])
  missing.fail(A, 'a2')
  missing.facts.set('orchard/health/a2', failure(A, 'a2'))
  assert.deepEqual([await missing.host(), missing.history(A)], [['end', 'end'], [['a1', true, 2]]])
})

test('the journal says where an event belongs, whatever its evidence claims', async () => {
  const w = world()
  w.publish(A, 'a1', { ...failure(A, 'a1')!, project: 'harbor', topic: 'other', sequence: 9, eventId: 'z' } as unknown as Fact)
  await w.host()
  assert.deepEqual([w.history(A), w.history(B), w.evidence()], [[['a1', true, 1]], [], [[[{ from: 1, through: 1 }]], 0, [1]]])
})

test('without access nothing is saved or cleared, and the event waits for a host that has access', async () => {
  const w = world()
  w.fail(A, 'a1'); w.fail(B, 'b1')
  await w.host()
  w.recover(A, 'a2', 'a1'); w.recover(B, 'b2', 'b1')
  w.closed.add('runner')
  const before = w.bytes()
  assert.deepEqual([await w.host(), w.bytes() === before], [['denied', 'denied'], true])
  w.closed.clear()
  // The project is gone for the journal, too. The other one still recovers.
  w.granted.delete('orchard')
  assert.deepEqual([await w.host(), w.history(A), w.history(B)], [['unavailable', 'end'], [['a1', true, 1]], [['b1', false, 1]]])
  w.granted.add('orchard')
  // A page that may not be sent does not hold the stream. It is saved and waits.
  w.mayPage = false
  w.fail(A, 'a3')
  assert.deepEqual([await w.host(), w.history(A), w.sent.length], [['end', 'end'], [['a1', false, 1], ['a3', true, 1]], 3])
  w.mayPage = true
  await w.host()
  assert.deepEqual(w.pages().slice(3), ['recovery orchard runner a1', 'opening orchard runner a3'])
})

test('events that retention dropped, or a new journal, never clear an older episode', async () => {
  const w = world(2)
  w.fail(A, 'a1')
  await w.host()
  w.fail(A, 'a2', 'a3'); w.fail(disk, 'd1'); w.recover(A, 'a4', 'a1')
  assert.deepEqual([await w.host(), w.history(A), w.history(disk)], [['end after a gap', 'liveOnly'], [['a1', true, 1]], [['d1', true, 1]]])
  // Later proof of the disk is complete, so the disk clears.
  w.recover(disk, 'd2', 'd1')
  assert.deepEqual([await w.host(), w.history(A), w.history(disk)], [['end', 'liveOnly'], [['a1', true, 1]], [['d1', false, 1]]])
  // The same numbers in a new journal say nothing about the old one.
  w.db = new DatabaseSync(':memory:')
  w.publish(A, 'n1', null); w.recover(A, 'n2', 'a1')
  assert.deepEqual([await w.host(), w.history(A)], [['end after a gap', 'liveOnly'], [['a1', true, 1]]])
  // A source that reports the same gap again, or that is damaged, stops. It does not run for ever.
  const { sequence, streamGeneration } = [...w.saved().checkpoints.values()][0]
  w.journal.read = () => ({ gap: { streamGeneration, oldest: sequence + 1 } })
  assert.deepEqual(await w.host(), ['unavailable', 'unavailable after a gap'])
  w.journal.read = () => 'corrupt'
  assert.deepEqual(await w.host(), ['corrupt', 'corrupt'])
})

test('two hosts on one stream do not move each other back', async () => {
  const w = world()
  w.fail(A, 'a1', 'a2', 'a3')
  w.streams = [A]
  // This host has read a page of two events. While it pages somebody, another host finishes the stream.
  const places: number[] = [], slow: Delivery = { ...w.delivery, async send(notice) { await w.host(); return w.delivery.send(notice) } }
  const watched: CoverageStore = { transact: decide => { const result = w.store.transact(decide); places.push([...w.saved().checkpoints.values()][0]?.sequence ?? 0); return result } }
  await followStream(A, w.journal, ref => w.facts.get(ref)!, watched, slow, 2)
  assert.deepEqual(places, [...places].sort((a, b) => a - b))
  assert.deepEqual([w.history(A), w.sent.length, [...w.saved().checkpoints.values()].map(({ sequence }) => sequence)], [[['a1', true, 3]], 1, [3]])
})

/** Five open episodes and one closed. The journal has forgotten all but the last event of each stream. */
async function lost() {
  const w = world(1), sites = ['queue', 'network', 'agent', 'cache'].map((resource, i): Site => ({ ...A, resource, topic: 't' + i }))
  w.streams = [A, B, ...sites]
  for (const site of w.streams) w.fail(site, 'e1')
  await w.host()
  w.recover(sites[3], 'e2', 'e1')
  await w.host()
  return w
}
const everything = ['harbor', 'orchard']
const names = (found: Awaited<ReturnType<typeof restoreOpen>>) => found === 'denied' ? found : found.open.map(({ project, resource }) => project + '/' + resource)
const all = ['harbor/runner', 'orchard/runner', 'orchard/queue', 'orchard/network', 'orchard/agent']

test('a host without history finds every open episode, reads change nothing, and the Inbox shows the same cases', async () => {
  const w = await lost(), before = [w.bytes(), w.sent.length, w.writes], sizes: number[] = []
  const found = await restoreOpen(async after => { const page = readOpen({ projects: everything, after, limit: 2 }, w.reader); sizes.push(Object(page).rows.length); return page }, async () => [...w.granted])
  assert.deepEqual([names(found), Object(found).gaps, sizes], [all, [], [2, 2, 1]])
  assert.deepEqual(Object(found).open[0], { project: 'harbor', resource: 'runner', code: 'no-heartbeat', episode: episode(B, 'e1'), affectedRuns: 1, owner: 'operator', nextAction: 'restart it' })
  assert.deepEqual([w.bytes(), w.sent.length, w.writes], before)
  /** An episode opens once and never opens again, so an open one is revision 1. The owner saves no time of it. */
  const cases = (result: typeof found) => (project: string): CasePage | 'forbidden' => result === 'denied' || !w.granted.has(project) ? 'forbidden' :
    { complete: result.gaps.length === 0, items: result.open.filter(row => row.project === project).map(row => ({ project, source: 'incidents', object: row.episode, revision: 1, open: true, createdMs: null })) }
  const list = (result: typeof found) => inbox({ projects: everything, sources: ['incidents'], nowMs: 1000, limit: 10 }, { incidents: cases(result) })
  const shown = list(found)
  assert.deepEqual([Object(shown).rows.map((row: { link: { object: string } }) => row.link.object), Object(shown).gaps], [Object(found).open.map((row: { episode: string }) => row.episode), []])
  // One lost page is a gap in the Inbox and never an empty list.
  const cut = await restoreOpen(async after => after ? 'unavailable' : readOpen({ projects: everything, after, limit: 2 }, w.reader), async () => [...w.granted])
  const partial = list(cut)
  assert.deepEqual([names(cut), Object(partial).rows.length, Object(partial).gaps], [all.slice(0, 2), 2, everything.map(project => ({ kind: 'source', project, source: 'incidents' }))])
  w.granted.delete('harbor')
  assert.doesNotMatch(JSON.stringify(list(await restoreOpen(async after => readOpen({ projects: everything, after, limit: 2 }, w.reader), async () => [...w.granted]))), /harbor/)
})

test('a project that is retired between pages disappears, also when the last page is lost', async () => {
  const access = (w: { granted: Set<string> }) => async () => [...w.granted]
  for (const ending of ['page', 'lost', 'error'] as const) {
    const w = await lost()
    const found = await restoreOpen(async after => {
      if (after) w.granted.delete('harbor')
      if (after && ending === 'error') throw new Error('harbor timed out')
      return after && ending === 'lost' ? 'unavailable' : readOpen({ projects: everything, after, limit: 2 }, w.reader)
    }, access(w))
    assert.deepEqual([names(found), Object(found).gaps], ending === 'page' ? [all.slice(1), []] : [['orchard/runner'], ['page']], ending)
    assert.doesNotMatch(JSON.stringify(found), /harbor/)
  }
  const w = await lost(), page = (after: string | null, limit = 2) => readOpen({ projects: everything, after, limit }, w.reader)
  // Access that comes back, or comes late, was missing on an earlier page.
  w.granted.delete('harbor')
  const late = await restoreOpen(async after => { if (after) w.granted.add('harbor'); return page(after) }, access(w))
  assert.deepEqual([names(late), Object(late).gaps], [all.slice(1), ['access']])
  assert.equal(await restoreOpen(async after => page(after), async () => []), 'denied')
  assert.equal(await restoreOpen(async after => page(after), async () => { throw new Error('unknown') }), 'denied')
  // A page that repeats itself, or a list without an end, stops.
  const same = await restoreOpen(async () => page(null), access(w)), short = await restoreOpen(async after => page(after, 1), access(w), 3)
  assert.deepEqual([names(same).length, Object(same).gaps, names(short), Object(short).gaps], [2, ['page'], all.slice(0, 3), ['page']])
})

test('one page checks access before and after the read and says nothing about other projects', async () => {
  const w = await lost(), ask = (reader: Partial<EpisodeReader>, query = {}) => readOpen({ projects: everything, after: null, limit: 2, ...query }, { ...w.reader, ...reader })
  assert.deepEqual(Object(ask({}, { projects: ['harbor', 'harbor', 'elsewhere'] })).scope, ['harbor'])
  let reads = 0
  assert.deepEqual([ask({ allowed: () => false, read: select => { reads++; return w.reader.read(select) } }), reads], ['denied', 0])
  assert.deepEqual(Object(ask({}, { projects: ['orchard'], limit: 1 })).rows.map((row: { project: string }) => row.project), ['orchard'])
  assert.deepEqual(Object(ask({ allowed: () => true }, { projects: ['orchard'], limit: 9 })).rows.length, 4)
  assert.equal(ask({ allowed: () => { throw new Error('unknown') } }), 'denied')
  assert.equal(ask({ read: () => { throw new Error('locked') } }), 'unavailable')
  /** The grant ends while the owner is read. */
  const during = (left: string[], fails = false): Partial<EpisodeReader> => { let reading = false
    return { allowed: project => !reading || left.includes(project), read: select => { reading = true; if (fails) throw new Error('locked'); return w.reader.read(select) } } }
  assert.deepEqual([ask(during([])), ask(during([], true)), ask(during(['orchard'], true))], ['denied', 'denied', 'unavailable'])
  const rest = ask(during(['orchard']), { limit: 1 }) as OpenPage
  assert.deepEqual([rest.scope, rest.rows.map(row => row.resource), rest.next], [['orchard'], ['runner'], episode(A, 'e1')])
  assert.doesNotMatch(JSON.stringify(rest), /harbor/)
  // The last row that is shown is the position. An exact fit has no further page.
  assert.deepEqual([Object(ask({}, { limit: 5 })).next, Object(ask({}, { limit: 4 })).next], [null, episode({ ...A, topic: 't1' }, 'e1')])
  for (const query of [{ projects: [] }, { projects: [' '] }, { after: '' }, { limit: 0 }, { limit: 201 }, { limit: 1.5 }]) assert.equal(ask({}, query), 'invalid')
})
