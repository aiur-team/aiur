import assert from 'node:assert/strict'
import test from 'node:test'
import type { TicketKey } from './detail.ts'
import { createTicketDetailController, type TicketDetailController, type DetailReader, type DetailState, type History, type Notice, type Page, type Snapshot } from './controller.ts'

const A: TicketKey = { project: 'A', repository: 'org/A', ticket: '4', generation: '1' }
const B: TicketKey = { ...A, project: 'B', repository: 'org/B' }
const entry = (id: string) => ({ id, attempt: 'one', atMs: 5, text: 'said ' + id })
const past = (ids: string[], cursor: string | null = null, gap = false): History => ({ entries: ids.map(entry), cursor, gap })
const snapshot = (key: TicketKey, revision: number, more: Partial<Snapshot> = {}): Snapshot => ({ status: 'read', key, revision,
  sources: { lifecycle: { status: 'read', key, observedMs: 10, value: { state: 'Active', revision: 'r' + revision } } }, history: { review: past(['r8'], 'R1'), chat: past(['c8'], 'C1') }, ...more })
const page = (key: TicketKey, more: Partial<Page> = {}): Page => ({ status: 'read', key, source: 'review', asked: 'R1', revision: 5, ...past(['r5']), ...more })
const settle = () => new Promise(resolve => { setImmediate(resolve) })

/** A simulated host. Its reads ignore cancellation, and the test decides when and in which order they end. */
function open(first: TicketKey | null = A, changed?: (state: DetailState, controller: TicketDetailController) => void) {
  type Call = { key: TicketKey, asked?: string, signal: AbortSignal, end(answer: unknown): Promise<unknown>, fail(): Promise<unknown> }
  const reads: Call[] = [], pages: Call[] = [], streams: { key: TicketKey, notice(event: Notice): void, ended: number }[] = [], states: DetailState[] = []
  const wait = <T>(list: Call[], key: TicketKey, signal: AbortSignal, asked?: string) => new Promise<T>((resolve, reject) => {
    list.push({ key, asked, signal, end(answer) { resolve(answer as T); return settle() }, fail() { reject(Error('offline')); return settle() } })
  })
  const reader: DetailReader = {
    read: (key, signal) => wait(reads, key, signal),
    earlier: (key, source, cursor, signal) => wait(pages, key, signal, source + ' ' + cursor),
    subscribe(key, notice) { const stream = { key, notice, ended: 0 }; streams.push(stream); return () => { stream.ended++ } },
  }
  const controller: TicketDetailController = createTicketDetailController(reader, state => { states.push(state); changed?.(state, controller) })
  if (first) assert.equal(controller.open(first), true)
  return { controller, reader, reads, pages, streams, states, status: () => controller.state.status, revision: () => controller.state.revision,
    ids: (source = 'review') => controller.state.history[source]?.entries.map(({ id }) => id) }
}
/** A ticket at revision 8 that is on the screen. */
async function ready(key = A) {
  const host = open(key)
  await host.reads[0].end(snapshot(key, 8))
  assert.equal(host.status(), 'ready')
  return host
}

test('A answers after B, and only B #4 is shown', async () => {
  const { controller, reads, streams, status } = open()
  controller.open(B)
  assert.deepEqual([reads[0].signal.aborted, streams.map(({ ended }) => ended)], [true, [1, 0]])
  await reads[1].end(snapshot(B, 8))
  const shown = controller.state
  await reads[0].end(snapshot(A, 9))
  streams[0].notice({ status: 'changed', key: B, revision: 99 })
  streams[0].notice({ status: 'denied' })
  assert.deepEqual([controller.state, status(), shown.key, reads.length], [shown, 'ready', B, 2])
  assert.equal(controller.detail(20)?.lifecycle.status, 'current')
  // The same ticket again is a new opening. An answer to the first one does not count.
  controller.open(B)
  controller.open(B)
  await reads[2].end(snapshot(B, 7))
  assert.deepEqual([status(), controller.state.revision, controller.detail(20)], ['loading', null, null])
})

test('an answer for another ticket or opening is not shown', async () => {
  for (const key of [B, { ...A, project: 'B' }, { ...A, repository: 'org/B' }, { ...A, ticket: '5' }, { ...A, generation: '2' }]) {
    const { reads, status, revision } = open()
    await reads[0].end(snapshot(key, 8))
    assert.deepEqual([status(), revision()], ['stale', null], JSON.stringify(key))
  }
})

test('history of revision 5 extends its own source and leaves revision 8', async () => {
  const { controller, pages, ids, revision } = await ready(B)
  const review = controller.loadEarlier('review'), chat = controller.loadEarlier('chat')
  // A second request for the same source waits for the first.
  assert.equal(await controller.loadEarlier('review'), false)
  assert.deepEqual(pages.map(({ asked }) => asked), ['review R1', 'chat C1'])
  const before = controller.detail(20)
  await pages[1].end(page(B, { source: 'chat', asked: 'C1', ...past(['c6', 'c8'], 'C2') }))
  await pages[0].end(page(B))
  assert.deepEqual([await review, await chat, revision()], [true, true, 8])
  assert.deepEqual([ids('review'), ids('chat')], [['r5', 'r8'], ['c6', 'c8']])
  assert.deepEqual([controller.state.history.review.cursor, controller.state.history.chat.cursor], [null, 'C2'])
  assert.deepEqual(controller.detail(20), before)
  // There is nothing before the last page.
  assert.deepEqual([await controller.loadEarlier('review'), await controller.loadEarlier('files'), pages.length], [false, false, 2])
})

test('a page of B #4 for A #4 changes no entry, cursor, revision or header', async () => {
  const wrong: Partial<Page>[] = [{ key: B, cursor: 'B2' }, { key: { ...A, generation: '0' } }, { source: 'chat' }, { asked: 'R0' }, { revision: 9 }, { revision: -1 }, { revision: NaN },
    { gap: true }, { gap: undefined }, { cursor: 'R1' }, { cursor: '' }, { entries: null as never }, { entries: [entry(' ')] }, { entries: [{ ...entry('r5'), text: 4 as never }] }]
  for (const more of [...wrong, undefined, null, { status: 'missing' }, { status: 'stale' }, { status: 'unavailable' }, { status: 'odd' }]) {
    const { controller, pages, status } = await ready(), before = controller.state, header = controller.detail(20)
    const loaded = controller.loadEarlier('review')
    await pages[0].end(more && !('status' in more) ? page(A, more) : more)
    assert.equal(await loaded, false, JSON.stringify(more))
    // Only the gap in this one source is new.
    assert.deepEqual([controller.state, controller.detail(20), status()], [{ ...before, history: { ...before.history, review: { ...before.history.review, gap: true } } }, header, 'ready'])
    // The reader can ask again, and a good page closes the gap.
    const again = controller.loadEarlier('review')
    await pages[1].end(page(A))
    assert.deepEqual([await again, controller.state.history.review.gap], [true, false])
  }
})

test('a page can come from any revision up to the shown one', async () => {
  for (const revision of [0, 8]) {
    const { controller, pages } = await ready(), loaded = controller.loadEarlier('review')
    await pages[0].end(page(A, { revision }))
    assert.equal(await loaded, true)
  }
})

test('a gap that the owner reported stays after an earlier page', async () => {
  const { controller, reads, pages, ids } = open()
  await reads[0].end(snapshot(A, 8, { history: { review: past(['r8'], 'R1', true) } }))
  const loaded = controller.loadEarlier('review')
  await pages[0].end(page(A))
  assert.deepEqual([await loaded, ids(), controller.state.history.review.gap], [true, ['r5', 'r8'], true])
})

test('ten notices of one revision cost one read, also when nothing is held', async () => {
  const notice = { status: 'changed', key: A, revision: 9 } as const
  const ten = (stream: { notice(event: Notice): void }) => { for (let i = 0; i < 10; i++) stream.notice(notice) }
  const { reads, streams, status, revision, states } = await ready()
  ten(streams[0])
  assert.equal(reads.length, 2)
  // The old evidence stays on the screen while the next one loads.
  assert.deepEqual([status(), revision()], ['loading', 8])
  await reads[1].end(snapshot(A, 9))
  ten(streams[0])
  assert.deepEqual([reads.length, status(), revision(), states.map(state => state.status)], [2, 'ready', 9, ['loading', 'ready', 'loading', 'ready']])
  for (const bad of ['missing', 'unavailable', 'stale', 'odd', null]) {
    const cold = open()
    ten(cold.streams[0])
    await cold.reads[0].end(bad && { status: bad })
    // The opening did not know of revision 9, so the ten notices get one read of their own. Then nobody tries again.
    assert.deepEqual([cold.reads.length, cold.status()], [2, 'loading'])
    await cold.reads[1].end(bad && { status: bad })
    ten(cold.streams[0])
    await settle()
    assert.deepEqual([cold.reads.length, cold.status(), cold.revision()], [2, bad === 'odd' || !bad ? 'unavailable' : bad, null])
  }
  // The store fills while the first read still says that it holds nothing.
  const filled = open()
  filled.streams[0].notice({ ...notice, revision: 8 })
  await filled.reads[0].end({ status: 'unavailable' })
  await filled.reads[1].end(snapshot(A, 8))
  assert.deepEqual([filled.reads.length, filled.status(), filled.revision()], [2, 'ready', 8])
  // Other tickets and broken numbers are no news.
  for (const event of [{ ...notice, key: B, revision: 20 }, { ...notice, revision: NaN }, { ...notice, revision: 9.5 }, { ...notice, revision: 8 }]) streams[0].notice(event)
  assert.equal(reads.length, 2)
})

test('a burst during a read costs one more read, and an owner that lags is shown as stale', async () => {
  const { reads, streams, status, revision } = await ready()
  const notice = (revision: number) => streams[0].notice({ status: 'changed', key: A, revision })
  for (let revision = 9; revision < 19; revision++) notice(revision)
  assert.equal(reads.length, 2)
  await reads[1].end(snapshot(A, 9))
  assert.deepEqual([reads.length, status(), revision()], [3, 'loading', 9])
  // The store has only 17. Nobody asks again until a newer change is announced.
  await reads[2].end(snapshot(A, 17))
  notice(18)
  await settle()
  assert.deepEqual([reads.length, status(), revision()], [3, 'stale', 17])
  notice(19)
  // An older answer never replaces a newer one. 20 came in between, so there is one more read.
  notice(20)
  await reads[3].end(snapshot(A, 3))
  assert.deepEqual([reads.length, revision()], [5, 17])
  await reads[4].end(snapshot(A, 20))
  assert.deepEqual([reads.length, status(), revision()], [5, 'ready', 20])
})

test('a refresh that fails keeps dated evidence, and a ticket that is gone keeps none', async () => {
  for (const [bad, left] of [['unavailable', 8], ['stale', 8], ['missing', null]] as const) {
    const { controller, reads, pages, streams, status, revision } = await ready()
    const page5 = controller.loadEarlier('review')
    streams[0].notice({ status: 'changed', key: A, revision: 9 })
    await reads[1].end({ status: bad })
    assert.deepEqual([status(), revision(), Object.keys(controller.state.history).length], [bad, left, left ? 2 : 0])
    const lifecycle = controller.detail(1010)?.lifecycle
    assert.equal(lifecycle && 'checkedAgoMs' in lifecycle && lifecycle.checkedAgoMs, left ? 1000 : lifecycle)
    assert.equal(pages[0].signal.aborted, !left)
    await pages[0].end(page(A))
    assert.equal(await page5, !!left)
    // Older evidence is no base for more history.
    assert.equal(await controller.loadEarlier('chat'), false)
  }
  const { reads, streams, status, revision } = await ready()
  streams[0].notice({ status: 'changed', key: A, revision: 9 })
  await reads[1].fail()
  assert.deepEqual([status(), revision()], ['unavailable', 8])
})

test('a damaged snapshot is unavailable, and the host cannot change a good one later', async () => {
  for (const more of [{ sources: undefined }, { sources: null }, { sources: 'x' }, { history: null }, { history: { review: { entries: [null], cursor: null, gap: false } } }, { sources: { lifecycle: () => {} } }] as object[]) {
    const { reads, status, revision } = open()
    await reads[0].end({ ...snapshot(A, 8), ...more })
    assert.deepEqual([status(), revision()], ['unavailable', null])
  }
  for (const revision of [-1, NaN, 1.5, '8']) {
    const { reads, status } = open()
    await reads[0].end(snapshot(A, revision as number))
    assert.equal(status(), 'stale')
  }
  const { controller, reads } = open(), given = snapshot(A, 8), key = { ...A }
  await reads[0].end(given)
  const before = controller.state, header = controller.detail(20)
  Object.assign(given.sources, { lifecycle: undefined })
  ;(given.history.review.entries as object[]).length = 0
  controller.state.history.review.entries[0].text = 'changed'
  controller.state.key!.ticket = '9'
  assert.deepEqual([controller.state, controller.detail(20)], [before, header])
  // An unknown time or attempt is said and not guessed.
  controller.open(key)
  key.ticket = '9'
  await reads[1].end(snapshot(A, 8, { history: { review: { entries: [{ id: 'x', attempt: '', atMs: -1, text: '' }], cursor: null, gap: false } } }))
  assert.deepEqual([controller.state.key, controller.state.history.review.entries], [A, [{ id: 'x', attempt: null, atMs: null, text: '' }]])
})

test('denial clears everything, wherever it comes from, and only a new opening reads again', async () => {
  const ways: ((host: Awaited<ReturnType<typeof ready>>) => unknown)[] = [
    ({ streams }) => streams[0].notice({ status: 'denied' }),
    ({ streams, reads }) => { streams[0].notice({ status: 'changed', key: A, revision: 9 }); return reads[1].end({ status: 'denied' }) },
    ({ pages }) => pages[0].end({ status: 'denied' }),
  ]
  for (const deny of ways) {
    const host = await ready(), { controller, reads, pages, streams, states } = host
    const review = controller.loadEarlier('review'), chat = controller.loadEarlier('chat')
    await deny(host)
    const denied = { key: A, status: 'denied', live: false, revision: null, history: {} }
    assert.deepEqual([controller.state, states.at(-1), controller.detail(20), streams[0].ended], [denied, denied, null, 1])
    const count = reads.length
    await pages[0].end(page(A))
    await pages[1].end(page(A, { source: 'chat', asked: 'C1' }))
    streams[0].notice({ status: 'changed', key: A, revision: 10 })
    assert.deepEqual([await review, await chat, controller.reconnect(), controller.state, reads.length], [false, false, false, denied, count])
    controller.open(A)
    await reads[count].end(snapshot(A, 8))
    assert.equal(controller.state.status, 'ready')
  }
})

test('a lost stream is said, and reconnecting reads once with one listener', async () => {
  const { controller, reads, pages, streams, status, revision, ids } = await ready()
  const loaded = controller.loadEarlier('review')
  await pages[0].end(page(A))
  assert.equal(await loaded, true)
  streams[0].notice({ status: 'lost' })
  assert.deepEqual([controller.state.live, status(), revision(), streams[0].ended], [false, 'ready', 8, 1])
  assert.equal(controller.reconnect(), true)
  assert.deepEqual([controller.state.live, reads.length, streams.length], [true, 2, 2])
  // The old stream is over.
  streams[0].notice({ status: 'changed', key: A, revision: 30 })
  streams[0].notice({ status: 'lost' })
  for (let i = 0; i < 10; i++) streams[1].notice({ status: 'changed', key: A, revision: 8 })
  await reads[1].end(snapshot(A, 8))
  // The same revision keeps the earlier page. A new one starts its history again.
  assert.deepEqual([reads.length, status(), controller.state.live, ids()], [2, 'ready', true, ['r5', 'r8']])
  streams[1].notice({ status: 'changed', key: A, revision: 9 })
  const chat = controller.reconnect()
  assert.deepEqual([chat, reads.length, reads[2].signal.aborted, streams[1].ended], [true, 4, true, 1])
  await reads[2].end({ status: 'denied' })
  await reads[3].end(snapshot(A, 9))
  assert.deepEqual([status(), revision(), ids()], ['ready', 9, ['r8']])
})

test('closing forgets the ticket, and late answers change nothing', async () => {
  const { controller, reads, pages, streams, states } = await ready()
  const loaded = controller.loadEarlier('review')
  streams[0].notice({ status: 'changed', key: A, revision: 9 })
  const told = states.length
  controller.close()
  controller.close()
  assert.equal(states.length, told + 1)
  const closed = { key: null, status: 'closed', live: false, revision: null, history: {} }, count = states.length
  assert.deepEqual([reads[1].signal.aborted, pages[0].signal.aborted, streams[0].ended, states.at(-1)], [true, true, 1, closed])
  await reads[1].end(snapshot(A, 9))
  await pages[0].end(page(A))
  assert.deepEqual([await loaded, controller.state, states.length, controller.reconnect(), controller.detail(20)], [false, closed, count, false, null])
  for (const name of ['project', 'repository', 'ticket', 'generation']) assert.equal(controller.open({ ...A, [name]: ' ' }), false)
  assert.equal(reads.length, 2)
})

test('the host can open another ticket from inside any callback', async () => {
  // While B is announced as loading, the host goes to A.
  const jump = open(null, (state, controller) => { if (state.key?.project === 'B') controller.open(A) })
  jump.controller.open(B)
  assert.deepEqual([jump.reads.map(({ key }) => key.project), jump.streams.map(({ ended }) => ended)], [['A'], [1, 0]])
  await jump.reads[0].end(snapshot(A, 8))
  assert.equal(jump.status(), 'ready')
  // The stream answers before it returns its end.
  for (const [event, status, reads] of [[{ status: 'denied' }, 'denied', 0], [{ status: 'lost' }, 'loading', 1], [{ status: 'changed', key: A, revision: 8 }, 'loading', 1]] as [Notice, string, number][]) {
    let ended = 0
    const { reader, reads: calls } = open(null), controller = createTicketDetailController({ ...reader, subscribe(_, notice) { notice(event); return () => { ended++ } } })
    controller.open(A)
    assert.deepEqual([controller.state.status, calls.length, ended], [status, reads, event.status === 'changed' ? 0 : 1])
  }
  // Without a stream, or with a broken one, the ticket still opens.
  for (const subscribe of [undefined, () => { throw Error('no stream') }, () => () => { throw Error('late') }]) {
    const { reader, reads: calls } = open(null), controller = createTicketDetailController({ ...reader, subscribe })
    controller.open(A)
    await calls[0].end(snapshot(A, 8))
    assert.deepEqual([controller.state.status, controller.state.live], ['ready', !!subscribe && subscribe.toString().includes('late')])
    controller.close()
  }
})

test('mount, stream, expiry, older history and reconnect ask only for held evidence', async () => {
  // A simulated host with a warm issue, a cold pull request and a budget hold. Any other path would count as a request.
  let github = 0, now = 100
  const asked: string[] = [], held = snapshot(A, 8, { sources: { ...snapshot(A, 8).sources, pull: { status: 'unavailable' } } })
  const reader = new Proxy({} as DetailReader, { get(_, name) {
    if (name === 'subscribe') return (_key: TicketKey, notice: (event: Notice) => void) => { asked.push('subscribe'); for (let i = 0; i < 10; i++) notice({ status: 'changed', key: A, revision: 8 }); return () => {} }
    if (name === 'read') return async () => { asked.push('read'); return held }
    if (name === 'earlier') return async () => { asked.push('earlier'); return { status: 'unavailable' } }
    github++
  } })
  const controller = createTicketDetailController(reader)
  controller.open(A)
  await settle()
  now += 3_600_000
  assert.equal(await controller.loadEarlier('chat'), false)
  controller.reconnect()
  await settle()
  const detail = controller.detail(now)!
  assert.deepEqual([detail.lifecycle.status, detail.pull.status], ['current', 'unavailable'])
  assert.ok('checkedAgoMs' in detail.lifecycle && detail.lifecycle.checkedAgoMs === 3_600_090)
  assert.deepEqual([github, asked], [0, ['subscribe', 'read', 'earlier', 'subscribe', 'read']])
})

test('bounded: after every short history only the last opening and its newest evidence are shown', async () => {
  // Late answers go to the oldest read that is still open, so most of them belong to an earlier request.
  const actions = ['open A', 'open B', 'notice 9', 'notice 10', 'old notice 11', 'reconnect', 'read 8', 'read 9', 'read 10', 'read other', 'read fails', 'earlier', 'page', 'page other'] as const
  const flush = async () => { for (let i = 0; i < 6; i++) await null }
  let histories = 0, finished = 0
  for (let code = 0; code < actions.length ** 4; code++) {
    const steps = [0, 1, 2, 3].map(place => actions[Math.floor(code / actions.length ** place) % actions.length])
    const { controller, reads, pages, streams, states } = open(A), loads: Promise<boolean>[] = []
    // The oracle knows only what was done. It keeps no request and no status.
    let key = A, budget = 1, answered = 0, answeredPages = 0, start = 0
    const story = () => JSON.stringify(steps)
    for (const step of steps) {
      const [what, more] = step.split(' ')
      if (what === 'open') { key = more === 'A' ? A : B; start = reads.length; budget = 1; controller.open(key) }
      if (what === 'notice') { budget++; streams.at(-1)!.notice({ status: 'changed', key, revision: Number(more) }) }
      if (what === 'old') streams.at(-2)?.notice({ status: 'changed', key, revision: 11 })
      if (what === 'reconnect') { budget++; controller.reconnect() }
      const call = what === 'read' ? reads[answered] : undefined
      if (call) {
        answered++
        void (more === 'fails' ? call.fail() : call.end(snapshot(more === 'other' ? { ...call.key, generation: '2' } : call.key, more === 'other' ? 12 : Number(more))))
      }
      if (step === 'earlier') loads.push(controller.loadEarlier('review'))
      const older = what === 'page' ? pages[answeredPages] : undefined
      if (older) { answeredPages++; void older.end(page(more ? { ...older.key, project: 'C' } : older.key)) }
      await flush()
      const { state } = controller
      assert.deepEqual(state.key, key, story())
      assert.ok(reads.length - start <= budget, story())
      assert.ok(state.revision === null || [8, 9, 10].includes(state.revision), story())
      assert.ok(state.status !== 'ready' || state.revision !== null, story())
      const shown = controller.detail(20)
      assert.ok(!shown || (shown.lifecycle.status === 'current' && shown.lifecycle.value.revision === 'r' + state.revision && shown.key.project === key.project), story())
    }
    histories++
    // The revision goes down only at a new opening.
    const seen = states.filter(state => state.key?.project === key.project).map(({ revision }) => revision)
    for (const [i, revision] of seen.entries()) assert.ok(i === 0 || revision === null || seen[i - 1] === null || revision >= seen[i - 1]!, story())
    // When every open read ends with the newest evidence, the ticket is ready and nothing is left waiting.
    for (; answered < reads.length; answered++) { void reads[answered].end(snapshot(reads[answered].key, 10)); await flush() }
    for (; answeredPages < pages.length; answeredPages++) void pages[answeredPages].end(page(pages[answeredPages].key))
    await Promise.all(loads)
    if (controller.state.status === 'ready') finished++
    assert.notEqual(controller.state.status, 'loading', story())
    controller.close()
  }
  assert.ok(histories === actions.length ** 4 && finished > 20_000, histories + ' ' + finished)
})
