import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { decide, type DeferralEnd } from '../../group-tickets/src/decide.ts'
import { checkDeferrals, currentProposal, deferTicket, type DeferralAuthority, type DeferralJournal } from '../../group-tickets/src/deferral.ts'
import { commitQueue, type QueueReceipt } from './commit.ts'
import type { QueueStore } from './queue.ts'
import { restoreRank, type RestoreRequest, type RestoreWriter } from './restore.ts'

type Head = NonNullable<ReturnType<QueueStore['read']>>
type Tx = Parameters<Parameters<RestoreWriter['transact']>[1]>[0]
type State = {
  ticket: Omit<DeferralJournal, 'priority'> & { priority: Omit<DeferralJournal['priority'], 'rank'> }
  queue: Head, receipts: Map<string, QueueReceipt>, checkAtMs?: number
}
const minute = 60_000, release5 = { kind: 'release', target: 'prod', release: '5' } as const
const id = { scope: 'team/repo', ref: 'T', generation: '3' }, planner = { ...id, actor: 'planner' }
const order = ['A', 'B', 'C', 'T', 'D', 'E', 'F']

// Real: Tickets, Queue and one SQLite file with two connections in one process. Simulated: clock, grants, release owner, lost replies.
function world(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'restore-')), file = join(dir, 'host.db'), open: DatabaseSync[] = []
  t.after(() => { for (const db of open) db.close(); rmSync(dir, { recursive: true, force: true }) })
  const first: State = {
    ticket: { ...id, revision: 'r0', atMs: 0, deferrals: [], deferralReceipts: new Map(), priority: { decision: 'p1' },
      evidence: { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'free', ready: true, automatic: true,
        granted: true, competingOffer: false, labels: [], children: [], prs: [], proof: null,
        steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }] } },
    queue: { queue: 'main', revision: 'q0', order, holds: ['E'], weights: { game: 1 }, weeklyBps: {}, accounts: [],
      projects: Object.fromEntries(order.map(key => [key, 'game'])) },
    receipts: new Map(),
  }
  const w = {
    clock: 0, live: new Set<string>(), queueGrants: new Set(['queue-a', 'queue-b']), fault: '', starts: 0, committed: () => {},
    wrap: (tx: Tx): Tx => tx,
    /** One reader with its own connection. The ticket, the queue and all receipts change in one transaction. */
    reader(actor: string) {
      const db = new DatabaseSync(file)
      open.push(db)
      db.exec('CREATE TABLE IF NOT EXISTS host (id INTEGER PRIMARY KEY, saved BLOB NOT NULL, n INTEGER NOT NULL) STRICT')
      db.prepare('INSERT OR IGNORE INTO host VALUES (1, ?, 0)').run(serialize(first))
      function change<T>(edit: (state: State, n: number) => T, committed = () => {}): T {
        db.exec('BEGIN IMMEDIATE')
        try {
          const row = db.prepare('UPDATE host SET n = n + 1 RETURNING saved, n').get()!, state: State = deserialize(row.saved as Uint8Array)
          const answer = edit(state, Number(row.n))
          db.prepare('UPDATE host SET saved = ?').run(serialize(state))
          db.exec('COMMIT')
          committed()
          if (w.fault === 'lost') { w.fault = ''; throw Error('lost reply after commit') }
          return answer
        } finally { if (db.isTransaction) db.exec('ROLLBACK') }
      }
      /** The ticket shows the rank that the queue has now. */
      const view = ({ ticket, queue }: State): DeferralJournal =>
        ({ ...ticket, atMs: w.clock, priority: { ...ticket.priority, rank: queue.order.indexOf('T') } })
      const tickets: DeferralAuthority = { transact: (_, apply) => change((state, n) => {
        const journal = view(state), known = journal.deferrals
        const answer = apply(journal, { ...planner, generation: state.ticket.generation, actions: ['defer', 'end'], expiresAtMs: 1e12 }, 'r' + n)
        // A check saves its next time in the same step.
        const checked = answer as { status?: string, nextCheckAtMs?: number }
        if (checked.status === 'checked') state.checkAtMs = checked.nextCheckAtMs
        const { priority: { rank: _rank, ...priority }, ...ticket } = journal
        state.ticket = { ...ticket, priority }
        // The first check is saved together with a new hold, before anyone waits for an event.
        for (const { version, end } of journal.deferrals) if (!known.some(hold => hold.version === version)) {
          state.checkAtMs = Math.min(state.checkAtMs ?? Infinity, w.clock + 5 * minute, end.kind === 'date' ? Math.max(w.clock, end.atMs) : Infinity)
        }
        return answer
      }, () => w.committed()) }
      const queue: RestoreWriter = { transact: (_, apply) => change((state, n) => {
        const mark = (receipt: QueueReceipt) => {
          const { restored } = receipt
          if (!restored || restored.outcome !== 'applied') return
          const { scope, ref, generation, version, decision } = restored
          state.ticket.priority = { decision: state.ticket.priority.decision, applied: { scope, ref, generation, version, decision } }
        }
        return apply(w.wrap({
          actor, nextRevision: 'q' + n, allowed: name => name === 'main' && w.queueGrants.has(actor),
          read: () => state.queue, receipt: key => state.receipts.get(key),
          save(key, next, receipt) {
            state.queue = { ...state.queue, ...next }
            if (w.fault === 'crash') { w.fault = ''; throw Error('interrupted before the receipt') }
            state.receipts.set(key, receipt)
            mark(receipt)
          },
          note(key, receipt) { state.receipts.set(key, receipt); mark(receipt) },
          ticket(work, version) {
            if (work !== 'T') return
            const journal = view(state), { scope, ref, generation, priority: { decision }, deferralReceipts } = journal
            const ended = [...deferralReceipts.values()].find(receipt => receipt.version === version)?.ended?.restore
            return { scope, ref, generation, decision, ended, proposal: currentProposal(journal) }
          },
        }))
      }) }
      return {
        change, queue,
        state: () => deserialize(db.prepare('SELECT saved FROM host').get()!.saved as Uint8Array) as State,
        next: () => { const { action } = change(state => decide(view(state))); if (action === 'start') w.starts++; return action },
        defer(key: string, end: DeferralEnd, more = {}) {
          const { revision, generation } = this.state().ticket
          return deferTicket({ ...planner, generation, key, revision, reason: 'waits', reviewAtMs: 1e9, end, ...more }, tickets)
        },
        /** Run the check that is due. Its authority saves the time of the next one. */
        async check() {
          const result = await checkDeferrals({ ...planner, generation: this.state().ticket.generation }, {
            async observe(end) { return w.live.has(JSON.stringify(end)) ? { end, receipt: 'deploy' } : null },
          }, tickets)
          return 'restore' in result ? result.restore : undefined
        },
        /** An automatic move. It uses the same queue and makes no decision. */
        move(to: number) {
          const { queue: { order: now, holds, weights, weeklyBps, revision } } = this.state(), rest = now.filter(key => key !== 'T')
          const result = commitQueue({ queue: 'main', actor, key: 'auto-' + revision, expected: revision, preview: false, change: 'order',
            order: rest.toSpliced(to, 0, 'T'), holds, weights, weeklyBps }, queue)
          assert.ok(typeof result === 'object')
        },
        restore: (restore: RestoreRequest['restore'], more = {}) =>
          restoreRank({ queue: 'main', actor, work: 'T', ticket: id, restore, ...more }, queue),
        rank() { return this.state().queue.order.indexOf('T') },
      }
    },
  }
  return w
}

/** Hold T at rank 3 until release 5. The queue moves it to the end, then the release goes live and nobody hears it. */
async function missed(t: TestContext) {
  const w = world(t), a = w.reader('queue-a'), b = w.reader('queue-b')
  assert.equal(a.defer('hold', release5).status, 'held')
  a.move(6)
  w.live.add(JSON.stringify(release5))
  w.clock = 5 * minute
  const restore = await a.check()
  assert.deepEqual(restore, { version: 'r1', rank: 3, decision: 'p1' })
  return { w, a, b, restore: restore! }
}

test('with no event at all, saved check times bring the ticket back to its old rank, also after a failed delivery', async t => {
  const w = world(t), a = w.reader('queue-a')
  a.defer('hold', release5)
  a.move(6)
  assert.deepEqual([a.state().checkAtMs, a.next()], [5 * minute, 'none'])
  w.live.add(JSON.stringify(release5))
  const log: unknown[] = []
  for (let at = a.state().checkAtMs; at !== undefined; at = a.state().checkAtMs) {
    assert.ok(log.length < 5)
    w.clock = at
    const restore = await a.check()
    // The queue cannot be reached at the first try.
    if (log.length === 0) w.queueGrants.clear()
    const result = restore && a.restore(restore)
    log.push([at, typeof result === 'object' ? result.restored?.outcome : result, a.rank()])
    w.queueGrants.add('queue-a')
  }
  assert.deepEqual(log, [[5 * minute, 'denied', 6], [10 * minute, 'applied', 3], [15 * minute, undefined, 3]])
  const { queue, ticket } = a.state()
  assert.deepEqual([queue.order, queue.holds, ticket.evidence.attempt, w.starts], [order, ['E'], 'none', 0])
  // Only the owner of launches may use this answer. The restore itself started nothing.
  assert.equal(a.next(), 'start')
})

test('a hold until a date has its first check on that date', t => {
  const w = world(t), a = w.reader('queue-a')
  a.defer('date', { kind: 'date', atMs: 2 * minute })
  assert.equal(a.state().checkAtMs, 2 * minute)
})

test('a hold that is saved while a check runs, or right after its answer, keeps its own first check', async t => {
  for (const renewed of [false, true]) for (const commit of [1, 2]) {
    const w = world(t), a = w.reader('queue-a'), b = w.reader('queue-b')
    // Without a hold the answer of the check has no next time. With one it is five minutes, which is later than the new date.
    if (renewed) a.defer('old', release5)
    let commits = 0
    w.committed = () => {
      if (++commits !== commit) return
      w.committed = () => {}
      const saved = a.defer('new', { kind: 'date', atMs: 2 * minute }, renewed ? { replaces: a.state().ticket.deferrals[0].version } : {})
      assert.equal(saved.status, 'held')
    }
    await b.check()
    assert.deepEqual([commits, a.state().checkAtMs], [commit, 2 * minute], JSON.stringify({ renewed, commit }))
    w.clock = 2 * minute
    assert.equal((await b.check())?.rank, 3)
  }
})

test('the old place alone proves nothing. The queue records it without a move, once', async t => {
  // The queue moves the ticket back by chance and away again. Its version still returns it.
  const chance = await missed(t)
  chance.a.move(3)
  assert.deepEqual(await chance.b.check(), chance.restore)
  chance.a.move(5)
  assert.deepEqual(await chance.b.check(), chance.restore)
  assert.equal(typeof chance.a.restore(chance.restore), 'object')
  assert.equal(chance.a.rank(), 3)

  const { a, b, restore } = await missed(t)
  a.move(3)
  const { queue } = a.state(), saved = a.restore(restore)
  assert.ok(typeof saved === 'object')
  assert.deepEqual([saved.revision, saved.restored?.outcome, a.state().queue], [queue.revision, 'applied', queue])
  assert.deepEqual(a.state().ticket.priority.applied, { ...id, version: 'r1', decision: 'p1' })
  a.move(0)
  assert.deepEqual([b.restore(restore), await b.check(), b.rank()], [saved, undefined, 0])
})

test('two holds that reload by their keys return the ticket once, also after a lost reply and an automatic move', async t => {
  const w = world(t), a = w.reader('queue-a'), b = w.reader('queue-b')
  a.defer('z', release5)
  a.defer('a', release5)
  a.move(6)
  w.live.add(JSON.stringify(release5))
  w.clock = 5 * minute
  // The store gives the receipts back in the order of their keys, before each look.
  const reload = () => a.change(({ ticket }) => { ticket.deferralReceipts = new Map([...ticket.deferralReceipts].sort(([x], [y]) => x < y ? -1 : 1)) })
  const restore = await a.check()
  assert.deepEqual(restore, { version: 'r2', rank: 3, decision: 'p1' })
  w.fault = 'lost'
  assert.equal(a.restore(restore!), 'unavailable')
  assert.equal(a.rank(), 3)
  a.move(6)
  reload()
  const { queue } = a.state()
  assert.deepEqual([await b.check(), a.state().checkAtMs, b.next()], [undefined, undefined, 'start'])
  // The original request still gets its receipt. The older version was never applied, and now it never will be.
  const saved = b.restore(restore!)
  assert.ok(typeof saved === 'object' && saved.restored?.version === 'r2')
  assert.equal(b.restore({ version: 'r1', rank: 3, decision: 'p1' }), 'stale')
  assert.deepEqual([a.state().queue, b.rank()], [queue, 6])
  // A later hold saves the rank of now, and that one returns once.
  b.defer('0', { kind: 'date', atMs: 6 * minute })
  b.move(1)
  reload()
  w.clock = 6 * minute
  const own = await a.check()
  assert.equal(own?.rank, 6)
  assert.ok(typeof a.restore(own!) === 'object')
  a.move(0)
  reload()
  assert.deepEqual([await b.check(), b.rank()], [undefined, 0])
})

test('the older version applied the first of two overlapping holds, and after the update the second one never moves the ticket', async t => {
  for (const turned of [false, true]) {
    const w = world(t), a = w.reader('queue-a'), b = w.reader('queue-b')
    a.defer('z', release5)
    a.defer('a', release5)
    a.move(6)
    w.live.add(JSON.stringify(release5))
    w.clock = 5 * minute
    a.change(({ ticket }) => {
      const rows = [...ticket.deferralReceipts]
      for (const [, receipt] of rows) delete receipt.position
      ticket.deferralReceipts = new Map(turned ? rows.reverse() : rows)
    })
    // Before anything was applied, the link still shows the newest hold.
    const first = { version: 'r1', rank: 3, decision: 'p1' }, second = { ...first, version: 'r2' }
    assert.deepEqual(await a.check(), second)
    // Simulated: the older version proposed the last receipt of its map, so for this one request the other receipt is hidden.
    const all = a.change(({ ticket }) => {
      const rows = ticket.deferralReceipts
      ticket.deferralReceipts = new Map([['z', rows.get('z')!]])
      return rows
    })
    w.fault = 'lost'
    assert.deepEqual([a.restore(first), a.rank()], ['unavailable', 3])
    a.change(({ ticket }) => { ticket.deferralReceipts = all })
    a.move(6)
    assert.deepEqual([await b.check(), a.state().checkAtMs, b.restore(second), b.defer('new', release5), b.rank()],
      [undefined, 10 * minute, 'stale', { status: 'uncertain' }, 6])
    // Reconciled: only the applied one is left. A hold from after the update is a new one, and its rank returns once.
    a.change(({ ticket }) => { ticket.deferralReceipts.delete('a') })
    assert.equal(b.defer('new', release5).status, 'held')
    a.move(1)
    const place = (position: number) => a.change(({ ticket }) => { ticket.deferralReceipts.get('new')!.position = position })
    // The applied one has the first place. With a gap in the positions, nothing shows that it is older.
    assert.equal(a.state().ticket.deferralReceipts.get('new')!.position, 2)
    place(9)
    assert.equal(await b.check(), undefined)
    place(2)
    const own = await b.check()
    assert.equal(own?.rank, 6)
    assert.ok(typeof b.restore(own!) === 'object')
    a.move(0)
    assert.deepEqual([await a.check(), a.rank()], [undefined, 0])
  }
})

test('a rank that an older version copied after it was used never returns through a hold from after the update', async t => {
  for (const [way, turned] of [['renewed', false], ['beside it', false], ['twice', false], ['renewed', true], ['beside it', true], ['twice', true]] as const) {
    const w = world(t), a = w.reader('queue-a'), later = { ...release5, release: '6' }
    // The older version saved z, a and x without positions. It returned z, the ticket moved down, and x copied rank 3 from a.
    a.defer('z', release5)
    a.defer('a', release5)
    w.live.add(JSON.stringify(release5))
    w.clock = 5 * minute
    await a.check()
    a.defer('x', later)
    a.move(6)
    a.change(({ ticket }) => {
      const { deferralReceipts: saved, priority } = ticket
      // In one half, a newer version saved z before someone went back to the older one.
      for (const key of turned ? ['a', 'x'] : ['z', 'a', 'x']) delete saved.get(key)!.position
      saved.get('z')!.ended!.settled = true
      priority.applied = { ...id, version: 'r1', decision: 'p1' }
    })
    const [{ version: x, priority }] = a.state().ticket.deferrals
    assert.equal(priority.rank, 3)
    // After the update, new holds copy the rank from x.
    const replaces = way === 'beside it' ? {} : { replaces: x }
    assert.equal(a.defer('b', later, replaces).status, 'held')
    if (way === 'twice') assert.equal(a.defer('c', later, { replaces: a.state().ticket.deferrals[0].version }).status, 'held')
    w.live.add(JSON.stringify(later))
    if (turned) a.change(({ ticket }) => { ticket.deferralReceipts = new Map([...ticket.deferralReceipts].reverse()) })
    assert.deepEqual([await a.check(), a.state().checkAtMs, a.defer('new', release5), a.rank()], [undefined, 10 * minute, { status: 'uncertain' }, 6], way)
    assert.equal(a.restore({ version: [...a.state().ticket.deferralReceipts.values()].find(({ intent }) => intent.key === (way === 'twice' ? 'c' : 'b'))!.version,
      rank: 3, decision: 'p1' }), 'stale', way)
    // A person decides. The next hold keeps and returns its own rank, also through a renewal.
    a.change(({ ticket }) => { ticket.priority.decision = 'p2' })
    const date = { kind: 'date', atMs: 6 * minute } as const, own = a.defer('own', date)
    assert.ok(own.status === 'held' && a.defer('own again', date, { replaces: own.version }).status === 'held')
    a.move(1)
    w.clock = 6 * minute
    const back = await a.check()
    assert.equal(back?.rank, 6, way)
    assert.ok(typeof a.restore(back!) === 'object')
  }
})

/** Simulated: the older version ended every hold and settled each receipt up to the applied one, in the order of its map. */
function olderCheck(ticket: State['ticket']) {
  const past = [...ticket.deferralReceipts.values()], { applied } = ticket.priority
  for (const { version, priority: { rank, decision } } of ticket.deferrals) {
    past.find(receipt => receipt.version === version)!.ended = { atMs: 0, receipt: 'deploy', restore: { rank: rank!, decision } }
  }
  ticket.deferrals = []
  for (const { ended } of past.slice(0, past.findIndex(({ version }) => version === applied?.version) + 1)) ended!.settled = true
}

test('a rank that an older version settled only by its map order stays visible, and later holds never hide it', async t => {
  const later = { ...release5, release: '6' }
  for (const turned of [true, false]) for (const way of ['at once', 'held', 'renewed', 'numbered'] as const) {
    const w = world(t), a = w.reader('queue-a')
    // Rank 3 of z returns. Then x saves rank 5.
    a.defer('z', release5)
    a.move(6)
    w.live.add(JSON.stringify(release5))
    w.clock = 5 * minute
    assert.ok(typeof a.restore((await a.check())!) === 'object')
    a.move(5)
    a.defer('x', later)
    a.move(6)
    const x = a.state().ticket.deferrals[0].version
    // Control: both holds are from after the update, so their positions prove that x is still owed.
    const legacy = way !== 'numbered'
    a.change(({ ticket }) => {
      if (legacy) for (const receipt of ticket.deferralReceipts.values()) delete receipt.position
      if (turned) ticket.deferralReceipts = new Map([...ticket.deferralReceipts].reverse())
      olderCheck(ticket)
    })
    assert.equal(!!a.state().ticket.deferralReceipts.get('x')!.ended!.settled, turned)
    w.live.add(JSON.stringify(later))
    const last = { version: x, rank: 5, decision: 'p1' }
    if (!legacy && !turned) {
      assert.deepEqual(await a.check(), last)
      assert.ok(typeof a.restore(last) === 'object')
      a.move(6)
      assert.deepEqual([await a.check(), a.rank()], [undefined, 6])
      continue
    }
    if (way === 'held' || way === 'renewed') {
      // The older version saved one more hold with the rank of now. It keeps the open question, also through a renewal.
      a.change(({ ticket }) => {
        const intent = { ...planner, key: 'y', revision: ticket.revision, reason: 'waits', reviewAtMs: 1e9, end: later }
        ticket.deferrals = [{ version: 'old', actor: 'planner', reason: 'waits', reviewAtMs: 1e9, end: later, priority: { rank: 6, decision: 'p1' } }]
        ticket.deferralReceipts.set('y', { intent, version: 'old' })
      })
      if (way === 'renewed') assert.equal(a.defer('b', later, { replaces: 'old' }).status, 'held')
    }
    const { queue } = a.state()
    assert.deepEqual([await a.check(), a.state().checkAtMs, a.defer('new', release5), a.restore(last)], [undefined, 10 * minute, { status: 'uncertain' }, 'stale'], way)
    assert.deepEqual(a.state().queue, queue)
    // A person decides. Only a hold under that decision counts then, and its rank returns once.
    a.change(({ ticket }) => { ticket.priority.decision = 'p2' })
    assert.equal(a.defer('own', { kind: 'date', atMs: 6 * minute }).status, 'held')
    a.move(1)
    w.clock = 6 * minute
    const own = await a.check()
    assert.equal(own?.rank, 6, way)
    assert.ok(typeof a.restore(own!) === 'object')
    a.move(0)
    assert.deepEqual([await a.check(), a.rank()], [undefined, 0])
  }
})

test('a settled rank counts as used only with proof, whichever order the receipts load in', async () => {
  const end = { atMs: 0, receipt: 'deploy', restore: { rank: 3, decision: 'p1' } }
  const receipt = (key: string, revision: string, more = {}) =>
    [key, { intent: { ...planner, key, revision, reason: 'waits', reviewAtMs: 1e9, end: release5 }, version: 'v-' + key, ended: { ...end, settled: true }, ...more }] as const
  const look = async (rows: ReturnType<typeof receipt>[], applied: string | undefined, decision = 'p1') => {
    let state = { ...id, revision: 'r', atMs: 1, deferrals: [], deferralReceipts: new Map(rows), evidence: { complete: true, closed: false },
      priority: { rank: 6, decision, ...(applied && { applied: { ...id, version: 'v-' + applied, decision: 'p1' } }) } } as unknown as DeferralJournal
    const result = await checkDeferrals(planner, { observe: async () => null }, { transact(_, apply) {
      const draft = structuredClone(state), answer = apply(draft, { ...planner, actions: ['end'], expiresAtMs: 1e12 }, 'next')
      state = draft
      return answer
    } })
    assert.ok('ended' in result)
    assert.ok(!result.restore)
    return result.unclear?.toSorted()
  }
  const orders = <T>(rows: T[]): T[][] => rows.length < 2 ? [rows] : rows.flatMap((row, i) => orders(rows.toSpliced(i, 1)).map(rest => [row, ...rest]))
  for (const rows of orders(['x', 'y', 'z'])) {
    const all = (more: Record<string, object>, links: Record<string, string> = {}) => rows.map(key => receipt(key, links[key] ?? 'r-' + key, more[key]))
    // Without positions or links, only the applied one is proven. A chain of links proves the ones before it, and no later one.
    assert.deepEqual(await look(all({}), 'z'), ['v-x', 'v-y'], rows.join())
    assert.equal(await look(all({}, { y: 'v-x', z: 'v-y' }), 'z'), undefined, rows.join())
    assert.deepEqual(await look(all({}, { y: 'v-x', z: 'v-y' }), 'y'), ['v-z'], rows.join())
    // Positions prove the same. A settled one after the applied one was settled wrongly, for example after going back.
    const placed = { x: { position: 1 }, y: { position: 2 }, z: { position: 3 } }
    assert.equal(await look(all(placed), 'z'), undefined, rows.join())
    assert.deepEqual(await look(all(placed), 'y'), ['v-z'], rows.join())
    // Without any mark, a receipt without a position is no proof that its rank was used.
    assert.deepEqual(await look(all({ ...placed, z: {} }), undefined), ['v-z'], rows.join())
    assert.equal(await look(all({}), 'z', 'p2'), undefined, rows.join())
    // The applied version on a second receipt that never ended leaves even the applied one open.
    assert.deepEqual(await look(all({ ...placed, x: { position: 1, version: 'v-z', ended: undefined } }), 'z'), ['v-z'], rows.join())
  }
})

test('a renewal of a hold whose receipt got lost is newer than the applied one, so its rank never counts as used', async t => {
  const date = { kind: 'date', atMs: 6 * minute } as const
  for (const way of ['nothing lost', 'renewed', 'twice', 'older version'] as const) for (const turned of [false, true]) {
    const w = world(t), a = w.reader('queue-a')
    // z and a wait at the same time. The rank of a returns for both. Then b saves rank 5, and the ticket moves down.
    a.defer('z', release5)
    a.defer('a', release5)
    w.live.add(JSON.stringify(release5))
    w.clock = 5 * minute
    assert.ok(typeof a.restore((await a.check())!) === 'object')
    a.move(5)
    a.defer('b', date)
    a.move(6)
    const lose = (...keys: string[]) => a.change(({ ticket }) => { for (const key of keys) ticket.deferralReceipts.delete(key) })
    const renew = (key: string) => a.defer(key, date, { replaces: a.state().ticket.deferrals[0].version })
    if (way !== 'nothing lost') lose('z', 'b')
    let last = renew('c')
    if (way === 'twice') { lose('c'); last = renew('d') }
    assert.ok(last.status === 'held')
    // An older version saves neither the position nor that the rank is a copy.
    if (way === 'older version') a.change(({ ticket }) => { const c = ticket.deferralReceipts.get('c')!; delete c.position; delete c.copied })
    if (turned) a.change(({ ticket }) => { ticket.deferralReceipts = new Map([...ticket.deferralReceipts].reverse()) })
    w.clock = 6 * minute
    const { queue } = a.state(), owed = { version: last.version, rank: 5, decision: 'p1' }, found = await a.check()
    if (way === 'nothing lost') {
      assert.deepEqual(found, owed)
      assert.ok(typeof a.restore(owed) === 'object')
      a.move(6)
      assert.deepEqual([await a.check(), a.rank()], [undefined, 6])
      continue
    }
    assert.deepEqual([found, a.state().checkAtMs, a.defer('new', release5), a.restore(owed), a.state().queue], [undefined, 11 * minute, { status: 'uncertain' }, 'stale', queue], way)
    assert.ok(![...a.state().ticket.deferralReceipts.values()].find(({ version }) => version === last.version)!.ended!.settled)
    a.change(({ ticket }) => { ticket.priority.decision = 'p2' })
    assert.equal(a.defer('own', { kind: 'date', atMs: 7 * minute }).status, 'held')
  }
})

test('in every short history with lost receipts and updates, an owed rank returns or stays visible', async () => {
  // N holds, R renews the newest hold, E ends all holds, A applies the proposal. F and L lose the first or the last receipt, but
  // never the applied one, and never the only record of an ended hold that is still owed. U removes the position and `copied` from
  // all receipts so far, as if the update came only now. It can come more than once. Nothing else is searched here.
  let histories = 0, returned = 0, unclear = 0
  type World = { state: DeferralJournal, n: number, owed?: number, unpaid: string[] }
  const step = async (from: World, event: string): Promise<World | undefined> => {
    const w = structuredClone(from), { state } = w, held = state.deferrals.at(-1), rows = [...state.deferralReceipts], rank = state.priority.rank!
    const authority: DeferralAuthority = { transact: (_, apply) => apply(state, { ...planner, actions: ['defer', 'end'], expiresAtMs: 1e12 }, 'v' + ++w.n) }
    // The queue moves the ticket before each event, so every hold sees another rank.
    state.priority.rank = rank + 1
    if (event === 'N' || event === 'R') {
      if (event === 'R' && !held) return
      const { status } = deferTicket({ ...planner, key: 'k' + w.n, revision: state.revision, reason: 'waits', reviewAtMs: 1e9, end: release5, ...(event === 'R' && { replaces: held!.version }) }, authority)
      if (status === 'uncertain') {
        const found = await checkDeferrals(planner, { observe: async () => null }, authority)
        assert.ok('ended' in found && found.unclear)
        unclear++
        return
      }
      assert.equal(status, 'held')
      w.owed ??= rank + 1
    } else if (event === 'E') {
      if (!held) return
      w.unpaid.push(...state.deferrals.map(({ version }) => version))
      const found = await checkDeferrals(planner, { observe: async end => ({ end, receipt: 'deploy' }) }, authority)
      assert.ok('ended' in found)
      const turned = { ...state, deferralReceipts: new Map([...state.deferralReceipts].reverse()) }
      assert.deepEqual(currentProposal(turned), currentProposal(state))
      assert.equal(!found.restore, !!found.unclear)
      // A person must decide, so this history stops here.
      if (found.unclear) { unclear++; return }
      assert.equal(found.restore!.rank, w.owed)
      returned++
    } else if (event === 'A') {
      const proposal = currentProposal(state)
      if (!proposal) return
      const { version, decision, rank } = proposal
      assert.equal(rank, w.owed)
      state.priority = { rank, decision, applied: { ...id, version, decision } }
      w.owed = undefined
      w.unpaid = []
      assert.equal(currentProposal(state), undefined)
    } else if (event === 'U') {
      if (!rows.length) return
      for (const [, receipt] of rows) { delete receipt.position; delete receipt.copied }
    } else {
      const lost = rows.at(event === 'F' ? 0 : -1)
      if (!lost || w.unpaid.includes(lost[1].version) || lost[1].version === state.priority.applied?.version) return
      state.deferralReceipts.delete(lost[0])
    }
    return w
  }
  const walk = async (from: World, left: number, path: string): Promise<void> => {
    histories++
    if (left) for (const event of 'NREAFLU') {
      let next
      try { next = await step(from, event) } catch (cause) { throw Error(path + event, { cause }) }
      if (next) await walk(next, left - 1, path + event)
    }
  }
  const state = { ...id, revision: 'v0', atMs: 1, deferrals: [], deferralReceipts: new Map(), evidence: { complete: true, closed: false, steps: [] }, priority: { rank: 0, decision: 'p1' } }
  const first: World = { state: state as unknown as DeferralJournal, n: 0, unpaid: [] }
  await walk(first, 7, '')
  assert.deepEqual([histories, returned, unclear], [15_242, 1_090, 1_662])
  // The loss of an owed rank needs more events. So search on from two holds that ended together, with the rank of one applied.
  let applied = first
  for (const event of 'NNEA') applied = (await step(applied, event))!
  histories = returned = unclear = 0
  await walk(applied, 6, 'NNEA')
  assert.deepEqual([histories, returned, unclear], [5005, 220, 822])
})

test('a renewal of a hold with a lost receipt returns its rank while nothing was applied', async t => {
  const w = world(t), a = w.reader('queue-a'), z = a.defer('z', release5)
  assert.ok(z.status === 'held')
  a.change(({ ticket }) => { ticket.deferralReceipts.delete('z') })
  a.move(6)
  assert.equal(a.defer('a', release5, { replaces: z.version }).status, 'held')
  w.live.add(JSON.stringify(release5))
  w.clock = 5 * minute
  const restore = (await a.check())!
  assert.equal(restore.rank, 3)
  assert.ok(typeof a.restore(restore) === 'object')
  a.move(6)
  assert.deepEqual([await a.check(), a.rank()], [undefined, 6])
})

test('a rebuilt receipt gives its key to a valid new hold and keeps its fact under a free one', async t => {
  const w = world(t), a = w.reader('queue-a')
  a.defer('z', release5)
  // Real requests may use such names too.
  const other = { kind: 'date', atMs: 6 * minute } as const
  a.change(({ ticket }) => { ticket.deferralReceipts.delete('z') })
  w.live.add(JSON.stringify(release5))
  w.clock = 5 * minute
  assert.equal(await a.check(), undefined)
  const receipts = () => a.state().ticket.deferralReceipts, [[key, fact]] = receipts()
  assert.ok(fact.rebuilt)
  // Refused requests with this key move and save nothing.
  let before = receipts()
  assert.deepEqual(a.defer(key, other), { status: 'uncertain' })
  a.change(({ ticket }) => { ticket.priority.decision = 'p2' })
  for (const wrong of [{ revision: 'old' }, { reviewAtMs: 0 }, { replaces: 'none' }, { step: 'none' }]) assert.deepEqual(a.defer(key, other, wrong), { status: 'withheld' })
  assert.deepEqual(receipts(), before)
  // The next free name belongs to a real request. It stays where it is.
  assert.equal(a.defer(key + '+', other).status, 'held')
  const real = receipts().get(key + '+')
  const { revision } = a.state().ticket, held = a.defer(key, other)
  assert.ok(held.status === 'held')
  assert.deepEqual([receipts().get(key + '+'), receipts().get(key + '++'), receipts().get(key)!.version, receipts().size], [real, fact, held.version, 3])
  before = receipts()
  assert.deepEqual(a.defer(key, other, { revision }), { status: 'recovered', version: held.version })
  assert.deepEqual(a.defer(key, other, { revision, reason: 'changed' }), { status: 'withheld' })
  assert.deepEqual(receipts(), before)
  // The fact stays visible under its own decision.
  a.change(({ ticket }) => { ticket.priority.decision = 'p1' })
  w.clock = 6 * minute
  assert.deepEqual([await a.check(), a.state().checkAtMs, a.defer('new', release5)], [undefined, 11 * minute, { status: 'uncertain' }])
})

test('a hold whose receipt got lost keeps its check and its evidence, moves nothing, and returns once after repair', async t => {
  const w = world(t), a = w.reader('queue-a'), b = w.reader('queue-b')
  a.defer('z', release5)
  a.move(6)
  const lost = a.change(({ ticket }) => {
    const receipt = ticket.deferralReceipts.get('z')!
    ticket.deferralReceipts.delete('z')
    return receipt
  })
  w.live.add(JSON.stringify(release5))
  w.clock = 5 * minute
  const { queue } = a.state(), restore = { version: 'r1', rank: 3, decision: 'p1' }
  assert.deepEqual([await a.check(), a.state().checkAtMs, a.state().ticket.deferrals, b.next()], [undefined, 10 * minute, [], 'start'])
  assert.deepEqual([b.restore(restore), a.state().queue, a.state().receipts.size - 1], ['stale', queue, 0])
  b.change(({ ticket }) => {
    const [[key, { ended }]] = ticket.deferralReceipts
    ticket.deferralReceipts = new Map([['z', { ...lost, ended }]])
    assert.notEqual(key, 'z')
  })
  assert.deepEqual(await b.check(), restore)
  assert.ok(typeof b.restore(restore) === 'object')
  a.move(6)
  assert.deepEqual([await b.check(), a.state().checkAtMs, a.rank()], [undefined, undefined, 6])
})

test('two readers and a lost reply give one move and one receipt, also after the queue moved on', async t => {
  const { w, a, b, restore } = await missed(t)
  assert.deepEqual(await b.check(), restore)
  w.fault = 'lost'
  assert.equal(a.restore(restore), 'unavailable')
  assert.equal(a.rank(), 3)
  const saved = b.restore(restore)
  assert.ok(typeof saved === 'object')
  assert.deepEqual([saved.queue, saved.actor, saved.revision, saved.restored],
    ['main', 'queue-a', a.state().queue.revision, { outcome: 'applied', work: 'T', ...id, version: 'r1', decision: 'p1' }])
  a.move(0)
  const later = a.state()
  assert.deepEqual([a.restore(restore), b.restore(restore)], [saved, saved])
  // The same version with other inputs is no retry.
  for (const change of [{ rank: 1 }, { decision: 'p2' }]) assert.equal(a.restore({ ...restore, ...change }), 'conflict')
  assert.equal(a.restore(restore, { work: 'A' }), 'conflict')
  // Another actor cannot use this connection. Without the right, the receipt is not even looked up, and a right that ends during
  // the lookup shows nothing.
  assert.equal(a.restore(restore, { actor: 'queue-b' }), 'denied')
  w.wrap = tx => ({ ...tx, receipt: key => { w.queueGrants.delete('queue-b'); return tx.receipt(key) } })
  assert.equal(b.restore(restore), 'denied')
  w.wrap = tx => ({ ...tx, receipt() { throw Error('looked up') } })
  assert.equal(b.restore(restore), 'denied')
  w.wrap = tx => tx
  assert.equal(await a.check(), undefined)
  assert.deepEqual([a.state().queue, a.state().receipts], [later.queue, later.receipts])
  // A later hold has its own version and its own receipt.
  a.defer('again', release5)
  a.move(5)
  const second = a.restore((await a.check())!)
  assert.ok(typeof second === 'object')
  assert.notEqual(second.key, saved.key)
  assert.deepEqual([a.rank(), a.restore(restore)], [0, saved])
})

test('a newer decision wins, is recorded once, and an automatic move after it changes nothing', async t => {
  const { w, a, b, restore } = await missed(t)
  a.move(1)
  a.change(state => { state.ticket.priority = { decision: 'p2' } })
  a.move(5)
  // Control: even a reader that still shows the old proposal cannot get past the decision.
  w.wrap = tx => ({ ...tx, ticket: (work, version) => ({ ...tx.ticket(work, version)!, proposal: restore }) })
  const before = a.state().queue, result = a.restore(restore)
  assert.ok(typeof result === 'object')
  assert.deepEqual([result.revision, result.restored?.outcome, a.rank()], [before.revision, 'superseded', 5])
  a.move(2)
  assert.deepEqual([b.restore(restore), a.rank()], [result, 2])
  assert.deepEqual(a.state().ticket.priority, { decision: 'p2' })
})

test('changed input, another ticket, a new hold and a closed ticket are refused and leave no trace', async t => {
  const { w, a, restore } = await missed(t)
  const refused = (expected: string, act: () => unknown) => {
    const before = a.state()
    assert.equal(act(), expected)
    assert.deepEqual(a.state(), before)
  }
  for (const change of [{ rank: 1 }, { decision: 'p0' }]) refused('conflict', () => a.restore({ ...restore, ...change }))
  for (const change of [{ ref: 'U' }, { scope: 'x' }, { generation: '2' }]) refused('stale', () => a.restore(restore, { ticket: { ...id, ...change } }))
  refused('stale', () => a.restore({ ...restore, version: 'r9' }))
  refused('stale', () => a.restore(restore, { work: 'A' }))
  refused('denied', () => a.restore(restore, { actor: 'queue-b' }))
  refused('denied', () => a.restore(restore, { queue: 'other' }))
  for (const change of [{ rank: -1 }, { rank: 1.5 }, { version: '' }, { decision: ' ' }]) refused('invalid', () => a.restore({ ...restore, ...change }))
  refused('invalid', () => a.restore(restore, { work: '' }))
  refused('invalid', () => a.restore(restore, { ticket: null }))

  const set = (closed: unknown) => a.change(({ ticket }) => { Object.assign(ticket.evidence, { closed }) })
  for (const closed of [true, null]) {
    set(closed)
    refused('stale', () => a.restore(restore))
  }
  set(false)
  // The queue has dropped the ticket. A restore never adds work.
  a.change(({ queue }) => { queue.order = order.filter(key => key !== 'T') })
  refused('conflict', () => a.restore(restore))
  a.change(({ queue }) => { queue.order = [...queue.order, 'T'] })
  // A new hold on the same release keeps the rank for itself. Its own version returns it.
  assert.equal(a.defer('again', release5).status, 'held')
  refused('stale', () => a.restore(restore))
  const newer = (await a.check())!
  assert.notEqual(newer.version, restore.version)
  refused('stale', () => a.restore(restore))
  assert.equal(typeof a.restore(newer), 'object')
  assert.equal(a.rank(), 3)
  // The ticket opens again. The old version belongs to the generation before.
  a.move(6)
  a.change(({ ticket }) => { ticket.generation = '4' })
  refused('stale', () => a.restore(restore, { ticket: { ...id, generation: '4' } }))
  assert.equal(w.starts, 0)
})

test('an interrupted save leaves neither half, and a right that ends during the lookup saves nothing', async t => {
  const { w, a, restore } = await missed(t), before = a.state()
  w.fault = 'crash'
  assert.equal(a.restore(restore), 'unavailable')
  assert.deepEqual(a.state(), before)
  for (const decision of ['p1', 'p2']) {
    a.change(state => { state.ticket.priority.decision = decision })
    const now = a.state()
    // The right ends while the ticket is read. The queue is not even read after that.
    let reads = 0
    w.wrap = tx => ({ ...tx, ticket: (work, version) => { w.queueGrants.clear(); return tx.ticket(work, version) }, read: name => { reads++; return tx.read(name) } })
    assert.deepEqual([a.restore(restore), reads], ['denied', 0])
    w.wrap = tx => ({ ...tx, read: name => { reads++; w.queueGrants.clear(); return tx.read(name) } })
    w.queueGrants.add('queue-a')
    assert.deepEqual([a.restore(restore), reads], ['denied', 1])
    w.wrap = tx => ({ ...tx, receipt: key => { w.queueGrants.clear(); return tx.receipt(key) } })
    w.queueGrants.add('queue-a')
    assert.equal(a.restore(restore), 'denied')
    w.queueGrants.add('queue-a')
    assert.deepEqual(a.state(), now)
  }
  a.change(state => { state.ticket.priority.decision = 'p1' })
  w.wrap = tx => tx
  assert.equal(typeof a.restore(restore), 'object')
})

test('a decision or a queue revision that cannot be read is never recorded', async t => {
  for (const bad of ['', ' ', '\ud800', null, undefined, 7]) for (const place of [3, 5]) for (const newer of [false, true]) {
    const { w, a, restore } = await missed(t), label = JSON.stringify([bad ?? String(bad), place, newer])
    a.move(place)
    if (newer) a.change(state => { state.ticket.priority = { decision: 'p2' } })
    const before = a.state()
    w.wrap = tx => ({ ...tx, read: name => ({ ...tx.read(name)!, revision: bad as string }) })
    assert.equal(a.restore(restore), 'unavailable', label)
    w.wrap = tx => ({ ...tx, ticket: (work, version) => ({ ...tx.ticket(work, version)!, decision: bad as string }) })
    assert.equal(a.restore(restore), 'unavailable', label)
    assert.deepEqual(a.state(), before, label)
    // With a clean read, the same request still gets its one result.
    w.wrap = tx => tx
    const result = a.restore(restore)
    assert.equal(typeof result === 'object' && result.restored?.outcome, newer ? 'superseded' : 'applied', label)
  }
})

test('a shorter queue takes the ticket at its end, and a group is never torn apart', async t => {
  const { a, restore } = await missed(t)
  // Six keys are done. T is alone, so its place cannot change, but the version is answered.
  a.change(({ queue }) => { queue.order = ['T']; queue.holds = []; queue.projects = { T: 'game' } })
  const { revision } = a.state().queue, result = a.restore(restore)
  assert.ok(typeof result === 'object')
  assert.deepEqual([result.revision, result.restored?.outcome, a.state().queue.order], [revision, 'applied', ['T']])
  assert.equal(await a.check(), undefined)

  const grouped = await missed(t), groups = { revision: 'm1', names: { g: 'Group' }, byWork: { C: 'g', D: 'g' } }
  grouped.a.change(({ queue }) => { queue.groups = groups })
  const before = grouped.a.state()
  assert.equal(grouped.a.restore(grouped.restore), 'invalid')
  assert.deepEqual(grouped.a.state(), before)
})
