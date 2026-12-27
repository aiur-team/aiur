// A tracker view fed by webhooks and sweeps. The journal and the sweep are the real ones, in a SQLite file. GitHub, the event consumer and the worker host are simulated.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import type { Observation } from '../observe.ts'
import { checkpointSweep, record, type Page, type Ports } from '../sweep.ts'

type Target = Pick<Observation, 'repoId' | 'scope' | 'visibility'>
/** A complete read of one pull request for a decision. A field that GitHub left out is missing here. */
export type Fresh = { head?: string, open?: boolean, draft?: boolean, review?: string | null, blockers?: readonly string[] }
export type Source = Pick<Ports, 'read' | 'reread'> & { inspect(id: string): Promise<Fresh | 'deferred'> }
/** What the event consumer keeps. It outlives the view. */
export type Inbox = { seen: Map<string, Observation> }
type Pull = { id: string, head: string | null, open: boolean | null, draft: boolean | null, review: string }
export type Decision = { kind: 'ready', head: string } | { kind: 'moved', head: string } | { kind: 'waiting', because: string[] } | { kind: 'unknown', missing: string[] }

/** Join both inputs to one view. An event only asks for a new look. It never makes a pull request ready. */
export function driveTracker(input: Target, db: DatabaseSync, source: Source, inbox: Inbox) {
  const target = { repoId: input.repoId, scope: input.scope, visibility: input.visibility }, mine = (item: Target) => item.repoId === target.repoId && item.scope === target.scope && item.visibility === target.visibility
  let swept: 'complete' | 'incomplete' = 'incomplete', unreadable = 0
  const deliver: Ports['deliver'] = async (eventId, change) => { if (!inbox.seen.has(eventId)) inbox.seen.set(eventId, change); return true }
  /** Two sources disagree about these objects. The saved state is then not an answer. */
  function disputes() {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='disputes'").get()) return []
    return db.prepare('SELECT item FROM disputes WHERE repo=? AND scope=? AND visibility=?').all(target.repoId, target.scope, target.visibility).map(row => JSON.parse(String(row.item)) as Observation)
  }
  /** Saved changes that did not reach the consumer yet. A sweep that ended before them says nothing about them. */
  function undelivered() {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='changes'").get()) return []
    return db.prepare('SELECT change FROM changes WHERE repo=? AND scope=? AND visibility=? AND held=0').all(target.repoId, target.scope, target.visibility).map(row => JSON.parse(String(row.change)) as Observation)
  }
  /** The newest delivered change of each object. The sweep delivers in order. */
  function latest(kind: Observation['kind']) {
    const found = new Map<string, Observation>()
    for (const change of inbox.seen.values()) if (mine(change) && change.kind === kind) found.set(change.objectId, change)
    return [...found.values()].filter(change => !change.deleted)
  }
  function view() {
    const open = [...disputes(), ...undelivered()], pulls = latest('pullRequest').map((change): Pull => {
      // A field that the newest change left out is unknown. The older value can be wrong by now.
      const { objectId: id, head = null, open: isOpen = null, draft = null, review } = change, unsettled = open.some(item => item.kind === 'pullRequest' && item.objectId === id)
      return unsettled ? { id, head: null, open: null, draft: null, review: 'UNKNOWN' } : { id, head, open: isOpen, draft, review: review?.toUpperCase() ?? 'UNKNOWN' }
    })
    return {
      pulls, branches: Object.fromEntries(latest('branch').map(({ objectId, head }) => [objectId, head])),
      openPulls: { members: pulls.filter(pull => pull.open).map(({ id }) => id), unknown: pulls.filter(pull => pull.open === null).map(({ id }) => id) },
      // Nothing is missing only after a full sweep, without an open question.
      complete: swept === 'complete' && !open.length && pulls.every(pull => pull.open !== null),
    }
  }
  return {
    view,
    /** Save a verified webhook. The next sweep delivers it. */
    hook(item: Observation) {
      if (!mine(item)) throw new TypeError('other scope')
      // Something changed, and nobody can say what. Only a sweep that starts later can find it.
      try { return record(db, item) } catch (error) { unreadable++; swept = 'incomplete'; throw error }
    },
    async sweep(reads = 10) {
      swept = 'incomplete'
      const before = unreadable, result = await checkpointSweep(target, db, { read: source.read, reread: source.reread, deliver }, reads)
      if (result.state === 'complete' && unreadable === before) swept = 'complete'
      return result
    },
    /** Decide about one pull request at the head that somebody waits for. This always reads the source again. */
    async reconsider(id: string, head: string): Promise<Decision> {
      const now = await source.inspect(id).catch(() => 'deferred' as const)
      if (now === 'deferred') return { kind: 'unknown', missing: ['fresh read'] }
      const missing = (['head', 'open', 'draft', 'review', 'blockers'] as const).filter(key => now[key] === undefined || now[key] === null || (key === 'head' && !now.head!.trim())) as string[]
      // A disputed review does not name its pull request, so each one of this scope waits.
      if (disputes().some(item => item.kind === 'review' || (item.kind === 'pullRequest' && item.objectId === id))) missing.push('settled review')
      if (missing.length) return { kind: 'unknown', missing }
      if (now.head !== head) return { kind: 'moved', head: now.head! }
      const because = [...!now.open ? ['closed'] : [], ...now.draft ? ['draft'] : [], ...now.review!.toUpperCase() !== 'APPROVED' ? ['review ' + now.review] : [], ...now.blockers!.map(name => 'blocked by ' + name)]
      return because.length ? { kind: 'waiting', because } : { kind: 'ready', head }
    },
  }
}

const target: Target = { repoId: '42', scope: 'tracker', visibility: 'private' }
const at = (minute: number) => `2026-12-27T10:${String(minute).padStart(2, '0')}:00Z`
const item = (kind: Observation['kind'], objectId: string, minute: number, text: string, more: Partial<Observation> = {}): Observation =>
  ({ ...target, kind, objectId, version: at(minute), normalizedHash: text, source: 'hook', ...more })
const comment = (minute: number, text: string, more: Partial<Observation> = {}) => item('comment', '31', minute, text, more)
const pull = (minute: number, more: Partial<Observation> = {}) => item('pullRequest', '7', minute, 'pull ' + minute, { head: 'h1', open: true, draft: false, review: 'APPROVED', ...more })
const good: Fresh = { head: 'h1', open: true, draft: false, review: 'APPROVED', blockers: [] }

function world(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'mirror-')), db = new DatabaseSync(join(root, 'mirror.sqlite'), { timeout: 5000 })
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  const w = {
    db, inbox: { seen: new Map() } as Inbox, starts: [] as string[],
    // What GitHub shows now. An empty page list means that nothing changed since the last sweep.
    rows: [] as Observation[], quiet: false, denied: false, fresh: good as Fresh | 'deferred', inspected: [] as string[], reread: undefined as Observation | undefined,
    source: {
      async read({ since }: { since: string | null }): Promise<Page | 'deferred'> { return w.denied ? 'deferred' : { items: w.quiet && since ? 'unchanged' : w.rows.map(row => ({ ...row, source: 'sweep' as const })), next: null, until: at(59) } },
      async reread(): Promise<Observation | 'deferred'> { return w.denied || !w.reread ? 'deferred' : w.reread },
      async inspect(id: string): Promise<Fresh | 'deferred'> { w.inspected.push(id); return w.fresh },
    } as Source,
    view: (): ReturnType<typeof driveTracker> => driveTracker(target, db, w.source, w.inbox),
    /** The worker host. It asks after each event and starts only on a clear yes. */
    async wake(tracker: ReturnType<typeof driveTracker>, head = 'h1') {
      const decision = await tracker.reconsider('7', head)
      if (decision.kind === 'ready') w.starts.push(decision.head)
      return decision
    },
    texts: () => [...w.inbox.seen.values()].map(change => change.normalizedHash),
  }
  return w
}

test('original, sweep, edit and a late original are two observations and the edited text', async t => {
  const w = world(t), tracker = w.view(), original = comment(1, 'first'), edited = comment(2, 'edited')
  assert.equal(tracker.hook(original), 'emit')
  w.rows = [original]
  assert.equal((await tracker.sweep()).state, 'complete')
  assert.equal(tracker.hook(edited), 'emit')
  for (let i = 0; i < 2; i++) assert.equal(tracker.hook(original), 'older')
  w.rows = [edited]
  await tracker.sweep()
  assert.deepEqual(w.texts(), ['first', 'edited'])
  // A host can stop after the delivery and before it saved that. The next view then delivers both again.
  w.db.exec('UPDATE changes SET held=0')
  await w.view().sweep()
  assert.equal(w.inbox.seen.size, 2)
  assert.deepEqual([w.starts, w.inspected], [[], []])
})

test('a missing or unread decision stays unknown and starts nothing', async t => {
  const w = world(t), tracker = w.view()
  w.rows = [pull(1, { review: undefined })]
  await tracker.sweep()
  assert.deepEqual(tracker.view().pulls, [{ id: '7', head: 'h1', open: true, draft: false, review: 'UNKNOWN' }])
  // The same change with a decision contradicts the one without. A fresh read settles it.
  assert.equal(tracker.hook(pull(1)), 'refresh')
  w.rows = []
  w.reread = pull(1)
  await tracker.sweep()
  assert.equal(tracker.view().pulls[0].review, 'APPROVED')
  tracker.hook(pull(2, { head: undefined }))
  await tracker.sweep()
  assert.equal(tracker.view().pulls[0].head, null)
  for (const head of ['', ' ']) {
    w.fresh = { ...good, head }
    assert.deepEqual(await w.wake(tracker, head), { kind: 'unknown', missing: ['head'] })
  }
  for (const key of ['head', 'open', 'draft', 'review', 'blockers'] as const) for (const value of [undefined, null]) {
    w.fresh = { ...good, [key]: value }
    assert.deepEqual(await w.wake(tracker), { kind: 'unknown', missing: [key] })
  }
  w.fresh = 'deferred'
  assert.deepEqual(await w.wake(tracker), { kind: 'unknown', missing: ['fresh read'] })
  w.source.inspect = async () => { throw new Error('offline') }
  assert.deepEqual(await w.wake(tracker), { kind: 'unknown', missing: ['fresh read'] })
  assert.deepEqual(w.starts, [])
})

test('a stale approval after a force-push leads to a new look at the head and the blockers', async t => {
  const w = world(t), tracker = w.view()
  tracker.hook(pull(1))
  w.rows = [pull(3, { head: 'h2', review: 'CHANGES_REQUESTED' })]
  await tracker.sweep()
  // The old approval arrives after the push.
  assert.equal(tracker.hook(pull(2)), 'older')
  w.fresh = { ...good, head: 'h2', review: 'CHANGES_REQUESTED', blockers: ['T5'] }
  assert.deepEqual(await w.wake(tracker), { kind: 'moved', head: 'h2' })
  assert.deepEqual(await w.wake(tracker, 'h2'), { kind: 'waiting', because: ['review CHANGES_REQUESTED', 'blocked by T5'] })
  w.fresh = { ...good, head: 'h2', open: false, draft: true }
  assert.deepEqual(await w.wake(tracker, 'h2'), { kind: 'waiting', because: ['closed', 'draft'] })
  assert.deepEqual([w.starts, w.inspected, tracker.view().pulls[0].head], [[], ['7', '7', '7'], 'h2'])
  // The positive case, so that "no start" means something.
  w.fresh = { ...good, head: 'h2', review: 'approved' }
  assert.deepEqual(await w.wake(tracker, 'h2'), { kind: 'ready', head: 'h2' })
  assert.deepEqual(w.starts, ['h2'])
})

test('a lost push is found by the sweep, and a late webhook does not bring the old head back', async t => {
  const w = world(t), tracker = w.view(), branch = (minute: number, head: string, before: string) => item('branch', 'refs/heads/work', minute, head, { head, before })
  tracker.hook(branch(1, 'c1', 'c0'))
  await tracker.sweep()
  assert.deepEqual(tracker.view().branches, { 'refs/heads/work': 'c1' })
  // The webhook for c2 never came. There is no pull request yet.
  w.rows = [branch(5, 'c3', 'c2')]
  await tracker.sweep()
  assert.equal(tracker.hook(branch(3, 'c2', 'c1')), 'older')
  await tracker.sweep()
  assert.deepEqual([tracker.view().branches, tracker.view().pulls, w.starts, w.inspected], [{ 'refs/heads/work': 'c3' }, [], [], []])
})

test('two reviews with one time and two texts stay unsettled while the source denies a read', async t => {
  const w = world(t), tracker = w.view(), review = (text: string, state: string) => item('review', '90', 2, text, { review: state })
  tracker.hook(pull(1))
  tracker.hook(review('looks good', 'APPROVED'))
  await tracker.sweep()
  assert.equal(tracker.hook(review('please change it', 'CHANGES_REQUESTED')), 'refresh')
  w.rows = []
  assert.equal((await tracker.sweep()).state, 'deferred')
  w.denied = true
  assert.equal((await tracker.sweep()).state, 'deferred')
  // Even a complete read of the pull request does not say which review is the right one.
  assert.deepEqual([await w.wake(tracker), tracker.view().complete, w.starts], [{ kind: 'unknown', missing: ['settled review'] }, false, []])
  assert.deepEqual(w.texts(), ['pull 1', 'looks good'])
  w.denied = false
  w.reread = review('please change it', 'CHANGES_REQUESTED')
  assert.equal((await tracker.sweep()).state, 'complete')
  w.fresh = { ...good, review: 'CHANGES_REQUESTED' }
  assert.deepEqual([await w.wake(tracker), tracker.view().complete, w.texts().at(-1)], [{ kind: 'waiting', because: ['review CHANGES_REQUESTED'] }, true, 'please change it'])
  // The first text was right. Then no event is needed, and the question is still closed.
  const other = item('review', '91', 2, 'a', { review: 'COMMENTED' })
  tracker.hook(other)
  await tracker.sweep()
  assert.equal(tracker.view().complete, true)
  tracker.hook({ ...other, normalizedHash: 'b' })
  assert.equal(tracker.view().complete, false)
  w.reread = other
  assert.equal((await tracker.sweep()).state, 'complete')
  assert.deepEqual([tracker.view().complete, w.inbox.seen.size], [true, 4])
})

test('a partial webhook makes only its own list entry unknown, and a quiet sweep does not repair it', async t => {
  const w = world(t), tracker = w.view(), eight = pull(1, { objectId: '8', head: 'k1' })
  w.rows = [pull(1), eight]
  await tracker.sweep()
  assert.deepEqual([tracker.view().openPulls, tracker.view().complete], [{ members: ['7', '8'], unknown: [] }, true])
  // The webhook has no state, no draft flag and no decision.
  assert.equal(tracker.hook(pull(2, { head: 'h2', open: undefined, draft: undefined, review: undefined })), 'emit')
  w.quiet = true
  assert.equal((await tracker.sweep()).state, 'complete')
  assert.deepEqual(tracker.view().pulls, [{ id: '7', head: 'h2', open: null, draft: null, review: 'UNKNOWN' }, { id: '8', head: 'k1', open: true, draft: false, review: 'APPROVED' }])
  assert.deepEqual([tracker.view().openPulls, tracker.view().complete], [{ members: ['8'], unknown: ['7'] }, false])
  w.quiet = false
  w.rows = [pull(3, { head: 'h2', open: false })]
  await tracker.sweep()
  assert.deepEqual([tracker.view().openPulls, tracker.view().complete], [{ members: ['8'], unknown: [] }, true])
  // Two sources disagree about the pull request itself.
  assert.equal(tracker.hook(pull(3, { head: 'h9', open: true })), 'refresh')
  assert.deepEqual([tracker.view().pulls[0], tracker.view().openPulls.unknown], [{ id: '7', head: null, open: null, draft: null, review: 'UNKNOWN' }, ['7']])
  assert.deepEqual(await w.wake(tracker), { kind: 'unknown', missing: ['settled review'] })
  assert.equal((await tracker.reconsider('8', 'h1')).kind, 'ready')
})

test('a view shows only its own access, and it is not complete before a full sweep', async t => {
  const w = world(t), tracker = w.view(), wide = { ...comment(1, 'secret'), visibility: 'admin' }
  assert.equal(tracker.view().complete, false)
  assert.throws(() => tracker.hook(wide), /other scope/)
  const all = driveTracker(wide, w.db, { ...w.source, read: async () => ({ items: [], next: null, until: at(59) }) }, w.inbox)
  all.hook({ ...wide, kind: 'pullRequest', objectId: '99', open: true })
  all.hook({ ...wide, kind: 'review', objectId: '98' })
  all.hook({ ...wide, kind: 'review', objectId: '98', normalizedHash: 'other' })
  await all.sweep()
  await tracker.sweep()
  all.hook({ ...wide, objectId: '97' })
  assert.deepEqual([all.view().pulls.length, all.view().complete, tracker.view().pulls, tracker.view().complete], [1, false, [], true])
  assert.equal((await w.wake(tracker)).kind, 'ready')
  w.denied = true
  assert.equal((await tracker.sweep()).state, 'deferred')
  assert.equal(tracker.view().complete, false)
  w.denied = false
  // A sweep that fails later takes the "complete" back. The rows stay.
  tracker.hook(pull(1))
  await tracker.sweep()
  w.source.read = async () => { throw new Error('offline') }
  await assert.rejects(tracker.sweep(), /offline/)
  assert.deepEqual([tracker.view().complete, tracker.view().pulls.length], [false, 1])
})

test('new, disputed or unreadable evidence ends a complete view at once, and only a later sweep restores it', async t => {
  const w = world(t), tracker = w.view(), unknown = { id: '7', head: null, open: null, draft: null, review: 'UNKNOWN' }
  const state = () => [tracker.view().complete, tracker.view().openPulls]
  const full = [true, { members: ['7'], unknown: [] }], open = [false, { members: [], unknown: ['7'] }]
  w.rows = [pull(1)]
  await tracker.sweep()
  assert.deepEqual(state(), full)
  // The new revision is saved, and the consumer does not have it yet.
  const next = pull(2, { head: 'h2' })
  assert.equal(tracker.hook(next), 'emit')
  assert.deepEqual([state(), tracker.view().pulls], [open, [unknown]])
  for (const late of [pull(1), next]) { tracker.hook(late); assert.deepEqual(state(), open) }
  w.rows = [next]
  await tracker.sweep()
  assert.deepEqual([state(), tracker.view().pulls[0].head], [full, 'h2'])
  // A repeat of what is known changes nothing. A new object counts, also if it is no pull request.
  tracker.hook(pull(1))
  assert.deepEqual(state(), full)
  tracker.hook(comment(3, 'new'))
  assert.equal(tracker.view().complete, false)
  await tracker.sweep()
  // Without an object number nobody knows what changed.
  assert.throws(() => tracker.hook(pull(4, { objectId: '' })), /missingIdentity/)
  tracker.hook(pull(1))
  assert.equal(tracker.view().complete, false)
  await tracker.sweep()
  assert.deepEqual(state(), full)
  // The same three cases while a sweep waits for its page. The page is from before the event.
  const { read } = w.source, during = async (event: () => void) => {
    w.source.read = async at => { const page = await read(at); event(); return page }
    const { state: end } = await tracker.sweep()
    w.source.read = read
    return [end, tracker.view().complete]
  }
  assert.deepEqual(await during(() => tracker.hook(pull(5, { head: 'h5' }))), ['complete', true])
  assert.equal(tracker.view().pulls[0].head, 'h5')
  assert.deepEqual(await during(() => assert.throws(() => tracker.hook(pull(6, { objectId: '' })))), ['complete', false])
  assert.deepEqual(await during(() => tracker.hook(pull(5, { head: 'h6' }))), ['deferred', false])
  w.reread = pull(5, { head: 'h5' })
  await tracker.sweep()
  assert.deepEqual(state(), full)
})

test('a deleted object leaves the view, and a late edit does not bring it back', async t => {
  const w = world(t), tracker = w.view()
  tracker.hook(pull(1))
  tracker.hook(pull(2, { deleted: true }))
  await tracker.sweep()
  assert.equal(tracker.hook(pull(1)), 'older')
  await tracker.sweep()
  assert.deepEqual([tracker.view().pulls, w.inbox.seen.size], [[], 2])
})
