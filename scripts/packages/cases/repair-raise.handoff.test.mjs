import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { commitQueue } from '@aiur/group-queue/commit'
import { raiseRepair } from '@aiur/group-queue/raise'
import { repair } from '@aiur/group-tickets/repair'

const ticket = { scope: 'P', ref: 'T', generation: '1' }
const step = { ...ticket, outcome: 'open saved work', version: 1, workKey: 'D' }
const place = { target: 'web', cohort: 'desktop' }
const end = { kind: 'live', branch: 'main', ...place, check: 'reopen' }
const links = { ...ticket, version: 'l1', complete: true, steps: [{ ...step, status: 'active' }],
  agreements: [{ ...step, end, agreedMs: 10 }] }
const original = { ...step, end, at: 7, observedMs: 20, receipt: 'first' }
const report = { ...step, ...place, source: 'support', receipt: 'first failure', at: 8, failedMs: 30 }
const current = { evidence: [], elsewhere: [], runs: [] }
const name = (...parts) => JSON.stringify(parts)

function store(t) {
  const root = mkdtempSync(join(tmpdir(), 'queue-')), path = join(root, 'queue.db')
  let db = new DatabaseSync(path)
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  db.exec('CREATE TABLE state(id TEXT PRIMARY KEY, data TEXT NOT NULL)')
  let reads = 0
  const get = id => {
    if (id === 'history') reads++
    const row = db.prepare('SELECT data FROM state WHERE id=?').get(id)
    if (row) return JSON.parse(row.data)
  }
  const put = (id, data) => db.prepare('INSERT OR REPLACE INTO state VALUES (?, ?)').run(id, JSON.stringify(data))
  const insert = (id, data) => db.prepare('INSERT INTO state VALUES (?, ?)').run(id, JSON.stringify(data))
  put('queue', { queue: 'main', revision: 'r0', order: [...'ABCD'], projects: { A: 'P', B: 'P', C: 'P', D: 'P' },
    holds: [], weights: { P: 1 }, weeklyBps: {}, accounts: [] })
  for (const work of 'ABCD') put(work, { project: 'P', work, generation: '1', decision: 'before', setter: 'editor' })
  put('history', { original, failures: [report], restored: [], reserved: [] })
  put('directive', 'initial')
  put('atOpen', 'initial')
  const status = () => repair(get('history'), links, current)

  // Simulated logins and current permissions. A local writer owns the protected tables.
  function writer(actor, fault) {
    return { transact(queue, decide) {
      db.exec('BEGIN IMMEDIATE')
      let result
      try {
        const head = get('queue')
        const save = (id, doc, receipt) => {
          insert(name('edit', id), receipt)
          put('queue', { ...head, ...doc })
          for (const { work } of receipt.priority.changes) put(work, { ...get(work), decision: doc.revision, setter: actor })
          if (fault === 'during') throw Error('before saving the decision')
          if (actor === 'editor' && receipt.priority.changes.some(row => row.work === step.workKey)) {
            put('directive', doc.revision)
          }
        }
        result = decide({
          actor, nextRevision: 'r' + (Number(head.revision.slice(1)) + 1),
          allowed: q => q === queue && q === 'main', read: () => head,
          priorities: (_, keys) => keys.map(get), receipt: id => get(name('edit', id)), save,
          grant: (project, key) => actor !== 'former' && project === ticket.scope && key === status().key ? 'current' : undefined,
          effect: (project, key) => get(name('raise', project, key)) ?? null,
          review: () => ({ project: ticket.scope, work: step.workKey, generation: ticket.generation, queue,
            revision: head.revision, repair: status(), atOpen: get('atOpen'), explicit: get('directive'),
            policy: 'allow', maxPlaces: 1, reason: 'Restore saved work' }),
          saveRaise(effect, change) {
            if (change) save(...change)
            insert(name('raise', effect.project, effect.key), effect)
          },
        })
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      if (fault === 'after') throw Error('reply lost')
      return result
    } }
  }

  function ordinary(actor, key, from, fault) {
    const { queue, revision, order, holds, weights, weeklyBps } = get('queue')
    const prior = {}
    for (const work of order.slice(from - 1, from + 1)) {
      const { generation, decision } = get(work)
      prior[work] = { generation, decision }
    }
    const [item] = order.splice(from, 1)
    order.splice(from - 1, 0, item)
    const result = commitQueue({ queue, actor, expected: revision, key, change: 'order', preview: false, order,
      holds, weights, weeklyBps, priority: { project: 'P', reason: 'Reviewed move', prior } }, writer(actor, fault))
    if (fault) assert.equal(result, 'unavailable')
    else assert.equal(typeof result, 'object')
  }
  return { get, put, ordinary, status, writer, historyReads: () => reads, restart() { db.close(); db = new DatabaseSync(path) } }
}

test('A confirmed repair crosses logins and restart without a second increase or private reply', t => {
  const control = store(t), key = control.status().key
  assert.equal(control.status().confirmed, true)
  control.ordinary('one', key, 3)
  control.restart()
  control.ordinary('two', key, 2)
  assert.equal(control.get('queue').order.indexOf('D'), 1)

  const { get, put, ordinary, status, writer, restart, historyReads } = store(t)
  const request = { queue: 'main', project: 'P', key, actor: 'one' }
  const attempt = (actor, fault) => raiseRepair({ ...request, actor }, writer(actor, fault))
  ordinary('one', key, 1)
  assert.equal(attempt('one', 'during'), 'unavailable')
  restart()
  assert.deepEqual(get('queue').order, [...'BACD'])
  assert.equal(get('D').decision, 'before')
  assert.equal(get(name('raise', 'P', key)), undefined)
  assert.equal(attempt('one', 'after'), 'unavailable')
  restart()
  assert.deepEqual(get('queue').order, [...'BADC'])
  assert.equal(get('D').decision, 'r2')
  assert.equal(get('C').setter, 'one')
  const before = historyReads()
  assert.equal(attempt('former'), 'denied')
  assert.equal(historyReads(), before)
  assert.equal(attempt('one'), 'applied')

  put('history', { ...get('history'), failures: [report, { ...report, receipt: 'second report' }], reserved: [key] })
  assert.equal(status().key, key)
  assert.equal(status().start, false)
  assert.equal(attempt('two'), 'applied')
  assert.deepEqual(get('queue').order, [...'BADC'])
  assert.equal(get('queue').revision, 'r2')
  ordinary('editor', 'other', 3)
  assert.equal(get('directive'), 'r3')
  assert.equal(attempt('two'), 'applied')
  assert.deepEqual(get('queue').order, [...'BACD'])
  assert.equal(get('queue').revision, 'r3')

  // A later, independently verified recovery ends this occurrence. The original reports cannot reopen it.
  const earned = { ...original, receipt: 'checked again', observedMs: 50, at: 8 }
  const covers = [{ ...place, receipt: earned.receipt, at: 8, check: end.check, ranMs: 40, observedMs: 50 }]
  put('history', { ...get('history'), restored: [{ earned, covers }] })
  assert.equal(status().state, 'settled')
  put('history', { ...get('history'), failures: [...get('history').failures,
    { ...report, receipt: 'another failure', failedMs: 60, at: 9 }] })
  assert.equal(status().confirmed, true)
  assert.notEqual(status().key, key)
  put('atOpen', get('directive'))
  const next = { ...request, key: status().key }
  assert.equal(raiseRepair(next, writer('one')), 'applied')
  assert.equal(raiseRepair({ ...next, actor: 'two' }, writer('two')), 'applied')
  assert.deepEqual(get('queue').order, [...'BADC'])
  assert.equal(get('queue').revision, 'r4')
})

test('an explicit order before the first raise survives restart together with its decision', t => {
  const { ordinary, restart, get, status, writer } = store(t)
  const request = { queue: 'main', project: 'P', key: status().key, actor: 'one' }
  ordinary('editor', 'first', 3, 'during')
  restart()
  assert.deepEqual(get('queue').order, [...'ABCD'])
  assert.equal(get('directive'), 'initial')
  ordinary('editor', 'first', 3, 'after')
  restart()
  assert.deepEqual(get('queue').order, [...'ABDC'])
  assert.equal(get('directive'), 'r1')
  assert.equal(raiseRepair(request, writer('one')), 'superseded')
  restart()
  assert.equal(raiseRepair({ ...request, actor: 'two' }, writer('two')), 'superseded')
  assert.deepEqual(get('queue').order, [...'ABDC'])
  assert.equal(get('queue').revision, 'r1')
})
