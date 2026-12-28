// Two offline editors of one queue. Queue, replica and the money rows are the real ones, in SQLite. The editors, their network and the BO-25 reader are simulated.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserve, spendSchema } from '../../spend-limits/reserve.ts'
import { previewGroupMove } from '../src/queue.ts'
import type { QueueCommit, QueueReceipt } from '../src/commit.ts'
import { syncQueue, type QueueAuthority, type QueueReplica, type ReplicaState } from '../src/replica.ts'

type Head = NonNullable<ReturnType<QueueAuthority['read']>>
type Choice = { queue: string, actor: string, work: string, peers: string[], nowMs: number, maxAgeMs: number }
/** What the person reads before a second try. `move` is only what they changed, never their old copy of the rest. */
export type Review = { head: { revision: string, order: readonly string[], weeklyBps: Head['weeklyBps'] }, move: { work: string, to: number }, order: readonly string[] }
export type Editor = { choice: Choice, local: QueueReplica, authority?: QueueAuthority, move: { work: string, to: number }, nextKey(): string, confirm(review: Review): Promise<boolean> }

/** Put one task at a position. Every other task keeps its order. */
function place(order: readonly string[], { work, to }: Editor['move']) {
  if (!order.includes(work)) return
  return order.filter(key => key !== work).toSpliced(to, 0, work)
}

/**
 * Send the saved move again after a reconnect. After a conflict, the person confirms the move on the current queue, which keeps the changes of others.
 * It never confirms by itself, and it never touches a reservation.
 * @returns `applied`, or why the queue does not have the move from this editor yet.
 */
export async function reconnectEditor({ choice, local, authority, move, nextKey, confirm }: Editor): Promise<'applied' | 'nothing pending' | 'offline' | 'waiting' | 'needs review' | 'task is gone' | 'denied' | 'unavailable' | 'invalid'> {
  if (!authority) return 'offline'
  const sent = syncQueue({ ...choice, replay: true }, local, authority)
  if (typeof sent === 'string') return sent === 'conflict' ? 'needs review' : sent
  if (typeof sent.submission === 'object') return 'applied'
  if (sent.submission === undefined) return 'nothing pending'
  if (sent.submission === 'denied') return 'denied'
  if (sent.submission !== 'conflict') return 'waiting'
  const { head } = sent
  if (!head || sent.pending?.change !== 'order') return 'needs review'
  const order = place(head.order, move)
  if (!order) return 'task is gone'
  const { revision, weeklyBps, holds, weights } = head
  if (await confirm({ head: structuredClone({ revision, order: head.order, weeklyBps }), move: { ...move }, order: [...order] }) !== true) return 'needs review'
  // Everything except the order comes from the current queue. If it changed again during the review, this is a new conflict.
  const proposal: QueueCommit = { queue: choice.queue, actor: choice.actor, key: nextKey(), expected: revision, preview: false, change: 'order', order, holds, weights, weeklyBps }
  const again = syncQueue({ ...choice, proposal, replay: true }, local, authority)
  if (typeof again === 'string') return again === 'conflict' ? 'needs review' : again
  if (typeof again.submission === 'object') return 'applied'
  return again.submission === 'conflict' ? 'needs review' : again.submission === 'denied' ? 'denied' : 'waiting'
}

const first: Head = {
  queue: 'main', revision: 'r1', order: ['P/1', 'P/2', 'Q/1'], holds: ['Q/1'], weights: { P: 7, Q: 3 }, weeklyBps: { team: { P: 4000, Q: 6000 } },
  projects: { 'P/1': 'P', 'P/2': 'P', 'Q/1': 'Q' }, accounts: [{ alias: 'team', provider: 'service', accountRef: 'pool' }],
}
const share = { team: { P: 5000, Q: 5000 } }, move = { work: 'P/2', to: 0 }
const edit = (actor: string, key: string, change: Partial<QueueCommit>): QueueCommit => ({ queue: 'main', actor, key, expected: 'r1', preview: false, change: 'order',
  order: first.order, holds: first.holds, weights: first.weights, weeklyBps: first.weeklyBps, ...change })
const moved = edit('Ada', 'move-1', { order: ['P/2', 'P/1', 'Q/1'] })

function world(t: TestContext, seed = first) {
  const root = mkdtempSync(join(tmpdir(), 'allocation-')), db = new DatabaseSync(join(root, 'owner.sqlite'), { timeout: 5000 })
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  db.exec(spendSchema + `CREATE TABLE head (body TEXT NOT NULL); CREATE TABLE receipts (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    INSERT INTO spend_policy VALUES (1, 'v1', 1, 1);
    INSERT INTO spend_grants VALUES ('P', 'service', 'R', '1', 'login', 'pool', 'lab', 'v1', 'bound-20', 'units', '20', 'verified', 1, 'blocked');
    INSERT INTO spend_windows VALUES ('week', 'week-1', 'v1', 'units', '100', 'pool', NULL, NULL, NULL)`)
  db.prepare('INSERT INTO head VALUES (?)').run(JSON.stringify(seed))
  const request = { key: 'k', project: 'P', provider: 'service', run: 'R', attempt: '1', account: 'login', initiative: 'lab', windows: ['week-1'], unit: 'units', policyRev: 'v1', ceiling: '20', enforcementRef: 'bound-20' }, hold = reserve(request, db)
  assert.ok(typeof hold === 'object')
  const w = {
    // How often the answer of the owner gets lost, and how often the owner is asked.
    interrupt: false, lose: 0, sends: 0, granted: new Set(['Ada', 'Bo']), readers: new Set<string>(), hidden: false,
    head: () => JSON.parse(String(db.prepare('SELECT body FROM head').get()!.body)) as Head,
    receipts: () => Number(db.prepare('SELECT count(*) AS n FROM receipts').get()!.n),
    /** A made-up reader for BO-25 on its real rows. */
    reserved: () => db.prepare('SELECT limitRef, held FROM spend_holds WHERE open=1').all().map(row => ({ ...row })),
    left: () => db.prepare('SELECT available FROM spend_windows').get()!.available,
    limitRef: hold.limitRef,
  }
  function connect(actor: string): QueueAuthority {
    const allowed = () => w.granted.has(actor)
    return {
      actor, allowed, read: () => w.hidden ? undefined : w.head(), compare: (a, b) => Number(a.slice(1)) - Number(b.slice(1)),
      writer: { transact(_queue, decide) {
        w.sends++
        db.exec('BEGIN IMMEDIATE')
        try {
          const result = decide({
            actor, allowed: () => allowed() && !w.readers.has(actor), read: w.head, nextRevision: 'r' + (w.receipts() + 2),
            receipt: id => { const row = db.prepare('SELECT body FROM receipts WHERE id=?').get(id); return row && JSON.parse(String(row.body)) as QueueReceipt },
            save(id, next, receipt) {
              db.prepare('UPDATE head SET body=?').run(JSON.stringify({ ...w.head(), ...next }))
              if (w.interrupt) throw Error('before storing receipt')
              db.prepare('INSERT INTO receipts VALUES (?, ?)').run(id, JSON.stringify(receipt))
            },
          })
          db.exec('COMMIT')
          if (w.lose > 0) { w.lose--; throw new Error('the answer was lost') }
          return result
        } catch (error) {
          if (db.isTransaction) db.exec('ROLLBACK')
          throw error
        }
      } },
    }
  }
  function editor(actor: string, machine: string, move: Editor['move'] = { work: 'P/2', to: 0 }) {
    const disk = new DatabaseSync(join(root, machine + '.sqlite'))
    t.after(() => disk.close())
    disk.exec('CREATE TABLE states (id TEXT PRIMARY KEY, body TEXT NOT NULL)')
    const local: QueueReplica = {
      actor, allowed: () => w.granted.has(actor),
      read: id => { const row = disk.prepare('SELECT body FROM states WHERE id=?').get(id); return row && JSON.parse(String(row.body)) as ReplicaState },
      save: (id, state) => { disk.prepare('INSERT OR REPLACE INTO states VALUES (?, ?)').run(id, JSON.stringify(state)) },
    }
    const choice: Choice = { queue: 'main', actor, work: 'P/2', peers: [], nowMs: 10, maxAgeMs: 5 }, seen: Review[] = []
    let keys = 1
    const base: Editor = { choice, local, move, authority: connect(actor), nextKey: () => 'move-' + ++keys, confirm: async review => { seen.push(review); return true } }
    return {
      seen, local, choice,
      /** Save an edit on this computer only. */
      draft: (proposal: QueueCommit) => { const saved = syncQueue({ ...choice, proposal }, local); assert.ok(typeof saved === 'object' && saved.submission === 'pending-local', String(saved)) },
      open: () => { const now = syncQueue(choice, local, connect(actor)); assert.ok(typeof now === 'object', String(now)); return now },
      reconnect: (change: Partial<Editor> = {}) => reconnectEditor({ ...base, ...change }),
    }
  }
  /** One reservation of 20 units, whatever happens to the queue. Its owner still knows it by the first key. */
  function money() {
    assert.deepEqual(reserve(request, db), hold)
    assert.deepEqual([w.reserved(), w.left()], [[{ limitRef: w.limitRef, held: '20' }], '100'])
  }
  return { ...w, w, editor, money, connect }
}

test('a move made offline keeps the new shares after an explicit review, and both editors agree', async t => {
  const { w, editor, money } = world(t), ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  bo.open()
  ada.draft(moved)
  assert.equal(await ada.reconnect({ authority: undefined }), 'offline')
  // Bo changes the share while Ada is away.
  bo.draft(edit('Bo', 'share-1', { change: 'weeklyBps', weeklyBps: share }))
  assert.equal(await bo.reconnect(), 'applied')
  money()
  // Ada sends the old move twice. Without a yes, nothing changes.
  for (let i = 0; i < 2; i++) assert.equal(await ada.reconnect({ confirm: async () => false }), 'needs review')
  assert.deepEqual([w.head().revision, w.head().order, w.receipts()], ['r2', first.order, 1])
  assert.equal(await ada.reconnect(), 'applied')
  const { projects, accounts, ...shown } = w.head()
  assert.deepEqual(ada.seen, [{ head: { revision: 'r2', order: first.order, weeklyBps: share }, move, order: ['P/2', 'P/1', 'Q/1'] }])
  assert.deepEqual(shown, { queue: 'main', revision: 'r3', order: ['P/2', 'P/1', 'Q/1'], holds: ['Q/1'], weights: first.weights, weeklyBps: share })
  assert.deepEqual([ada.open().head, bo.open().head], [shown, shown])
  assert.equal(await ada.reconnect(), 'nothing pending')
  assert.equal(w.receipts(), 2)
  money()
})

test('after a lost answer the editor gets the first receipt and does not move the task again', async t => {
  const { w, editor, money } = world(t), ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  bo.open()
  ada.draft(moved)
  w.lose = 2
  for (let i = 0; i < 2; i++) assert.equal(await ada.reconnect(), 'waiting')
  assert.deepEqual([w.head().revision, w.receipts()], ['r2', 1])
  // Bo already works on the moved queue and puts the task back to the end.
  bo.open()
  bo.draft(edit('Bo', 'back-1', { expected: 'r2', order: ['P/1', 'Q/1', 'P/2'] }))
  assert.equal(await bo.reconnect(), 'applied')
  assert.equal(await ada.reconnect(), 'applied')
  assert.deepEqual([w.head().revision, w.head().order, w.receipts(), ada.seen], ['r3', ['P/1', 'Q/1', 'P/2'], 2, []])
  assert.deepEqual(ada.open().head, bo.open().head)
  money()
})

test('a lost answer to the second try is also sent again under its own key', async t => {
  const { w, editor, money } = world(t), ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  bo.open()
  ada.draft(moved)
  bo.draft(edit('Bo', 'share-1', { change: 'weeklyBps', weeklyBps: share }))
  await bo.reconnect()
  assert.equal(await ada.reconnect({ confirm: async () => { w.lose = 1; return true } }), 'waiting')
  assert.deepEqual([w.head().revision, w.receipts()], ['r3', 2])
  assert.equal(await ada.reconnect({ confirm: async () => assert.fail('asked again') }), 'applied')
  assert.deepEqual([w.head().revision, w.head().weeklyBps, w.receipts()], ['r3', share, 2])
  money()
})

test('a change during the review is a new conflict and not a silent overwrite', async t => {
  const { w, editor, money } = world(t), ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  bo.open()
  ada.draft(moved)
  bo.draft(edit('Bo', 'share-1', { change: 'weeklyBps', weeklyBps: share }))
  await bo.reconnect()
  const newer = { team: { P: 1000, Q: 9000 } }
  assert.equal(await ada.reconnect({ confirm: async () => {
    bo.open()
    bo.draft(edit('Bo', 'share-2', { expected: 'r2', change: 'weeklyBps', weeklyBps: newer }))
    assert.equal(await bo.reconnect(), 'applied')
    return true
  } }), 'needs review')
  assert.deepEqual([w.head().revision, w.head().order, w.head().weeklyBps], ['r3', first.order, newer])
  assert.equal(await ada.reconnect(), 'applied')
  assert.deepEqual([w.head().order, w.head().weeklyBps, w.receipts()], [['P/2', 'P/1', 'Q/1'], newer, 3])
  money()
})

test('without access or without the task nothing is moved', async t => {
  const { w, editor, money } = world(t), ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  bo.open()
  ada.draft(moved)
  w.granted.delete('Ada')
  assert.equal(await ada.reconnect(), 'denied')
  assert.deepEqual([w.sends, w.head().revision], [0, 'r1'])
  w.granted.add('Ada')
  bo.draft(edit('Bo', 'remove-1', { order: ['P/1', 'Q/1'] }))
  await bo.reconnect()
  assert.equal(await ada.reconnect(), 'task is gone')
  assert.deepEqual([w.head().order, ada.seen], [['P/1', 'Q/1'], []])
  // Access ends while the person decides.
  assert.equal(await ada.reconnect({ move: { work: 'Q/1', to: 0 }, confirm: async () => { w.granted.delete('Ada'); return true } }), 'denied')
  assert.deepEqual([w.head().revision, w.receipts()], ['r2', 1])
  money()
})

test('an editor who may only read is refused, and an unreadable queue is not guessed', async t => {
  const { w, editor, money } = world(t), ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  bo.open()
  ada.draft(moved)
  w.readers.add('Ada')
  assert.equal(await ada.reconnect(), 'denied')
  assert.equal(w.head().revision, 'r1')
  w.readers.clear()
  bo.draft(edit('Bo', 'share-1', { change: 'weeklyBps', weeklyBps: share }))
  await bo.reconnect()
  w.hidden = true
  assert.equal(await ada.reconnect(), 'needs review')
  assert.deepEqual([ada.seen, w.receipts()], [[], 1])
  w.hidden = false
  assert.equal(await ada.reconnect(), 'applied')
  money()
})

test('a second window of the same person does not lose its newer draft', async t => {
  const { w, editor, money } = world(t), ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  bo.open()
  ada.draft(moved)
  bo.draft(edit('Bo', 'share-1', { change: 'weeklyBps', weeklyBps: share }))
  await bo.reconnect()
  const newer = edit('Ada', 'window-2', { expected: 'r2', order: ['Q/1', 'P/1', 'P/2'], weeklyBps: share })
  assert.equal(await ada.reconnect({ confirm: async () => { ada.draft(newer); return true } }), 'needs review')
  assert.deepEqual([w.head().revision, ada.open().pending], ['r2', newer])
  assert.equal(await ada.reconnect(), 'applied')
  assert.deepEqual([w.head().order, w.receipts()], [newer.order, 2])
  money()
})

const grouped: Head = {
  ...first, order: ['P/1', 'P/2', 'P/3', 'Q/1'], projects: { ...first.projects, 'P/3': 'P' },
  holds: ['Q/1', 'P/2'], groups: { revision: 'r1', names: { game: 'Game' }, byWork: { 'P/2': 'game', 'P/3': 'game' } },
}

function groupProposal(store: QueueAuthority): QueueCommit {
  const preview = previewGroupMove({
    queue: 'main', project: 'P', id: 'game', key: 'promote', expected: 'r1', membership: 'r1', before: 'P/1',
  }, store)
  assert.ok(typeof preview === 'object')
  return { ...preview, actor: 'Ada', preview: false }
}

test('a group move survives rollback and a lost receipt. Both editors see the same rank and membership', async t => {
  const { w, editor, money, connect } = world(t, grouped)
  const ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  ada.draft(groupProposal(connect('Ada')))
  w.interrupt = true
  assert.equal(await ada.reconnect(), 'waiting')
  assert.deepEqual([w.head(), w.receipts()], [grouped, 0])
  w.interrupt = false
  w.lose = 1
  assert.equal(await ada.reconnect(), 'waiting')
  assert.deepEqual(w.head(), { ...grouped, revision: 'r2', order: ['P/2', 'P/3', 'P/1', 'Q/1'] })
  const other = bo.open()
  assert.equal(other.eligibility, 'held')
  assert.deepEqual(other.head?.groups, grouped.groups)
  assert.equal(await ada.reconnect(), 'applied')
  assert.deepEqual(ada.open().head, other.head)
  assert.equal(w.receipts(), 1)
  money()
})

test('a pending group move cannot be rebased as an individual ticket when another editor changes membership', async t => {
  const { w, editor, money, connect } = world(t, grouped)
  const ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  ada.open()
  bo.open()
  ada.draft(groupProposal(connect('Ada')))
  bo.draft(edit('Bo', 'add', {
    change: 'groups', holds: grouped.holds, order: grouped.order,
    groups: { ...grouped.groups!, byWork: { ...grouped.groups!.byWork, 'P/1': 'game' } },
  }))
  assert.equal(await bo.reconnect(), 'applied')
  assert.equal(await ada.reconnect({ confirm: async () => assert.fail('no automatic conversion') }), 'needs review')
  const latest = ada.open()
  assert.deepEqual(latest.pending?.move, { project: 'P', id: 'game', membership: 'r1', before: 'P/1' })
  assert.equal(latest.head?.groups?.revision, 'r2')
  assert.deepEqual([latest.head?.order, w.receipts()], [grouped.order, 1])
  money()
})
