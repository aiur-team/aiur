// A second finding waits while its writer is idle, and the process that received it ends. Later passes get no event and have to find it in the review ledger.
// Real: the installed packages, a fresh process for every host step, and SQLite files that each step opens again.
// Simulated: the clock, the ticket facts, the posted findings, and the writer with its endpoint, activity and reads.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { sessionStore } from '@aiur/group-runner/store'
import { reconcileTicket } from '@aiur/group-tickets/reconcile'
import { mayDispatchRepair, reviewPass } from '@aiur/group-triggers/review'
import { deliver, readReceipt } from '@aiur/message-delivery/receipts'

const project = { repoId: '7', scope: 'game', ref: '42', generation: 'one' }
const pull = { id: '8', head: 'H1', base: 'B' }, writer = { ...project, actor: 'writer', claimGeneration: '5' }
const wait = { id: 'park', attempt: 'W1', claimGeneration: '5' }
const binding = { attempt: 'W1', generation: '5', route: 'local', account: 'team', model: 'maker', role: 'writer' }
const hash = text => createHash('sha256').update(text).digest('hex')

const destination = ({ targetAttempt, account, route, session }) => JSON.stringify([targetAttempt, account, route, session])
const address = ({ binding: { attempt, account, route }, session }, { finding, notification }, receipt) => ({
  source: 'repo-7', channel: 'review', messageId: JSON.stringify([receipt.key, finding]), digest: hash(notification + finding),
  recipient: writer.actor, account, session, targetAttempt: attempt, route, addressed: true, fromAgent: true,
})

// A host step is a new process. It gets its name, the folder and the kind of caller. Only a hook or a sweep also names a finding.
const steps = { hook: receive, sweep: receive, pass }
if (process.argv[2]) {
  const [step, root, caller, finding] = process.argv.slice(2)
  using host = open(root)
  await steps[step](host, caller, finding, step)
  process.exit(0)
}

function file(root, name) {
  const db = new DatabaseSync(join(root, name + '.sqlite'), { timeout: 5000 })
  db.exec('CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, value BLOB)')
  const get = id => {
    const row = db.prepare('SELECT value FROM saved WHERE id = ?').get(id)
    return row && deserialize(row.value)
  }
  const save = (id, value) => db.prepare('REPLACE INTO saved VALUES (?,?)').run(id, serialize(value))
  function change(id, edit) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = get(id), result = edit(value)
      save(id, value)
      db.exec('COMMIT')
      return result
    } finally { if (db.isTransaction) db.exec('ROLLBACK') }
  }
  return { db, get, save, change }
}

// The endpoint belongs to the writer. It has its own file, and it keeps every message that arrives, also a second copy.
function open(root, mode) {
  const own = file(root, 'host'), endpoint = file(root, 'endpoint'), runner = new DatabaseSync(join(root, 'runner.sqlite'), { timeout: 5000 })
  return { ...own, sessions: sessionStore(own.db, mode), endpoint, runner, [Symbol.dispose]() { for (const db of [own.db, endpoint.db, runner]) db.close() } }
}

// The publisher posted this finding. Tickets adds it to the notice of the same wait.
function post(host, revision) {
  return host.change('view', ({ ticket, writer: grant }) => {
    ticket.evidence.prs[0].finding = { ...pull, contribution: 'work', step: 'make', revision, actionable: true, handled: false }
    const { notification } = reconcileTicket({ ...writer, kind: 'wake', pull, attempt: 'W1', wait: wait.id, finding: revision },
      { transact: (_, apply) => apply(ticket, grant, ticket.revision + '+') })
    assert.ok(notification)
    return notification
  })
}

async function receive(host, caller, finding, origin) {
  const notification = post(host, finding)
  await handle(host, caller, { ...project, kind: 'repair', origin, signalId: origin + '-' + finding, pull, step: 'make',
    attempt: 'W1', wait: wait.id, finding, notification })
}

// No event and no finding comes in here. Everything to do is in the reopened ledger.
async function pass(host, caller) {
  settle(host)
  if (caller === 'receipts only') return
  for (const { signal } of host.get('ledger').observations.values()) if (signal.kind === 'repair') await handle(host, caller, signal)
}

// Runner books one attempt for a repair, whoever asks.
function book({ runner }, key) {
  const coordinated = { work: project.ref, generation: '5', child: key }, intent = { key, intentDigest: hash(key), coordinated }
  const { attempt } = reserveAttempt(intent, runner), payload = { inputHash: hash(key), revision: pull.head, limitRef: 'offline', deadlineMs: 50 }
  const { admitted } = reserveAttempt(intent, runner, { attempt, payload, grant: { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear: true } })
  return admitted ? { key, attempt } : null
}

async function handle(host, caller, signal) {
  const { receipt } = await reviewPass(signal, {
    transact: (_, apply) => host.change('ledger', ledger => apply(ledger, host.get('view'))),
    async admit({ key }, recheck) {
      return recheck(host.get('view')) ? book(host, key) : 'refused'
    },
    // No booking loses its reply here. lost-repair covers that.
    async lookup() { return null },
  })
  const sent = receipt && reserve(host, caller, signal, receipt)
  if (sent) host.endpoint.change('inbox', inbox => inbox.push({ ...sent, finding: signal.finding }))
}

// One repair wakes its writer once. A later finding needs the proven read of every earlier one, and the same writer active at the same place.
function mayFollow(messages, key, target) {
  const [repair] = JSON.parse(key.messageId)
  const earlier = [...messages.values()].filter(({ key: other }) => other.messageId !== key.messageId && JSON.parse(other.messageId)[0] === repair)
  return earlier.every(({ key: other, status }) => status.receipt === 'consumed' && target === 'active' && destination(other) === destination(key))
}

// The decision and its record share one transaction with the session. Without sendUntilMs nothing is sent, and the finding stays open.
function decideOn(host, key, operation, state) {
  let action
  deliver({ ...key, operation, settingsRevision: 3 }, { transact: (_, __, decide) => host.sessions.transact(key.targetAttempt, row => {
    const messages = host.get('messages'), saved = messages.get(key.messageId)
    const { save, dispatch, result } = decide({
      lookup: saved ? 'existing' : 'first', saved, origin: key, current: key, nowMs: 10, readByMs: 30, readUntilMs: 40, hold: false,
      event: { attention: 'immediate', revision: 3 }, settings: { channel: key.channel, listener: key.recipient, revision: 2, mode: 'sync', locked: true },
      adapter: { verified: true, ping: true, queue: true, wake: true, steer: false }, target: 'pull', observations: [], ...state(messages, row),
    })
    if (save) host.save('messages', messages.set(key.messageId, save))
    action = dispatch
    return { result }
  }) })
  return action
}

function reserve(host, caller, signal, receipt) {
  const key = address(host.sessions.transact(signal.attempt, row => ({ result: row })), signal, receipt)
  const action = decideOn(host, key, 'dispatch', (messages, row) => {
    // Only a reading of exactly this place counts.
    const target = host.endpoint.get('activity').get(destination(key)), current = destination(address(row, signal, receipt)) === destination(key)
    const allowed = target && current && mayDispatchRepair(signal, receipt, host.get('view'), host.get('ledger')) &&
      mayFollow(messages, key, caller === 'sends while idle' ? 'active' : target)
    return { target, sendUntilMs: allowed ? 40 : undefined }
  })
  return action && { key, action }
}

// Save what the endpoint proves. Message Delivery decides which facts belong to which message.
function settle(host) {
  const observations = host.endpoint.get('facts')
  for (const { key } of host.get('messages').values()) decideOn(host, key, 'reconcile', () => ({ observations }))
}

/** A parked writer, and empty records. */
function create(root) {
  using host = open(root, 'create')
  host.save('view', { enabled: true, complete: true, review: null, reviewer: null, writer: { ...writer, actions: ['repair'], expiresAtMs: 90 }, ticket: {
    ...project, revision: '1', atMs: 10, attempt: 'W1', publishedHead: 'H1', wait, holds: {}, notifications: new Map(), receipts: new Map(),
    evidence: {
      complete: true, closed: false, ready: true, automatic: false, confirmedLaunch: true, owner: 'self', granted: true, competingOffer: false,
      attempt: 'waiting', labels: [], children: [], proof: null, steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }],
      prs: [{ ...pull, state: 'review', contribution: 'work' }],
    },
  } })
  host.save('ledger', { observations: new Map(), receipts: new Map() })
  host.save('messages', new Map())
  host.sessions.transact('W1', () => ({ save: { binding, session: 'S1', delivered: [], turns: 1, turnOpen: false } }))
  host.endpoint.save('inbox', [])
  host.endpoint.save('facts', [])
  host.endpoint.save('activity', new Map())
}

/** What the files say now, above all what arrived at the writer. */
function look(root) {
  using host = open(root)
  const messages = [...host.get('messages').values()], { ticket } = host.get('view')
  return {
    arrived: host.endpoint.get('inbox').map(({ finding, action, key }) => [finding, action, key.targetAttempt, key.session]),
    receipts: [...ticket.notifications.values()].flatMap(({ findings }) => findings).map(finding => {
      const saved = messages.find(({ key }) => JSON.parse(key.messageId)[1] === finding)
      return [finding, saved ? readReceipt(saved.key, { lookup: 'existing', saved, origin: saved.key, nowMs: 10, readUntilMs: 40, observations: [] }).receipt : 'held']
    }),
    booked: host.runner.prepare('SELECT count(*) AS n FROM attempts').get().n,
    observed: [...host.get('ledger').observations.values()].map(({ signal }) => signal.origin + ' ' + signal.finding),
  }
}

async function story(t, caller) {
  const root = mkdtempSync(join(tmpdir(), 'aiur-held-repair-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  create(root)
  async function step(name, finding = '') {
    const child = spawn(process.execPath, [import.meta.filename, name, root, caller, finding], { env: {}, stdio: ['ignore', 'ignore', 'pipe'], timeout: 20_000 })
    const errors = child.stderr.setEncoding('utf8').toArray(), [code] = await once(child, 'close')
    assert.equal(code, 0, (await errors).join(''))
  }
  const expect = (arrived, receipts, why) => {
    const { observed, booked, ...now } = look(root)
    assert.deepEqual({ ...now, booked }, { arrived, receipts, booked: 1 }, why)
    return observed
  }
  const at = { targetAttempt: 'W1', account: 'team', route: 'local', session: 'S1' }, elsewhere = { ...at, session: 'S2' }
  const edit = use => { using host = open(root); use(host) }
  const writerIs = (state, place = at) => edit(({ endpoint }) => endpoint.change('activity', activity => activity.set(destination(place), state)))
  const moveTo = session => edit(({ sessions }) => sessions.transact('W1', row => ({ save: { ...row, session } })))
  // The turn read the last message that arrived. A place other than its own is another reader.
  const read = place => edit(({ endpoint }) => {
    const { key } = endpoint.get('inbox').at(-1)
    endpoint.change('facts', facts => facts.push({ key: { ...key, ...place }, kind: 'consumed', turn: 'turn-' + facts.length, atMs: 10 }))
  })
  const woken = ['F1', 'wake', 'W1', 'S1'], followed = ['F2', 'nextTurn', 'W1', 'S1']
  const held = [['F1', 'consumed'], ['F2', 'held']]

  writerIs('idle')
  await step('hook', 'F1')
  await step('sweep', 'F1')
  expect([woken], [['F1', 'unknown']], 'F1 wakes the writer once')
  // The processes that receive F2 end here. Nothing names it again before it is sent.
  writerIs('active')
  await step('hook', 'F2')
  await step('sweep', 'F2')
  expect([woken], [['F1', 'unknown'], ['F2', 'held']], 'F2 waits for the read of F1')
  read()
  writerIs('idle')
  await step('pass')
  assert.deepEqual(expect([woken], held, 'an idle writer gets no second wake'), ['hook F1', 'sweep F1', 'hook F2', 'sweep F2'])
  // An active session with another name is not the writer that read F1.
  writerIs('active', elsewhere)
  await step('pass')
  moveTo('S2')
  await step('pass')
  expect([woken], held, 'another destination gets nothing')
  moveTo('S1')
  if (caller === 'forgets F2') edit(host => host.change('ledger', ({ observations }) => {
    for (const [id, { signal }] of observations) if (signal.finding === 'F2') observations.delete(id)
  }))

  writerIs('active')
  await Promise.all([step('pass'), step('pass')])
  expect([woken, followed], [['F1', 'consumed'], ['F2', 'unknown']], 'F2 goes out once without a new event')
  read({ session: 'S2' })
  await step('pass')
  expect([woken, followed], [['F1', 'consumed'], ['F2', 'unknown']], 'another reader proves nothing')
  read()
  for (const state of ['active', 'idle']) {
    writerIs(state)
    await step('pass')
    await step('hook', 'F2')
  }
  expect([woken, followed], [['F1', 'consumed'], ['F2', 'consumed']], 'nothing is sent again')
}

test('a later pass finds the held second finding in the reopened ledger and sends it once to its active writer', async t => {
  const fails = (caller, why) => assert.rejects(story(t, caller), error => error instanceof assert.AssertionError && error.message.startsWith(why), caller)
  await Promise.all([
    story(t, 'retries'),
    fails('sends while idle', 'an idle writer gets no second wake'),
    fails('receipts only', 'F2 goes out once without a new event'),
    fails('forgets F2', 'F2 goes out once without a new event'),
  ])
})
