import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import type { ReserveRequest, ReserveResult, SpendPorts } from './quote.ts'
import { reserve, spendSchema } from './reserve.ts'

function request(id: string, fields: Partial<ReserveRequest> = {}): ReserveRequest {
  return { key: 'key-' + id, project: 'project-' + id, provider: 'service', run: 'run-' + id,
    attempt: 'try-1', account: 'alias-' + id, initiative: 'research', policyRev: 'v1', enforcementRef: 'stop-' + id,
    unit: 'turns', ceiling: '1', windows: ['short-1'], ...fields }
}

function owner(t: TestContext, path = ':memory:') {
  const db = new DatabaseSync(path)
  t.after(() => db.close())
  db.exec(spendSchema)
  db.exec(`INSERT INTO spend_policy VALUES (1, 'v1', 1, 1);
    INSERT INTO spend_windows VALUES ('Q-short', 'short-1', 'v1', 'turns', '1', 'Q', NULL, NULL, NULL)`)
  return db
}

function grant(db: DatabaseSync, r: ReserveRequest, account = 'Q') {
  db.prepare("INSERT INTO spend_grants VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', 1, 'blocked')")
    .run(r.project, r.provider, r.run, r.attempt, r.account, account, r.initiative, r.policyRev, r.enforcementRef, r.unit, r.ceiling)
}

function file(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'spend-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'owner.db')
}

// Two connections open the same file before either contender can act. The winner drops its reply.
async function race(t: TestContext, path: string, requests: ReserveRequest[]) {
  const start = new SharedArrayBuffer(4)
  const code = `import { DatabaseSync } from 'node:sqlite'
    import { parentPort, workerData } from 'node:worker_threads'
    import { reserve } from ${JSON.stringify(new URL('./reserve.ts', import.meta.url).href)}
    const { start, path, request } = workerData
    const db = new DatabaseSync(path, { timeout: 5000 })
    parentPort.postMessage('ready')
    Atomics.wait(new Int32Array(start), 0, 0, 10000)
    const result = reserve(request, db)
    db.close()
    parentPort.postMessage(typeof result === 'string' ? result : 'lost')`
  const workers = requests.map(request => new Worker(new URL('data:text/javascript,' + encodeURIComponent(code)),
    { workerData: { request, start, path } }))
  t.after(async () => { await Promise.all(workers.map(w => w.terminate())) })
  await Promise.all(workers.map(worker => once(worker, 'message')))
  const replies = workers.map(worker => once(worker, 'message').then(([reply]) => reply))
  Atomics.store(new Int32Array(start), 0, 1)
  Atomics.notify(new Int32Array(start), 0)
  return Promise.all(replies)
}

test('two projects race aliases for the last unit and recover one receipt after a lost reply', async t => {
  const path = file(t), db = owner(t, path)
  const requests = [request('A'), request('B')]
  for (const r of requests) grant(db, r)
  const replies = await race(t, path, requests)
  assert.deepEqual(replies.toSorted(), ['exhausted', 'lost'])
  const winner = requests[replies.indexOf('lost')], loser = requests[replies.indexOf('exhausted')]
  const saved = db.prepare('SELECT key, limitRef, account, held FROM spend_holds').all()
  assert.equal(saved.length, 1)
  assert.deepEqual([saved[0].key, saved[0].account, saved[0].held], [winner.key, 'Q', '1'])
  assert.deepEqual(reserve(winner, db), { limitRef: saved[0].limitRef, held: '1' })
  assert.equal(reserve({ ...winner, ceiling: '2' }, db), 'conflict')
  assert.equal(reserve(loser, db), 'exhausted')
  assert.equal(reserve({ ...loser, policyRev: 'v0' }, db), 'stale')
  assert.deepEqual(db.prepare('SELECT key, limitRef, account, held FROM spend_holds').all(), saved)
})

test('an advisory meter or possible paid overage cannot back either prepaid hold', async t => {
  const path = file(t), db = owner(t, path)
  const requests = [request('A'), request('B')]
  for (const r of requests) grant(db, r)
  db.exec("UPDATE spend_grants SET enforcement='advisory'")
  assert.deepEqual(await race(t, path, requests), ['unenforceable', 'unenforceable'])
  for (const overage of ["'possible'", "'unknown'", 'NULL']) {
    db.exec(`UPDATE spend_grants SET enforcement='verified', overage=${overage}`)
    for (const r of requests) assert.equal(reserve(r, db), 'unenforceable')
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM spend_holds').get()!.n, 0)
})

function ledger(db: DatabaseSync) {
  return ['spend_windows', 'spend_holds', 'spend_exposure'].map(table => db.prepare('SELECT * FROM ' + table).all())
}

test('account Q has five short units but its weekly initiative share is exhausted', t => {
  const db = owner(t), other = request('B', { windows: ['week-1', 'short-1'] })
  grant(db, request('A'))
  grant(db, other)
  db.exec(`UPDATE spend_windows SET available='5';
    UPDATE spend_policy SET windowCount=2;
    INSERT INTO spend_windows VALUES ('Q-research', 'week-1', 'v1', 'turns', '0', 'Q', NULL, NULL, 'research')`)
  const before = ledger(db)
  assert.equal(reserve({ ...other, windows: ['short-1'] }, db), 'stale')
  assert.equal(reserve(other, db), 'exhausted')
  assert.deepEqual(ledger(db), before)
})

function receipt(result: ReserveResult) {
  assert.ok(typeof result === 'object', String(result))
  assert.ok(result.limitRef)
  return result
}

test('a receipt fixes every field and cannot be replaced by a new key for that attempt', t => {
  const db = owner(t), r = request('A', { windows: Object.freeze(['short-1', 'project-1']) })
  grant(db, r)
  db.exec(`UPDATE spend_policy SET windowCount=2;
    INSERT INTO spend_windows VALUES ('project-A', 'project-1', 'v1', 'turns', '1', NULL, 'project-A', NULL, NULL)`)
  const saved = receipt(reserve(r, db)), before = ledger(db)
  const changed: Partial<ReserveRequest>[] = [
    { key: 'new' }, { project: 'other' }, { provider: 'other' }, { run: 'other' }, { attempt: 'try-2' },
    { account: 'other' }, { initiative: 'other' }, { windows: ['short-1'] }, { windows: ['short-1', 'short-1'] },
    { policyRev: 'v2' }, { unit: 'usd-cents' }, { ceiling: '2' }, { enforcementRef: 'other' },
  ]
  for (const patch of changed) assert.equal(reserve({ ...r, ...patch }, db), 'conflict', JSON.stringify(patch))
  assert.deepEqual(reserve({ ...r, windows: r.windows.toReversed() }, db), saved)
  assert.deepEqual(ledger(db), before)
  // This fixture marks the existing receipt ended. Only settlement may do this in production.
  db.exec('UPDATE spend_holds SET open=0')
  assert.equal(reserve(r, db), 'stale')
  assert.equal(reserve({ ...r, key: 'other' }, db), 'conflict')
})

test('single-unit quotes cannot substitute a cash limit or split a hard ceiling across keys', t => {
  const db = owner(t), r = request('A', { windows: ['short-1', 'cash-1'] })
  grant(db, r)
  db.exec(`UPDATE spend_policy SET windowCount=2;
    INSERT INTO spend_windows VALUES ('cash', 'cash-1', 'v1', 'usd-cents', '100', NULL, NULL, 'service', NULL)`)
  const before = ledger(db)
  assert.equal(reserve(r, db), 'unenforceable')
  assert.equal(reserve({ ...r, windows: ['short-1'] }, db), 'stale')
  assert.equal(reserve({ ...r, key: 'cash', unit: 'usd-cents', windows: ['cash-1'] }, db), 'unenforceable')
  assert.deepEqual(ledger(db), before)
})

test('other accounts still compete for shared project and service funds', t => {
  const db = owner(t)
  db.exec(`UPDATE spend_policy SET windowCount=4;
    INSERT INTO spend_windows VALUES ('R-short', 'short-R', 'v1', 'turns', '5', 'R', NULL, NULL, NULL),
      ('project', 'project-1', 'v1', 'turns', '1', NULL, 'project-A', NULL, NULL),
      ('service', 'svc-1', 'v1', 'turns', '2', NULL, NULL, 'service', NULL)`)
  const a = request('A', { windows: ['short-1', 'project-1', 'svc-1'] })
  const b = request('B', { project: a.project, windows: ['short-R', 'project-1', 'svc-1'] })
  const c = request('C', { windows: ['short-R', 'svc-1'] })
  const d = request('D', { windows: ['short-R', 'svc-1'] })
  grant(db, a)
  for (const r of [b, c, d]) grant(db, r, 'R')
  assert.equal(receipt(reserve(a, db)).held, '1')
  assert.equal(reserve({ ...b, windows: ['short-R', 'svc-1'] }, db), 'stale')
  assert.equal(reserve(b, db), 'exhausted')
  assert.equal(receipt(reserve(c, db)).held, '1')
  assert.equal(reserve({ ...d, windows: ['short-R'] }, db), 'stale')
  assert.equal(reserve(d, db), 'exhausted')
  assert.deepEqual(ledger(db).map(rows => rows.length), [4, 2, 5])
})

test('a reset keeps open holds in their original windows and the new share must still fit', t => {
  const db = owner(t), a = request('A'), b = request('B')
  grant(db, a)
  grant(db, b)
  const original = receipt(reserve(a, db))
  db.exec(`UPDATE spend_policy SET revision='v2';
    UPDATE spend_grants SET policyRev='v2';
    UPDATE spend_windows SET policyRev='v2', name='short-2'`)
  const current = { ...b, policyRev: 'v2', windows: ['short-2'] }
  assert.equal(reserve(b, db), 'stale')
  assert.equal(reserve({ ...b, policyRev: 'v2' }, db), 'stale')
  assert.equal(reserve(current, db), 'exhausted')
  // An exact retry recovers the old hold, never fresh permission to launch.
  assert.deepEqual(reserve(a, db), original)
  db.exec("UPDATE spend_windows SET available='2'")
  const fresh = receipt(reserve(current, db))
  assert.notEqual(fresh.limitRef, original.limitRef)
  assert.deepEqual(db.prepare('SELECT name, limitRef FROM spend_exposure ORDER BY name').all()
    .map(row => [row.name, row.limitRef]), [['short-1', original.limitRef], ['short-2', fresh.limitRef]])
})

test('policy, account and window reads take place while a competing writer is excluded', t => {
  const path = file(t), db = owner(t, path), other = new DatabaseSync(path, { timeout: 0 })
  t.after(() => other.close())
  const r = request('A'), reads = new Map<string, number>()
  grant(db, r)
  const compete = () => {
    try {
      other.exec('BEGIN IMMEDIATE; ROLLBACK')
      return 0
    } catch (error) {
      return (error as { errcode: number }).errcode
    }
  }
  assert.equal(compete(), 0)
  db.function('probe', table => {
    if (typeof table === 'string') reads.set(table, compete())
    return 1
  })
  const tables = ['spend_policy', 'spend_grants', 'spend_windows']
  for (const table of tables) db.exec(`CREATE TEMP VIEW ${table} AS SELECT * FROM main.${table} WHERE probe('${table}')`)
  assert.equal(receipt(reserve(r, db)).held, '1')
  for (const name of tables) assert.equal(reads.get(name), 5, 'expected SQLITE_BUSY while reading ' + name)
  assert.equal(compete(), 0)
})

test('a locked writer and a withdrawn policy both prevent admission', t => {
  const path = file(t), ownerDb = owner(t, path), db = new DatabaseSync(path, { timeout: 0 })
  const r = request('A')
  grant(ownerDb, r)
  ownerDb.exec('BEGIN IMMEDIATE; DELETE FROM spend_policy')
  assert.equal(reserve(r, ownerDb), 'unavailable')
  assert.ok(ownerDb.isTransaction)
  assert.equal(reserve(r, db), 'unavailable')
  assert.equal(reserve(r, null), 'unavailable')
  ownerDb.exec('COMMIT')
  assert.equal(reserve(r, db), 'stale')
  assert.deepEqual(ledger(db).map(rows => rows.length), [1, 0, 0])
  db.close()
  assert.equal(reserve(r, db), 'unavailable')
})

test('an input read cannot make the writer roll back someone else’s transaction', t => {
  const db = owner(t), r = request('A')
  grant(db, r)
  const late = { ...r, get windows() { db.exec('BEGIN IMMEDIATE'); return r.windows } }
  assert.equal(reserve(late, db), 'unavailable')
  assert.ok(db.isTransaction)
  db.exec('ROLLBACK')
})

test('a simulated launcher still needs both authorities after waiting past its timeout', async t => {
  const db = owner(t), r = request('A')
  grant(db, r)
  let writer: DatabaseSync | null = null
  const spend: Pick<SpendPorts, 'reserve'> = { reserve: request => reserve(request, writer) }
  const launch = async (now: number, commandValidUntil: number) => {
    const hold = await spend.reserve(r)
    return typeof hold === 'object' && now < commandValidUntil
  }
  assert.equal(await launch(100, 10), false)
  assert.equal(await launch(100, 110), false)
  writer = db
  assert.equal(await launch(100, 10), false)
  assert.equal(await launch(100, 110), true)
  assert.deepEqual(ledger(db).map(rows => rows.length), [1, 1, 1])
})

test('failures after a hold or at commit expose neither an incomplete debit nor a receipt', t => {
  const path = file(t), db = owner(t, path), reader = new DatabaseSync(path)
  t.after(() => reader.close())
  const r = request('A', { windows: ['short-1', 'project-1'] })
  grant(db, r)
  db.exec(`UPDATE spend_policy SET windowCount=2;
    INSERT INTO spend_windows VALUES ('project-A', 'project-1', 'v1', 'turns', '1', NULL, 'project-A', NULL, NULL)`)
  const before = ledger(db)
  for (const failure of ["ABORT, 'disk full'", 'IGNORE']) {
    db.exec(`CREATE TRIGGER full BEFORE INSERT ON spend_exposure WHEN (SELECT count(*) FROM spend_exposure) > 0
      BEGIN SELECT RAISE(${failure}); END`)
    assert.equal(reserve(r, db), 'unavailable')
    assert.equal(db.isTransaction, false)
    assert.deepEqual(ledger(reader), before)
    db.exec('DROP TRIGGER full')
  }
  // A rollback-journal reader still allows BEGIN IMMEDIATE but prevents the final exclusive lock.
  db.exec('PRAGMA journal_mode=DELETE; PRAGMA busy_timeout=0')
  reader.exec('BEGIN; SELECT * FROM spend_holds')
  assert.equal(reserve(r, db), 'unavailable')
  assert.equal(db.isTransaction, false)
  reader.exec('ROLLBACK')
  assert.deepEqual(ledger(reader), before)
  assert.equal(receipt(reserve(r, db)).held, '1')
  assert.deepEqual(ledger(reader).map(rows => rows.length), [2, 1, 2])
})

test('policy, grant and share revisions are all current under the same writer lock', t => {
  const r = request('A', { windows: ['short-1', 'week-1'] })
  function withWeeklyShare() {
    const db = owner(t)
    grant(db, r)
    db.exec(`UPDATE spend_policy SET windowCount=2;
      INSERT INTO spend_windows VALUES ('Q-week', 'week-1', 'v1', 'turns', '5', 'Q', NULL, NULL, 'research')`)
    return db
  }
  const mutations = [
    'UPDATE spend_policy SET accepting=0', "UPDATE spend_policy SET revision='v2'", 'DELETE FROM spend_policy',
    'DELETE FROM spend_grants', "UPDATE spend_grants SET policyRev='v2'",
    "UPDATE spend_windows SET policyRev='v2' WHERE name='week-1'", "DELETE FROM spend_windows WHERE name='week-1'",
  ]
  for (const statement of mutations) {
    const isolated = withWeeklyShare()
    isolated.exec(statement)
    const before = ledger(isolated)
    assert.equal(reserve(r, isolated), 'stale', statement)
    assert.equal(reserve({ ...r, windows: ['short-1'] }, isolated), 'stale', statement)
    assert.deepEqual(ledger(isolated), before)
  }
  assert.equal(receipt(reserve(r, withWeeklyShare())).held, '1')
})

test('attempt, account, initiative, effective provider and enforceable bound must match the grant', t => {
  const db = owner(t), r = request('A')
  grant(db, r)
  const before = ledger(db)
  for (const field of ['project', 'provider', 'run', 'attempt', 'account', 'initiative', 'policyRev']) {
    assert.equal(reserve({ ...r, [field]: 'other' }, db), 'stale', field)
  }
  for (const patch of [{ enforcementRef: 'estimate' }, { enforcementRef: ' ' }, { unit: 'cash' }, { ceiling: '2' }]) {
    assert.equal(reserve({ ...r, ...patch }, db), 'unenforceable')
  }
  for (const windows of [[], ['short-1', 'short-1'], ['short-1', 'other'], ['other']]) {
    assert.equal(reserve({ ...r, windows }, db), 'stale')
  }
  for (const status of ['unavailable', 'unknown', 'advisory']) {
    db.prepare('UPDATE spend_grants SET enforcement=?').run(status)
    assert.equal(reserve(r, db), 'unenforceable')
  }
  assert.deepEqual(ledger(db), before)
})

test('capital and exposure remain exact above 64 bits, including the final adjacent unit', t => {
  const db = owner(t), a = request('A', { ceiling: '18446744073709551616' })
  const b = request('B', { ceiling: '2' }), c = request('C'), d = request('D')
  db.exec("UPDATE spend_windows SET available='18446744073709551617'")
  for (const r of [a, b, c, d]) grant(db, r)
  assert.equal(receipt(reserve(a, db)).held, '18446744073709551616')
  assert.equal(reserve(b, db), 'exhausted')
  assert.equal(receipt(reserve(c, db)).held, '1')
  assert.equal(reserve(d, db), 'exhausted')
  assert.deepEqual(db.prepare('SELECT held FROM spend_holds ORDER BY key').all().map(row => row.held),
    ['18446744073709551616', '1'])
})

test('unknown balances and malformed quantities or identities create no holds', t => {
  const db = owner(t), r = request('A')
  grant(db, r)
  for (const bad of ['', '01', '-1', '+1', '1e9', '1.0', '1\n', ' 1', '1\0', '３', null]) {
    assert.equal(reserve({ ...r, ceiling: bad } as ReserveRequest, db), 'unenforceable')
    db.prepare('UPDATE spend_windows SET available=?').run(bad)
    assert.equal(reserve(r, db), 'unavailable', String(bad))
  }
  db.exec("UPDATE spend_windows SET available='1'")
  for (const ceiling of [0, '0', 1, 1n, undefined, NaN]) {
    assert.equal(reserve({ ...r, ceiling } as ReserveRequest, db), 'unenforceable')
  }
  for (const key of ['', ' ', 'key\0suffix', '\ud800', undefined, 1]) {
    assert.equal(reserve({ ...r, key } as ReserveRequest, db), 'stale')
  }
  assert.deepEqual(ledger(db).map(rows => rows.length), [1, 0, 0])
})

test('550 child proposals share ten prepaid turns across two aliases and leave a separate account usable', t => {
  const db = owner(t)
  db.exec(`UPDATE spend_policy SET windowCount=2;
    UPDATE spend_windows SET available='10';
    INSERT INTO spend_windows VALUES ('R-short', 'short-R', 'v1', 'turns', '2', 'R', NULL, NULL, NULL)`)
  const admitted = new Set<string>()
  for (let child = 0; child < 550; child++) {
    const r = request('child-' + child, { project: 'workflow-' + (child % 3), account: 'alias-' + (child % 2) })
    grant(db, r)
    const reply = reserve(r, db)
    if (child < 10) {
      const hold = receipt(reply)
      assert.equal(hold.held, '1')
      admitted.add(hold.limitRef)
      assert.deepEqual(reserve(r, db), hold)
    } else assert.equal(reply, 'exhausted')
  }
  assert.equal(admitted.size, 10)
  const boost = request('boost', { account: 'alias-1', ceiling: '2' })
  grant(db, boost)
  assert.equal(reserve(boost, db), 'exhausted')
  const separate = request('other', { ceiling: '2', windows: ['short-R'] })
  grant(db, separate, 'R')
  assert.equal(receipt(reserve(separate, db)).held, '2')
  assert.deepEqual(ledger(db).map(rows => rows.length), [2, 11, 11])
})

// The account covers both projects. Only A belongs to the weekly initiative.
// Count whole turns by hand for both arrival orders, independently of SQL and the production quote.
test('every two-claim order fits both overlapping budgets and each retry spends zero', t => {
  const db = owner(t)
  db.exec(`UPDATE spend_policy SET windowCount=2;
    INSERT INTO spend_windows VALUES ('Q-week', 'week-1', 'v1', 'turns', '0', 'Q', NULL, NULL, 'research')`)
  let histories = 0, admitted = 0
  for (const short of [0, 1, 2, 3]) for (const weekly of [0, 1, 2, 3]) {
    for (const a of [1, 2]) for (const b of [1, 2]) for (const order of ['AB', 'BA']) {
      db.exec('DELETE FROM spend_exposure; DELETE FROM spend_holds; DELETE FROM spend_grants')
      db.prepare("UPDATE spend_windows SET available=? WHERE name='short-1'").run(String(short))
      db.prepare("UPDATE spend_windows SET available=? WHERE name='week-1'").run(String(weekly))
      let total = 0, initiative = 0
      for (const id of order) {
        const shares = id === 'A', cost = shares ? a : b
        const r = request(id, { initiative: shares ? 'research' : 'other', ceiling: String(cost),
          windows: shares ? ['short-1', 'week-1'] : ['short-1'] })
        grant(db, r)
        const expected = total + cost <= short && (!shares || initiative + cost <= weekly)
        const reply = reserve(r, db)
        assert.equal(typeof reply === 'object', expected, JSON.stringify({ short, weekly, a, b, order, id }))
        if (expected) {
          assert.equal(receipt(reply).held, String(cost))
          total += cost
          if (shares) initiative += cost
          admitted++
        } else assert.equal(reply, 'exhausted')
        const before = ledger(db)
        assert.deepEqual(reserve(r, db), reply)
        assert.deepEqual(ledger(db), before)
      }
      const spent = (name: string) => db.prepare(`SELECT held FROM spend_holds JOIN spend_exposure USING (limitRef)
        WHERE name=?`).all(name).reduce((sum, row) => sum + Number(row.held), 0)
      assert.deepEqual([spent('short-1'), spent('week-1')], [total, initiative])
      histories++
    }
  }
  assert.equal(histories, 128)
  assert.equal(admitted, 108)
})
