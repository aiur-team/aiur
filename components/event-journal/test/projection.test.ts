// A work view that disconnects. The journal is the real one, in a SQLite file. The view, the worker and the source are simulated.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { read } from '../cursor.ts'
import { appendFact } from '../retained.ts'
import { publish, subscribe, type Fact, type Filter, type Stream } from '../topics.ts'

type Position = NonNullable<Parameters<typeof read>[0]['after']>
type Row = Pick<Fact, 'eventId' | 'digest' | 'ref'>
/** One stream on the screen. Only `current` rows may be shown without a note. `applied` says which facts the rows contain. Start without it. */
export type Projection = { rows: Map<string, Row>, status: 'current' | 'stale' | 'denied', turn: number, applied?: { stream: string, position: Position } }
/** The ports of the host. `position` is the acknowledgement, and it can be lost after the rows are shown. */
export type Ports = {
  journal: DatabaseSync | undefined
  allowed(stream: Filter): boolean
  position: { load(stream: Filter): Position | null, save(stream: Filter, position: Position): void }
  /** The complete current state of one stream from its owner. */
  source(stream: Filter): Promise<readonly Row[]>
}

/**
 * Bring one stream up to date after a reconnect. Known facts are not shown twice, and other streams are not touched.
 * It only reads. It cannot publish a fact, and it calls no listener.
 * @returns Why the rows are not current, or `current`.
 */
export async function rebuildProjection(view: Projection, { project, origin, topic }: Filter, ports: Ports, limit = 100): Promise<'current' | 'replaced' | 'unsaved' | 'unavailable' | 'corrupt' | 'liveOnly' | 'denied'> {
  const turn = ++view.turn, stream = { project, origin, topic }, name = JSON.stringify([project, origin, topic])
  const stop = <T extends string>(reason: T) => { view.status = 'stale'; return reason }
  const clear = () => { view.rows = new Map(); view.applied = undefined }
  const denied = () => { clear(); view.status = 'denied'; return 'denied' as const }
  if (view.applied?.stream !== name) clear()
  // A saved position without its rows proves nothing, for example on a new screen. It can only make this view read more, never less.
  const applied = view.applied?.position ?? null, acknowledged = applied && ports.position.load(stream)
  const ahead = applied && acknowledged && (acknowledged.streamGeneration !== applied.streamGeneration || acknowledged.sequence > applied.sequence)
  let at = ahead ? applied : acknowledged, saved = true
  function save(position: Position) {
    at = position
    view.applied = { stream: name, position }
    try { ports.position.save(stream, position); saved = true } catch { saved = false }
  }
  // Each gap needs one fetch. A journal that is replaced again and again must not keep the view busy for ever.
  for (let gaps = 0; gaps < 3;) {
    let page
    try { page = read({ ...stream, after: at, limit }, ports.journal, ports.allowed) } catch { return ports.allowed(stream) ? stop('unavailable') : denied() }
    if (typeof page === 'string') return stop(page)
    if ('gap' in page) {
      gaps++
      view.status = 'stale'
      const rows = await ports.source(stream).catch(() => undefined)
      if (view.turn !== turn) return 'replaced'
      if (!ports.allowed(stream)) return denied()
      if (!rows) return stop('unavailable')
      view.rows = new Map(rows.map(({ eventId, digest, ref }) => [eventId, { eventId, digest, ref }]))
      // Start again just before the oldest fact. Facts from the time of the fetch are read, too.
      save({ streamGeneration: page.gap.streamGeneration, sequence: page.gap.oldest - 1 })
      continue
    }
    for (const { eventId, digest, ref } of page.events) if (!view.rows.has(eventId)) view.rows.set(eventId, { eventId, digest, ref })
    // A page can be shorter than the limit, because the journal has its own limit. Only an empty page is the end.
    if (page.events.length) save({ streamGeneration: page.streamGeneration, sequence: page.through })
    else {
      view.status = 'current'
      return saved ? 'current' : 'unsaved'
    }
  }
  return 'unavailable'
}

const work = { project: 'orchard', origin: 'ci', topic: 'build.ready' }, other = { ...work, project: 'harbor' }
const row = (eventId: string) => ({ eventId, digest: 'd-' + eventId, ref: 'run/' + eventId })
const fact = (eventId: string, stream: Filter = work) => ({ ...stream, ...row(eventId) })
function world(t: TestContext, keep = 100) {
  const root = mkdtempSync(join(tmpdir(), 'projection-')), db = new DatabaseSync(join(root, 'journal.sqlite'), { timeout: 5000 })
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  const positions = new Map<string, Position>(), stream: Stream = { bindings: new Set(), append: fact => appendFact(fact, db, keep) }
  const w = {
    db, lose: false, granted: true, fetched: [] as string[], state: [] as Row[], onFetch: async () => {},
    stream,
    send: (eventId: string, retain = true, to: Filter = work) => publish(stream, { ...fact(eventId, to), retain }),
  }
  const ports: Ports = {
    journal: db, allowed: () => w.granted,
    position: { load: stream => positions.get(JSON.stringify(stream)) ?? null, save(stream, position) { if (w.lose) throw new Error('connection lost'); positions.set(JSON.stringify(stream), position) } },
    async source(stream) { w.fetched.push(stream.project); const rows = [...w.state]; await w.onFetch(); return rows },
  }
  return Object.assign(w, { ports, position: (stream: Filter = work) => positions.get(JSON.stringify(stream))?.sequence })
}
const empty = (): Projection => ({ rows: new Map(), status: 'stale', turn: 0 })
const shown = ({ rows }: Projection) => [...rows.keys()].join(' ')

test('one fact is shown once over ten reconnects after a lost acknowledgement, and no worker wakes', async t => {
  const w = world(t), view = empty(), direct: string[] = [], worker: string[] = []
  subscribe(w.stream, work, ({ eventId }) => { worker.push(eventId) })
  const leave = subscribe(w.stream, work, ({ eventId }) => { direct.push(eventId) })
  w.send('E')
  leave()
  // The view and the direct callback are away. A kept fact and a live pulse arrive.
  w.send('F')
  assert.deepEqual(w.send('pulse', false), { streamGeneration: null, sequence: null, duplicate: null, failed: 0 })
  w.lose = true
  assert.equal(await rebuildProjection(view, work, w.ports), 'unsaved')
  assert.deepEqual([shown(view), view.status, w.position()], ['E F', 'current', undefined])
  for (let i = 0; i < 10; i++) {
    if (i === 5) w.lose = false
    // The publisher does not know either, so it sends F again each time.
    const again = w.send('F')
    assert.ok(typeof again === 'object' && again.duplicate)
    assert.equal(await rebuildProjection(view, work, w.ports), i < 5 ? 'unsaved' : 'current')
    assert.deepEqual([...view.rows.values()], [row('E'), row('F')])
  }
  assert.equal(w.position(), 2)
  // The direct callback never hears of F. The worker heard each event once, when it happened.
  assert.deepEqual([direct, worker, w.fetched], [['E'], ['E', 'F', 'pulse'], []])
  // A new screen without its position reads the kept facts again. The pulse stays away.
  const fresh = empty()
  assert.equal(await rebuildProjection(fresh, work, w.ports), 'current')
  assert.equal(shown(fresh), 'E F')
})

test('a gap rebuilds this stream from its source once and leaves the other project alone', async t => {
  const w = world(t, 2), view = empty(), harbor = empty()
  w.send('A')
  w.send('H', true, other)
  await rebuildProjection(view, work, w.ports)
  await rebuildProjection(harbor, other, w.ports)
  const { rows } = harbor
  // Only D and E are kept. B and C are lost for this view.
  for (const id of ['B', 'C', 'D', 'E']) w.send(id)
  w.state = ['B', 'C', 'D'].map(row)
  // E2 arrives during the fetch and pushes D out of the journal. So the view must ask once more.
  w.onFetch = async () => { assert.equal(view.status, 'stale'); w.onFetch = async () => {}; w.send('E2') }
  assert.equal(await rebuildProjection(view, work, w.ports), 'current')
  // A is not in the current state any more. E and E2 come from the journal.
  assert.deepEqual([shown(view), view.status, w.fetched, w.position()], ['B C D E E2', 'current', ['orchard', 'orchard'], 6])
  assert.deepEqual([harbor.rows === rows, shown(harbor), harbor.status, w.position(other)], [true, 'H', 'current', 1])
  assert.equal(await rebuildProjection(view, work, w.ports), 'current')
  assert.equal(w.fetched.length, 2)
})

test('a replaced journal is a gap, although its numbers fit', async t => {
  const w = world(t), view = empty()
  for (const id of ['A', 'B']) w.send(id)
  await rebuildProjection(view, work, w.ports)
  w.db.exec('DELETE FROM facts; DELETE FROM streams')
  for (const id of ['X', 'Y', 'Z']) w.send(id)
  w.state = ['X', 'Y'].map(row)
  assert.equal(await rebuildProjection(view, work, w.ports), 'current')
  assert.deepEqual([shown(view), w.fetched], ['X Y Z', ['orchard']])
})

test('while the source is away the old rows stay and are not current', async t => {
  const w = world(t, 1), view = empty(), source = w.ports.source
  w.send('A')
  await rebuildProjection(view, work, w.ports)
  for (const id of ['B', 'C']) w.send(id)
  w.ports.source = async () => { throw new Error('offline') }
  for (let i = 0; i < 2; i++) assert.equal(await rebuildProjection(view, work, w.ports), 'unavailable')
  assert.deepEqual([shown(view), view.status, w.position()], ['A', 'stale', 1])
  w.ports.source = source
  w.state = [row('B')]
  assert.equal(await rebuildProjection(view, work, w.ports), 'current')
  assert.equal(shown(view), 'B C')
  // The journal moves on during each fetch. The view gives up and says so.
  w.send('D')
  w.send('E')
  w.fetched.length = 0
  w.onFetch = async () => { for (const id of ['x', 'y']) w.send(id + w.fetched.length) }
  assert.equal(await rebuildProjection(view, work, w.ports), 'unavailable')
  assert.deepEqual([view.status, w.fetched.length], ['stale', 3])
})

test('a slow rebuild does not replace the result of a newer connection', async t => {
  const w = world(t, 1), view = empty(), held = Promise.withResolvers<void>()
  w.send('A')
  await rebuildProjection(view, work, w.ports)
  for (const id of ['B', 'C']) w.send(id)
  w.state = [row('A')]
  w.onFetch = () => held.promise
  const slow = rebuildProjection(view, work, w.ports)
  w.onFetch = async () => {}
  w.state = [row('B')]
  assert.equal(await rebuildProjection(view, work, w.ports), 'current')
  held.resolve()
  assert.equal(await slow, 'replaced')
  assert.deepEqual([shown(view), view.status, w.position()], ['B C', 'current', 3])
})

test('without access the view is empty, also when access ends during a fetch', async t => {
  const w = world(t, 1), view = empty()
  w.send('A')
  await rebuildProjection(view, work, w.ports)
  w.granted = false
  assert.equal(await rebuildProjection(view, work, w.ports), 'denied')
  assert.deepEqual([shown(view), view.status], ['', 'denied'])
  w.granted = true
  assert.equal(await rebuildProjection(view, work, w.ports), 'current')
  assert.equal(shown(view), 'A')
  for (const id of ['B', 'C']) w.send(id)
  w.state = [row('B')]
  w.onFetch = async () => { w.granted = false }
  assert.equal(await rebuildProjection(view, work, w.ports), 'denied')
  assert.deepEqual([shown(view), view.status, w.position()], ['', 'denied', 1])
  // Access ends during the read of the journal.
  const late = empty(), calm = world(t)
  calm.send('A')
  late.rows.set('A', row('A'))
  let checks = 0
  assert.equal(await rebuildProjection(late, work, { ...calm.ports, allowed: () => ++checks < 2 }), 'denied')
  assert.equal(shown(late), '')
})

test('a missing or damaged journal keeps the rows and says that they are not current', async t => {
  const w = world(t), view = empty()
  w.send('A')
  await rebuildProjection(view, work, w.ports)
  assert.equal(await rebuildProjection(view, work, { ...w.ports, journal: undefined }), 'liveOnly')
  assert.deepEqual([shown(view), view.status], ['A', 'stale'])
  w.db.exec('DELETE FROM facts')
  assert.equal(await rebuildProjection(view, work, w.ports), 'corrupt')
  assert.deepEqual([shown(view), view.status, w.fetched], ['A', 'stale', []])
})

test('small pages show the same facts as one large page', async t => {
  const w = world(t)
  for (const id of ['A', 'B', 'C', 'D']) w.send(id)
  for (const limit of [1, 2, 3, 4, 5, 100]) {
    const view = empty()
    assert.equal(await rebuildProjection(view, work, w.ports, limit), 'current')
    assert.equal(shown(view), 'A B C D')
  }
})

test('a limit above the limit of the journal does not end the read early', async t => {
  const w = world(t, 3000), view = empty()
  w.db.exec('PRAGMA synchronous = OFF')
  for (let i = 1; i <= 2001; i++) w.send('n' + i)
  assert.equal(await rebuildProjection(view, work, w.ports, 5000), 'current')
  assert.deepEqual([view.rows.size, view.rows.has('n2001'), w.position()], [2001, true, 2001])
})

test('one screen that changes its stream never mixes projects', async t => {
  const w = world(t, 1), view = empty()
  w.send('A')
  w.send('H', true, other)
  await rebuildProjection(view, work, w.ports)
  await rebuildProjection(view, other, w.ports)
  assert.deepEqual([shown(view), view.status], ['H', 'current'])
  // Both positions are saved. The rows of the first stream are gone, so they are read again.
  assert.equal(await rebuildProjection(view, work, w.ports), 'current')
  assert.equal(shown(view), 'A')
  // The first stream has a gap and its source is slow. The screen changes in this time.
  for (const id of ['B', 'C']) w.send(id)
  const held = Promise.withResolvers<void>(), target = { ...work }
  w.state = [row('B')]
  w.onFetch = () => held.promise
  const slow = rebuildProjection(view, target, w.ports)
  assert.equal(await rebuildProjection(view, other, w.ports), 'current')
  held.resolve()
  assert.equal(await slow, 'replaced')
  assert.deepEqual([shown(view), view.status, w.position(), w.position(other)], ['H', 'current', 1, 1])
  // With a journal that is away, the rows of the other project do not stay, either.
  assert.equal(await rebuildProjection(view, work, { ...w.ports, journal: undefined }), 'liveOnly')
  assert.deepEqual([shown(view), view.status], ['', 'stale'])
  // A caller that changes its filter during the fetch does not move the rebuild to another stream.
  w.onFetch = async () => { target.project = 'harbor' }
  assert.equal(await rebuildProjection(view, target, w.ports), 'current')
  assert.deepEqual([shown(view), w.position(), w.position(other)], ['B C', 3, 1])
})

test('a position that another screen saved does not hide facts from this one', async t => {
  const w = world(t), first = empty(), second = empty()
  w.send('A')
  await rebuildProjection(first, work, w.ports)
  w.send('B')
  await rebuildProjection(second, work, w.ports)
  assert.equal(w.position(), 2)
  assert.equal(await rebuildProjection(first, work, w.ports), 'current')
  assert.equal(shown(first), 'A B')
  // The journal is replaced, and the other screen is the first one to read it.
  w.db.exec('DELETE FROM facts; DELETE FROM streams')
  w.send('X')
  w.state = [row('X')]
  await rebuildProjection(empty(), work, w.ports)
  assert.equal(w.position(), 1)
  w.send('Y')
  assert.equal(await rebuildProjection(first, work, w.ports), 'current')
  assert.deepEqual([shown(first), w.fetched], ['X Y', ['orchard']])
})
