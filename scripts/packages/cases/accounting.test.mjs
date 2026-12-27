// Real Runner, tracker read contract, SQLite Ledger and pricing. The host supplies recorded worker and tracker facts.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { openSession } from '@aiur/group-runner/session'
import { linkUsage } from '@aiur/group-runner/usage'
import { read } from '@aiur/group-tracker/tracker'
import { assignAttempt, applyMeasurement, usage } from '@aiur/group-usage/events'

const target = { provider: 'tracker', instance: 'origin', project: 'garden', nativeId: 'T/8' }
const page = { ...target, revision: 'edit-5', generation: 'first', state: 'in_progress', values: {} }
const model = { family: 'worker', release: 'worker-3' }
const origin = { project: target.project, provider: 'broker', run: 'task-4' }
const rates = (_, revision) => ({ revision, currency: 'USD',
  perMillion: { input: revision === 'old' ? '2' : '3', cached: '0', cacheWrite: '0', output: '1' } })

function storage(db) {
  db.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, state TEXT)')
  return { transact(id, decide) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const row = db.prepare('SELECT state FROM sessions WHERE id=?').get(id)
      const { result, save } = decide(row && JSON.parse(row.state))
      if (save) db.prepare('REPLACE INTO sessions VALUES (?, ?)').run(id, JSON.stringify(save))
      db.exec('COMMIT')
      return result
    } catch (error) { db.exec('ROLLBACK'); throw error }
  } }
}

function host(db, attempt, observed = model) {
  const binding = { attempt, role: 'code', route: 'preferred', account: 'requested', model: 'worker-3' }
  const record = { binding, session: 'session-4', provider: origin.provider, run: origin.run, model: observed,
    ticket: { ...target, generation: 'first', privateNote: 'not a tracker input' } }
  return { sessions: storage(db), ledger: db, assign: assignAttempt, record,
    permits: (id, project) => id === attempt && (project === undefined || project === origin.project),
    async observe() { return record },
    async fetchPage(request) {
      assert.deepEqual(request, { ...target, fields: [] })
      return page
    },
  }
}

async function work({ sessions, record }) {
  const { session, binding } = record
  const run = { binding, step: 'compile', revision: 'r', required: [], optional: [], maxGuideBytes: 0,
    tools: { required: [], permitted: [] }, limits: { turns: 1, callsPerTurn: 1, deadlineMs: 60, spendCap: 'plan' },
    hosted: false, progressIntervalMs: 0 }
  const worker = await openSession(run, {
    async open() { return session },
    async restrict() { return { session, role: binding.role, model: 'worker-3', revision: 'r', tools: [], callsPerTurn: 1 } },
    async turn() { return { output: 'ready' } },
  }, sessions, () => 10)
  assert.equal(worker.kind, 'ready')
  assert.equal((await worker.turn('work')).kind, 'done')
}

function meter(db, attempt) {
  for (const [account, charge] of [['first',42], ['second',18]]) {
    const units = { 'tokens.input': 500_000, 'tokens.cached': 0, 'tokens.cacheWrite': 0, 'tokens.output': 0, 'charge.USD.2': charge }
    for (const [unit, amount] of Object.entries(units)) {
      const saved = applyMeasurement({ ...origin, attempt, account, unit, amount, stream: account + attempt,
        kind: 'event', epoch: 1, event: 1, version: 1 }, db)
      assert.equal(saved.duplicate, false)
    }
  }
}

async function afterReopening(t) {
  const dir = mkdtempSync(join(tmpdir(), 'usage-')), file = join(dir, 'owner.db')
  let db = new DatabaseSync(file)
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  const a = host(db, 'one')
  await work(a)
  meter(db, 'one')
  let first
  a.assign = (...args) => {
    assert.equal(args[2], 'initial')
    first = assignAttempt(...args)
    throw Error('reply lost')
  }
  assert.deepEqual(await linkUsage('one', a), { kind: 'unavailable' })
  assert.equal(first.duplicate, false)
  db.close()

  db = new DatabaseSync(file)
  const b = host(db, 'one')
  let fetched = 0
  b.fetchPage = async () => { fetched++; return { ...page, generation: 'second' } }
  const again = await linkUsage('one', b)
  const ticket = await read({ ...target, fields: [] }, async () => page)
  const id = JSON.stringify([ticket.ref, ticket.generation])
  assert.deepEqual(again, { kind: 'assigned', ticket: id, project: 'garden', observed: true, snapshot: first.snapshot, duplicate: true })
  assert.equal(fetched, 0)
  const query = { project: 'garden', ticket: id, snapshot: again.snapshot, rateRevision: 'old' }
  const view = { db, permits: () => true }
  const old = usage.ticketCosts(query, view, rates)
  assert.deepEqual(old.attempts[0].accounts.map(x => x.account), ['first', 'second'])
  const next = usage.ticketCosts({ ...query, rateRevision: 'new' }, view, rates)
  assert.deepEqual([old.totals.estimate.USD, next.totals.estimate.USD], ['2', '3'])
  assert.deepEqual([old.totals.reported.USD, next.totals.reported.USD], ['0.6', '0.6'])
  assert.deepEqual(usage.ticketCosts(query, view, rates), old)
  assert.equal(usage.ticketCosts(query, { db, permits: () => false }, rates), 'forbidden')
  b.record.ticket.generation = 'second'
  assert.deepEqual(await linkUsage('one', b), { kind: 'mismatch' })
  b.record.ticket.generation = 'first'
  b.record.model = { ...model, release: 'worker-4' }
  assert.deepEqual(await linkUsage('one', b), { kind: 'newAttempt' })
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assignments').get().n, 1)
}

async function withoutEvidence(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const a = host(db, 'two', null)
  await work(a)
  meter(db, 'two')
  const deny = { ...a, permits: () => false }
  assert.deepEqual(await linkUsage('two', deny), { kind: 'denied' })
  const reopened = { ...a, fetchPage: async () => ({ ...page, generation: 'second' }) }
  assert.deepEqual(await linkUsage('two', reopened), { kind: 'mismatch' })
  const late = { ...a, assign(...args) {
    const saved = assignAttempt(...args)
    late.permits = () => false
    return saved
  } }
  assert.deepEqual(await linkUsage('two', late), { kind: 'denied' })
  const result = await linkUsage('two', a)
  assert.equal(result.duplicate, true)
  assert.equal(result.observed, false)
  const cost = usage.ticketCosts({ ...result, rateRevision: 'old' }, { db, permits: () => true }, rates)
  assert.ok(cost.attempts[0].gaps.includes('unknown model'))
  assert.equal(cost.totals.estimate, null)
  assert.equal(cost.totals.reported.USD, '0.6')
  a.record.model = model
  assert.deepEqual(await linkUsage('two', a), { kind: 'newAttempt' })
}

test('a replacement host recovers one attributed ticket charge and preserves unknown models and denials', async t => {
  await afterReopening(t)
  await withoutEvidence(t)
})
