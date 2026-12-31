import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { sessionStore } from '@aiur/group-runner/store'
import { deliver, readReceipt } from '@aiur/message-delivery/receipts'

// Real: reservations, sessions, message records and a new process for every step.
// Simulated: the writers, their endpoint and the provider record that reports a stop.
const steps = { launch, report, receive, prepare, repair, look }
const hash = text => createHash('sha256').update(text).digest('hex')

if (process.argv[2]) {
  const [name, root, args] = process.argv.slice(2)
  console.log(JSON.stringify(await steps[name](root, ...JSON.parse(args)) ?? null))
  process.exit(0)
}

test('each replacement writer waits for the stop of the exact writer before it, across restarts', t => {
  const root = mkdtempSync(join(tmpdir(), 'writer-stops-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  createSessions(root)

  const first = run(root, 'launch', '42', '5')
  const sent = [['42', first.attempt, 'wake']]
  assert.deepEqual(run(root, 'repair', '42', 'F1'),
    { status: 'sent', inbox: sent, repairs: [['repair/42/5/F1', 'admitted']], findings: { '5/F1': 'unknown' } })
  // A replacement can take the claim while the first writer's message has no receipt. It gets the same finding again.
  const second = replaceWriter(root, first, '6', 'F1', sent, '43')
  const third = replaceWriter(root, second, '7', 'F2', sent, '44', first)
  assert.equal(new Set([first, second, third].map(writer => writer.attempt)).size, 3)
  assert.deepEqual(new Set([first, second, third].map(writer => writer.session)), new Set(['shared']))
})

function createSessions(root) {
  using db = new DatabaseSync(join(root, 'host.sqlite'))
  sessionStore(db, 'create')
}

function run(root, step, ...args) {
  const child = spawnSync(process.execPath, [import.meta.filename, step, root, JSON.stringify(args)], { encoding: 'utf8', timeout: 10_000 })
  if (args.at(-1)?.kill) {
    assert.equal(child.signal, 'SIGKILL', child.stderr)
    return
  }
  assert.equal(child.status, 0, child.stderr)
  return JSON.parse(child.stdout)
}

function replaceWriter(root, prior, claim, finding, sent, unrelated, stopped) {
  const before = run(root, 'look', '42'), notice = claim + '/' + finding
  const next = run(root, 'launch', '42', claim)
  const held = why => {
    const expected = { status: 'held', ...before, findings: { ...before.findings, [notice]: 'held' } }
    assert.deepEqual(run(root, 'repair', '42', finding), expected, why)
  }
  const stop = { ...prior, disposition: 'Terminal', exit: 0 }
  const { exit: _, ...noExit } = stop
  const unproven = {
    'still running': prior, 'no record': null, 'no exit': noExit,
    'the new writer': { ...stop, binding: next.binding, generation: next.generation },
    'same session, other attempt': { ...stop, binding: { ...prior.binding, attempt: 'other' } },
    'other claim': { ...stop, generation: next.generation },
    'other session': { ...stop, session: 'other' },
    ...stopped && { 'an earlier writer': { ...stop, binding: stopped.binding, generation: stopped.generation } },
  }
  for (const [why, record] of Object.entries(unproven)) {
    run(root, 'report', prior.attempt, record)
    held(why)
  }

  // Another ticket gets its repair during the hold.
  const other = run(root, 'launch', unrelated, claim)
  assert.equal(run(root, 'repair', unrelated, finding).status, 'sent')
  sent.push([unrelated, other.attempt, 'wake'])
  before.inbox = [...sent]
  before.repairs.push(['repair/' + unrelated + '/' + notice, 'admitted'])
  // A reservation without an admission changes nothing.
  run(root, 'prepare', '42', finding)
  before.repairs.push(['repair/42/' + notice, 'reserved'])
  held('a reservation without an admission')

  // Reading the message proves nothing about the writer's end.
  run(root, 'report', prior.attempt, prior)
  run(root, 'receive', prior.attempt)
  before.findings = run(root, 'look', '42').findings
  assert.equal(Object.values(before.findings).at(-2), 'consumed')
  held('a read receipt')

  // The stop permits one admission. The process dies before the message.
  run(root, 'report', prior.attempt, stop)
  run(root, 'repair', '42', finding, { kill: true })
  before.repairs.at(-1)[1] = 'admitted'
  assert.deepEqual(run(root, 'look', '42'), before)
  // The admission alone sends nothing once the stop can no longer be read.
  run(root, 'report', prior.attempt, null)
  held('an admission without a readable stop')
  run(root, 'report', prior.attempt, stop)
  sent.push(['42', next.attempt, 'wake'])
  for (const status of ['sent', 'recorded', 'recorded']) {
    assert.deepEqual(run(root, 'repair', '42', finding),
      { status, ...before, inbox: sent, findings: { ...before.findings, [notice]: 'unknown' } })
  }
  return next
}

// Every step opens the stores again. The host serializes the steps.
function open(root) {
  const db = new DatabaseSync(join(root, 'host.sqlite')), runner = new DatabaseSync(join(root, 'runner.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS facts (id TEXT PRIMARY KEY, value BLOB NOT NULL)')
  const get = (id, fallback) => {
    const row = db.prepare('SELECT value FROM facts WHERE id = ?').get(id)
    return row ? deserialize(row.value) : fallback
  }
  const save = (id, value) => db.prepare('REPLACE INTO facts VALUES (?, ?)').run(id, serialize(value))
  return { get, save, runner, sessions: sessionStore(db) }
}

function thread(ref) {
  return JSON.stringify(['game', ref, 'generation one', 'PR 8'])
}

function reserve(host, key, coordinated) {
  const intent = { key, intentDigest: hash(key), coordinated }
  const { attempt } = reserveAttempt(intent, host.runner)
  const payload = { inputHash: hash('input ' + key), revision: 'H1', deadlineMs: 50, limitRef: 'offline' }
  host.save('intent/' + key, { intent, binding: { attempt, payload } })
  return { intent, attempt, payload }
}

function admit(host, key, coordinated) {
  const { intent, attempt, payload } = reserve(host, key, coordinated)
  const grant = { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear: true }
  assert.deepEqual(reserveAttempt(intent, host.runner, { attempt, payload, grant }), { attempt, admitted: true })
  return { attempt, payload }
}

// Each writer has its own claim, reservation and saved session. The session name repeats on purpose.
function launch(root, ref, claim) {
  const host = open(root), key = 'writer/' + ref + '/' + claim
  const { attempt, payload } = admit(host, key, { work: ref, generation: claim, child: 'make' })
  const binding = { attempt, generation: claim, route: 'local', account: 'team', model: 'maker', role: 'writer' }
  host.sessions.transact(attempt, () => ({ save: { binding, session: 'shared', delivered: [], turns: 1, turnOpen: false } }))
  const record = { ...payload, attempt, binding, generation: claim, session: 'shared', turn: 1, disposition: 'Started', events: [] }
  host.save('writer/' + attempt, { key, claim })
  host.save('provider/' + attempt, record)
  host.save('holder/' + ref, { attempt, claim })
  return record
}

function report(root, attempt, record) {
  open(root).save('provider/' + attempt, record)
}

// Look up every earlier writer under its own reservation.
async function hasStopped(host, attempt) {
  const { key, claim } = host.get('writer/' + attempt)
  const recovered = await recoverAttempt(key, 0, {
    reservations: host.runner, sessions: host.sessions,
    access: (id, generation) => id === attempt && generation === claim ? 'status' : undefined,
    async lookup() { return host.get('provider/' + attempt) ?? undefined },
    async cancel() { throw Error('reading a stop must never cancel a writer') },
  })
  return recovered !== 'uncertain' && recovered.disposition === 'Terminal' && recovered.attempt === attempt
}

// The rule from review-cycle for another writer. Installed cases cannot share a file.
async function mustWait(host, ref, attempt) {
  for (const { key, issued } of host.get('messages', new Map()).values()) {
    if (issued && key.channel === thread(ref) && key.targetAttempt !== attempt && !await hasStopped(host, key.targetAttempt)) return true
  }
  return false
}

function record(host, key, change) {
  const messages = host.get('messages', new Map()), saved = messages.get(key.messageId)
  return deliver({ ...key, operation: change.observations ? 'reconcile' : 'dispatch', settingsRevision: 3 }, {
    transact: (_, __, decide) => host.sessions.transact(key.targetAttempt, () => {
      const step = decide({
        lookup: saved ? 'existing' : 'first', saved, origin: key, current: key,
        nowMs: 10, readByMs: 30, readUntilMs: 40, hold: false, target: 'idle', observations: [],
        event: { attention: 'immediate', revision: 3 },
        settings: { channel: key.channel, listener: key.recipient, revision: 2, mode: 'sync', locked: true },
        adapter: { verified: true, ping: true, queue: true, wake: true, steer: false }, ...change,
      })
      if (step.save) host.save('messages', messages.set(key.messageId, step.save))
      change.dispatched?.(step.dispatch)
      return { result: step.result }
    }),
  })
}

// Every claim gets a repair of its own, also for the same finding.
function notify(host, ref, finding) {
  const { attempt, claim } = host.get('holder/' + ref), notice = claim + '/' + finding
  host.save('findings/' + ref, new Set(host.get('findings/' + ref, [])).add(notice))
  const id = 'repair/' + ref + '/' + notice
  return { attempt, id, coordinated: { work: ref, generation: claim, child: id } }
}

function prepare(root, ref, finding) {
  const host = open(root), { id, coordinated } = notify(host, ref, finding)
  reserve(host, id, coordinated)
}

async function repair(root, ref, finding, options) {
  const status = await deliverRepair(root, ref, finding, options)
  return { status, ...look(root, ref) }
}

async function deliverRepair(root, ref, finding, { kill } = {}) {
  const host = open(root), { attempt, id, coordinated } = notify(host, ref, finding)
  const booked = host.get('intent/' + id)
  if (!booked || inspectAdmission(booked.intent, host.runner, booked.binding) !== 'admitted') {
    if (await mustWait(host, ref, attempt)) return 'held'
    admit(host, id, coordinated)
  }
  if (kill) process.kill(process.pid, 'SIGKILL')
  const { binding, session } = host.sessions.transact(attempt, row => ({ result: row }))
  const key = {
    source: 'repo-7', channel: thread(ref), messageId: id, digest: hash(id), recipient: 'writer', account: binding.account,
    session, targetAttempt: attempt, route: binding.route, addressed: true, fromAgent: true,
  }
  // Read every stop again. No other step can run between this and the transaction that reserves the message.
  if (await mustWait(host, ref, attempt)) return 'held'
  let action
  record(host, key, { sendUntilMs: 40, dispatched: value => { action = value } })
  if (!action) return 'recorded'
  host.save('inbox', [...host.get('inbox', []), [ref, attempt, action]])
  return 'sent'
}

function receive(root, attempt) {
  const host = open(root)
  const { key } = host.get('messages').values().find(row => row.key.targetAttempt === attempt)
  record(host, key, { observations: [{ key, kind: 'consumed', turn: 'turn-1', atMs: 10 }] })
}

function look(root, ref) {
  const host = open(root), messages = host.get('messages', new Map())
  const status = notice => {
    const saved = messages.get('repair/' + ref + '/' + notice)
    if (!saved) return 'held'
    return readReceipt(saved.key, { lookup: 'existing', saved, origin: saved.key, nowMs: 10, readUntilMs: 40, observations: [] }).receipt
  }
  return {
    inbox: host.get('inbox', []),
    // Every repair reservation in Runner, also one without an admission.
    repairs: host.runner.prepare("SELECT key, binding FROM attempts WHERE key LIKE 'repair/%' ORDER BY rowid").all()
      .map(row => [row.key, row.binding ? 'admitted' : 'reserved']),
    findings: Object.fromEntries([...host.get('findings/' + ref, [])].map(notice => [notice, status(notice)])),
  }
}
