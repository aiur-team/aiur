// Real: commitQueue, syncQueue and the SQLite files of the queue host and of each device. Every call opens its files again.
// Simulated: the host and editor around them, logins, revisions, the lost reply and each stop, which is an exception in one process.
// No live queue or service is used.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { commitQueue, type QueueCommit, type QueueReceipt } from '../src/commit.ts'
import { syncQueue, type QueueAuthority, type QueueReplica } from '../src/replica.ts'

/**
 * How the host treats the ticket that an edit was about. Only 'intent' is right.
 * order: trust commitQueue alone. after: compare when commitQueue has answered. late: save the ticket in a second transaction.
 */
type Rule = 'intent' | 'order' | 'after' | 'late'
type Head = NonNullable<ReturnType<QueueAuthority['read']>>
type Saved = { receipt: string, about: string | null }

const start: Head = { queue: 'main', revision: 'r0', order: [...'ABDC'], holds: [], weights: { P: 1 }, weeklyBps: {},
  projects: { A: 'P', B: 'P', C: 'P', D: 'P' }, accounts: [] }
// ABDC becomes ABCD when D moves down and also when C moves up.
const move: QueueCommit = { queue: 'main', actor: 'Ada', key: 'move', expected: 'r0', preview: false, change: 'order',
  order: [...'ABCD'], holds: [], weights: { P: 1 }, weeklyBps: {} }

function setup(t: TestContext, rule: Rule = 'intent') {
  const root = mkdtempSync(join(tmpdir(), 'intent-'))
  let stepsLeft = Infinity, lookups = 0
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function file<T>(name: string, run: (db: DatabaseSync) => T) {
    using db = new DatabaseSync(join(root, name + '.db'))
    return run(db)
  }
  const reachable = () => { if (stepsLeft <= 0) throw Error('stopped') }
  /** A stop can follow every write, every commit and every answer, and then lasts until the next start. */
  const step = () => { stepsLeft--; reachable() }
  function locked<T>(db: DatabaseSync, run: () => T): T {
    db.exec('BEGIN IMMEDIATE')
    let result
    try { result = run(); db.exec('COMMIT') } catch (error) { db.exec('ROLLBACK'); throw error }
    step()
    return result
  }
  file('host', db => {
    db.exec(`CREATE TABLE heads (queue TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT; CREATE TABLE logins (actor TEXT PRIMARY KEY) STRICT;
      CREATE TABLE edits (id TEXT PRIMARY KEY, receipt TEXT NOT NULL, about TEXT) STRICT; INSERT INTO logins VALUES ('Ada'), ('Bo')`)
    for (const queue of ['main', 'other']) db.prepare('INSERT INTO heads VALUES (?, ?)').run(queue, JSON.stringify({ ...start, queue }))
  })

  /** One connection to the queue host. `about` is the ticket that came with the edit, if the editor still knows it. */
  function connect(db: DatabaseSync, actor: string, about?: string) {
    const write = (sql: string, ...values: (string | null)[]) => { db.prepare(sql).run(...values); step() }
    const read = (queue: string): Head => { reachable(); return JSON.parse(String(db.prepare('SELECT data FROM heads WHERE queue=?').get(queue)!.data)) }
    const allowed = () => !!db.prepare('SELECT 1 FROM logins WHERE actor=?').get(actor)
    const edit = (id: string) => { lookups++; return db.prepare('SELECT receipt, about FROM edits WHERE id=?').get(id) as Saved | undefined }
    const known = (ticket?: string | null) => { if (!ticket) throw Error('nobody saved what this edit was about'); return ticket }
    const number = (revision: string) => Number(revision.slice(1))
    return { actor, allowed, read, compare: (a, b) => number(a) - number(b), writer: {
      transact(queue, decide) {
        let changed: string | undefined
        const answer = locked(db, () => {
          const result = decide({
            actor, allowed, read, nextRevision: 'r' + (number(read(queue).revision) + 1),
            // commitQueue has checked access when it asks for a receipt. It answers a receipt with another digest with a conflict.
            receipt(id) {
              const saved = edit(id)
              if (!saved) return
              const receipt: QueueReceipt = JSON.parse(saved.receipt), compares = rule === 'intent' || rule === 'late'
              return compares && known(saved.about) !== known(about) ? { ...receipt, digest: 'another ticket' } : receipt
            },
            save(id, next, receipt) {
              if (rule !== 'order') known(about)
              write('UPDATE heads SET data=? WHERE queue=?', JSON.stringify({ ...read(queue), ...next }), queue)
              write('INSERT INTO edits VALUES (?, ?, ?)', id, JSON.stringify(receipt), rule === 'late' ? null : about ?? null)
              changed = id
            },
          })
          const saved = rule === 'after' && typeof result === 'object' && edit(JSON.stringify([queue, actor, result.key]))
          return saved && saved.about !== about ? 'conflict' : result
        })
        if (rule === 'late' && changed) locked(db, () => write('UPDATE edits SET about=? WHERE id=?', about!, changed!))
        return answer
      },
    } } satisfies QueueAuthority
  }

  /** One editor and queue on a device. The ticket is saved in one write with the outgoing edit, before anything is sent. */
  function device(name: string, actor = 'Ada', queue = 'main') {
    const id = JSON.stringify([queue, actor]), query = { queue, actor, work: 'D', peers: [], nowMs: 1, maxAgeMs: 1 }
    const row = (db: DatabaseSync) => db.prepare('SELECT state, about FROM outbox WHERE id=?').get(id) as { state: string, about: string | null } | undefined
    const ticket = (db: DatabaseSync) => row(db)?.about ?? undefined
    const disk = (db: DatabaseSync, about?: string): QueueReplica => ({
      actor, allowed: () => true,
      read: () => { const saved = row(db); return saved && JSON.parse(saved.state) },
      save: (_, state) => { db.prepare('REPLACE INTO outbox VALUES (?, ?, ?)').run(id, JSON.stringify(state), state.pending ? about ?? null : null) },
    })
    file(name, db => {
      db.exec('CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, state TEXT NOT NULL, about TEXT) STRICT')
      // A start can save a newer copy of the queue beside an edit that still waits. That edit keeps its ticket.
      file('host', host => assert.equal(typeof syncQueue(query, disk(db, ticket(db)), connect(host, actor)), 'object'))
    })
    const submission = (result: ReturnType<typeof syncQueue>) => typeof result === 'object' ? result.submission : result
    return {
      /** Save an edit without a connection. It never takes over the ticket of the edit before it. */
      draft: (about?: string, change: Partial<QueueCommit> = {}) => file(name, db =>
        submission(syncQueue({ ...query, proposal: { ...move, queue, actor, ...change } }, disk(db, about)))),
      /** Connect again and send what is on this device, and nothing from memory. */
      send: () => file(name, db => file('host', host => {
        const about = ticket(db), local = disk(db, about)
        return submission(syncQueue({ ...query, replay: true }, { ...local, save(...state) { step(); local.save(...state) } }, connect(host, actor, about)))
      })),
    }
  }
  const sql = (text: string) => file('host', db => db.prepare(text).all())
  return { device, sql, lookups: () => lookups,
    stopAfter(steps: number) { stepsLeft = steps },
    order: () => file('host', db => connect(db, 'Ada').read('main').order.join('')),
    /** Everything that the host saved. */
    saved: () => ['heads', 'edits', 'logins'].map(table => sql('SELECT * FROM ' + table)),
    edits: () => sql('SELECT receipt, about FROM edits ORDER BY rowid').map(({ receipt, about }) => {
      const { queue, actor, revision } = JSON.parse(String(receipt))
      return [queue, actor, revision, about].join(' ')
    }),
    direct: (edit: QueueCommit, about?: string) => file('host', db => commitQueue(edit, connect(db, 'Ada', about).writer)),
  }
}

/** D moves down. The host saves that, and the reply is lost. A second device of the same editor knows the queue from before. */
function interrupted(t: TestContext, rule?: Rule) {
  const world = setup(t, rule), laptop = world.device('laptop'), phone = world.device('phone')
  assert.equal(laptop.draft('D'), 'pending-local')
  assert.equal(world.order(), 'ABDC')
  world.stopAfter(3) // Two writes and the commit.
  assert.equal(laptop.send(), 'pending-local')
  world.stopAfter(Infinity)
  assert.deepEqual([world.order(), world.edits()], ['ABCD', ['main Ada r1 D']])
  return { ...world, laptop, phone }
}
const revision = (answer: unknown) => answer && typeof answer === 'object' && 'revision' in answer ? answer.revision : answer

/** Retry the lost edit four times, each time from the same saved state: unchanged, about C, about nothing and with another order. */
function retries(t: TestContext, rule?: Rule) {
  const edits: [string?, Partial<QueueCommit>?][] = [['D'], ['C'], [], ['D', { order: [...'BADC'] }]]
  return edits.map(edit => {
    const { phone, saved } = interrupted(t, rule), before = saved()
    assert.equal(phone.draft(...edit), 'pending-local')
    const answer = revision(phone.send())
    assert.deepEqual(saved(), before) // No retry changes anything on the host.
    return answer
  })
}

/** Stop one send after each step, and then retry it. @returns For each stop the answer, what the host had saved and the answer to the retry. */
function stops(t: TestContext, rule?: Rule) {
  const run = (steps: number) => {
    const world = setup(t, rule), laptop = world.device('laptop'), before = world.saved()
    laptop.draft('D')
    world.stopAfter(steps)
    const answer = laptop.send()
    world.stopAfter(Infinity)
    return { ...world, laptop, before, answer }
  }
  const all = run(Infinity).saved(), seen = []
  for (let steps = 1; steps < 10; steps++) {
    const { laptop, saved, before, answer } = run(steps), now = saved()
    if (typeof answer === 'object') break
    const kept = isDeepStrictEqual(now, before) ? 'nothing' : isDeepStrictEqual(now, all) ? 'all' : 'part'
    const retry = revision(laptop.send())
    if (retry === 'r1') assert.deepEqual(saved(), all)
    seen.push([answer, kept, retry])
  }
  return seen
}

test('a lost reply returns the first receipt for the same ticket, and refuses another one', t => {
  const { laptop, device, sql, order, edits, saved } = interrupted(t)
  const first = JSON.parse(String(sql('SELECT receipt FROM edits')[0].receipt))
  // The same key belongs to another edit in another queue and for another editor of this laptop. Bo moves A, and the retry must not undo that.
  const other = device('laptop', 'Ada', 'other'), bo = device('laptop', 'Bo')
  other.draft('C')
  assert.equal(revision(other.send()), 'r1')
  bo.draft('A', { expected: 'r1', order: [...'BACD'] })
  assert.equal(revision(bo.send()), 'r2')
  const before = saved()
  assert.deepEqual(laptop.send(), first)
  assert.deepEqual(saved(), before)
  assert.deepEqual([order(), edits()], ['BACD', ['main Ada r1 D', 'other Ada r1 C', 'main Bo r2 A']])
  // Nothing is left on the device.
  assert.equal(laptop.send(), undefined)
  assert.deepEqual(retries(t), ['r1', 'conflict', 'pending-local', 'conflict'])
})

test('a device that starts again after the lost reply still knows the ticket of its edit', t => {
  const { device, sql, saved } = interrupted(t), before = saved()
  const laptop = device('laptop')
  assert.deepEqual(laptop.send(), JSON.parse(String(sql('SELECT receipt FROM edits')[0].receipt)))
  assert.deepEqual(saved(), before)
  assert.equal(laptop.send(), undefined)

  // It keeps the ticket that is saved there, and never the one that the host knows.
  const other = interrupted(t)
  other.laptop.draft('C')
  assert.equal(other.device('laptop').send(), 'conflict')
})

test('a stop at any step keeps the order, its receipt and its ticket together, and the retry finishes', t => {
  // The second stop is right before the commit. The last one is on the device: the receipt arrived, and was not saved there.
  const committed = [['pending-local', 'all', 'r1'], ['unavailable', 'all', 'r1']]
  assert.deepEqual(stops(t), [...Array(2).fill(['pending-local', 'nothing', 'r1']), ...committed])
  // Control: with a second transaction for the ticket, two stops leave an edit that even the honest retry cannot settle.
  assert.deepEqual(stops(t, 'late'), [...Array(2).fill(['pending-local', 'nothing', 'r1']), ...Array(2).fill(['pending-local', 'part', 'pending-local']), ...committed])
})

test('the device cannot see that the same edit now means another ticket, and a new edit is the way out', t => {
  const { laptop, order, edits } = interrupted(t)
  // The replica compares proposals. This one is equal, so only the host can refuse it.
  assert.equal(laptop.draft('C'), 'pending-local')
  assert.equal(laptop.send(), 'conflict')
  assert.deepEqual([order(), edits()], ['ABCD', ['main Ada r1 D']])
  const next = { key: 'again', expected: 'r1', order: [...'ACBD'] }
  // The new edit does not inherit the ticket of the old one.
  laptop.draft(undefined, next)
  assert.equal(laptop.send(), 'pending-local')
  assert.equal(laptop.draft('C', next), 'pending-local')
  assert.equal(revision(laptop.send()), 'r2')
  assert.deepEqual([order(), edits()], ['ACBD', ['main Ada r1 D', 'main Ada r2 C']])
})

test('without a saved ticket nothing is decided until the editor names it', t => {
  const { device, saved, edits } = setup(t), laptop = device('laptop'), before = saved()
  laptop.draft()
  assert.equal(laptop.send(), 'pending-local')
  assert.deepEqual(saved(), before)
  laptop.draft('D')
  assert.equal(revision(laptop.send()), 'r1')
  assert.deepEqual(edits(), ['main Ada r1 D'])

  // The same holds when only the retry has lost it.
  const late = interrupted(t)
  late.laptop.draft()
  assert.equal(late.laptop.send(), 'pending-local')
  late.laptop.draft('D')
  assert.equal(revision(late.laptop.send()), 'r1')
})

test('a failed lookup is not a missing receipt', t => {
  const { laptop, sql } = interrupted(t)
  sql('ALTER TABLE edits RENAME TO away')
  // Without a receipt the edit would be a new one at an old revision, and so a conflict.
  assert.equal(laptop.send(), 'pending-local')
  sql('ALTER TABLE away RENAME TO edits')
  assert.equal(revision(laptop.send()), 'r1')
})

test('an editor without access learns nothing about the saved ticket, and can retry when access is back', t => {
  for (const about of ['D', 'C', undefined]) {
    const { laptop, sql, direct, lookups } = interrupted(t), before = lookups()
    laptop.draft(about)
    sql("DELETE FROM logins WHERE actor='Ada'")
    // syncQueue refuses before it reaches the host's transaction. A direct call is refused inside it.
    assert.deepEqual([laptop.send(), direct(move, about), lookups()], ['denied', 'denied', before])
    sql("INSERT INTO logins VALUES ('Ada')")
    laptop.draft('D')
    assert.equal(revision(laptop.send()), 'r1')
  }
})

test('controls: the order alone and a late comparison each give a wrong answer', t => {
  // Both other retries get the receipt of D.
  assert.deepEqual(retries(t, 'order'), ['r1', 'r1', 'r1', 'conflict'])
  // syncQueue does not accept an answer that commitQueue did not give, so the editor never hears of the conflict.
  assert.deepEqual(retries(t, 'after'), ['r1', 'pending-local', 'pending-local', 'conflict'])
})

test('the device notices an extra field on the edit, and commitQueue drops it', t => {
  const { device, direct } = setup(t, 'order'), laptop = device('laptop')
  const [down, up] = ['D', 'C'].map(about => ({ ...move, about }) as QueueCommit)
  // A test of the replica alone would look safe.
  assert.deepEqual([laptop.draft('D', down), laptop.draft('D', up)], ['pending-local', 'conflict'])
  const first = direct(down)
  assert.equal(revision(first), 'r1')
  assert.deepEqual(direct(up), first)
})
