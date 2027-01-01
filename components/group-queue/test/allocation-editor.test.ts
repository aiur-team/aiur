// Two offline editors of one queue. Queue, replica and the money rows are the real ones, in SQLite. The editors, their network and the BO-25 reader are simulated,
// and so are the host's records of who set each priority. Nothing is sent to anybody.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserve, spendSchema } from '../../spend-limits/reserve.ts'
import { previewGroupMove } from '../src/queue.ts'
import type { QueueCommit, QueueReceipt, QueueWriter } from '../src/commit.ts'
import { reconnectEditor, type Choice, type Editor, type Review } from '../examples/reconnect-editor.mts'
import { syncQueue, type QueueAuthority, type QueueReplica, type ReplicaState } from '../src/replica.ts'

type Head = NonNullable<ReturnType<QueueAuthority['read']>>
type Priority = NonNullable<QueueCommit['priority']>
/** Who last decided the rank of a task. The host keeps it next to the queue. */
type Rank = { work: string, project: string, generation: string, decision: string, setter: string }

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
  db.exec(spendSchema + `CREATE TABLE head (body TEXT NOT NULL); CREATE TABLE receipts (id TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE ranks (work TEXT PRIMARY KEY, body TEXT NOT NULL);
    INSERT INTO spend_policy VALUES (1, 'v1', 1, 1);
    INSERT INTO spend_grants VALUES ('P', 'service', 'R', '1', 'login', 'pool', 'lab', 'v1', 'bound-20', 'units', '20', 'verified', 1, 'blocked');
    INSERT INTO spend_windows VALUES ('week', 'week-1', 'v1', 'units', '100', 'pool', NULL, NULL, NULL)`)
  db.prepare('INSERT INTO head VALUES (?)').run(JSON.stringify(seed))
  const rank = (row: Rank) => { db.prepare('INSERT OR REPLACE INTO ranks VALUES (?, ?)').run(row.work, JSON.stringify(row)) }
  const ranks = () => db.prepare('SELECT body FROM ranks ORDER BY work').all().map(row => JSON.parse(String(row.body)) as Rank)
  for (const work of seed.order) rank({ work, project: seed.projects[work], generation: '1', decision: 'd ' + work, setter: 'creator of ' + work })
  const request = { key: 'k', project: 'P', provider: 'service', run: 'R', attempt: '1', account: 'login', initiative: 'lab', windows: ['week-1'], unit: 'units', policyRev: 'v1', ceiling: '20', enforcementRef: 'bound-20' }, hold = reserve(request, db)
  assert.ok(typeof hold === 'object')
  const w = {
    // How often the answer of the owner gets lost, and how often the owner is asked.
    interrupt: false, lose: 0, sends: 0, granted: new Set(['Ada', 'Bo']), readers: new Set<string>(), hidden: false,
    head: () => JSON.parse(String(db.prepare('SELECT body FROM head').get()!.body)) as Head,
    receipts: () => Number(db.prepare('SELECT count(*) AS n FROM receipts').get()!.n),
    rank, ranks,
    /** Every notice that the host saved, as task and recipient. */
    notices: () => db.prepare('SELECT body FROM receipts ORDER BY rowid').all().flatMap(row =>
      (JSON.parse(String(row.body)) as QueueReceipt).priority?.demotions.map(({ work, recipient }) => work + ' to ' + recipient) ?? []),
    /** A new review of these tasks, as a host would prepare it from its current records. */
    fresh: (affected: readonly string[], reason = 'Still urgent'): Priority => ({ project: 'P', reason, prior: Object.fromEntries(ranks()
      .filter(row => affected.includes(row.work)).map(({ work, generation, decision }) => [work, { generation, decision }])) }),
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
            priorities: (project, keys) => ranks().filter(row => row.project === project && keys.includes(row.work)),
            save(id, next, receipt) {
              const before = w.head().order
              // A plain reorder leaves no evidence of who set the new rank.
              if (!receipt.priority) next.order.forEach((work, i) => { if (before[i] !== work) db.prepare('DELETE FROM ranks WHERE work=?').run(work) })
              for (const { work } of receipt.priority?.changes ?? []) rank({ ...ranks().find(row => row.work === work)!, decision: receipt.revision, setter: receipt.actor })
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
    disk.exec('CREATE TABLE IF NOT EXISTS states (id TEXT PRIMARY KEY, body TEXT NOT NULL)')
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
      /** The result of one reconnect. A receipt counts as applied. */
      reconnect: async (change: Partial<Editor> = {}) => { const result = await reconnectEditor({ ...base, ...change }); return typeof result === 'object' ? 'applied' : result },
      receipt: async (change: Partial<Editor> = {}) => { const result = await reconnectEditor({ ...base, ...change }); assert.ok(typeof result === 'object', String(result)); return result },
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

// Q/1 stands between the tasks of P. Ada moves P/2 up, so P/1 goes down and its setter must hear of it.
const mixed: Head = { ...first, order: ['P/1', 'Q/1', 'P/2', 'P/3'], projects: { ...first.projects, 'P/3': 'P' } }
const weights = { P: 1, Q: 9 }

/** Ada moved P/2 up with a reviewed priority while she was offline, and Bo changed the weights. */
async function urgent(t: TestContext, seed = mixed) {
  const all = world(t, seed), { w, editor } = all, ada = editor('Ada', 'laptop'), bo = editor('Bo', 'desktop')
  const draft = edit('Ada', 'move-1', { order: ['P/2', 'Q/1', 'P/1', 'P/3'], priority: w.fresh(['P/1', 'P/2'], 'Urgent') })
  ada.open()
  bo.open()
  ada.draft(draft)
  bo.draft(edit('Bo', 'weights-1', { change: 'weights', order: seed.order, weights }))
  assert.equal(await bo.reconnect(), 'applied')
  const reviews: Review[] = []
  /** The host reviews the affected tasks on its current records. */
  const confirm: Editor['confirm'] = async review => { reviews.push(review); return w.fresh(review.priority!.affected) }
  return { ...all, ada, bo, draft, reviews, confirm, pending: () => ada.open().pending }
}

test('a priority move waits for a fresh review after a conflict, and then gives exactly one notice', async t => {
  const { w, ada, draft, reviews, confirm, pending, editor, money } = await urgent(t), before = w.ranks()
  for (const answer of [false, true]) assert.equal(await ada.reconnect({ confirm: async () => answer }), 'needs review')
  assert.deepEqual([pending(), w.head().order, w.receipts(), w.notices()], [draft, mixed.order, 1, []])
  // Both answers get lost, the one to the check and the one to the edit.
  assert.equal(await ada.reconnect({ confirm: review => { w.lose = 2; return confirm(review) } }), 'waiting')
  const order = ['P/2', 'Q/1', 'P/1', 'P/3']
  assert.deepEqual(reviews, [{ head: { revision: 'r2', order: mixed.order, weeklyBps: first.weeklyBps }, move, order, priority: { project: 'P', reason: 'Urgent', affected: ['P/1', 'P/2'] } }])
  // The laptop starts again. It gets the receipt of the lost answer, asks nobody and changes nothing.
  const again = editor('Ada', 'laptop'), receipt = await again.receipt({ confirm: async () => assert.fail('asked again') })
  const { messageId, ...notice } = receipt.priority!.demotions[0]
  assert.match(messageId, /^[0-9a-f]{64}$/)
  assert.deepEqual([receipt.revision, receipt.priority!.demotions.length, notice], ['r3', 1,
    { work: 'P/1', from: 0, to: 1, project: 'P', generation: '1', actor: 'Ada', reason: 'Still urgent', recipient: 'creator of P/1' }])
  assert.equal(await again.reconnect(), 'nothing pending')
  assert.deepEqual(w.head(), { ...mixed, revision: 'r3', order, weights })
  assert.deepEqual([w.receipts(), w.notices()], [2, ['P/1 to creator of P/1']])
  assert.deepEqual(w.ranks(), before.map(row => ['P/1', 'P/2'].includes(row.work) ? { ...row, decision: 'r3', setter: 'Ada' } : row))
  money()
})

test('control: the same retry without the priority saves the order and loses the notice', async t => {
  const { w, ada } = await urgent(t)
  assert.equal(await ada.reconnect({ confirm: async () => false }), 'needs review')
  const { order } = w.head()
  ada.draft(edit('Ada', 'move-2', { expected: 'r2', order: ['P/2', 'Q/1', 'P/1', 'P/3'], weights }))
  const receipt = await ada.receipt()
  assert.notDeepEqual(w.head().order, order)
  assert.deepEqual([receipt.priority, w.notices()], [undefined, []])
})

test('the notice goes to the current setter, also after somebody else changed it', async t => {
  const { w, ada, draft, confirm, pending } = await urgent(t), old = w.fresh(['P/1', 'P/2'])
  w.rank({ ...w.ranks()[0], decision: 'd2', setter: 'Cy' })
  // The host refuses the review from before that decision. The queue has not changed, and a fresh review still works.
  assert.equal(await ada.reconnect({ confirm: async () => old }), 'needs review')
  assert.deepEqual([w.receipts(), pending()], [1, draft])
  assert.equal(await ada.reconnect({ confirm }), 'applied')
  assert.deepEqual(w.notices(), ['P/1 to Cy'])

  // Bo puts P/3 first with his own review. Ada's move now passes P/3 and no longer P/1.
  const other = await urgent(t), { bo } = other
  bo.open()
  bo.draft(edit('Bo', 'swap', { expected: 'r2', order: ['P/3', 'Q/1', 'P/2', 'P/1'], weights, priority: other.w.fresh(['P/1', 'P/3']) }))
  assert.equal(await bo.reconnect(), 'applied')
  assert.equal(await other.ada.reconnect({ confirm: async () => old }), 'needs review')
  assert.deepEqual(other.pending(), other.draft)
  assert.equal(await other.ada.reconnect({ confirm: other.confirm }), 'applied')
  assert.deepEqual(other.reviews[0].priority?.affected, ['P/3', 'P/2'])
  assert.deepEqual([other.w.head().order, other.w.notices()], [['P/2', 'Q/1', 'P/3', 'P/1'], ['P/1 to creator of P/1', 'P/3 to Bo']])
})

test('an incomplete review never reaches the queue and never replaces the saved move', async t => {
  const { w, ada, bo, draft, pending, confirm, connect } = await urgent(t), good = w.fresh(['P/1', 'P/2']), { prior } = good, one = prior['P/1']
  const wrong: [string, unknown][] = [
    ['nothing', null], ['no fields', {}], ['one task missing', { ...good, prior: { 'P/1': one } }], ['one task more', w.fresh(['P/1', 'P/2', 'P/3'])],
    ['another task', w.fresh(['P/1', 'P/3'])], ['no reason', { ...good, reason: ' ' }], ['another project', { ...good, project: 'Q' }],
    ['no generation', { ...good, prior: { ...prior, 'P/1': { decision: one.decision } } }], ['no decision', { ...good, prior: { ...prior, 'P/1': { ...one, decision: '' } } }],
    ['one field more', { ...good, note: 'private' }],
  ]
  for (const [name, answer] of wrong) {
    assert.equal(await ada.reconnect({ confirm: async () => answer as Priority }), 'needs review', name)
    assert.deepEqual(pending(), draft, name)
  }
  // A host that cannot tell who set the priorities, or that takes no edits, is no refusal.
  const store = connect('Ada'), silent: QueueAuthority = { ...store, writer: { transact: (queue, decide) => store.writer!.transact(queue, tx => decide({ ...tx, priorities: () => undefined })) } }
  for (const authority of [silent, { ...store, writer: undefined }]) {
    assert.equal(await ada.reconnect({ authority, confirm }), 'waiting')
    assert.deepEqual([pending(), w.receipts()], [draft, 1])
  }
  assert.equal(await ada.reconnect({ confirm: async review => { w.readers.add('Ada'); return confirm(review) } }), 'denied')
  w.readers.clear()
  assert.deepEqual(pending(), draft)
  assert.deepEqual([w.receipts(), w.head().revision, w.ranks().length], [1, 'r2', 4])
  assert.equal(await ada.reconnect({ confirm }), 'applied')
  // A move without a priority cannot get one here.
  ada.draft(edit('Ada', 'plain', { expected: 'r3', order: mixed.order, weights }))
  bo.open()
  bo.draft(edit('Bo', 'share-1', { expected: 'r3', change: 'weeklyBps', order: w.head().order, weights, weeklyBps: share }))
  assert.equal(await bo.reconnect(), 'applied')
  assert.equal(await ada.reconnect({ confirm: async () => good }), 'needs review')
  assert.deepEqual(w.notices(), ['P/1 to creator of P/1'])
})

test('a priority move waits if the queue changes again, or if nothing is left to move', async t => {
  const { w, ada, bo, confirm, pending, connect, draft } = await urgent(t)
  const share2 = { team: { P: 1000, Q: 9000 } }
  assert.equal(await ada.reconnect({ confirm: async review => {
    bo.open()
    bo.draft(edit('Bo', 'share-1', { expected: 'r2', change: 'weeklyBps', order: mixed.order, weights, weeklyBps: share2 }))
    assert.equal(await bo.reconnect(), 'applied')
    return confirm(review)
  } }), 'needs review')
  assert.deepEqual([w.head().order, w.notices(), pending()?.priority?.project], [mixed.order, [], 'P'])
  // The queue moves on, or cannot be read, just before the projects of its tasks are read.
  for (const read of [() => undefined, () => ({ ...w.head(), revision: 'r9' }), () => { throw Error('no answer') }]) {
    let reads = 0
    const store = connect('Ada'), authority = { ...store, read: (queue: string) => ++reads < 2 ? store.read(queue) : read() }
    assert.equal(await ada.reconnect({ authority, confirm: async () => assert.fail('no queue to review') }), 'needs review')
    assert.equal(reads, 2)
  }
  assert.equal(await ada.reconnect({ nextKey: () => 'move-3', confirm }), 'applied')
  assert.deepEqual([w.head().weeklyBps, w.head().weights, w.notices()], [share2, weights, ['P/1 to creator of P/1']])

  // Somebody else already made the same move. There is nobody to tell, and the person can still make another one.
  const done = await urgent(t)
  done.bo.open()
  done.bo.draft({ ...draft, actor: 'Bo', key: 'same', expected: 'r2', weights })
  assert.equal(await done.bo.reconnect(), 'applied')
  assert.equal(await done.ada.reconnect({ confirm: done.confirm }), 'needs review')
  assert.deepEqual([done.reviews[0].priority?.affected, done.pending(), done.w.notices()], [[], draft, ['P/1 to creator of P/1']])
  done.ada.draft(edit('Ada', 'next', { expected: 'r3', order: ['P/3', 'Q/1', 'P/1', 'P/2'], weights, priority: done.w.fresh(['P/2', 'P/3']) }))
  assert.equal(await done.ada.reconnect(), 'applied')
  assert.deepEqual(done.w.notices().slice(1), ['P/2 to Bo'])
})

/** Ada moved P/2 up offline. Meanwhile somebody else decided about P/1, which leaves the queue at its first revision. */
async function decided(t: TestContext, change: Partial<Rank> = { decision: 'd2', setter: 'Cy' }) {
  const all = world(t, mixed), { w, editor } = all, ada = editor('Ada', 'laptop'), reviews: Review[] = []
  const draft = edit('Ada', 'move-1', { order: ['P/2', 'Q/1', 'P/1', 'P/3'], priority: w.fresh(['P/1', 'P/2'], 'Urgent') }), first = w.ranks()[0]
  ada.open()
  ada.draft(draft)
  const decide = (change: Partial<Rank>) => w.rank({ ...first, ...change })
  decide(change)
  const confirm: Editor['confirm'] = async review => { reviews.push(review); return w.fresh(review.priority!.affected) }
  /** The network of Ada's computer. It gets the number of each call, and what the call does at the queue. */
  const through = (route: (call: number, arrive: () => QueueReceipt | string) => QueueReceipt | string): QueueAuthority => {
    const real = all.connect('Ada')
    let calls = 0
    return { ...real, writer: { transact: (queue, decide) => route(++calls, () => real.writer!.transact(queue, decide)) as QueueReceipt } }
  }
  return { ...all, ada, draft, reviews, decide, confirm, through, saved: () => ada.local.read(JSON.stringify(['main', 'Ada']))! }
}

test('another decision at the same queue revision asks for one fresh review, and the current setter gets the one notice', async t => {
  for (const change of [{ setter: 'Cy', decision: 'd2' }, { decision: 'd2' }, { generation: '2' }]) {
    const { w, ada, reviews, confirm, money } = await decided(t, change)
    assert.equal(await ada.reconnect({ confirm }), 'applied')
    assert.deepEqual([reviews.length, reviews[0].head.revision, w.head().revision, w.receipts(), w.notices()], [1, 'r1', 'r2', 1, ['P/1 to ' + (change.setter ?? 'creator of P/1')]])
    assert.equal(await ada.reconnect({ confirm: async () => assert.fail('asked again') }), 'nothing pending')
    money()
  }
})

test('a refused, old or overtaken review at the same revision keeps the saved move', async t => {
  const { w, editor, ada, draft, reviews, decide, confirm, saved } = await decided(t)
  for (const answer of [false, true, draft.priority!]) assert.equal(await ada.reconnect({ confirm: async () => answer }), 'needs review')
  // The decision changes again while she reads.
  assert.equal(await ada.reconnect({ confirm: async review => { const old = await confirm(review); decide({ decision: 'd3', setter: 'Di' }); return old } }), 'needs review')
  assert.deepEqual([saved().pending, saved().replaced, w.receipts()], [draft, undefined, 0])
  // Another window of hers saved a newer review first. This one was made for the older edit and changes nothing.
  const other = editor('Ada', 'laptop')
  assert.equal(await ada.reconnect({ nextKey: () => 'late', confirm: async review => {
    const newer = syncQueue({ ...other.choice, proposal: { ...draft, key: 'window-2', priority: w.fresh(['P/1', 'P/2'], 'From window 2') }, replaces: draft }, other.local)
    assert.ok(typeof newer === 'object')
    return confirm(review)
  } }), 'needs review')
  assert.deepEqual([saved().pending!.key, w.receipts()], ['window-2', 0])
  assert.equal(await other.reconnect(), 'applied')
  assert.deepEqual([w.receipts(), w.notices()], [1, ['P/1 to Di']])
  assert.equal(reviews.length, 2)
})

test('a decision that changes between the check and the save needs one more review, also twice', async t => {
  const { w, ada, decide, confirm, through, saved } = await decided(t)
  for (const [i, setter] of ['Di', 'Ed'].entries()) {
    // The saved move goes first, then the check, then the new edit.
    const authority = through((call, arrive) => { if (call === 3) decide({ decision: 'd' + (3 + i), setter }); return arrive() })
    assert.equal(await ada.reconnect({ authority, nextKey: () => 'again-' + i, confirm }), 'needs review')
  }
  assert.deepEqual([saved().pending!.key, saved().replaced!.map(edit => edit.key), w.receipts()], ['again-1', ['move-1', 'again-0'], 0])
  assert.equal(await ada.reconnect({ nextKey: () => 'last', confirm }), 'applied')
  assert.deepEqual([w.receipts(), w.notices(), saved().pending, saved().replaced], [1, ['P/1 to Ed'], undefined, undefined])
})

test('a lost answer to the fresh review gives one commit and one notice, also after a restart', async t => {
  for (const reached of [false, true]) {
    const { w, editor, ada, confirm, through, saved } = await decided(t)
    const authority = through((call, arrive) => { if (call === 3) { if (reached) arrive(); throw Error('lost') } return arrive() })
    assert.equal(await ada.reconnect({ authority, confirm }), 'waiting')
    assert.deepEqual([saved().pending!.key, saved().replaced!.length, w.receipts()], ['move-2', 1, Number(reached)])
    const again = editor('Ada', 'laptop')
    assert.equal(await again.reconnect({ confirm: async () => assert.fail('asked again') }), 'applied')
    assert.deepEqual([w.receipts(), w.notices(), saved().replaced], [1, ['P/1 to Cy'], undefined])
  }
})

test('a first send that arrives late and wins is never lost', async t => {
  for (const when of ['before the review', 'after it was saved', 'after both lost']) {
    const all = await decided(t, {}), { w, editor, ada, draft, decide, confirm, through, saved } = all
    // The first send is on its way. Then the decision changes, so sending it again is refused.
    let arrive!: () => unknown
    assert.equal(await ada.reconnect({ authority: through((_, send) => { arrive = send; throw Error('no answer') }) }), 'waiting')
    decide({ decision: 'd2', setter: 'Cy' })
    assert.equal(await ada.reconnect({ confirm: async () => false }), 'needs review')
    /** The decision returns to the one that she reviewed first, and then her first send arrives. */
    const late = () => { decide({}); assert.ok(typeof arrive() === 'object') }
    if (when === 'before the review') late()
    else {
      const proposal = { ...draft, key: 'fresh', priority: w.fresh(['P/1', 'P/2'], 'Again') }
      assert.ok(typeof syncQueue({ ...ada.choice, proposal, replaces: draft }, ada.local) === 'object')
      if (when === 'after both lost') {
        decide({ decision: 'd3', setter: 'Di' })
        assert.equal(await ada.reconnect({ confirm: async () => false }), 'needs review')
      }
      late()
      // An answer that gets lost settles nothing.
      w.lose = 2
      assert.equal(await ada.reconnect(), 'waiting')
      assert.deepEqual([saved().pending!.key, saved().replaced!.map(edit => edit.key)], ['fresh', ['move-1']])
      w.lose = 0
    }
    const receipt = await editor('Ada', 'laptop').receipt({ confirm: async () => assert.fail('asked again') })
    assert.deepEqual([receipt.key, w.receipts(), w.notices()], ['move-1', 1, ['P/1 to creator of P/1']], when)
    assert.deepEqual([saved().pending, saved().replaced], [undefined, undefined])
    assert.equal(await ada.reconnect({ confirm }), 'nothing pending')
  }
})

test('a late first send and a fresh review never both move the task, also if the queue moves on between two calls', async t => {
  const { w, editor, connect, ada, decide, confirm, through, saved } = await decided(t, {}), bo = editor('Bo', 'desktop')
  let arrive!: () => unknown
  await ada.reconnect({ authority: through((_, send) => { arrive = send; throw Error('no answer') }) })
  decide({ decision: 'd2', setter: 'Cy' })
  assert.equal(await ada.reconnect({ confirm: async () => false }), 'needs review')
  // The first send wins right after the queue said that it has not. Bo then moves the tasks back, so there is again something to move.
  const authority = through((call, send) => {
    const answer = send()
    if (call === 1) {
      decide({})
      assert.ok(typeof arrive() === 'object')
      bo.open()
      bo.draft(edit('Bo', 'back', { expected: 'r2', order: mixed.order, priority: w.fresh(['P/1', 'P/2']) }))
      assert.ok(typeof syncQueue({ ...bo.choice, replay: true }, bo.local, connect('Bo')) === 'object')
    }
    return answer
  })
  assert.equal((await ada.receipt({ authority, confirm })).key, 'move-1')
  assert.deepEqual([w.head().revision, w.head().order, w.receipts(), saved().pending], ['r3', mixed.order, 2, undefined])
})

test('a review whose move another window has settled meanwhile changes nothing', async t => {
  const { w, editor, ada, decide, confirm, through, saved } = await decided(t, {}), other = editor('Ada', 'laptop')
  let arrive!: () => unknown
  await ada.reconnect({ authority: through((_, send) => { arrive = send; throw Error('no answer') }) })
  decide({ decision: 'd2', setter: 'Cy' })
  assert.equal(await ada.reconnect({ nextKey: () => 'late', confirm: async review => {
    decide({})
    arrive()
    assert.equal((await other.receipt()).key, 'move-1')
    decide({ decision: 'd3' })
    return confirm(review)
  } }), 'needs review')
  assert.deepEqual([w.receipts(), w.notices(), saved().pending], [1, ['P/1 to creator of P/1'], undefined])
})

test('an unchanged decision needs no review, also if its record names another setter', async t => {
  for (const change of [{}, { setter: 'Cy' }]) {
    const { w, ada } = await decided(t, change)
    assert.equal(await ada.reconnect({ confirm: async () => assert.fail('asked') }), 'applied')
    assert.deepEqual([w.head().revision, w.receipts(), w.notices()], ['r2', 1, ['P/1 to ' + (change.setter ?? 'creator of P/1')]])
  }
})

test('a late first send changes nothing once the fresh review has won', async t => {
  const { w, ada, decide, confirm, through } = await decided(t, {})
  let arrive!: () => unknown
  await ada.reconnect({ authority: through((_, send) => { arrive = send; throw Error('no answer') }) })
  decide({ decision: 'd2', setter: 'Cy' })
  assert.equal(await ada.reconnect({ confirm }), 'applied')
  const head = w.head()
  decide({})
  assert.equal(arrive(), 'conflict')
  assert.deepEqual([w.head(), w.receipts(), w.notices()], [head, 1, ['P/1 to Cy']])
})

test('a review with the same evidence is asked for once and saved, and another move at the same revision is not asked for', async t => {
  // The decision returns to the reviewed one.
  const back = await decided(t)
  assert.equal(await back.ada.reconnect({ confirm: async () => false }), 'needs review')
  back.decide({})
  assert.equal(await back.ada.reconnect({ confirm: back.confirm }), 'applied')
  assert.deepEqual([back.reviews.length, back.w.receipts(), back.w.notices()], [1, 1, ['P/1 to creator of P/1']])
  // No decision changed, but the saved move leaves out the groups of the queue.
  const groups = { revision: 'r1', names: { game: 'Game' }, byWork: { 'P/3': 'game' } }, { w, editor } = world(t, { ...mixed, groups }), reviews: Review[] = []
  const ada = editor('Ada', 'laptop'), draft = edit('Ada', 'move-1', { order: ['P/2', 'Q/1', 'P/1', 'P/3'], priority: w.fresh(['P/1', 'P/2']) })
  ada.open()
  ada.draft(draft)
  const other = { move: { work: 'P/3', to: 0 }, confirm: async () => assert.fail('asked') }
  for (let i = 0; i < 2; i++) assert.equal(await ada.reconnect(other), 'needs a newer queue')
  assert.deepEqual([ada.open().pending, w.receipts()], [draft, 0])
  assert.equal(await ada.reconnect({ confirm: async review => { reviews.push(review); return w.fresh(review.priority!.affected) } }), 'applied')
  assert.deepEqual([reviews.length, w.receipts(), w.head().groups, w.notices()], [1, 1, groups, ['P/1 to creator of P/1']])
})

test('a plain move that was refused at the same revision still waits for a newer queue', async t => {
  const { w, editor } = world(t), ada = editor('Ada', 'laptop')
  ada.open()
  ada.draft(moved)
  assert.equal(await ada.reconnect(), 'applied')
  // The queue knows this key for another edit.
  const plain = edit('Ada', 'move-1', { expected: 'r2' })
  ada.draft(plain)
  for (let i = 0; i < 2; i++) assert.equal(await ada.reconnect({ confirm: async () => assert.fail('asked') }), 'needs a newer queue')
  assert.deepEqual([ada.open().pending, w.receipts()], [plain, 1])
})

test('a hold that advances the queue still leads to a review of the newer queue', async t => {
  const { w, editor, ada, reviews, confirm } = await decided(t), bo = editor('Bo', 'desktop')
  bo.open()
  bo.draft(edit('Bo', 'hold-1', { change: 'hold', order: mixed.order, holds: ['Q/1', 'P/3'] }))
  assert.equal(await bo.reconnect(), 'applied')
  assert.equal(await ada.reconnect({ confirm }), 'applied')
  assert.deepEqual([reviews[0].head.revision, w.head().revision, w.head().holds, w.notices()], ['r2', 'r3', ['Q/1', 'P/3'], ['P/1 to Cy']])
})

test('a first draft with a wrong review is reported as invalid, and the person can make it again', async t => {
  const { w, editor } = world(t, mixed), ada = editor('Ada', 'laptop'), good = w.fresh(['P/1', 'P/2']), order = ['P/2', 'Q/1', 'P/1', 'P/3']
  const right = edit('Ada', 'move-1', { order, priority: good })
  ada.open()
  for (const change of [{ order, priority: w.fresh(['P/1']) }, { order: ['P/2', 'P/1', 'Q/1', 'P/3'], priority: good }]) {
    // The local copy does not check a priority, so it accepts this one. While it is saved, it takes no other edit.
    ada.draft(edit('Ada', 'wrong', change))
    assert.equal(syncQueue({ ...ada.choice, proposal: right }, ada.local), 'conflict')
    assert.equal(await ada.reconnect(), 'invalid')
    assert.deepEqual([w.head(), w.receipts(), await ada.reconnect()], [mixed, 0, 'nothing pending'])
  }
  ada.draft(right)
  assert.equal(await ada.reconnect(), 'applied')
  assert.deepEqual(w.notices(), ['P/1 to creator of P/1'])

  // The same answer, when a confirmed plain move has nothing left to change.
  const plain = world(t), one = plain.editor('Ada', 'laptop'), bo = plain.editor('Bo', 'desktop')
  one.open()
  bo.open()
  one.draft(moved)
  bo.draft({ ...moved, actor: 'Bo' })
  assert.equal(await bo.reconnect(), 'applied')
  assert.deepEqual([await one.reconnect(), await one.reconnect(), plain.w.receipts()], ['invalid', 'nothing pending', 1])
})

test('a priority move keeps the current groups', async t => {
  const { w, ada, bo, confirm } = await urgent(t)
  bo.open()
  bo.draft(edit('Bo', 'group', { expected: 'r2', change: 'groups', order: mixed.order, weights, groups: { revision: 'r2', names: { game: 'Game' }, byWork: { 'P/3': 'game' } } }))
  assert.equal(await bo.reconnect(), 'applied')
  const { groups } = w.head()
  assert.equal(await ada.reconnect({ confirm }), 'applied')
  assert.deepEqual([w.head().order, w.head().groups, w.notices()], [['P/2', 'Q/1', 'P/1', 'P/3'], groups, ['P/1 to creator of P/1']])
})

test('an editor, a store and a host with private state work', async t => {
  for (const start of [urgent, decided]) {
    const { w, ada, confirm, connect } = await start(t)
    class Store implements QueueReplica {
      actor = 'Ada'; #to = ada.local
      allowed(queue: string) { return this.#to.allowed(queue) }
      read(id: string) { return this.#to.read(id) }
      save(id: string, state: ReplicaState) { this.#to.save(id, state) }
    }
    type Decide = Parameters<QueueWriter['transact']>[1]
    /** The transaction of a host can be an object with private state too. */
    class Tx {
      #to: Parameters<Decide>[0]; actor: string; nextRevision: string
      constructor(to: Parameters<Decide>[0]) { this.#to = to; this.actor = to.actor; this.nextRevision = to.nextRevision }
      allowed(queue: string) { return this.#to.allowed(queue) }
      read(queue: string) { return this.#to.read(queue) }
      receipt(id: string) { return this.#to.receipt(id) }
      priorities(project: string, work: readonly string[]) { return this.#to.priorities!(project, work) }
      save(...change: Parameters<Parameters<Decide>[0]['save']>) { this.#to.save(...change) }
    }
    class Writer implements QueueWriter { #to = connect('Ada').writer!; transact(queue: string, decide: Decide) { return this.#to.transact(queue, tx => decide(new Tx(tx))) } }
    class Owner implements QueueAuthority {
      actor = 'Ada'; writer = new Writer(); #to = connect('Ada')
      allowed(queue: string) { return this.#to.allowed(queue) }
      read(queue: string) { return this.#to.read(queue) }
      compare(a: string, b: string) { return this.#to.compare(a, b) }
    }
    class Window implements Editor {
      choice = ada.choice; move = move; local = new Store(); authority = new Owner(); #keys = 1; #ask = confirm
      nextKey() { return 'move-' + ++this.#keys }
      confirm(review: Review) { return this.#ask(review) }
    }
    const result = await reconnectEditor(new Window())
    assert.deepEqual([typeof result, w.notices()], ['object', [start === urgent ? 'P/1 to creator of P/1' : 'P/1 to Cy']])
  }
})
