import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { promisify } from 'node:util'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { trackTurns, turnPause } from '@aiur/group-runner/pause'
import { openSession } from '@aiur/group-runner/session'
import { sessionStore } from '@aiur/group-runner/store'
import { reconcileTicket } from '@aiur/group-tickets/reconcile'

// Installed owners, real files and separate client processes. Simulated: the receiver, claim ownership, access and the clock.
// A receiver kept in its own file shows Runner's rule only. No live client is known to interrupt and resume this way.
const scope = { work: '42', generation: '5', child: 'build' }

function connect(file, mode) {
  const db = new DatabaseSync(file, { timeout: 5000 })
  return { db, sessions: { ...sessionStore(db, mode), owns: (_, generation) => generation === '5' } }
}

/** The receiver keeps the one turn that it accepted, under its own name, and the effect of each operation. `lose` says what its transport drops. */
function receiver(file, lose) {
  const db = new DatabaseSync(file, { timeout: 5000 })
  db.exec(`CREATE TABLE IF NOT EXISTS live (target TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS calls (operation TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS applied (operation TEXT PRIMARY KEY, target TEXT NOT NULL, state TEXT NOT NULL) STRICT`)
  const now = () => db.prepare('SELECT target FROM live').get()?.target
  const apply = (state, { target, operation }) => {
    db.prepare('INSERT INTO calls VALUES (?)').run(operation)
    if (lose === 'command') return
    assert.deepEqual(JSON.parse(now()), target)
    db.prepare('INSERT INTO applied VALUES (?, ?, ?)').run(operation, JSON.stringify(target), state)
    throw Error('Reply lost')
  }
  return {
    begin: sent => { db.exec('DELETE FROM live'); db.prepare('INSERT INTO live VALUES (?)').run(JSON.stringify({ ...sent, accepted: randomUUID() })) },
    calls: () => db.prepare('SELECT operation FROM calls ORDER BY rowid').all().map(row => row.operation),
    land: (operation, target, state) => db.prepare('INSERT OR REPLACE INTO applied VALUES (?, ?, ?)')
      .run(operation, JSON.stringify(target), state),
    close: () => db.close(),
    control: {
      async accepted() { return JSON.parse(now()) },
      async supports(target) { return now() === JSON.stringify(target) ? { target, interrupt: true, resume: true } : undefined },
      async interrupt(command) { apply('paused', command) },
      async resume(command) { apply('running', command) },
      async observe(_, operation) {
        const row = db.prepare('SELECT target, state FROM applied WHERE operation=?').get(operation)
        return row && { target: JSON.parse(row.target), operation, state: row.state }
      },
    },
  }
}

async function client([folder, lose, access, action, ...args]) {
  const host = connect(join(folder, 'owner.db')), peer = receiver(join(folder, 'receiver.db'), lose)
  const turns = turnPause({ ...host, control: peer.control, now: () => 100, access: () => access })
  const [target, ...operations] = args
  console.log(JSON.stringify(await turns[action](JSON.parse(target), ...operations)))
  host.db.close()
  peer.close()
}

function holdTicket() {
  const target = { scope: 'repo', ref: '42', generation: 'g', actor: 'operator' }
  const evidence = { complete: true, closed: false, confirmedLaunch: true, attempt: 'running', owner: 'self', ready: true,
    automatic: true, granted: true, competingOffer: false, labels: [], children: [], proof: null,
    steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }], prs: [] }
  const ticket = { ...target, attempt: 'writer', revision: 'r1', atMs: 100, publishedHead: null, evidence,
    holds: {}, receipts: new Map(), notifications: new Map() }
  const grant = { ...target, actions: ['pause'], expiresAtMs: 500 }
  const { status, view } = reconcileTicket({ ...target, kind: 'pause', key: 'hold', revision: 'r1', reason: 'operator' },
    { transact: (_, apply) => apply(ticket, grant, 'r2') })
  return { status, held: view?.held }
}

async function exercise(interrupted) {
  const folder = mkdtempSync(join(tmpdir(), 'turn-pause-'))
  const owner = connect(join(folder, 'owner.db'), 'create'), peer = receiver(join(folder, 'receiver.db'))
  const run = promisify(execFile)
  const ask = async (action, operations = [], { lose = 'reply', access = 'control', target = live } = {}) => JSON.parse((await run(
    process.execPath, [import.meta.filename, '--client', folder, lose, access, action, JSON.stringify(target), ...operations],
    { env: {}, timeout: 20_000 })).stdout)
  let live, old, refuse = false, finish
  try {
    const intent = { key: 'build-42', intentDigest: 'approved', coordinated: scope }
    const { attempt } = reserveAttempt(intent, owner.db)
    const payload = { inputHash: 'input', revision: 'H1', deadlineMs: 500, limitRef: 'offline' }
    const grant = { ...scope, attempt, owned: true, holdsClear: true, host: true, spend: true }
    assert.equal(reserveAttempt(intent, owner.db, { attempt, payload, grant }).admitted, true)
    const begun = Promise.withResolvers()
    const saved = () => owner.sessions.transact(attempt, state => ({ result: state }))
    const provider = {
      // The receiver refuses after Runner has counted the turn and before it is sent.
      get unsupported() {
        if (!refuse || !saved().turnOpen) return []
        refuse = false
        old = { attempt, scope, worker: saved().handle, session: 'session', turn: saved().turns, accepted: 'guess' }
        return ['guides', 'generation']
      },
      async open() { return 'session' }, async find() { return 'session' },
      async restrict(session, rules) { return { ...rules, session, role: 'code', model: 'test', revision: 'H1' } },
      async receipts() { return [] }, async deliver() { assert.fail('No guides') },
      turn(_, __, { sent }) {
        peer.begin(sent)
        begun.resolve()
        return new Promise(resolve => { finish = () => resolve({ output: 'done', spent: '1' }) })
      },
    }
    const session = await openSession({
      binding: { attempt, generation: '5', route: 'local', account: 'owner', model: 'test', role: 'code' },
      step: 'build', revision: 'H1', required: [], optional: [], maxGuideBytes: 0, hosted: false, progressIntervalMs: 0,
      tools: { required: [], permitted: [] }, limits: { turns: 1, callsPerTurn: 1, deadlineMs: 500, spendCap: 'offline' },
    }, trackTurns(provider, owner), owner.sessions, () => 100)
    assert.equal(session.kind, 'ready')
    if (interrupted) {
      refuse = true
      assert.deepEqual(await session.turn('never sent'), { kind: 'stopped', reason: 'receiver' })
      assert.deepEqual(await ask('pause', ['p0'], { target: old }), { kind: 'unsupported' })
    }
    const reply = session.turn('work')
    await begun.promise
    const found = await ask('find', [], { target: attempt, access: 'status' })
    assert.equal(found.kind, 'accepted')
    live = found.target
    const before = saved()

    if (interrupted) {
      // The ticket is held and the turn goes on. Reading it says so.
      assert.deepEqual(holdTicket(), { status: 'applied', held: true })
      assert.deepEqual(await ask('read', [], { access: 'status' }), { kind: 'unpaused' })
      assert.deepEqual(await ask('pause', ['p1'], { access: 'status' }), { kind: 'denied' })
      assert.deepEqual(await ask('pause', ['p1'], { target: { ...live, turn: 2 } }), { kind: 'unsupported' })
      // Runner names the undone turn and this one the same. The old request still leaves this one alone.
      assert.deepEqual({ ...old, accepted: live.accepted }, live)
      assert.deepEqual(await ask('pause', ['p0'], { target: old }), { kind: 'stale' })
      assert.deepEqual(peer.calls(), [])

      const both = await Promise.all([ask('pause', ['p1']), ask('pause', ['p1'])])
      for (const { kind } of both) assert(['pausing', 'paused'].includes(kind), kind)
      assert.deepEqual(await ask('read', [], { access: 'status' }), { kind: 'paused', pause: 'p1' })
      assert.deepEqual([peer.calls(), saved()], [['p1'], before])
      assert.deepEqual(await session.turn('more'), { kind: 'stopped', reason: 'busy' })

      // Counterexample. A caller that checks only the operation would accept the pause of another turn.
      peer.land('p1', { ...live, turn: 2 }, 'paused')
      assert.equal((await peer.control.observe(live, 'p1')).state, 'paused')
      assert.deepEqual(await ask('read'), { kind: 'uncertain' })
      peer.land('p1', live, 'paused')
      assert.deepEqual(await ask('read'), { kind: 'paused', pause: 'p1' })

      // The resume is delayed. Another client finds it pending and sends nothing again.
      assert.deepEqual(await ask('resume', ['p1', 'r1'], { lose: 'command' }), { kind: 'resuming', pause: 'p1', resume: 'r1' })
      assert.deepEqual(await ask('resume', ['p1', 'r1']), { kind: 'resuming', pause: 'p1', resume: 'r1' })
      assert.deepEqual(peer.calls(), ['p1', 'r1'])
      peer.land('r1', live, 'running')
      assert.deepEqual(await ask('read'), { kind: 'unpaused' })
      assert.deepEqual(peer.calls(), ['p1', 'r1'])
    }
    finish()
    assert.deepEqual(await reply, { kind: 'done', output: 'done' })
    assert.deepEqual(await ask('read'), { kind: 'ended' })
    const { handle, binding, ...rest } = saved()
    assert.deepEqual([handle, binding.attempt], [live.worker, attempt])
    return rest
  } finally {
    owner.db.close()
    peer.close()
    rmSync(folder, { recursive: true, force: true })
  }
}

if (process.argv[2] === '--client') await client(process.argv.slice(3))
else {
test('Separate clients pause one exact Runner turn once, and a ticket hold never reads as that pause', async () => {
  assert.deepEqual(await exercise(true), await exercise(false))
})
}
