import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { reconcileTicket } from '@aiur/group-tickets/reconcile'
import { mayDispatchRepair, reviewPass } from '@aiur/group-triggers/review'
import { advance } from '@aiur/group-workflow/graph'
import { resumeStep } from '@aiur/group-workflow/instance'
import { deliver } from '@aiur/message-delivery/receipts'

const project = { repoId: '7', scope: 'game', ref: '42', generation: 'one' }
const pull = { id: '8', head: 'H1', base: 'B' }, grant = { ...project, actor: 'writer', claimGeneration: '5' }
const steps = [{ id: 'make', kind: 'work', by: { id: 'writer', family: 'A' }, needs: [], instructions: 'build', retries: 0 }]
const available = new Set(['writer']), { definition } = advance({ steps, available })
const pause = { actor: 'owner', version: '1', reason: 'wait' }

// Real here: processes, kills, SQLite files and locks, and the installed packages. Simulated: the ticket facts, the clock, the
// writer, its endpoint and every wake. No shipped endpoint is known to give the promise that this one gives.
const destination = { recipient: 'writer', account: 'team', session: 'session-W1', targetAttempt: 'W1', route: 'local' }
const promise = 'one wake for each saved message', owner = 'lead'

function locking(db) {
  return use => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = use()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
function saving(db) {
  db.exec('CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, value BLOB)')
  return {
    get(id) {
      const row = db.prepare('SELECT value FROM saved WHERE id = ?').get(id)
      return row && deserialize(row.value)
    },
    save(id, value) { db.prepare('REPLACE INTO saved VALUES (?,?)').run(id, serialize(value)) },
  }
}

// The writer's endpoint has a file and a lock of its own. It alone decides whether a message can still arrive, and keeps it once.
function openEndpoint(root, timeout) {
  const db = new DatabaseSync(join(root, 'endpoint.sqlite'), { timeout }), locked = locking(db), { get, save } = saving(db)
  db.exec('CREATE TABLE IF NOT EXISTS inbox (id TEXT PRIMARY KEY, direction BLOB, kind TEXT, atMs INTEGER, turn TEXT); CREATE TABLE IF NOT EXISTS wakes (id TEXT, turn TEXT)')
  const find = id => db.prepare('SELECT * FROM inbox WHERE id = ?').get(id)
  return {
    db, get, save, write: (id, value) => locked(() => save(id, value)),
    /** Ask for one exact message. An accepted one gets its first answer again, whatever happened since. */
    accept: (direction, nowMs, at = () => {}) => locked(() => {
      const kept = find(direction.messageId), seat = get('seat')
      if (kept && !isDeepStrictEqual(deserialize(kept.direction), direction)) return 'another message'
      if (kept && !get('forgets')) return 'kept'
      if (Object.keys(destination).some(name => seat[name] !== direction[name])) return 'moved'
      if (seat.closed || nowMs >= seat.openUntilMs) return 'closed'
      at('checked')
      db.prepare('INSERT OR IGNORE INTO inbox VALUES (?,?,?,?,NULL)').run(direction.messageId, serialize(direction), 'delivered', nowMs)
      db.prepare('INSERT INTO wakes VALUES (?,NULL)').run(direction.messageId)
      at('written')
      return 'accepted'
    }),
    /** What this endpoint can prove about one message. No row proves nothing. */
    facts(id) {
      const row = find(id), key = row && deserialize(row.direction)
      if (!row || get('forgets')) return []
      return [{ key, kind: row.kind, atMs: row.atMs }, ...(row.turn ? [{ key, kind: 'consumed', turn: row.turn, atMs: row.atMs }] : [])]
    },
    /** The writer takes one turn for each wake and reads its message. */
    read: () => locked(() => {
      for (const { rowid, id } of db.prepare('SELECT rowid, id FROM wakes WHERE turn IS NULL').all()) {
        db.prepare('UPDATE wakes SET turn = ? WHERE rowid = ?').run('turn-' + rowid, rowid)
        db.prepare('UPDATE inbox SET turn = coalesce(turn, ?) WHERE id = ?').run('turn-' + rowid, id)
      }
    }),
  }
}

// Every caller opens the same files. One write lock covers each decision and what it saves.
function open(root, timeout = 5000) {
  const db = new DatabaseSync(join(root, 'host.sqlite'), { timeout }), runner = new DatabaseSync(join(root, 'runner.sqlite'), { timeout })
  const locked = locking(db), { get, save } = saving(db), endpoint = openEndpoint(root, timeout)
  const change = (id, edit) => locked(() => {
    const value = get(id), result = edit(value)
    save(id, value)
    return result
  })
  return { db, get, save, locked, change, runner, endpoint, [Symbol.dispose]() { db.close(); runner.close(); endpoint.db.close() } }
}

// A parked writer has one posted finding, and Tickets has saved its notice.
function create(t) {
  const root = mkdtempSync(join(tmpdir(), 'aiur-lost-wake-'))
  t.after(() => rmSync(root, { recursive: true }))
  const ticket = {
    ...project, revision: '1', atMs: 10, attempt: 'W1', publishedHead: 'H1',
    wait: { id: 'park', attempt: 'W1', claimGeneration: '5' }, holds: {}, notifications: new Map(), receipts: new Map(),
    evidence: {
      complete: true, closed: false, ready: true, automatic: false, confirmedLaunch: true, owner: 'self', granted: true,
      competingOffer: false, attempt: 'waiting', labels: [], children: [], proof: null,
      steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }],
      prs: [{ ...pull, state: 'review', contribution: 'work', finding: { ...pull, contribution: 'work', step: 'make', revision: 'F1', actionable: true, handled: false } }],
    },
  }
  const writer = { ...grant, actions: ['repair'], expiresAtMs: 90 }, target = { attempt: 'W1', wait: 'park', finding: 'F1' }
  const { notification } = reconcileTicket({ ...grant, kind: 'wake', pull, ...target }, { transact: (_, apply) => apply(ticket, writer, '2') })
  assert.ok(notification)
  using host = open(root)
  host.save('view', { enabled: true, complete: true, ticket, writer, review: null, reviewer: null })
  host.save('ledger', { observations: new Map(), receipts: new Map() })
  host.save('run', { id: notification, version: 0, definition, attempts: {} })
  host.save('clock', 10)
  host.save('messages', new Map())
  host.save('dispatches', 0)
  host.endpoint.write('seat', { ...destination, openUntilMs: 40 })
  host.endpoint.write('promise', promise)
  return { root, signal: { ...project, kind: 'repair', origin: 'hook', signalId: 'hook-1', pull, step: 'make', notification, ...target } }
}

// The saved offer fixes the whole booking, so a later caller rebuilds exactly the first one.
function booking(runner, child, deadlineMs) {
  const coordinated = { work: project.ref, generation: grant.claimGeneration, child }
  const intent = { key: child, intentDigest: 'repair', coordinated }, { attempt } = reserveAttempt(intent, runner)
  assert.ok(attempt)
  const binding = { attempt, payload: { inputHash: 'repair', revision: pull.head, limitRef: 'offline', deadlineMs } }
  const state = () => inspectAdmission(intent, runner, binding)
  return { attempt, state, book: () => reserveAttempt(intent, runner, { ...binding,
    grant: { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear: true } }) }
}

// One pass of one caller. at() names each point where it can die or wait.
async function pass(root, signal, { at = () => {}, missing, loose, session = destination.session } = {}) {
  using host = open(root)
  const { runner } = host, endpoint = missing ? undefined : host.endpoint, last = () => host.get('run').attempts.make?.at(-1)
  const { status, receipt } = await reviewPass(signal, {
    booksRepairOnce: true,
    transact: (_, apply) => host.change('ledger', ledger => apply(ledger, host.get('view'))),
    async admit({ key }, recheck) {
      if (!recheck(host.get('view'))) return last() ? null : 'refused'
      const offer = await resumeStep({ steps, available, step: 'make', nowMs: host.get('clock'), deadlineMs: 50 }, {
        async load() { return host.get('run') },
        async commit(next, expected) { return host.change('run', run => run.version === expected && !!Object.assign(run, next)) },
        async mayStart() { return recheck(host.get('view')) },
        async lookup(child) {
          return { key: child, state: booking(runner, child, last().deadlineMs).state() === 'reserved' ? 'notStarted' : 'unknown' }
        },
      })
      return offer.key ? host.locked(() => {
        if (!recheck(host.get('view'))) return null
        const { attempt, state, book } = booking(runner, offer.key, offer.deadlineMs)
        if (state() === 'reserved' && host.get('clock') >= offer.deadlineMs) return null
        if (book().attempt !== attempt) return null
        at('booked')
        return { key, attempt }
      }) : null
    },
    async lookup(key) {
      const offer = last(), found = offer && booking(runner, offer.key, offer.deadlineMs)
      return found?.state() === 'admitted' ? { key, attempt: found.attempt } : null
    },
  })
  if (!receipt) return { status }
  at('admitted')
  const key = { source: 'repo-7', channel: 'review', messageId: JSON.stringify([receipt.key, signal.finding]), digest: 'F1',
    ...destination, session, addressed: true, fromAgent: true }
  const allowed = () => mayDispatchRepair(signal, receipt, host.get('view'), host.get('ledger'))

  // Message Delivery gives the send order once, when it saves the message. Later calls only add what the endpoint can prove.
  const tell = operation => {
    const observations = endpoint?.facts(key.messageId) ?? []
    return deliver({ ...key, operation, settingsRevision: 3 }, {
      transact: (_, __, decide) => host.change('messages', box => {
        const saved = box.get(key.messageId)
        const step = decide({
          lookup: saved ? 'existing' : 'first', saved, origin: key, current: key, nowMs: host.get('clock'), readByMs: 30, readUntilMs: 400, hold: false,
          target: 'idle', observations, event: { attention: 'immediate', revision: 3 }, sendUntilMs: allowed() ? 40 : undefined,
          settings: { channel: key.channel, listener: key.recipient, revision: 2, mode: 'sync', locked: true },
          adapter: { verified: true, ping: true, queue: true, wake: true, steer: false },
        })
        if (step.save) box.set(key.messageId, step.save)
        if (step.dispatch) host.save('dispatches', host.get('dispatches') + 1)
        return step.result
      }),
    })
  }
  const told = tell('dispatch')
  at('reserved')
  // The saved message is offered, never one that this caller made. The last check and the answer share the host's lock.
  // A pause is saved before both or after both. The endpoint then checks its own facts under its own lock.
  const offer = () => {
    const saved = host.get('messages').get(key.messageId)
    if (typeof told === 'string' || !saved?.issued || saved.status.receipt !== 'unknown' || !allowed()) return
    if (loose) at('checked')
    return endpoint.accept(saved.key, host.get('clock'), loose ? undefined : at)
  }
  if (endpoint?.get('promise') === promise) loose ? offer() : host.locked(offer)
  at('accepted')
  const now = tell('reconcile'), known = now.receipt ?? now
  return { status, receipt: known, ...(known === 'unknown' && { owner }) }
}

// This file runs itself as a separate caller that dies at one point, or waits there until its parent says go.
if (process.argv[2] === 'caller') {
  const { root, signal, cut, stop, gate, ...options } = JSON.parse(process.argv[3])
  const result = await pass(root, signal, { ...options, at(point) {
    if (point === cut) process.kill(process.pid, 'SIGKILL')
    if (point !== stop) return
    writeSync(1, 'waiting\n')
    // This wait also keeps a lock. If the parent is gone, the time limit of this process ends it.
    while (!existsSync(gate)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
  } })
  writeSync(1, JSON.stringify(result))
  process.exit()
}

let gates = 0
function caller(input) {
  const gate = join(input.root, 'go-' + gates++)
  const child = spawn(process.execPath, [import.meta.filename, 'caller', JSON.stringify({ ...input, gate })],
    { stdio: ['ignore', 'pipe', 'inherit'], timeout: 15_000, killSignal: 'SIGTERM' })
  let output = ''
  const ready = new Promise(go => child.stdout.on('data', text => { output += text; go() }))
  const ended = new Promise((done, fail) => child.once('error', fail).once('close', (code, cut) => done(cut ?? (code || JSON.parse(output.split('\n').at(-1))))))
  return { ready: Promise.race([ready, ended]), ended, go: () => writeFileSync(gate, '') }
}

const sweep = (signal, n = 9) => ({ ...signal, origin: 'sweep', signalId: 'sweep-' + n })
const pausing = (host, on = true) => host.change('view', ({ ticket }) => { ticket.holds = on ? { pause } : {} })

// Each number comes from its own place: the order that Message Delivery gave, the endpoint's wakes, and the writer's turns.
function counts(host) {
  const wakes = host.endpoint.db.prepare('SELECT turn FROM wakes').all()
  const booked = host.runner.prepare('SELECT 1 FROM attempts WHERE binding IS NOT NULL').all().length
  return { booked, messages: host.get('messages').size, dispatches: host.get('dispatches'), wakes: wakes.length, reads: wakes.filter(row => row.turn).length }
}
const one = { booked: 1, messages: 1, dispatches: 1, wakes: 1, reads: 0 }, none = { ...one, wakes: 0 }
const unknown = { status: 'recovered', receipt: 'unknown', owner }, arrived = { status: 'recovered', receipt: 'delivered' }

const message = host => [...host.get('messages').values()][0]

async function dead(t, cut, options, prepare = () => {}) {
  const made = create(t), { root, signal } = made
  { using host = open(root); prepare(host) }
  assert.equal(await caller({ root, signal, cut, ...options }).ended, 'SIGKILL', cut)
  return { ...made, again: (options, n) => pass(root, sweep(signal, n), options) }
}

// A caller dies at each point. The next one finishes the same message, and later ones add nothing.
async function killed(t) {
  await Promise.all(['booked', 'admitted', 'reserved', 'checked', 'written', 'accepted'].map(async cut => {
    const { root, again } = await dead(t, cut)
    using host = open(root)
    const before = { booked: { ...none, messages: 0, dispatches: 0 }, admitted: { ...none, messages: 0, dispatches: 0 }, accepted: one }[cut] ?? none
    assert.deepEqual(counts(host), before, cut)
    assert.deepEqual(await again(), arrived, cut)
    assert.deepEqual(counts(host), one, cut)
    host.endpoint.read()
    for (const n of [1, 2]) assert.deepEqual(await again({}, n), { status: 'recovered', receipt: 'consumed' }, cut)
    assert.deepEqual(counts(host), { ...one, reads: 1 }, cut)
  }))
  // Control: an endpoint that gives the promise and breaks it wakes the writer twice. It can look up nothing either.
  const { root, again } = await dead(t, 'accepted', {}, host => host.endpoint.write('forgets', true))
  using host = open(root)
  assert.deepEqual(await again(), unknown)
  host.endpoint.read()
  assert.deepEqual(counts(host), { ...one, wakes: 2, reads: 2 })
}

// Without proof the message stays unknown, nobody is woken, and an answer about the message names its owner. Only a fact that
// comes back changes that.
async function refused(t) {
  const seat = (host, change) => host.endpoint.write('seat', { ...host.endpoint.get('seat'), ...change })
  for (const [name, change, undo, options] of [
    ['no endpoint', () => {}, () => {}, { missing: true }],
    ['an endpoint without the promise', host => host.endpoint.write('promise', 'best effort'), host => host.endpoint.write('promise', promise)],
    ['another session has the seat', host => seat(host, { session: 'session-W2' }), host => seat(host, destination)],
    ['another writer has the seat', host => seat(host, { recipient: 'other', targetAttempt: 'W2' }), host => seat(host, destination)],
    ['the endpoint is closed', host => seat(host, { closed: true })],
    ['the time to send has passed', host => host.save('clock', 40)],
    ['the work is paused', host => pausing(host), host => pausing(host, false)],
    ['the work is canceled', host => host.change('view', ({ ticket }) => { ticket.evidence.closed = true })],
    ['the right to repair is gone', host => host.change('view', ({ writer }) => { writer.actions = [] })],
  ]) {
    const { root, again } = await dead(t, 'reserved')
    using host = open(root)
    change(host)
    for (const n of [1, 2]) {
      const { receipt, ...rest } = await again(options, n)
      // While the work itself is held, the pass ends before it looks at the message.
      assert.ok(rest.status === 'held' ? receipt === undefined : receipt === 'unknown' && rest.owner === owner, name + JSON.stringify(rest))
    }
    assert.deepEqual([counts(host), message(host).status.receipt], [none, 'unknown'], name)
    if (!undo) continue
    undo(host)
    assert.deepEqual([await again(), counts(host)], [arrived, one], name)
  }
}

// Nobody can put another message or another writer in the place of the saved one.
async function replaced(t) {
  const { root, again } = await dead(t, 'reserved')
  using host = open(root)
  assert.equal((await again({ session: 'session-W2' })).receipt, 'conflict')
  assert.deepEqual(counts(host), none)
  assert.deepEqual(await again(), arrived)
  const { key } = message(host), { endpoint } = host
  for (const change of [{ digest: 'F2' }, { session: 'session-W2' }, { recipient: 'other' }]) assert.equal(endpoint.accept({ ...key, ...change }, 10), 'another message')
  endpoint.write('seat', { ...destination, session: 'session-W2', openUntilMs: 40 })
  assert.equal(endpoint.accept(key, 90), 'kept')
  assert.deepEqual(counts(host), one)
  // Another message has its own single wake.
  const other = { ...key, messageId: 'other', session: 'session-W2' }
  assert.deepEqual([1, 2].map(() => endpoint.accept(other, 10)), ['accepted', 'kept'])
  assert.deepEqual(counts(host), { ...one, wakes: 2 })
  // A failed wake is final.
  const lost = await dead(t, 'accepted')
  using failed = open(lost.root)
  failed.endpoint.db.exec("UPDATE inbox SET kind = 'failed'")
  for (const n of [1, 2]) assert.deepEqual(await lost.again({}, n), { status: 'recovered', receipt: 'failed' })
  // That holds also if the endpoint has lost its own record since.
  failed.endpoint.write('forgets', true)
  assert.equal((await lost.again({}, 3)).receipt, 'failed')
  assert.deepEqual(counts(failed), one)
}

// The first caller is only slow. It goes on after another one finished, or after the facts changed.
async function late(t) {
  for (const [name, change, wakes] of [
    ['finished', async again => assert.deepEqual(await again(), arrived), 1], ['paused', (_, host) => pausing(host), 0],
    ['expired', (_, host) => host.save('clock', 40), 0], ['moved', (_, host) => host.endpoint.write('seat', { ...destination, session: 'session-W2', openUntilMs: 40 }), 0],
  ]) {
    const { root, signal } = create(t)
    using host = open(root)
    const first = caller({ root, signal, stop: 'reserved' })
    await first.ready
    await change(options => pass(root, sweep(signal), options), host)
    first.go()
    assert.deepEqual(await first.ended, wakes ? { ...arrived, status: 'accepted' } : { ...unknown, status: 'accepted' }, name)
    assert.deepEqual(counts(host), { ...one, wakes }, name)
  }
}

// Four callers find the same saved message and go on together.
async function racing(t) {
  const { root, signal } = await dead(t, 'reserved')
  using host = open(root)
  const racers = [1, 2, 3, 4].map(n => caller({ root, signal: sweep(signal, n), stop: 'reserved' }))
  await Promise.all(racers.map(racer => racer.ready))
  for (const racer of racers) racer.go()
  for (const end of await Promise.all(racers.map(racer => racer.ended))) assert.deepEqual(end, arrived)
  assert.deepEqual(counts(host), one)
}

// The caller waits between the last check and the wake. Nobody can save a pause or another seat there.
async function guarded(t) {
  for (const loose of [false, true]) {
    const { root, signal } = await dead(t, 'reserved')
    using host = open(root, 0)
    const next = caller({ root, signal: sweep(signal), stop: 'checked', loose })
    await next.ready
    const before = counts(host), busy = /database is locked/
    if (loose) pausing(host)
    else for (const change of [() => pausing(host), () => host.endpoint.write('seat', {})]) assert.throws(change, busy)
    assert.deepEqual(before, none)
    next.go()
    assert.deepEqual(await next.ended, arrived)
    // Control: without the lock, the wake goes out although the pause was saved first.
    assert.deepEqual([counts(host), Object.keys(host.get('view').ticket.holds)], [one, loose ? ['pause'] : []])
    if (!loose) pausing(host)
  }
}

// The caller waits for a lock while a pause or another seat is saved under it. So it has to check after the wait, not before.
// A slow machine can only hide an early check here. It cannot fail a right one.
async function queued(t) {
  for (const where of ['host', 'endpoint']) {
    const { root, signal } = await dead(t, 'reserved')
    using host = open(root)
    const next = caller({ root, signal: sweep(signal), stop: 'reserved' }), { db, save } = where === 'host' ? host : host.endpoint
    await next.ready
    db.exec('BEGIN IMMEDIATE')
    next.go()
    await new Promise(done => setTimeout(done, 500))
    if (where === 'host') {
      const view = host.get('view')
      view.ticket.holds = { pause }
      save('view', view)
    } else save('seat', { ...destination, session: 'session-W2', openUntilMs: 40 })
    db.exec('COMMIT')
    assert.deepEqual([await next.ended, counts(host)], [unknown, none], where)
  }
}

test('a wake that was lost after its message was saved goes out once, only at an endpoint that keeps it once', async t => {
  await Promise.all([killed, refused, replaced, late, racing, guarded, queued].map(part => part(t)))
})
