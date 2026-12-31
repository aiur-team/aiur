import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { deserialize, serialize } from 'node:v8'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { sessionStore } from '@aiur/group-runner/store'
import { mayStartStep, reconcileTicket } from '@aiur/group-tickets/reconcile'
import { deliver, readReceipt } from '@aiur/message-delivery/receipts'

// Real: Tickets, reservations, sessions, message records, a new process for every step and the end of each writer's process.
// Simulated: what a writer does, its endpoint, the observed PR, the grants and the host that saves each exit.
const steps = { launch, work, exited, report, observe, allow, control, prepare, repair, look }
const project = { scope: 'game', generation: 'one' }
const hash = text => createHash('sha256').update(text).digest('hex')

if (process.argv[2]) {
  const [name, root, args] = process.argv.slice(2)
  console.log(JSON.stringify(await steps[name](root, ...JSON.parse(args)) ?? null))
  process.exit(0)
}

test('each replacement writer waits for the real end of the exact writer before it, across restarts', async t => {
  const home = mkdtempSync(join(tmpdir(), 'writer-stops-')), root = join(home, 'host'), writers = []
  t.after(async () => {
    for (const { child } of writers) child.kill('SIGKILL')
    await Promise.all(writers.map(writer => writer.ended))
    rmSync(home, { recursive: true, force: true })
  })
  mkdirSync(root)
  createSessions(root)
  const start = async (ref, claim) => {
    const writer = startWriter(root, ref, run(root, 'launch', ref, claim))
    writers.push(writer)
    await writer.says('started')
    return writer
  }

  const first = await start('42', '5'), sibling = await start('43', '5')
  const sent = [['42', first.record.attempt, 'wake']]
  assert.deepEqual(run(root, 'repair', '42'),
    { status: 'sent', inbox: sent, repairs: [[repairId(first), 'admitted at H1']], findings: { '5/F1': 'unknown' } })
  // A replacement can take the claim while the first writer's message has no receipt. It gets the same finding again.
  const second = await replaceWriter(root, first, '6', { start, head: 'H2', sent, other: sibling })
  const third = await replaceWriter(root, second, '7',
    { start, head: 'H3', sent, other: await start('44', '5'), signal: 'SIGKILL', stopped: first.record })
  assert.equal(new Set([first, second, third].map(writer => writer.record.attempt)).size, 3)
  assert.deepEqual(new Set([first, second, third].map(writer => writer.record.session)), new Set(['shared']))
  // Neither end touched the writer of another ticket.
  await advances(sibling, statSync(sibling.beat).size)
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

// A disposable writer process for one saved attempt. It runs until the test ends it.
function startWriter(root, ref, record) {
  const child = spawn(process.execPath, [import.meta.filename, 'work', root, JSON.stringify([record.attempt])],
    { stdio: ['pipe', 'pipe', 'inherit'] })
  const ended = once(child, 'exit'), lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const says = async word => assert.equal((await lines.next()).value, word + ' ' + record.attempt)
  return { ref, record, child, ended, says, beat: join(root, 'beat-' + record.attempt) }
}

async function advances({ beat, child }, since) {
  const end = () => child.exitCode ?? child.signalCode
  while (statSync(beat).size <= since && end() === null) await delay(5)
  assert.equal(end(), null)
}

// Tickets names one notice for each attempt and wait. The host adds the finding.
function repairId({ ref, record: { attempt, generation } }) {
  return 'repair/' + JSON.stringify([project.scope, ref, project.generation, 'repair', attempt, 'wait-' + generation]) + '/F1'
}

async function replaceWriter(root, prior, claim, { start, head, sent, other, signal, stopped }) {
  const { record: last, child } = prior, notice = claim + '/F1'
  const before = run(root, 'look', '42'), next = await start('42', claim)
  const now = status => ({ status, ...before, findings: { ...before.findings, [notice]: 'held' } })
  const held = why => assert.deepEqual(run(root, 'repair', '42'), now('held'), why)
  const withheld = (why, change) => assert.deepEqual(run(root, 'repair', '42', change), now('withheld'), why)
  // In this copy the new head never arrives.
  const oldHead = { root: root + '-' + claim, expected: structuredClone(now('withheld')) }
  cpSync(root, oldHead.root, { recursive: true })
  run(root, 'observe', '42', head)

  const siblingBeat = statSync(other.beat).size
  const stop = { ...last, disposition: 'Terminal', exit: 0 }
  const { exit: _, ...noExit } = stop
  const unproven = {
    'still running': last, 'no record': null, 'no exit': noExit,
    'the new writer': { ...stop, binding: next.record.binding, generation: claim },
    'same session, other attempt': { ...stop, binding: { ...last.binding, attempt: 'other' } },
    'other claim': { ...stop, generation: claim },
    'other session': { ...stop, session: 'other' },
    ...stopped && { 'an earlier writer': { ...stop, binding: stopped.binding, generation: stopped.generation } },
  }
  for (const [why, record] of Object.entries(unproven)) {
    run(root, 'report', last.attempt, record)
    held(why)
  }
  run(root, 'report', last.attempt, last)

  // Another ticket gets its repair during the hold, and its running writer reads it.
  assert.equal(run(root, 'repair', other.ref).status, 'sent')
  other.child.stdin.write('finish\n')
  await other.says('finished')
  assert.deepEqual(run(root, 'look', other.ref).findings, { '5/F1': 'consumed' })
  sent.push([other.ref, other.record.attempt, 'wake'])
  before.inbox = [...sent]
  before.repairs.push([repairId(other), 'admitted at H1'])
  // A reservation without an admission changes nothing.
  run(root, 'prepare', '42')
  before.repairs.push([repairId(next), 'reserved'])
  held('a reservation without an admission')

  // The writer reads its message and says that it finished. Its process still runs.
  child.stdin.write('finish\n')
  await prior.says('finished')
  before.findings = run(root, 'look', '42').findings
  assert.equal(Object.values(before.findings).at(-2), 'consumed')
  held('a read receipt from a writer that still runs')
  await advances(prior, statSync(prior.beat).size)
  await advances(other, siblingBeat)

  // The process ends. Nobody has saved that yet, and the first watcher dies before it does.
  if (signal) child.kill(signal)
  else child.stdin.end()
  const end = await prior.ended
  assert.deepEqual(end, signal ? [null, signal] : [0, null])
  held('an end that nobody saved')
  run(root, 'exited', child.pid, ...end, { kill: true })
  held('an end that the watcher lost')

  // The end alone is not enough. On the old head Tickets gives this finding no second notice.
  run(oldHead.root, 'exited', child.pid, ...end)
  assert.deepEqual(run(oldHead.root, 'repair', '42'), oldHead.expected)
  run(oldHead.root, 'observe', '42', head)
  assert.equal(run(oldHead.root, 'repair', '42').status, 'sent')

  // Saving the end sends nothing by itself. A new pass is needed, and Tickets can still stop its admission.
  const saved = run(root, 'exited', child.pid, ...end)
  assert.deepEqual(saved, { ...last, disposition: 'Terminal', ...signal ? { stopped: true } : { exit: 0 } })
  assert.deepEqual(run(root, 'look', '42'), { ...before, findings: now().findings })
  withheld('a pause before the admission', { admitting: ['control', '42', 'pause'] })
  run(root, 'control', '42', 'resume')
  withheld('a lost grant before the admission', { admitting: ['allow', '42', false] })
  run(root, 'allow', '42', true)

  // The stop permits one admission. The process dies before the message.
  run(root, 'repair', '42', { kill: true })
  before.repairs.at(-1)[1] = 'admitted at ' + head
  assert.deepEqual(run(root, 'look', '42'), { ...before, findings: now().findings })
  // The admission alone sends nothing once the stop can no longer be read, or once Tickets refuses.
  run(root, 'report', last.attempt, null)
  held('an admission without a readable stop')
  run(root, 'report', last.attempt, saved)
  withheld('a pause before the message', { sending: ['control', '42', 'pause'] })
  run(root, 'control', '42', 'resume')
  withheld('a lost grant before the message', { sending: ['allow', '42', false] })
  run(root, 'allow', '42', true)
  sent.push(['42', next.record.attempt, 'wake'])
  for (const status of ['sent', 'recorded', 'recorded']) {
    assert.deepEqual(run(root, 'repair', '42'),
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
  return JSON.stringify([project.scope, ref, project.generation, 'PR 8'])
}

function reserve(host, key, coordinated, revision) {
  const intent = { key, intentDigest: hash(key), coordinated }
  const { attempt } = reserveAttempt(intent, host.runner)
  const payload = { inputHash: hash('input ' + key), revision, deadlineMs: 50, limitRef: 'offline' }
  host.save('intent/' + key, { intent, binding: { attempt, payload } })
  return { intent, attempt, payload }
}

function admit(host, key, coordinated, revision) {
  const { intent, attempt, payload } = reserve(host, key, coordinated, revision)
  const grant = { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear: true }
  assert.deepEqual(reserveAttempt(intent, host.runner, { attempt, payload, grant }), { attempt, admitted: true })
  return { attempt, payload }
}

// Each writer has its own claim, reservation and saved session. The session name repeats on purpose.
function launch(root, ref, claim) {
  const host = open(root), key = 'writer/' + ref + '/' + claim, ticket = host.get('ticket/' + ref) ?? newTicket(ref)
  const { attempt, payload } = admit(host, key, { work: ref, generation: claim, child: 'make' }, ticket.publishedHead)
  const binding = { attempt, generation: claim, route: 'local', account: 'team', model: 'maker', role: 'writer' }
  host.sessions.transact(attempt, () => ({ save: { binding, session: 'shared', delivered: [], turns: 1, turnOpen: false } }))
  const record = { ...payload, attempt, binding, generation: claim, session: 'shared', turn: 1, disposition: 'Started', events: [] }
  host.save('writer/' + attempt, { key, claim })
  host.save('provider/' + attempt, record)
  // The host hands the ticket to this writer, parked on a wait of its own.
  Object.assign(ticket, { attempt, wait: { id: 'wait-' + claim, attempt, claimGeneration: claim } })
  host.save('ticket/' + ref, ticket)
  allow(root, ref, true)
  return record
}

function newTicket(ref) {
  return {
    ...project, ref, revision: '1', atMs: 10, holds: {}, notifications: new Map(), receipts: new Map(), ...observed('H1'),
  }
}

// What the code host shows after each push: the same finding, raised again on the new head.
function observed(head) {
  const at = { head, base: 'B' }
  const finding = { ...at, revision: 'F1', contribution: 'work', step: 'make', actionable: true, handled: false }
  return {
    publishedHead: head,
    evidence: {
      complete: true, closed: false, ready: true, automatic: false, confirmedLaunch: true,
      owner: 'self', granted: true, competingOffer: false, attempt: 'waiting', labels: [], children: [], proof: null,
      steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }],
      prs: [{ id: '8', ...at, state: 'review', contribution: 'work', finding }],
    },
  }
}

function observe(root, ref, head) {
  const host = open(root)
  host.save('ticket/' + ref, { ...host.get('ticket/' + ref), ...observed(head) })
}

function allow(root, ref, granted) {
  open(root).save('allowed/' + ref, granted)
}

function writerGrant(host, ref, claimGeneration) {
  if (!host.get('allowed/' + ref)) return null
  return { ...project, ref, actor: 'writer', actions: ['repair'], claimGeneration, expiresAtMs: 50 }
}

function reconcile(host, ref, intent, grant) {
  const ticket = host.get('ticket/' + ref)
  const result = reconcileTicket({ ...project, ref, ...intent }, {
    transact: (_, apply) => apply(ticket, grant, String(Number(ticket.revision) + 1)),
  })
  assert.notEqual(result.status, 'uncertain')
  host.save('ticket/' + ref, ticket)
  return result
}

// A person pauses or resumes the ticket.
function control(root, ref, kind) {
  const host = open(root), { revision, holds } = host.get('ticket/' + ref)
  const detail = kind === 'pause' ? { reason: 'wait' } : { target: holds.pause.version }
  const { status } = reconcile(host, ref, { kind, actor: 'owner', key: kind + revision, revision, ...detail },
    { ...project, ref, actor: 'owner', actions: [kind], expiresAtMs: 50 })
  assert.equal(status, 'applied')
}

// The writer's own process. It speaks only for the attempt that it was started with.
async function work(root, attempt) {
  const host = open(root), beat = () => appendFileSync(join(root, 'beat-' + attempt), '.')
  host.save('process/' + process.pid, attempt)
  beat()
  setInterval(beat, 10)
  console.log('started ' + attempt)
  for await (const _ of createInterface({ input: process.stdin })) {
    receive(host, attempt)
    console.log('finished ' + attempt)
  }
}

// The watcher saves the end that it saw under the attempt that the process itself named.
function exited(root, pid, exit, signal, { kill } = {}) {
  const host = open(root), attempt = host.get('process/' + pid)
  const record = { ...host.get('provider/' + attempt), disposition: 'Terminal', ...signal ? { stopped: true } : { exit } }
  if (kill) process.kill(process.pid, 'SIGKILL')
  host.save('provider/' + attempt, record)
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

// Tickets saves one notice for the parked writer and refuses a finding that an earlier notice names on the same head.
function notify(host, ref) {
  const { attempt, wait, evidence: { prs: [{ finding, id, head, base }] } } = host.get('ticket/' + ref)
  const claimGeneration = wait.claimGeneration, label = claimGeneration + '/' + finding.revision
  const wake = {
    ...project, kind: 'wake', ref, actor: 'writer', attempt, claimGeneration,
    wait: wait.id, finding: finding.revision, pull: { id, head, base },
  }
  const findings = host.get('findings/' + ref, new Map())
  host.save('findings/' + ref, findings.set(label, findings.get(label)))
  const { notification } = reconcile(host, ref, wake, writerGrant(host, ref, claimGeneration))
  if (!notification) return
  const repairKey = 'repair/' + notification + '/' + finding.revision
  host.save('findings/' + ref, findings.set(label, repairKey))
  return { attempt, id: repairKey, wake, coordinated: { work: ref, generation: claimGeneration, child: repairKey } }
}

// Ask Tickets again with the ticket and grant of this moment.
function mayRepair(host, wake) {
  const { ref, claimGeneration } = wake
  return mayStartStep(host.get('ticket/' + ref), writerGrant(host, ref, claimGeneration), { ...wake, step: 'make' })
}

function prepare(root, ref) {
  const host = open(root), { id, coordinated, wake } = notify(host, ref)
  reserve(host, id, coordinated, wake.pull.head)
}

async function repair(root, ref, options) {
  const status = await deliverRepair(root, ref, options)
  return { status, ...look(root, ref) }
}

// `admitting` and `sending` let another process change the ticket just before that check.
async function deliverRepair(root, ref, { admitting, kill, sending } = {}) {
  const host = open(root), order = notify(host, ref)
  if (!order) return 'withheld'
  const { attempt, id, coordinated, wake } = order
  const booked = host.get('intent/' + id)
  if (!booked || inspectAdmission(booked.intent, host.runner, booked.binding) !== 'admitted') {
    if (admitting) run(root, ...admitting)
    if (await mustWait(host, ref, attempt)) return 'held'
    if (!mayRepair(host, wake)) return 'withheld'
    admit(host, id, coordinated, wake.pull.head)
  }
  if (kill) process.kill(process.pid, 'SIGKILL')
  const { binding, session } = host.sessions.transact(attempt, row => ({ result: row }))
  const key = {
    source: 'repo-7', channel: thread(ref), messageId: id, digest: hash(id), recipient: 'writer', account: binding.account,
    session, targetAttempt: attempt, route: binding.route, addressed: true, fromAgent: true,
  }
  if (sending) run(root, ...sending)
  // Read every stop and the ticket again. No other step can run between this and the transaction that reserves the message.
  if (await mustWait(host, ref, attempt)) return 'held'
  if (!mayRepair(host, wake)) return 'withheld'
  let action
  record(host, key, { sendUntilMs: 40, dispatched: value => { action = value } })
  if (!action) return 'recorded'
  host.save('inbox', [...host.get('inbox', []), [ref, attempt, action]])
  return 'sent'
}

function receive(host, attempt) {
  const { key } = host.get('messages').values().find(row => row.key.targetAttempt === attempt)
  record(host, key, { observations: [{ key, kind: 'consumed', turn: 'turn-1', atMs: 10 }] })
}

function look(root, ref) {
  const host = open(root), messages = host.get('messages', new Map())
  const status = id => {
    const saved = messages.get(id)
    if (!saved) return 'held'
    return readReceipt(saved.key, { lookup: 'existing', saved, origin: saved.key, nowMs: 10, readUntilMs: 40, observations: [] }).receipt
  }
  return {
    inbox: host.get('inbox', []),
    // Every repair reservation in Runner, also one without an admission.
    repairs: host.runner.prepare("SELECT key, binding FROM attempts WHERE key LIKE 'repair/%' ORDER BY rowid").all()
      .map(row => [row.key, row.binding ? 'admitted at ' + JSON.parse(row.binding)[1] : 'reserved']),
    findings: Object.fromEntries([...host.get('findings/' + ref, [])].map(([label, id]) => [label, status(id)])),
  }
}
