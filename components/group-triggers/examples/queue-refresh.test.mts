// A landing must reach the queue page once, also if its event is late, lost or comes during the refresh.
// Real: record, checkpointSweep, the two SQLite files, observe and dueWindow. Simulated: the repository, its claims, the page, its publisher and the clock.
// A stop is an exception, then both files are opened again.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import type { Observation } from '../../repository-mirror/observe.ts'
import { checkpointSweep, record } from '../../repository-mirror/sweep.ts'
import { openInbox } from './feedback-inbox.mts'
import { receiveChange, refreshQueue, type Page, type Queue, type Read, type RefreshHost, type RefreshInbox } from './queue-refresh.mts'

const scope = { repoId: '7', scope: 'game', visibility: 'private' }, main = 'refs/heads/v1', handoff = 'refs/heads/handoff'
const queue: Queue = { ...scope, base: main, sources: ['base', 'pulls', 'issues', 'claims'] }
const at = (minute: number) => new Date(Date.UTC(2026, 11, 21) + minute * 60_000).toISOString()
const branch = (objectId: string, head: string): Observation => ({ ...scope, kind: 'branch', objectId, version: head, normalizedHash: head, head, source: 'sweep' })
const pull = (id: string, head: string, minute: number): Observation =>
  ({ ...scope, kind: 'pullRequest', objectId: id, version: at(minute), normalizedHash: id + head, head, draft: false, open: true, source: 'sweep' })
const issue = (id: string, label: string, minute: number): Observation => ({ ...scope, kind: 'issue', objectId: id, version: at(minute), normalizedHash: id + label, source: 'sweep' })

type Facts = { base: string, pulls: Record<string, string>, issues: Record<string, string>, claims: string[] }
type Snapshot = Read & { facts: Facts }

/** The repository with its own objects, and the page that the project publishes on another branch of it. */
function project() {
  const objects = new Map<string, Observation>(), claims: string[] = []
  const put = (...rows: Observation[]) => { for (const row of rows) objects.set(row.kind + row.objectId, row) }
  put(branch(main, 'c1'), branch(handoff, 'p1'), pull('8', 'H1', 1), issue('42', 'P2', 1))
  let ms = 0
  const host: RefreshHost<Snapshot> = {
    nowMs: () => ++ms,
    async page() { return { ...world.page } },
    async read(asked) {
      world.log.push('read')
      const facts = world.facts(), readMs = ++ms, items = (rows: object, kind = '') =>
        Object.entries(rows).map(([id, value]) => ({ id, digest: JSON.stringify([value, objects.get(kind + id)?.version]), by: 'owner' }))
      const sources = { base: items({ [main]: facts.base }), pulls: items(facts.pulls, 'pullRequest'), issues: items(facts.issues, 'issue'), claims: items(Object.fromEntries(claims.map(id => [id, 'held']))) }
      return { facts, readings: Object.entries(sources).map(([name, items]) => ({ project: 'game', name, readMs, items })), seen: asked.map(row => objects.get(row.kind + row.objectId)!) }
    },
    // The real publisher pushes only over the revision that it saw, with the base and the claims of now. Each page is a commit on a branch of the same repository.
    async publish({ facts }, { evidence, revision }) {
      const now = world.facts()
      if (world.page.revision !== revision || world.page.held || facts.base !== now.base || String(facts.claims) !== String(now.claims)) return null
      world.page = { revision: 'p' + (Number(revision.slice(1)) + 1), evidence, held: false }
      world.shows = facts
      world.log.push('publish')
      put(branch(handoff, world.page.revision))
      return { ...world.page }
    },
  }
  const world = {
    objects, claims, put, log: [] as string[], page: { revision: 'p1', evidence: null, held: false } as Page, shows: null as Facts | null,
    facts(rows = [...objects.values()]): Facts {
      const all = (kind: string, field: 'head' | 'normalizedHash') => Object.fromEntries(rows.filter(row => row.kind === kind && !row.deleted).map(row => [row.objectId, row[field]!]))
      return structuredClone({ base: all('branch', 'head')[main], pulls: all('pullRequest', 'head'), issues: all('issue', 'normalizedHash'), claims })
    },
    host,
    published: () => world.log.filter(line => line === 'publish').length,
    reads: () => world.log.filter(line => line === 'read').length,
  }
  return world
}
type World = ReturnType<typeof project>

/** One process over the two files of the host. */
function open(root: string, w: World) {
  const inbox = openInbox<RefreshInbox>(join(root, 'host.sqlite'), { findings: new Map(), ledger: { observations: new Map(), receipts: new Map() }, refresh: { open: new Map(), tick: null } })
  const mirror = new DatabaseSync(join(root, 'mirror.sqlite'))
  return {
    inbox,
    hook: (row: Observation) => record(mirror, { ...row, source: 'hook' }),
    sweep: (items = [...w.objects.values()], save = async (_: string, change: Observation) => receiveChange(inbox, queue, change)) => checkpointSweep(scope, mirror, {
      async read() { return { items, next: null, until: 'now' } },
      async reread(row) { return w.objects.get(row.kind + row.objectId)! },
      deliver: save,
    }, 20),
    async refresh(tick?: string, more: Partial<RefreshHost<Snapshot>> = {}) {
      const { status, gap, open } = await refreshQueue(inbox, queue, { ...w.host, ...more }, tick)
      return [status, ...gap, open].join(' ')
    },
    close() { inbox.close(); mirror.close() },
  }
}
/** A project whose first page is published. `start` opens its two files again, as after a restart. */
async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'refresh-')), runs: ReturnType<typeof open>[] = [], w = project()
  t.after(() => { for (const run of runs) run.close(); rmSync(root, { recursive: true, force: true }) })
  const start = () => { const run = open(root, w); runs.push(run); return run }
  const run = start()
  await run.sweep()
  assert.deepEqual([await run.refresh(), w.shows], ['published 0', w.facts()])
  w.log.length = 0
  return { w, start, run }
}

test('a hook and a sweep of one landing give one refresh, and a burst gives one too', async t => {
  const { w, start, run } = await setup(t), landed = branch(main, 'c2')
  w.put(landed)
  assert.equal(run.hook(landed), 'refresh')
  await run.sweep()
  assert.deepEqual([await run.refresh(), w.log, w.shows], ['published 0', ['read', 'publish'], w.facts()])
  await run.sweep()
  // A second process, also after a restart, has nothing to do. Without a request it does not even read.
  for (const one of [run, start()]) assert.deepEqual([await one.refresh(), w.log.length], ['quiet 0', 2])
  for (let i = 3; i < 8; i++) { w.put(branch(main, 'c' + i), pull('8', 'H' + i, i)); await run.sweep() }
  assert.deepEqual([await run.refresh(), w.log.length, w.shows], ['published 0', 4, w.facts()])
})

test('a change during the refresh stays open until a later one shows it, and settling everything at the end loses it', async t => {
  for (const when of ['read', 'publish'] as const) for (const settleAll of [false, true]) {
    const { w, start, run } = await setup(t), other = start(), name = when + settleAll
    w.put(branch(main, 'c2'))
    await run.sweep()
    /** The facts of this refresh are read or published. Then the next change arrives and another process sweeps it. */
    const arrive = async (...rows: Observation[]) => { w.put(...rows); await other.sweep() }, next = pull('8', 'H2', 3)
    const more: Partial<RefreshHost<Snapshot>> = when === 'read' ? { async read(asked) { const read = await w.host.read(asked); await arrive(next); return read } } :
      { async publish(read, order) { const page = await w.host.publish(read, order); await arrive(next, branch(main, 'c3')); return page } }
    assert.equal(await run.refresh(undefined, more), when === 'read' ? 'published 1' : 'published 2', name)
    assert.deepEqual([w.shows!.base, w.shows!.pulls], ['c2', { 8: 'H1' }], name)
    // The control: a host that takes each open request for done after the first refresh.
    if (settleAll) run.inbox.change(({ refresh }) => refresh.open.clear())
    assert.equal(await start().refresh(), settleAll ? 'quiet 0' : 'published 0', name)
    assert.deepEqual(w.shows!.pulls, { 8: settleAll ? 'H1' : 'H2' }, name)
    await run.sweep()
    assert.equal(await run.refresh(), 'quiet 0', name)
    // Only the next checkpoint finds what the control lost.
    assert.deepEqual([await run.refresh('hour 1'), w.shows], [settleAll ? 'published 0' : 'current 0', w.facts()], name)
  }
})

test('a landing or a claim between the read and the publication refuses the page, and the next call has both', async t => {
  const { w, run } = await setup(t)
  w.put(branch(main, 'c2'))
  await run.sweep()
  for (const change of [() => w.put(branch(main, 'c3')), () => w.claims.push('42')]) {
    assert.equal(await run.refresh(undefined, { async read(asked) { const read = await w.host.read(asked); change(); await run.sweep(); return read } }), 'refused 1')
  }
  assert.deepEqual([await run.refresh(), w.published(), w.shows], ['published 0', 1, w.facts()])
})

test('a change that is undone while a slower refresh still wants to publish it does not stay on the page', async t => {
  const { w, start, run } = await setup(t), other = start()
  w.put(issue('42', 'P1', 2))
  await run.sweep()
  assert.equal(await run.refresh(undefined, { async publish(read, order) {
    w.put(issue('42', 'P2', 3))
    await other.sweep()
    assert.equal(await other.refresh(), 'published 0')
    return w.host.publish(read, order)
  } }), 'refused 0')
  assert.deepEqual([w.shows, await run.refresh('hour 1')], [w.facts(), 'current 0'])
})

test('a change that arrives during the refresh and is already in its read needs no second one', async t => {
  const { w, run } = await setup(t)
  w.put(branch(main, 'c2'))
  await run.sweep()
  assert.equal(await run.refresh(undefined, { async read(asked) {
    w.put(pull('8', 'H2', 2))
    await run.sweep()
    const read = await w.host.read(asked)
    return { ...read, seen: [...read.seen, w.objects.get('pullRequest8')!] }
  } }), 'published 0')
  assert.deepEqual([w.shows, await run.refresh()], [w.facts(), 'quiet 0'])
})

test('a changed pull request, issue or claim at the same base gives a new page', async t => {
  const { w, run } = await setup(t)
  for (const row of [pull('8', 'H2', 2), pull('9', 'H1', 2), issue('42', 'P1', 3), { ...issue('42', 'P1', 4), deleted: true }]) {
    w.put(row)
    await run.sweep()
    assert.deepEqual([await run.refresh(), w.shows], ['published 0', w.facts()], JSON.stringify(row))
  }
  // No event of the repository reports a claim. The checkpoint does.
  w.claims.push('42')
  await run.sweep()
  assert.deepEqual([await run.refresh(), await run.refresh('hour 1'), w.shows!.claims], ['quiet 0', 'published 0', ['42']])
})

test('a checkpoint finds a landing without any event, and stays open until it is done', async t => {
  const { w, start, run } = await setup(t)
  w.put(branch(main, 'c2'))
  assert.deepEqual([await run.refresh(), w.reads()], ['quiet 0', 0])
  await assert.rejects(run.refresh('hour 1', { async read() { throw Error('offline') } }), /offline/)
  // After a restart nobody has to remember the checkpoint.
  const next = start()
  assert.deepEqual([await next.refresh(), w.shows, await next.refresh()], ['published 0', w.facts(), 'quiet 0'])
  // A checkpoint that comes during a refresh is about a later moment.
  w.put(branch(main, 'c3'))
  assert.equal(await next.refresh('hour 2', { async publish(read, order) {
    const page = await w.host.publish(read, order)
    w.put(branch(main, 'c4'))
    await assert.rejects(start().refresh('hour 3', { page: async () => { throw Error('stopped') } }), /stopped/)
    return page
  } }), 'published 0')
  assert.deepEqual([w.shows!.base, await next.refresh(), w.shows!.base], ['c3', 'published 0', 'c4'])
})

test('another branch, a comment and the published page itself ask for nothing', async t => {
  const { w, run } = await setup(t)
  w.put(branch('refs/heads/fix', 'x1'), { ...issue('c1', 'text', 2), kind: 'comment' }, { ...issue('k1', 'green', 2), kind: 'check' })
  assert.deepEqual([await run.sweep(), await run.refresh(), w.log], [{ state: 'complete', cursor: 'now', undelivered: 0 }, 'quiet 0', []])
  w.put(branch(main, 'c2'))
  for (let i = 0; i < 4; i++) { await run.sweep(); await run.refresh() }
  assert.deepEqual(w.log, ['read', 'publish'])
  // Even a host that asks after each publication gets the same page and no new one.
  for (let i = 0; i < 3; i++) assert.equal(await run.refresh('after page ' + i), 'current 0')
  assert.equal(w.published(), 1)
})

test('a refresh that fails, is refused or is incomplete closes nothing', async t => {
  const { w, start, run } = await setup(t), fail = async () => { throw Error('down') }
  w.put(branch(main, 'c2'), pull('8', 'H2', 2))
  await run.sweep()
  const reading = (change: (rows: Read['readings'][number][]) => object[]) => ({ async read(asked: readonly Observation[]) {
    const read = await w.host.read(asked)
    return { ...read, readings: change([...read.readings]) as Read['readings'] }
  } })
  const pulls = (more: object) => reading(rows => rows.map(row => row.name === 'pulls' ? { ...row, ...more } : row))
  const cases: [string, Partial<RefreshHost<Snapshot>>, string | RegExp][] = [
    ['no page', { page: async () => null }, 'incomplete page 2'],
    ['page fails', { page: fail }, /down/], ['read fails', { read: fail }, /down/], ['publisher fails', { publish: fail }, /down/],
    ['a pull request moved during the read', pulls({ items: null }), 'incomplete pulls 2'],
    ['two versions of one item', pulls({ items: [{ id: '8', digest: 'H1', by: 'owner' }, { id: '8', digest: 'H2', by: 'owner' }] }), 'incomplete pulls 2'],
    ['from a cache', pulls({ readMs: 1 }), 'incomplete pulls 2'], ['from the future', pulls({ readMs: 1e9 }), 'incomplete pulls 2'],
    ['another project', pulls({ project: 'other' }), 'incomplete pulls 2'],
    ['a source is left out', reading(rows => rows.filter(row => row.name !== 'claims')), 'incomplete claims 2'],
    ['a source comes twice', reading(rows => [...rows, rows[1]]), 'incomplete pulls 2'],
    ['the publisher sees other claims', { publish: async () => null }, 'refused 2'],
    ['the publisher names another page', { publish: async () => ({ ...w.page }) }, 'refused 2'],
    ['a trial holds the page', { page: async () => ({ ...w.page, held: true }) }, 'held 2'],
  ]
  for (const [name, more, expected] of cases) for (const tick of [undefined, name]) {
    if (typeof expected === 'string') assert.equal(await run.refresh(tick, more), expected, name)
    else await assert.rejects(run.refresh(tick, more), expected, name)
    assert.deepEqual([w.published(), run.inbox.read().refresh.tick], [0, tick ?? null], name)
    run.inbox.change(({ refresh }) => { refresh.tick = null })
  }
  assert.deepEqual([await start().refresh(), w.shows], ['published 0', w.facts()])
})

test('after a lost answer the page is found and not published again', async t => {
  const { w, start, run } = await setup(t), lost = { async publish(read: Snapshot, order: { evidence: string, revision: string }): Promise<Page | null> { await w.host.publish(read, order); throw Error('lost') } }
  w.put(branch(main, 'c2'))
  await run.sweep()
  await assert.rejects(run.refresh('hour 1', lost), /lost/)
  const next = start()
  assert.deepEqual([await next.refresh(), w.published(), await next.refresh()], ['current 0', 1, 'quiet 0'])
  // If something changed meanwhile, the found page is not enough.
  w.put(branch(main, 'c3'))
  await next.sweep()
  await assert.rejects(next.refresh(undefined, lost), /lost/)
  w.put(branch(main, 'c4'))
  await next.sweep()
  assert.deepEqual([await next.refresh(), w.published(), w.shows], ['published 0', 3, w.facts()])
  // The sweep also repeats an event whose reply was lost. That costs at most one more read.
  w.put(branch(main, 'c5'))
  await assert.rejects(next.sweep(undefined, async (_, change) => { receiveChange(next.inbox, queue, change); throw Error('stopped') }), /stopped/)
  assert.equal(await next.refresh(), 'published 0')
  await next.sweep()
  assert.deepEqual([await next.refresh(), w.published()], ['current 0', 4])
})

test('a read that is behind closes only what it shows', async t => {
  const { w, run } = await setup(t), old = new Map(w.objects)
  w.put(pull('8', 'H2', 2), issue('42', 'P1', 2))
  await run.sweep()
  // The issue is current in this read, and the pull request is not. The second answer leaves it out.
  const behind = (...left: Observation[]) => ({ async read(asked: readonly Observation[]) {
    const read = await w.host.read(asked)
    return { facts: { ...read.facts, pulls: { 8: 'H1' } }, seen: [...left, w.objects.get('issue42')!],
      readings: read.readings.map(row => row.name === 'pulls' ? { ...row, items: [{ id: '8', digest: 'H1', by: 'owner' }] } : row) }
  } })
  assert.equal(await run.refresh(undefined, behind(old.get('pullRequest8')!)), 'published 1')
  assert.equal(await run.refresh(undefined, behind()), 'current 1')
  // A later state of the pull request also shows the change that was asked for.
  w.put(pull('8', 'H3', 3))
  assert.deepEqual([await run.refresh(), w.shows], ['published 0', w.facts()])
  // The branch moved on. Two commits alone have no order, so the request waits for the event of the newer one.
  w.put(branch(main, 'c3'))
  await run.sweep()
  w.put(branch(main, 'c4'))
  assert.deepEqual([await run.refresh(), w.shows!.base], ['published 1', 'c4'])
  await run.sweep()
  assert.deepEqual([await run.refresh(), w.published()], ['current 0', 3])
})

test('the limit: a read behind the page puts older facts of a closed request back until the next tick', async t => {
  const { w, run } = await setup(t), old = w.objects.get('pullRequest8')!
  w.put(pull('8', 'H2', 2))
  await run.sweep()
  assert.equal(await run.refresh(), 'published 0')
  w.put(issue('42', 'P1', 3))
  await run.sweep()
  assert.equal(await run.refresh(undefined, { async read(asked) {
    const now = w.objects.get('pullRequest8')!
    w.put(old)
    try { return await w.host.read(asked) } finally { w.put(now) }
  } }), 'published 0')
  assert.deepEqual([await run.refresh(), w.shows!.pulls], ['quiet 0', { 8: 'H1' }])
  assert.deepEqual([await run.refresh('hour 1'), w.shows], ['published 0', w.facts()])
})

test('an older event does not replace the newer one, and a hook that knows more than the read is settled too', async t => {
  const { w, run } = await setup(t)
  w.put(pull('8', 'H3', 3))
  for (const row of [pull('8', 'H3', 3), pull('8', 'H2', 2)]) assert.equal(receiveChange(run.inbox, queue, row), true)
  assert.deepEqual([...run.inbox.read().refresh.open.values()], [pull('8', 'H3', 3)])
  // A hook says where a branch came from, and a read of the branch cannot.
  w.put(branch(main, 'c2'))
  assert.equal(receiveChange(run.inbox, queue, { ...branch(main, 'c2'), source: 'hook', before: 'c1', forced: false }), true)
  assert.equal(await run.refresh(), 'published 0')
})

test('a slow refresh with older facts cannot replace a newer page', async t => {
  for (const when of ['read', 'publish']) {
    const { w, start, run } = await setup(t), other = start()
    w.put(branch(main, 'c2'))
    await run.sweep()
    /** The facts of the slow one are read. The next change and its refresh are faster than its publication. */
    const overtake = async () => {
      w.put(pull('8', 'H2', 2))
      await other.sweep()
      assert.equal(await other.refresh(), 'published 0')
    }
    const answer = await run.refresh(undefined, {
      async read(asked) { const read = await w.host.read(asked); if (when === 'read') await overtake(); return read },
      async publish(read, order) { if (when === 'publish') await overtake(); return w.host.publish(read, order) },
    })
    assert.deepEqual([answer, w.shows, w.published()], ['refused 0', w.facts(), 1], when)
  }
})

test('an event of another project is refused, and a page that someone else wrote is replaced', async t => {
  const { w, run } = await setup(t), landed = branch(main, 'c2')
  for (const wrong of [{ repoId: '8' }, { scope: 'other' }, { visibility: 'public' }, { objectId: '' }]) assert.equal(receiveChange(run.inbox, queue, { ...landed, ...wrong }), false)
  assert.equal(await run.refresh(), 'quiet 0')
  // Nobody can pass the refused event now. The checkpoint does not need it.
  w.put(landed)
  assert.deepEqual([await run.refresh('hour 1'), w.shows], ['published 0', w.facts()])
  w.page = { revision: 'p9', evidence: null, held: false }
  w.shows = null
  // Every source is empty and known. That is a page too.
  const empty = { async read(asked: readonly Observation[]) { const read = await w.host.read(asked); return { ...read, readings: read.readings.map(row => ({ ...row, items: [] })) } } }
  assert.deepEqual([await run.refresh('hour 2', empty), w.page.revision], ['published 0', 'p10'])
})
