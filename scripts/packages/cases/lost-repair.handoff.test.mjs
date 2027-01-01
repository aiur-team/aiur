import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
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

// Every caller opens the same files. One write lock covers each decision and what it saves.
function open(root) {
  const db = new DatabaseSync(join(root, 'host.sqlite'), { timeout: 5000 })
  const runner = new DatabaseSync(join(root, 'runner.sqlite'), { timeout: 5000 })
  db.exec('CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, value BLOB)')
  const get = id => {
    const row = db.prepare('SELECT value FROM saved WHERE id = ?').get(id)
    return row && deserialize(row.value)
  }
  const save = (id, value) => db.prepare('REPLACE INTO saved VALUES (?,?)').run(id, serialize(value))
  function locked(use) {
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
  const change = (id, edit) => locked(() => {
    const value = get(id), result = edit(value)
    save(id, value)
    return result
  })
  return { get, save, locked, change, runner, [Symbol.dispose]() { db.close(); runner.close() } }
}

// A parked writer has one posted finding, and Tickets has saved its notice.
function create(t) {
  const root = mkdtempSync(join(tmpdir(), 'aiur-lost-repair-'))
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
  host.save('wakes', [])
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
async function pass(root, signal, { deadlineMs = 50, once = true, own, at = () => {} } = {}) {
  using host = open(root)
  const { runner } = host, last = () => host.get('run').attempts.make?.at(-1)
  const result = await reviewPass(signal, {
    booksRepairOnce: once,
    transact: (_, apply) => host.change('ledger', ledger => apply(ledger, host.get('view'))),
    async admit({ key }, recheck) {
      await at('started')
      if (!recheck(host.get('view'))) return last() ? null : 'refused'
      const offer = await resumeStep({ steps, available, step: 'make', nowMs: host.get('clock'), deadlineMs }, {
        async load() { return host.get('run') },
        async commit(next, expected) { return host.change('run', run => run.version === expected && !!Object.assign(run, next)) },
        async mayStart() { return recheck(host.get('view')) },
        async lookup(child) {
          return { key: child, state: booking(runner, child, last().deadlineMs).state() === 'reserved' ? 'notStarted' : 'unknown' }
        },
      })
      if (!offer.key) return null
      await at('offered')
      // A pause or the saved deadline cannot fall between this last check and the booking.
      return host.locked(() => {
        if (!recheck(host.get('view'))) return null
        const { attempt, state, book } = booking(runner, offer.key, own ? deadlineMs : offer.deadlineMs)
        if (state() === 'reserved' && host.get('clock') >= offer.deadlineMs) return null
        if (book().attempt !== attempt) return null
        at('booked')
        return { key, attempt }
      })
    },
    async lookup(key) {
      const offer = last(), found = offer && booking(runner, offer.key, offer.deadlineMs)
      return found?.state() === 'admitted' ? { key, attempt: found.attempt } : null
    },
  })
  if (result.receipt) {
    await at('admitted')
    if (send(host, signal, result.receipt)) {
      await at('reserved')
      host.change('wakes', wakes => wakes.push(signal.finding))
    }
  }
  return result.status
}

// Message Delivery decides and saves once. Only that caller wakes the writer.
function send(host, signal, receipt) {
  const key = { source: 'repo-7', channel: 'review', messageId: JSON.stringify([receipt.key, signal.finding]), digest: 'F1',
    recipient: grant.actor, account: 'team', session: 'session-W1', targetAttempt: 'W1', route: 'local', addressed: true, fromAgent: true }
  let action
  deliver({ ...key, operation: 'dispatch', settingsRevision: 3 }, {
    transact: (_, __, decide) => host.change('messages', box => {
      const saved = box.get(key.messageId), allowed = mayDispatchRepair(signal, receipt, host.get('view'), host.get('ledger'))
      const step = decide({
        lookup: saved ? 'existing' : 'first', saved, origin: key, current: key, nowMs: 10, readByMs: 30, readUntilMs: 40, hold: false,
        target: 'idle', observations: [], event: { attention: 'immediate', revision: 3 }, sendUntilMs: allowed ? 40 : undefined,
        settings: { channel: key.channel, listener: key.recipient, revision: 2, mode: 'sync', locked: true },
        adapter: { verified: true, ping: true, queue: true, wake: true, steer: false },
      })
      if (step.save) box.set(key.messageId, step.save)
      action = step.dispatch
      return step.result
    }),
  })
  return action
}

// This file runs itself as a separate caller that dies at one point, or waits there until its parent says go.
if (process.argv[2] === 'caller') {
  const { root, signal, cut, stop, ...options } = JSON.parse(process.argv[3])
  const status = await pass(root, signal, { ...options, at(point) {
    if (point === cut) process.kill(process.pid, 'SIGKILL')
    if (point === stop) return new Promise(go => {
      process.stdin.once('data', go).once('end', () => process.exit(1))
      process.stdout.write('waiting\n')
    })
  } })
  await new Promise(done => process.stdout.write(status, done))
  process.exit()
}

function caller(input) {
  const child = spawn(process.execPath, [import.meta.filename, 'caller', JSON.stringify(input)],
    { stdio: ['pipe', 'pipe', 'inherit'], timeout: 10_000, killSignal: 'SIGTERM' })
  child.stdin.on('error', () => {}) // A racer that lost may already have left.
  let output = ''
  const ready = new Promise(go => child.stdout.on('data', text => { output += text; go() }))
  const ended = new Promise((done, fail) => child.once('error', fail).once('close', (code, cut) => done(cut ?? (code || output.split('\n').at(-1)))))
  return { ready: Promise.race([ready, ended]), ended, go: () => child.stdin.end('go') }
}

const sweep = signal => ({ ...signal, origin: 'sweep', signalId: 'sweep-9' })
const hold = (host, on) => host.change('view', ({ ticket }) => { ticket.holds = on ? { pause } : {} })

// Count the bookings in Runner's own file, and compare them with the terms that were saved first.
function outcome(host) {
  const offers = (host.get('run').attempts.make ?? []).map(row => row.deadlineMs)
  const rows = host.runner.prepare("SELECT 1 FROM sqlite_master WHERE name = 'attempts'").get()
    ? host.runner.prepare('SELECT binding FROM attempts WHERE binding IS NOT NULL').all().length : 0
  return { offers, booked: rows, wakes: host.get('wakes').length, unresolved: [...host.get('ledger').receipts.values()].filter(row => !row.receipt).length }
}

// A sweep finishes a repair whose caller was killed, once and on the first saved terms.
async function killed(t) {
  const once = { booked: 1, wakes: 1, unresolved: 0 }, none = { booked: 0, wakes: 0, unresolved: 1 }
  for (const [cut, options, status, expected] of [
    ['started', {}, 'accepted', { offers: [70], ...once }], ['offered', {}, 'accepted', { offers: [50], ...once }],
    ['booked', {}, 'recovered', { offers: [50], ...once }], ['admitted', {}, 'recovered', { offers: [50], ...once }],
    // Without the promise the wake stays lost, even if nothing was booked.
    ['started', { once: false }, 'pending', { offers: [], ...none }], ['offered', { once: false }, 'pending', { offers: [50], ...none }],
    ['offered', { clock: 50 }, 'pending', { offers: [50], ...none }],
    // The next caller dies too. Control: if it booked on terms of its own, nobody finds that booking.
    ['offered', { next: {} }, 'recovered', { offers: [50], ...once }],
    ['offered', { next: { own: true } }, 'pending', { offers: [50], booked: 1, wakes: 0, unresolved: 1 }],
    // A saved message whose wake was lost stays with its owner.
    ['reserved', {}, 'recovered', { offers: [50], booked: 1, wakes: 0, unresolved: 0 }],
  ]) {
    const { root, signal } = create(t), name = cut + ' ' + JSON.stringify(options), { clock = 10, next, ...rest } = options
    using host = open(root)
    assert.equal(await caller({ root, signal, cut }).ended, 'SIGKILL', name)
    if (next) assert.equal(await caller({ root, signal: sweep(signal), cut: 'booked', deadlineMs: 70, ...next }).ended, 'SIGKILL', name)
    const before = outcome(host)
    hold(host, true)
    assert.equal(await pass(root, sweep(signal), { deadlineMs: 70, ...rest }), 'held', name)
    assert.deepEqual(outcome(host), before, name)
    hold(host, false)
    host.save('clock', clock)
    assert.equal(await pass(root, sweep(signal), { deadlineMs: 70, ...rest }), status, name)
    assert.deepEqual(outcome(host), expected, name)
    await pass(root, sweep(signal), { deadlineMs: 90, ...rest })
    assert.deepEqual(outcome(host), expected, name)
  }
}

// The first caller resumes after another one finished, after a pause or after its deadline.
async function late(t) {
  for (const stop of ['started', 'offered', 'admitted']) for (const change of ['finished', 'paused', 'expired']) {
    const { root, signal } = create(t), name = stop + ' ' + change, saved = stop === 'admitted'
    using host = open(root)
    const first = caller({ root, signal, stop })
    await first.ready
    if (change === 'finished') assert.equal(await pass(root, sweep(signal), { deadlineMs: 70 }), saved ? 'recovered' : 'accepted', name)
    if (change === 'paused') hold(host, true)
    if (change === 'expired') host.save('clock', 50)
    first.go()
    assert.match(await first.ended, /^(accepted|pending|held)$/, name)
    const { booked, wakes, offers } = outcome(host), done = change === 'finished'
    assert.deepEqual([booked, wakes], [done || saved ? 1 : 0, done || (saved && change === 'expired') ? 1 : 0], name)
    if (done) assert.deepEqual(offers, [stop === 'started' ? 70 : 50], name)
    if (change !== 'paused') continue
    hold(host, false)
    await pass(root, sweep(signal), { deadlineMs: 70 })
    assert.deepEqual([outcome(host).booked, outcome(host).wakes], [1, 1], name)
  }
}

// Four callers leave the same point together.
async function racing(t) {
  for (const stop of ['started', 'offered', 'admitted']) {
    const { root, signal } = create(t)
    using host = open(root)
    assert.equal(await caller({ root, signal, cut: 'started' }).ended, 'SIGKILL')
    const racers = Array.from({ length: 4 }, (_, i) => caller({ root, signal: { ...sweep(signal), signalId: 'sweep-' + i }, stop, deadlineMs: 60 + i }))
    await Promise.all(racers.map(racer => racer.ready))
    for (const racer of racers) racer.go()
    for (const end of await Promise.all(racers.map(racer => racer.ended))) assert.match(end, /^(accepted|recovered|pending)$/)
    await pass(root, sweep(signal), { deadlineMs: 70 })
    const { booked, wakes, offers } = outcome(host)
    assert.deepEqual([booked, wakes, offers.length], [1, 1, 1], stop)
  }
}

test('a repair survives a lost caller with one booking and one wake', async t => {
  await killed(t)
  await late(t)
  await racing(t)
})
