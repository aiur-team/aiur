// Two watchdogs, one listener that restarts, and a fresh reader. The incident rules and the notices are the real ones. The journal (BO-16), the store, the page read and the paging service are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { commitNotice, type Delivery, type Notice, type NoticeState, type Receipt } from '../src/notices.ts'
import type { Monitor, Recovery } from '../src/recovery.ts'
import type { Signal } from '../src/signal.ts'

type Event = Signal | Recovery
type Range = { from: number, through: number }
/** What the incident owner keeps. The place in the journal and the heard ranges are saved with the incidents. */
type Saved = NoticeState & { cursor: number, heard: Map<string, Range> }
/** The shared store of the incident owner. It holds bytes, so nothing survives in the memory of a host. */
export type Owner = { read(): Saved, write(state: Saved): void }
export type Journal = { after(cursor: number): readonly { position: number, event: Event }[] }

const streamOf = ({ project, resource, origin, topic, streamGeneration }: Event) => JSON.stringify([project, resource, origin, topic, streamGeneration])

/**
 * Deliver every event after the saved place, and resume notices that were saved but not confirmed.
 * A host can stop anywhere. The next one starts at the saved place and repeats at most what was not saved.
 */
export async function replayWatchdog(journal: Journal, owner: Owner, delivery: Delivery, may: (project: string) => boolean) {
  const answers: string[] = []
  /** Apply one step with the grant and the range of now, and save all of it or nothing. */
  const store = (event?: Event) => ({ transact<T>(decide: (state: NoticeState, monitor: Monitor) => T) {
    const state = owner.read()
    if (!event) { const result = decide(state, undefined!); owner.write(state); return result }
    const { project, resource, origin, topic, streamGeneration, sequence } = event, stream = streamOf(event), old = state.heard.get(stream)
    // A hole starts a new range. What was lost in it stays unknown.
    const range = !old || sequence > old.through + 1 ? { from: sequence, through: sequence } : { from: old.from, through: Math.max(old.through, sequence) }
    const result = decide(state, { project, resource, origin, topic, streamGeneration, authorized: may(project), ...range })
    if (result !== 'denied') state.heard.set(stream, range)
    owner.write(state)
    return result
  } })
  for (const { notice, status } of [...owner.read().notices.values()]) if (status !== 'confirmed') await commitNotice({ noticeKey: notice.noticeKey }, store(), delivery)
  for (const { position, event } of journal.after(owner.read().cursor)) {
    const result = await commitNotice(event, store(event), delivery)
    // Without access this event is not done. A host with access must still get it.
    if (result === 'denied' && !may(event.project)) return [...answers, 'denied']
    answers.push(typeof result === 'string' ? result : result.status)
    const state = owner.read()
    state.cursor = position
    owner.write(state)
  }
  return answers
}

export type Open = { project: string, resource: string, episode: string }
export type Page = { scope: readonly string[], rows: readonly Open[], next: string | null }
/** Read one page of open episodes with the access of now. It must not change anything. */
export type ReadPage = (after: string | null, limit: number) => Promise<Page>

/**
 * List what is still open for a reader that knows nothing. A page that is missing is a gap and never "nothing is open".
 * `access` gives the projects of this reader now. It is asked last, also after a failure, and a gap names no project or episode.
 */
export async function openEpisodes(read: ReadPage, access: () => Promise<readonly string[]>, limit = 2, most = 50): Promise<{ open: Open[], gaps: string[] } | 'denied'> {
  const pages: Page[] = [], gaps: string[] = []
  let after: string | null = null
  do {
    const page: Page | null = pages.length < most ? await read(after, limit).catch(() => null) : null
    if (!page || (page.next !== null && after !== null && page.next <= after)) { gaps.push('a page is missing'); break }
    pages.push(page)
    after = page.next
  } while (after !== null)
  const last = await access().catch((): readonly string[] => [])
  if (!last.length) return 'denied'
  // Access that came later was missing on the earlier pages.
  if (last.some(project => pages.some(page => !page.scope.includes(project)))) gaps.push('access came later')
  return { open: pages.flatMap(page => page.rows).filter(row => last.includes(row.project)), gaps }
}

const base = { origin: 'watchdog', topic: 'health', streamGeneration: 'g1', code: 'no-heartbeat', owner: 'operator', nextAction: 'restart it' }
const A = { ...base, project: 'orchard', resource: 'runner' }, B = { ...base, project: 'harbor', resource: 'runner' }
type Scope = typeof A
const fail = ({ ...scope }: Scope, sequence: number): Event => ({ ...scope, kind: 'failure', sequence, eventId: 'e' + sequence, run: 'run-' + sequence, evidenceRef: 'proof-' + sequence })
const recover = ({ owner, nextAction, ...scope }: Scope, sequence: number, first: number, eventId = 'e' + sequence): Event =>
  ({ ...scope, kind: 'recovered', sequence, eventId, evidenceRef: 'proof-' + eventId, episode: episode(scope, first) })
/** The first failure names the episode. */
const episode = ({ project, origin, topic }: Pick<Scope, 'project' | 'origin' | 'topic'>, first: number) => JSON.stringify([project, origin, topic, 'e' + first])

function world() {
  let bytes = serialize({ episodes: new Map(), seen: new Map(), deployments: new Map(), notices: new Map(), cursor: 0, heard: new Map() } satisfies Saved)
  const granted = new Set(['orchard', 'harbor']), log: { position: number, event: Event }[] = []
  const w = {
    granted, log, writes: 0, stop: Infinity, sent: [] as Notice[], arrived: new Map<string, string>(), loseReply: false, vanish: false, down: new Set<string | null>(),
    bytes: () => bytes.toString('hex'),
    publish(...events: Event[]) { for (const event of events) log.push({ position: (log.at(-1)?.position ?? 0) + 1, event }) },
    owner: {
      read: (): Saved => deserialize(bytes) as Saved,
      // The host stops before this save.
      write(state: Saved) { if (++w.writes >= w.stop) throw new Error('host stopped'); bytes = serialize(state) },
    } as Owner,
    delivery: {
      allowed: (notice: Notice): boolean => granted.has(notice.project),
      async send(notice: Notice): Promise<Receipt | null> {
        if (w.vanish) { w.vanish = false; throw new Error('never left') }
        w.sent.push(notice)
        w.arrived.set(notice.noticeKey, 'receipt-' + w.arrived.size)
        if (w.loseReply) { w.loseReply = false; throw new Error('no reply') }
        return { noticeKey: notice.noticeKey, receipt: w.arrived.get(notice.noticeKey)! }
      },
      async lookup({ noticeKey }: Notice): Promise<Receipt | null> { const receipt = w.arrived.get(noticeKey); return receipt ? { noticeKey, receipt } : null },
    } as Delivery,
    /** A new host reads the journal from the saved place. */
    host: (): Promise<string[]> => replayWatchdog({ after: cursor => log.filter(({ position }) => position > cursor) }, w.owner, w.delivery, project => granted.has(project)),
    /** The simulated page read of the incident owner. V1 has no such read yet. */
    page: (async (after: string | null, limit: number): Promise<Page> => {
      if (w.down.delete(after)) throw new Error('page unavailable')
      const rows = [...w.owner.read().episodes].flatMap(([incident, list]) => list.filter(item => item.active).map(item => { const [project, resource] = JSON.parse(incident); return { project, resource, episode: item.id } }))
        .filter(row => granted.has(row.project) && (after === null || row.episode > after)).sort((a, b) => a.episode < b.episode ? -1 : 1)
      return { scope: [...granted], rows: rows.slice(0, limit), next: rows.length > limit ? rows[limit - 1].episode : null }
    }) as ReadPage,
    access: async (): Promise<readonly string[]> => [...granted],
    history: ({ project, resource, code }: Scope): [string, boolean, number][] => (w.owner.read().episodes.get(JSON.stringify([project, resource, code])) ?? []).map(item => [item.id, item.active, item.runs.size]),
    pages: (): string[][] => w.sent.map(({ kind, project, episode }) => [kind, project, episode]),
  }
  return w
}
const burst = [fail(A, 1), fail(B, 1), fail(A, 2), fail(B, 2), fail(A, 3), fail(B, 3)]
const story = [...burst, recover(A, 4, 1), recover(A, 5, 1, 'e4'), fail(A, 6)]
const wanted = [['opening', 'orchard', episode(A, 1)], ['opening', 'harbor', episode(B, 1)], ['recovery', 'orchard', episode(A, 1)], ['opening', 'orchard', episode(A, 6)]]

test('two watchdogs each open once, only A clears once, and a later failure of A is a new episode', async () => {
  const w = world()
  // The journal delivers the first failure of A once more. It is no new run and no hole.
  w.publish(...burst, fail(A, 1))
  await w.host()
  assert.deepEqual([w.history(A), w.history(B)], [[[episode(A, 1), true, 3]], [[episode(B, 1), true, 3]]])
  // The recovery comes twice: the same event at a new position, and later as another event.
  w.publish(recover(A, 4, 1), recover(A, 5, 1, 'e4'), recover(A, 6, 1))
  assert.deepEqual(await w.host(), ['confirmed', 'noNotice', 'stale'])
  assert.deepEqual([w.history(A), w.history(B)], [[[episode(A, 1), false, 3]], [[episode(B, 1), true, 3]]])
  w.publish(fail(A, 7), recover(A, 4, 1))
  await w.host()
  assert.deepEqual([w.history(A), w.history(B)], [[[episode(A, 1), false, 3], [episode(A, 7), true, 1]], [[episode(B, 1), true, 3]]])
  assert.deepEqual(w.pages(), [...wanted.slice(0, 3), ['opening', 'orchard', episode(A, 7)]])
  assert.equal(new Set(w.sent.map(notice => notice.noticeKey)).size, 4)
})

test('a listener that stops at any save repeats no page and loses none', async () => {
  const whole = world()
  whole.publish(...story)
  await whole.host()
  assert.deepEqual(whole.pages(), wanted)
  for (let stop = 1; stop <= whole.writes; stop++) {
    const w = world()
    w.publish(...story)
    w.stop = stop
    await assert.rejects(w.host(), /host stopped/)
    w.stop = Infinity
    await w.host()
    assert.deepEqual(w.pages().map(String).sort(), wanted.map(String).sort(), 'stop ' + stop)
    assert.deepEqual([w.history(A), w.history(B), [...w.owner.read().notices.values()].map(item => item.status)], [whole.history(A), whole.history(B), Array(4).fill('confirmed')], 'stop ' + stop)
  }
  // The page arrived and the reply did not. The next host asks and does not page again.
  const w = world()
  w.publish(fail(A, 1))
  w.loseReply = true
  assert.deepEqual(await w.host(), ['pending'])
  await w.host()
  assert.deepEqual([w.sent.length, w.owner.read().notices.get(w.sent[0].noticeKey)!.status], [1, 'confirmed'])
  // A page that never arrived looks the same at first. It stays uncertain and visible, and nobody is paged twice.
  const gone = world()
  gone.publish(fail(A, 1))
  gone.vanish = true
  await gone.host()
  await gone.host()
  assert.deepEqual([gone.sent.length, [...gone.owner.read().notices.values()].map(item => item.status)], [0, ['pending']])
})

test('a lost event or missing access keeps the episode open', async () => {
  const w = world()
  // Failure 2 is not lost for the owner, only for this listener. It could be newer than the recovery.
  // The other watchdog has a number 2, and that says nothing about this one.
  w.publish(fail(A, 1), fail(B, 1), fail(B, 2), recover(A, 3, 1))
  assert.deepEqual([await w.host(), w.history(A)], [['confirmed', 'confirmed', 'noNotice', 'gap'], [[episode(A, 1), true, 1]]])
  const closed = world()
  closed.publish(fail(A, 1), fail(B, 1), fail(A, 2))
  closed.granted.delete('harbor')
  // The place in the journal waits at the event that this host may not handle.
  assert.deepEqual([await closed.host(), closed.owner.read().cursor, closed.history(B)], [['confirmed', 'denied'], 1, []])
  closed.granted.add('harbor')
  await closed.host()
  assert.deepEqual([closed.owner.read().cursor, closed.history(A), closed.history(B)], [3, [[episode(A, 1), true, 2]], [[episode(B, 1), true, 1]]])
  // The journal forgets a refused event before anybody may read it. The next recovery does not cover it.
  closed.granted.delete('harbor')
  closed.publish(fail(B, 2))
  assert.deepEqual(await closed.host(), ['denied'])
  closed.log.pop()
  closed.granted.add('harbor')
  closed.log.push({ position: 5, event: recover(B, 3, 1) })
  assert.deepEqual([await closed.host(), closed.history(B)], [['gap'], [[episode(B, 1), true, 1]]])
})

/** Five open episodes and one closed. The journal keeps only the last event. */
async function lost() {
  const w = world(), more = ['disk', 'network', 'queue', 'agent'].map((resource, i) => fail({ ...A, resource, topic: 't' + i }, 1))
  w.publish(...burst, ...more, recover({ ...A, resource: 'disk', topic: 't0' }, 2, 1))
  await w.host()
  w.log.splice(0, w.log.length - 1)
  return w
}
const names = (list: Awaited<ReturnType<typeof openEpisodes>>) => list === 'denied' ? list : list.open.map(row => row.project + '/' + row.resource)

test('an empty reader finds every open episode in small pages, and reading pages nobody', async () => {
  const w = await lost(), before = [w.bytes(), w.sent.length, w.writes]
  // The journal alone would show the recovery of the disk and nothing that is open.
  assert.deepEqual(w.log.map(({ event }) => event.kind), ['recovered'])
  const asked: (string | null)[] = [], sizes: number[] = []
  const counted: ReadPage = async (after, limit) => { asked.push(after); const page = await w.page(after, limit); sizes.push(page.rows.length); return page }
  const found = await openEpisodes(counted, w.access)
  assert.deepEqual([names(found), Object(found).gaps, sizes], [['harbor/runner', 'orchard/runner', 'orchard/network', 'orchard/queue', 'orchard/agent'], [], [2, 2, 1]])
  assert.equal(new Set(asked).size, 3)
  assert.deepEqual([w.bytes(), w.sent.length, w.writes], before)
  w.granted.delete('harbor')
  assert.deepEqual([names(await openEpisodes(w.page, w.access)), names(await openEpisodes(w.page, w.access, 10))], Array(2).fill(['orchard/runner', 'orchard/network', 'orchard/queue', 'orchard/agent']))
  w.granted.clear()
  assert.equal(await openEpisodes(w.page, w.access), 'denied')
})

test('a page that is missing or was read with other access is a gap', async () => {
  const w = await lost(), first = episode(A, 1)
  w.down.add(null)
  assert.deepEqual(await openEpisodes(w.page, w.access), { open: [], gaps: ['a page is missing'] })
  w.down.add(first)
  const half = await openEpisodes(w.page, w.access)
  assert.deepEqual([names(half), Object(half).gaps], [['harbor/runner', 'orchard/runner'], ['a page is missing']])
  // A page that repeats itself, or a list without an end, stops.
  const again: ReadPage = async (_, limit) => w.page(null, limit)
  const same = await openEpisodes(again, w.access)
  assert.deepEqual([names(same).length, Object(same).gaps], [2, ['a page is missing']])
  assert.deepEqual([names(await openEpisodes(w.page, w.access, 1, 3)), Object(await openEpisodes(w.page, w.access, 1, 3)).gaps.length], [['harbor/runner', 'orchard/runner', 'orchard/network'], 1])
  // Access changes between two pages.
  const change = (step: () => void): ReadPage => async (after, limit) => { if (after) step(); return w.page(after, limit) }
  const less = await openEpisodes(change(() => w.granted.delete('harbor')), w.access)
  assert.deepEqual([names(less), Object(less).gaps], [['orchard/runner', 'orchard/network', 'orchard/queue', 'orchard/agent'], []])
  const more = await openEpisodes(change(() => w.granted.add('harbor')), w.access)
  assert.deepEqual([names(more), Object(more).gaps], [['orchard/runner', 'orchard/network', 'orchard/queue', 'orchard/agent'], ['access came later']])
  // Page one shows both projects. Then one of them, or all, are taken away and page two fails.
  const failing = (step: () => void): ReadPage => async (after, limit) => { if (after) { step(); throw new Error('timeout') } return w.page(after, limit) }
  const cut = await openEpisodes(failing(() => w.granted.delete('harbor')), w.access)
  assert.deepEqual([names(cut), Object(cut).gaps], [['orchard/runner'], ['a page is missing']])
  assert.doesNotMatch(JSON.stringify(cut), /harbor/)
  w.granted.add('harbor')
  // Access also ends after the last page.
  const end = await openEpisodes(w.page, async () => ['orchard'], 10)
  assert.doesNotMatch(JSON.stringify(end), /harbor/)
  assert.equal(await openEpisodes(failing(() => w.granted.clear()), w.access), 'denied')
  assert.equal(await openEpisodes(w.page, async () => { throw new Error('unknown access') }), 'denied')
})
