import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readSync, rmSync, statSync,
} from 'node:fs'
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

// Real: Tickets, reservations, sessions, message records, a new process for every step, two callers at once
// and the end of each writer's process.
// Simulated: what a writer does, its endpoint, the observed PR, the grants and the host that saves each exit.
const steps = { launch, exited, report, observe, allow, control, prepare }
// These take the ticket's lock themselves, or only read.
const selfLocked = { work, repair, look }
const project = { scope: 'game', generation: 'one' }
const hash = text => createHash('sha256').update(text).digest('hex')

if (process.argv[2]) {
  const [name, root, ref, args] = process.argv.slice(2)
  const step = () => (steps[name] ?? selfLocked[name])(root, ref, ...JSON.parse(args))
  console.log(JSON.stringify(await (steps[name] ? locked(root, ref, step) : step()) ?? null))
  process.exit(0)
}

test('each replacement writer waits for the real end of the exact writer before it, across restarts and two callers', async t => {
  const home = mkdtempSync(join(tmpdir(), 'writer-stops-')), root = join(home, 'host')
  t.after(async () => {
    for (const { child } of started) child.kill('SIGKILL')
    await Promise.all(started.map(step => step.ended))
    rmSync(home, { recursive: true, force: true })
  })
  mkdirSync(root)
  createSessions(root)
  const start = async (ref, claim) => {
    const writer = startWriter(root, ref, run(root, 'launch', ref, claim))
    await writer.says('started')
    return writer
  }

  const first = await start('42', '5'), sibling = await start('43', '5')
  const sent = [['42', first.record.attempt, 'wake']]
  assert.deepEqual(run(root, 'repair', '42'),
    { status: 'sent', inbox: sent, repairs: [[repairId(first), 'admitted at H1']], findings: { '5/F1': 'unknown' } })
  // A replacement can take the claim while the first writer's message has no receipt. It gets the same finding again.
  const second = await replaceWriter(root, first, '6', { start, head: 'H2', sent, other: sibling, race: raceCallers })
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

function run(root, step, ref, ...args) {
  const child = spawnSync(process.execPath, [import.meta.filename, step, root, ref, JSON.stringify(args)],
    { encoding: 'utf8', timeout: 10_000 })
  if (args.at(-1)?.kill) {
    assert.equal(child.signal, 'SIGKILL', child.stderr)
    return
  }
  assert.equal(child.status, 0, child.stderr)
  return JSON.parse(child.stdout)
}

// A step that runs beside the test. It reports each point where it stops, and `go` lets it continue.
const started = []
function begin(root, step, ref, ...args) {
  const child = spawn(process.execPath, [import.meta.filename, step, root, ref, JSON.stringify(args)],
    { stdio: ['pipe', 'pipe', 'inherit'] })
  const ended = once(child, 'exit'), lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const line = async () => (await lines.next()).value
  const running = {
    child, ended, go: () => child.stdin.write('.'),
    says: async words => assert.equal(await line(), words),
    // Only the final answer. Two free callers may or may not meet at the lock.
    async result() {
      let last = await line()
      while (last === 'waiting') last = await line()
      return JSON.parse(last)
    },
  }
  started.push(running)
  return running
}

// A disposable writer process for one saved attempt. It runs until the test ends it.
function startWriter(root, ref, record) {
  const writer = begin(root, 'work', ref, record.attempt)
  const says = word => writer.says(word + ' ' + record.attempt)
  return { ...writer, ref, record, says, beat: join(root, 'beat-' + record.attempt) }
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

async function replaceWriter(root, prior, claim, { start, head, sent, other, signal, stopped, race }) {
  const { record: last, child } = prior, notice = claim + '/F1'
  const before = run(root, 'look', '42'), next = await start('42', claim)
  const now = status => ({ status, ...before, findings: { ...before.findings, [notice]: 'held' } })
  const held = why => assert.deepEqual(run(root, 'repair', '42'), now('held'), why)
  // Another process changes the ticket while the caller stands at this point.
  const withheld = async (why, point, ...change) => {
    const caller = begin(root, 'repair', '42', { stops: [point] })
    await caller.says(point)
    run(root, ...change)
    caller.go()
    assert.deepEqual(await caller.result(), now('withheld'), why)
  }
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
    run(root, 'report', '42', last.attempt, record)
    held(why)
  }
  run(root, 'report', '42', last.attempt, last)
  // Two callers at once change nothing either.
  const pair = [begin(root, 'repair', '42', { stops: ['start'] }), begin(root, 'repair', '42', { stops: ['start'] })]
  for (const caller of pair) await caller.says('start')
  for (const caller of pair) caller.go()
  for (const caller of pair) assert.equal((await caller.result()).status, 'held')
  held('after two callers')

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
  run(root, 'exited', '42', child.pid, ...end, { kill: true })
  held('an end that the watcher lost')

  // The end alone is not enough. On the old head Tickets gives this finding no second notice.
  run(oldHead.root, 'exited', '42', child.pid, ...end)
  assert.deepEqual(run(oldHead.root, 'repair', '42'), oldHead.expected)
  run(oldHead.root, 'observe', '42', head)
  assert.equal(run(oldHead.root, 'repair', '42').status, 'sent')

  // Saving the end sends nothing by itself. A new pass is needed, and Tickets can still stop its admission.
  const saved = run(root, 'exited', '42', child.pid, ...end)
  assert.deepEqual(saved, { ...last, disposition: 'Terminal', ...signal ? { stopped: true } : { exit: 0 } })
  assert.deepEqual(run(root, 'look', '42'), { ...before, findings: now().findings })
  await race?.(root, prior, next)
  await withheld('a pause before the admission', 'before the admission', 'control', '42', 'pause')
  run(root, 'control', '42', 'resume')
  await withheld('a lost grant before the admission', 'before the admission', 'allow', '42', false)
  run(root, 'allow', '42', true)

  // The stop permits one admission. The process dies before the message.
  const lost = begin(root, 'repair', '42', { stops: ['before the message'] })
  await lost.says('before the message')
  lost.child.kill('SIGKILL')
  await lost.ended
  before.repairs.at(-1)[1] = 'admitted at ' + head
  assert.deepEqual(run(root, 'look', '42'), { ...before, findings: now().findings })
  // The admission alone sends nothing once the stop can no longer be read, or once Tickets refuses.
  run(root, 'report', '42', last.attempt, null)
  held('an admission without a readable stop')
  run(root, 'report', '42', last.attempt, saved)
  await withheld('a pause before the message', 'before the message', 'control', '42', 'pause')
  run(root, 'control', '42', 'resume')
  await withheld('a lost grant before the message', 'before the message', 'allow', '42', false)
  run(root, 'allow', '42', true)
  sent.push(['42', next.record.attempt, 'wake'])
  for (const status of ['sent', 'recorded', 'recorded']) {
    assert.deepEqual(run(root, 'repair', '42'),
      { status, ...before, inbox: sent, findings: { ...before.findings, [notice]: 'unknown' } })
  }
  return next
}

// Two callers for the same repair after the old writer's saved end. Every row starts from its own copy of the stores.
async function raceCallers(root, prior, next) {
  const wake = ['42', next.record.attempt, 'wake']
  const row = name => {
    const copy = root + '-' + name
    cpSync(root, copy, { recursive: true })
    const effects = (writer = next, id = repairId(writer), { attempt, generation } = writer.record) => ({
      admissions: logged(copy, 'admissions').filter(key => key === id).length,
      messages: logged(copy, 'messages').filter(key => key === id).length,
      wakes: logged(copy, 'wakes').filter(row => row[1] === attempt),
      receipt: look(copy, writer.ref).findings[generation + '/F1'],
    })
    return { copy, effects, call: (options = {}) => begin(copy, 'repair', '42', options) }
  }

  const nothing = { admissions: 0, messages: 0, wakes: [], receipt: 'held' }
  const admitted = { ...nothing, admissions: 1 }, sent = { admissions: 1, messages: 1, wakes: [wake], receipt: 'unknown' }

  // Both are ready. The second one has to wait while the first one admits and while it saves the message. Another ticket goes on.
  {
    const { copy, effects, call } = row('pair'), first = call({ stops: ['start', 'admitting', 'before the message', 'deciding'] })
    const second = call({ stops: ['start', 'before the message'] })
    await first.says('start')
    await second.says('start')
    first.go()
    await first.says('admitting')
    second.go()
    await second.says('waiting')
    first.go()
    await first.says('before the message')
    await second.says('before the message')
    first.go()
    await first.says('deciding')
    second.go()
    await second.says('waiting')
    const other = { ref: '45', record: run(copy, 'launch', '45', '5') }
    assert.equal(run(copy, 'repair', '45').status, 'sent')
    first.go()
    assert.equal((await first.result()).status, 'sent')
    assert.equal((await second.result()).status, 'recorded')
    for (const _ of ['reopened', 'reopened again']) assert.equal(run(copy, 'repair', '42').status, 'recorded')
    assert.deepEqual(effects(), sent)
    // The writer's own receipt is a fourth fact. It adds no message and no wake.
    const reader = startWriter(copy, '42', next.record)
    await reader.says('started')
    reader.child.stdin.write('finish\n')
    await reader.says('finished')
    assert.deepEqual(effects(), { ...sent, receipt: 'consumed' })
    // The other ticket saved its message while this one stood in its lock. It keeps that message and is not woken again.
    for (const _ of ['reopened', 'reopened again']) assert.equal(run(copy, 'repair', '45').status, 'recorded')
    assert.deepEqual(effects(other), { ...sent, wakes: [['45', other.record.attempt, 'wake']] })
    assert.deepEqual(effects(), { ...sent, receipt: 'consumed' })
  }

  // A pause either comes first and stops the next action, or waits until this one is saved.
  for (const [inside, after, status, expected] of [
    ['noticing', 'before the admission', 'withheld', nothing],
    ['admitting', 'before the message', 'withheld', admitted],
    ['deciding', 'before the wake', 'sent', sent],
  ]) {
    const { copy, effects, call } = row(inside), caller = call({ stops: [inside, after] })
    await caller.says(inside)
    const pause = begin(copy, 'control', '42', 'pause')
    await pause.says('waiting')
    caller.go()
    await caller.says(after)
    assert.equal(await pause.result(), null)
    caller.go()
    assert.equal((await caller.result()).status, status, inside)
    assert.equal(run(copy, 'repair', '42').status, 'withheld')
    assert.deepEqual(effects(), expected, inside)
  }

  // Every other change of the ticket or a stop waits for the same lock.
  {
    const { copy, effects, call } = row('changes'), caller = call({ stops: ['deciding', 'before the wake'] })
    await caller.says('deciding')
    const changes = [
      ['allow', '42', false], ['observe', '42', 'H2'], ['report', '42', prior.record.attempt, null],
      ['exited', '42', prior.child.pid, 0, null], ['launch', '42', '9'],
    ].map(change => begin(copy, ...change))
    for (const change of changes) await change.says('waiting')
    caller.go()
    await caller.says('before the wake')
    for (const change of changes) await change.result()
    caller.go()
    assert.equal((await caller.result()).status, 'sent')
    assert.deepEqual(effects(), sent)
  }

  // The pause has the lock first. A caller that waits for it must check after it, not before.
  for (const [point, expected] of [['before the admission', nothing], ['before the message', admitted]]) {
    const { copy, effects, call } = row('pause ' + point), caller = call({ stops: [point] })
    await caller.says(point)
    const pause = begin(copy, 'control', '42', 'pause', true)
    await pause.says('pausing')
    caller.go()
    await caller.says('waiting')
    pause.go()
    assert.equal((await caller.result()).status, 'withheld', point)
    assert.deepEqual(effects(), expected, point)
  }

  // A caller that dies after it saved the message leaves it without a wake. Nobody sends it again.
  {
    const { copy, effects, call } = row('lost'), caller = call({ stops: ['before the wake'] })
    await caller.says('before the wake')
    caller.child.kill('SIGKILL')
    await caller.ended
    assert.equal(run(copy, 'repair', '42').status, 'recorded')
    assert.deepEqual(effects(), { ...sent, wakes: [] })
  }

  // A caller that dies inside the lock blocks nobody.
  {
    const { effects, call } = row('dead'), first = call({ stops: ['deciding'] })
    await first.says('deciding')
    const second = call()
    await second.says('waiting')
    first.child.kill('SIGKILL')
    assert.equal((await second.result()).status, 'sent')
    assert.deepEqual(effects(), sent)
  }

  // Without the lock Runner still admits once. The message transaction reads the ticket itself, so a pause that is saved first stops both.
  for (const paused of [true, false]) {
    const { copy, effects, call } = row('unlocked ' + paused), options = { stops: ['admitting', 'deciding'], unlocked: true }
    const first = call(options), second = call(options)
    await first.says('admitting')
    await second.says('admitting')
    for (const caller of [first, second]) {
      caller.go()
      await caller.says('deciding')
    }
    if (paused) run(copy, 'control', '42', 'pause')
    for (const [caller, status] of [[first, 'sent'], [second, 'recorded']]) {
      caller.go()
      assert.equal((await caller.result()).status, paused ? 'withheld' : status)
    }
    assert.deepEqual(effects(), paused ? admitted : sent)
  }

  // Two tickets save into the same messages. Nobody can save between the read and the save of another caller.
  {
    const { copy, effects, call } = row('tickets'), other = { ref: '45', record: run(copy, 'launch', '45', '5') }
    const second = begin(copy, 'repair', '45', { stops: ['deciding'] })
    await second.says('deciding')
    const first = call({ stops: ['messages read'] })
    await first.says('messages read')
    assert.equal(canSave(copy), false)
    second.go()
    first.go()
    for (const caller of [first, second]) assert.equal((await caller.result()).status, 'sent')
    await keeps(copy, effects, next, other)
  }

  // Two successors, without the lock. Writer 9 takes the ticket while a caller for writer 6 is ready to save. Only writer 9 is woken.
  {
    const { copy, effects, call } = row('successors'), other = { ref: '45', record: run(copy, 'launch', '45', '5') }
    const older = call({ stops: ['deciding'], unlocked: true })
    await older.says('deciding')
    const last = { ref: '42', record: run(copy, 'launch', '42', '9') }
    run(copy, 'observe', '42', 'H3')
    const newer = call({ stops: ['messages read'], unlocked: true })
    await newer.says('messages read')
    assert.equal(canSave(copy), false)
    const third = begin(copy, 'repair', '45', { unlocked: true })
    older.go()
    newer.go()
    assert.equal((await newer.result()).status, 'sent')
    assert.equal((await older.result()).status, 'held')
    assert.equal((await third.result()).status, 'sent')
    assert.deepEqual(effects(), admitted)
    await keeps(copy, effects, last, other)
  }

  // Each ticket has one woken successor. New processes find both messages and send nothing.
  async function keeps(copy, effects, ...writers) {
    for (const _ of ['reopened', 'reopened again']) for (const writer of writers) {
      assert.equal(run(copy, 'repair', writer.ref).status, 'recorded')
      assert.deepEqual(effects(writer), { ...sent, wakes: [[writer.ref, writer.record.attempt, 'wake']] })
    }
    // Count by ticket too, so a second successor cannot hide behind the expected one.
    for (const { ref, record } of writers) {
      const woken = logged(copy, 'wakes').filter(([at, attempt]) => at === ref && attempt !== prior.record.attempt)
      assert.deepEqual(woken, [[ref, record.attempt, 'wake']])
    }
  }
}

// Whether another connection could save at this moment. It does not wait.
function canSave(root) {
  using db = new DatabaseSync(join(root, 'host.sqlite'), { timeout: 0 })
  try {
    db.exec('BEGIN IMMEDIATE')
    return true
  } catch (error) {
    if (error.errcode !== 5) throw error
    return false
  }
}

// One lock for each ticket, also across an await. It ends with its process. Another ticket has its own.
async function locked(root, ref, work) {
  using lock = new DatabaseSync(join(root, 'lock-' + ref + '.sqlite'))
  try {
    lock.exec('BEGIN IMMEDIATE')
  } catch (error) {
    if (error.errcode !== 5) throw error
    console.log('waiting')
    lock.exec('PRAGMA busy_timeout = 10000')
    lock.exec('BEGIN IMMEDIATE')
  }
  return await work()
}

// Stop here until the test sends one byte.
function stop(point) {
  console.log(point)
  if (!readSync(0, Buffer.alloc(1))) process.exit(1)
}

// What really happened, one line each. Two effects cannot hide one another here, as they can in saved state.
function log(root, name, value) {
  appendFileSync(join(root, name), JSON.stringify(value) + '\n')
}

function logged(root, name) {
  const file = join(root, name)
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []
}

// Every step opens the stores again.
function open(root) {
  const [db, runner] = ['host.sqlite', 'runner.sqlite'].map(name => new DatabaseSync(join(root, name), { timeout: 5000 }))
  db.exec('CREATE TABLE IF NOT EXISTS facts (id TEXT PRIMARY KEY, value BLOB NOT NULL)')
  const get = (id, fallback) => {
    const row = db.prepare('SELECT value FROM facts WHERE id = ?').get(id)
    return row ? deserialize(row.value) : fallback
  }
  const save = (id, value) => db.prepare('REPLACE INTO facts VALUES (?, ?)').run(id, serialize(value))
  return { root, get, save, runner, sessions: sessionStore(db) }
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

function admit(host, key, coordinated, revision, unlocked = false) {
  const { intent, attempt, payload } = reserve(host, key, coordinated, revision)
  const grant = { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear: true }
  const { admitted } = reserveAttempt(intent, host.runner, { attempt, payload, grant })
  // Under the lock nobody asks for an admission that exists.
  assert.ok(admitted || unlocked && admitted === false)
  if (admitted) log(host.root, 'admissions', key)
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

function reconcile(host, ref, intent, grant, read) {
  const ticket = host.get('ticket/' + ref)
  read?.()
  const result = reconcileTicket({ ...project, ref, ...intent }, {
    transact: (_, apply) => apply(ticket, grant, String(Number(ticket.revision) + 1)),
  })
  assert.notEqual(result.status, 'uncertain')
  host.save('ticket/' + ref, ticket)
  return result
}

// A person pauses or resumes the ticket.
function control(root, ref, kind, stopped) {
  if (stopped) stop('pausing')
  const host = open(root), { revision, holds } = host.get('ticket/' + ref)
  const detail = kind === 'pause' ? { reason: 'wait' } : { target: holds.pause.version }
  const { status } = reconcile(host, ref, { kind, actor: 'owner', key: kind + revision, revision, ...detail },
    { ...project, ref, actor: 'owner', actions: [kind], expiresAtMs: 50 })
  assert.equal(status, 'applied')
}

// The writer's own process. It speaks only for the attempt that it was started with.
async function work(root, ref, attempt) {
  const host = open(root), beat = () => appendFileSync(join(root, 'beat-' + attempt), '.')
  await locked(root, ref, () => host.save('process/' + process.pid, attempt))
  beat()
  setInterval(beat, 10)
  console.log('started ' + attempt)
  for await (const _ of createInterface({ input: process.stdin })) {
    await locked(root, ref, () => receive(host, attempt))
    console.log('finished ' + attempt)
  }
}

// The watcher saves the end that it saw under the attempt that the process itself named.
function exited(root, ref, pid, exit, signal, { kill } = {}) {
  const host = open(root), attempt = host.get('process/' + pid)
  const record = { ...host.get('provider/' + attempt), disposition: 'Terminal', ...signal ? { stopped: true } : { exit } }
  if (kill) process.kill(process.pid, 'SIGKILL')
  host.save('provider/' + attempt, record)
  return record
}

function report(root, ref, attempt, record) {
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

// The writers of this ticket's earlier messages that have a saved end. Runner answers outside any transaction.
async function stopsOf(host, ref) {
  const stops = new Set()
  for (const attempt of earlierWriters(host.get('messages', new Map()), ref)) if (await hasStopped(host, attempt)) stops.add(attempt)
  return stops
}

function earlierWriters(messages, ref) {
  return new Set([...messages.values()].filter(row => row.issued && row.key.channel === thread(ref)).map(row => row.key.targetAttempt))
}

// The rule from review-cycle for another writer. Installed cases cannot share a file.
function mustWait(messages, ref, attempt, stops) {
  return [...earlierWriters(messages, ref)].some(other => other !== attempt && !stops.has(other))
}

// The stop belongs to the read. Wherever the read moves, a test can stand right after it.
function readMessages(host, at) {
  const messages = host.get('messages', new Map())
  at('messages read')
  return messages
}

function record(host, key, change, { at = () => {}, refuses = () => false } = {}) {
  return deliver({ ...key, operation: change.observations ? 'reconcile' : 'dispatch', settingsRevision: 3 }, {
    transact(_, __, decide) {
      at('deciding')
      let added
      const reply = host.sessions.transact(key.targetAttempt, () => {
        // Read the messages and decide inside this transaction. All tickets share them. A refusal saves nothing.
        const messages = readMessages(host, at), saved = messages.get(key.messageId)
        if (refuses(messages)) return {}
        const step = decide({
          lookup: saved ? 'existing' : 'first', saved, origin: key, current: key,
          nowMs: 10, readByMs: 30, readUntilMs: 40, hold: false, target: 'idle', observations: [],
          event: { attention: 'immediate', revision: 3 },
          settings: { channel: key.channel, listener: key.recipient, revision: 2, mode: 'sync', locked: true },
          adapter: { verified: true, ping: true, queue: true, wake: true, steer: false }, ...change,
        })
        if (step.save) host.save('messages', messages.set(key.messageId, step.save))
        added = step.save && !saved
        change.dispatched?.(step.dispatch)
        return { result: step.result }
      })
      if (added) log(host.root, 'messages', key.messageId)
      return reply
    },
  })
}

// Tickets saves one notice for the parked writer and refuses a finding that an earlier notice names on the same head.
function notify(host, ref, read) {
  const { attempt, wait, evidence: { prs: [{ finding, id, head, base }] } } = host.get('ticket/' + ref)
  const claimGeneration = wait.claimGeneration, label = claimGeneration + '/' + finding.revision
  const wake = {
    ...project, kind: 'wake', ref, actor: 'writer', attempt, claimGeneration,
    wait: wait.id, finding: finding.revision, pull: { id, head, base },
  }
  const findings = host.get('findings/' + ref, new Map())
  host.save('findings/' + ref, findings.set(label, findings.get(label)))
  const { notification } = reconcile(host, ref, wake, writerGrant(host, ref, claimGeneration), read)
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

// The caller can stop at a named point. Each locked part checks and saves in one step, and a pause takes the same lock.
async function deliverRepair(root, ref, { stops = [], unlocked } = {}) {
  const host = open(root), at = point => { if (stops.includes(point)) stop(point) }
  const oneStep = unlocked ? work => work() : work => locked(root, ref, work)
  at('start')
  const order = await oneStep(() => notify(host, ref, () => at('noticing')))
  if (!order) return 'withheld'
  const { attempt, id, coordinated, wake } = order
  at('before the admission')
  const refused = await oneStep(async () => {
    const booked = host.get('intent/' + id)
    if (booked && inspectAdmission(booked.intent, host.runner, booked.binding) === 'admitted') return
    if (mustWait(host.get('messages', new Map()), ref, attempt, await stopsOf(host, ref))) return 'held'
    if (!mayRepair(host, wake)) return 'withheld'
    at('admitting')
    admit(host, id, coordinated, wake.pull.head, unlocked)
  })
  if (refused) return refused
  at('before the message')
  const { binding, session } = host.sessions.transact(attempt, row => ({ result: row }))
  const key = {
    source: 'repo-7', channel: thread(ref), messageId: id, digest: hash(id), recipient: 'writer', account: binding.account,
    session, targetAttempt: attempt, route: binding.route, addressed: true, fromAgent: true,
  }
  let action, refusal
  const kept = await oneStep(async () => {
    // Read every stop again just before the transaction. Inside it a writer without one of these stops still holds the message.
    const stops = await stopsOf(host, ref)
    const refuses = messages => refusal = mustWait(messages, ref, attempt, stops) ? 'held' : !mayRepair(host, wake) && 'withheld'
    const { receipt } = record(host, key, { sendUntilMs: 40, dispatched: value => { action = value } }, { at, refuses })
    if (refusal) return refusal
    // Without a receipt nothing is known to be saved.
    assert.ok(receipt)
    if (!action) return 'recorded'
  })
  if (kept) return kept
  at('before the wake')
  log(root, 'wakes', [ref, attempt, action])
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
    inbox: logged(root, 'wakes'),
    // Every repair reservation in Runner, also one without an admission.
    repairs: host.runner.prepare("SELECT key, binding FROM attempts WHERE key LIKE 'repair/%' ORDER BY rowid").all()
      .map(row => [row.key, row.binding ? 'admitted at ' + JSON.parse(row.binding)[1] : 'reserved']),
    findings: Object.fromEntries([...host.get('findings/' + ref, [])].map(([label, id]) => [label, status(id)])),
  }
}
