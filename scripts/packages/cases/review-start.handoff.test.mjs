// A ready event is lost, and a sweep finds it. Follow it from Triggers to the reviewer's session in Runner, also when the host is killed on the way.
// Real: the installed packages, a new process for every host step, its SIGKILL, and SQLite files that each step opens again.
// Simulated: the pull requests, ticket facts, rights, clock and the receiver. The receiver has its own file, and only that file says what arrived.
// Nothing here shows that a reviewer read or accepted anything, or finished a review.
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
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { runProfiledTurn } from '@aiur/group-runner/profile'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { sessionStore } from '@aiur/group-runner/store'
import { reconcileTicket } from '@aiur/group-tickets/reconcile'
import { receiveReady, reconcileReady } from '@aiur/group-triggers/ready-inbox'
import { mayDispatchReview, reviewPass } from '@aiur/group-triggers/review'
import { advance } from '@aiur/group-workflow/graph'
import { reviewRound } from '@aiur/group-workflow/round'
import { checkpointSweep } from '@aiur/repository-mirror/sweep'

const hash = text => createHash('sha256').update(text).digest('hex')
const project = { repoId: '7', scope: 'game', generation: 'one' }, tickets = { 8: '42', 9: '43' }
const steps = [
  { id: 'make', kind: 'work', by: { id: 'writer', family: 'A' }, needs: [], instructions: 'build', retries: 0 },
  { id: 'check', kind: 'review', by: { id: 'reader', family: 'B' }, needs: ['make'], reviews: ['make'], instructions: 'review', differentFamily: true, retries: 0 },
]
const available = new Set(['writer', 'reader']), { definition } = advance({ steps, available })
const brief = 'Independent review. Read the assigned revision only.', guide = 'Compare the approved behavior with this exact commit.'

// Runner keeps one booking for a review. The same key gives the same terms in every process.
const terms = (key, pr) => ({ intent: { key, intentDigest: hash(key), coordinated: { work: tickets[pr], generation: '5', child: key } },
  payload: { inputHash: hash(key), revision: 'H1', limitRef: 'offline', deadlineMs: 50 } })

// Each host step is a new process. It gets its name, the folder, the allowed turns and the point where it is killed.
if (process.argv[2]) {
  const [name, root, turns, detail] = process.argv.slice(2)
  using host = open(root)
  const result = await { sweep, signal, start }[name](host, detail, Number(turns))
  process.stdout.write(JSON.stringify(result))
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

function open(root, mode) {
  const own = file(root, 'host'), receiver = file(root, 'receiver'), [runner, mirror] = ['runner', 'mirror'].map(name => new DatabaseSync(join(root, name + '.sqlite'), { timeout: 5000 }))
  const inbox = { read: () => own.get('inbox'), change: edit => own.change('inbox', edit) }
  return { ...own, inbox, receiver, runner, mirror, sessions: sessionStore(own.db, mode), [Symbol.dispose]() { for (const db of [own.db, receiver.db, runner, mirror]) db.close() } }
}

/** One ticket whose pull request is ready for its first review. */
function facts(pr) {
  const owner = { ...project, ref: tickets[pr] }, pull = { id: pr, head: 'H1', base: 'B' }
  const writer = { ...owner, actor: 'writer', claimGeneration: '5', actions: ['requestReview'], expiresAtMs: 90 }
  const ticket = {
    ...owner, revision: '1', atMs: 10, attempt: 'W1', publishedHead: 'H1', wait: { id: 'park', attempt: 'W1', claimGeneration: '5' },
    holds: {}, notifications: new Map(), receipts: new Map(),
    evidence: {
      complete: true, closed: false, ready: true, automatic: false, confirmedLaunch: true, owner: 'self', granted: true, competingOffer: false,
      attempt: 'waiting', labels: [], children: [], proof: null, steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }],
      prs: [{ ...pull, state: 'readyForReview', contribution: 'work' }],
    },
  }
  const { notification } = reconcileTicket({ ...owner, kind: 'wake', actor: 'writer', claimGeneration: '5', pull, attempt: 'W1' },
    { transact: (_, apply) => apply(ticket, writer, '2') })
  assert.ok(notification)
  const approved = { feedback: 'none', change: 'work', target: { ...owner, pull, round: 1, notification, step: 'check', writer: 'writer', reviewer: 'reader', claimGeneration: '5', definition } }
  const review = { steps, available, approved, current: structuredClone(approved), receipts: [{ step: 'make', definition, by: 'writer' }],
    open: true, ready: true, complete: true, eligible: true, previous: [] }
  const { status, handoff } = reviewRound(review)
  assert.equal(status, 'ready')
  return { enabled: true, complete: true, ticket, writer, review, reviewer: { actor: 'reader', role: 'review', readOnly: true, expiresAtMs: 80, handoff } }
}

function create(root) {
  using host = open(root, 'create')
  for (const pr of Object.keys(tickets)) host.save('facts/' + pr, facts(pr))
  host.save('inbox', { ready: new Map(), ledger: { observations: new Map(), receipts: new Map() } })
  for (const name of ['opened', 'guides', 'turns']) host.receiver.save(name, [])
}

/** The booking side of a pass. `killed` is the point where this process ends. */
function booking(host, killed) {
  return {
    async admit({ key, work }, allowed) {
      if (!allowed()) return 'refused'
      const { id } = work.handoff.pull, { intent, payload } = terms(key, id), { attempt } = reserveAttempt(intent, host.runner)
      host.save('booked/' + key, { id, attempt })
      const { admitted } = reserveAttempt(intent, host.runner, { attempt, payload, grant: { ...intent.coordinated, attempt, owned: true, host: true, spend: true, holdsClear: true } })
      assert.ok(admitted)
      if (id === '8') killed?.('booked')
      return { key, attempt }
    },
    async lookup(key) {
      const { id, attempt } = host.get('booked/' + key) ?? {}
      if (!attempt) return null
      const { intent, payload } = terms(key, id)
      return inspectAdmission(intent, host.runner, { attempt, payload }) === 'admitted' ? { key, attempt } : null
    },
  }
}

/** A complete read of the repository. It saves both ready pull requests and starts nothing. */
function sweep(host) {
  const at = minute => '2026-06-24T12:0' + minute + ':00Z'
  const items = Object.keys(tickets).map((objectId, i) => ({ repoId: '7', scope: 'game', visibility: 'private', kind: 'pullRequest', objectId,
    version: at(i), normalizedHash: hash(objectId), head: 'H1', draft: false, open: true, source: 'sweep' }))
  return checkpointSweep({ repoId: '7', scope: 'game', visibility: 'private' }, host.mirror, {
    async read() { return { items, next: null, until: at(5) } },
    async reread() { assert.fail('nothing is disputed') },
    deliver: async (id, change) => receiveReady(host.inbox, id, change, (input, known) => input.normalizedHash === known.normalizedHash),
  }, 1)
}

/** A ready event of PR 8 that arrives by itself. It asks Runner to start the review with its own signal. */
async function signal(host, signalId, turns) {
  const event = { ...project, kind: 'review', ref: tickets[8], pull: { id: '8', head: 'H1', base: 'B' }, round: 1, origin: 'hook', signalId }, { admit, lookup } = booking(host)
  const { status, receipt } = await reviewPass(event, {
    transact: (_, apply) => host.inbox.change(({ ledger }) => apply(ledger, host.get('facts/8'))),
    admit: (order, recheck) => admit(order, () => recheck(host.get('facts/8'))), lookup,
  }), may = () => mayDispatchReview(event, receipt, host.get('facts/8'), host.inbox.read().ledger)
  const { kind, reason } = receipt && may() ? await review(host, '8', receipt, may, turns, () => {}) : { kind: 'not started' }
  return [status, reason ? kind + ' ' + reason : kind, host.inbox.read().ledger.observations.size]
}

/** One host pass over the saved events. It asks Runner to start every booked review that may still start. */
async function start(host, point, turns) {
  const killed = at => { if (at === point) process.kill(process.pid, 'SIGKILL') }, { admit, lookup } = booking(host, killed), view = (_, { objectId }) => host.get('facts/' + objectId)
  const lines = await reconcileReady(host.inbox, { facts: view, lookup, admit: (order, recheck) => admit(order, () => recheck(host.inbox.read())) })
  const rows = []
  for (const { pull, status, signal, receipt } of lines) {
    const may = () => mayDispatchReview(signal, receipt, host.get('facts/' + pull), host.inbox.read().ledger)
    const { kind, reason } = receipt && may() ? await review(host, pull, receipt, may, turns, pull === '8' ? killed : () => {}) : { kind: 'not started' }
    rows.push([pull, status, reason ? kind + ' ' + reason : kind])
  }
  return rows
}

function review(host, pr, { key, attempt }, may, turns, killed) {
  const path = '.agents/skills/review/SKILL.md', pins = [{ id: 'review', action: 'aiur-review', path, sha256: hash(guide), clients: ['codex'] }]
  const binding = { attempt, generation: '5', route: 'local', account: 'team', model: 'reader', role: 'review' }, { receiver } = host
  const own = name => receiver.get(name).filter(row => row.attempt === attempt), add = (name, row) => receiver.change(name, rows => { rows.push({ attempt, ...row }) })
  const provider = {
    async open() {
      add('opened', { session: 'session-' + attempt })
      killed('opened')
      return 'session-' + attempt
    },
    async find() { return own('opened')[0]?.session ?? null },
    async restrict(session, rules) { return { ...rules, session, role: 'review', model: 'reader', revision: 'H1' } },
    async receipts() { return own('guides').map(({ attempt: _, ...row }) => row) },
    async deliver(session, step, { digest, body }, scope) {
      assert.equal(hash(body), digest)
      add('guides', { session, step, digest, scope })
      if (own('guides').length === 1) killed('first guide')
    },
    async turn(session, { prompt }) {
      killed('turn counted')
      add('turns', { session, prompt, turn: own('turns').length + 1, guides: own('guides').map(({ digest }) => digest) })
      killed('turn received')
      return { output: 'a reply' }
    },
  }
  return runProfiledTurn({
    project: 'game', ticket: 'Review PR ' + pr + ' at H1',
    profile: { project: 'game', revision: 'policy', checkout: 'H1', role: 'review', step: 'check', pins, requiredTools: ['read'],
      blocks: [{ origin: 'role/review', body: brief, digest: hash(brief) }],
      guides: [{ origin: 'role/review', query: '/review', operation: 'guide.review', major: 1, id: 'review' }] },
    skills: { client: 'codex', files: new Map([[path, Buffer.from(guide)]]), grants: new Set(['review']), manifest: structuredClone(pins), maxBytes: 1000 },
    directory: { host: 'local', installed: {}, catalog: [{ operation: 'guide.review', major: 1, guide: 'aiur-review', hosts: ['local'], effect: 'read', aliases: ['/review'], example: path }] },
    run: { binding, step: 'check', revision: 'H1', hosted: false, progressIntervalMs: 0, optional: [], maxGuideBytes: 1000,
      tools: { required: [], permitted: ['read'] }, limits: { turns, callsPerTurn: 1, deadlineMs: 50, spendCap: 'offline' } },
  }, provider, { ...host.sessions, owns: (id, generation) => id === attempt && generation === '5' && may() }, () => 10)
}

/** What the files say now about one pull request. The first three come from the receiver, and `turn` from Runner with the receiver's record. */
async function look(root, pr) {
  using host = open(root)
  const { runner: reservations, receiver, sessions } = host
  // Runner creates its table with the first booking.
  const any = reservations.prepare("SELECT 1 FROM sqlite_master WHERE name='attempts'").get()
  const booked = any ? reservations.prepare('SELECT key, attempt FROM attempts').all().filter(({ key }) => host.get('booked/' + key).id === pr) : []
  const own = name => receiver.get(name).filter(({ attempt }) => attempt === booked[0]?.attempt), last = own('turns').at(-1)
  const answer = booked.length && await recoverAttempt(booked[0].key, 0, { reservations, sessions, access: () => 'result',
    async lookup(binding) { return last && { binding, generation: '5', ...terms(booked[0].key, pr).payload, session: last.session, turn: last.turn, guides: last.guides, disposition: 'Started', events: [] } },
    async cancel() { assert.fail('reading cancels nothing') } })
  return { opened: own('opened').length, guides: own('guides').map(({ digest }) => digest), turns: own('turns').map(({ prompt }) => prompt), booked: booked.length,
    turn: answer?.attempt === booked[0]?.attempt ? { ...answer, attempt: 'same' } : answer }
}

const both = [hash(brief), hash(guide)]
// Runner says only that the turn reached the receiver with both guides. There is no answer, outcome or end in it.
const arrived = pr => ({ booked: 1, opened: 1, guides: both, turns: ['Review PR ' + pr + ' at H1'], turn: { attempt: 'same', disposition: 'Started', events: [], requiredGuides: 'reported' } })
const unresolved = { ...arrived('8'), turns: [], turn: 'uncertain' }

async function story(t, turns, tell) {
  const root = mkdtempSync(join(tmpdir(), 'aiur-review-start-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  create(root)
  async function step(name, detail = '') {
    const child = spawn(process.execPath, [import.meta.filename, name, root, String(turns), detail], { env: {}, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000 })
    const [out, errors] = [child.stdout, child.stderr].map(stream => stream.setEncoding('utf8').toArray()), [code, killed] = await once(child, 'close')
    if (killed) return killed
    assert.equal(code, 0, (await errors).join(''))
    return JSON.parse((await out).join(''))
  }
  await tell(step, pr => look(root, pr))
}

const done = { state: 'complete', cursor: '2026-06-24T12:05:00Z', undelivered: 0 }
/** Nobody saw the event. Two sweeps, the late event, its replay and a second event all lead to the one review. */
async function lostEvent(step, seen) {
  for (let i = 0; i < 2; i++) assert.deepEqual(await step('sweep'), done)
  assert.equal((await seen('8')).booked, 0, 'a sweep books nothing')
  assert.deepEqual(await step('start'), [['8', 'accepted', 'done'], ['9', 'accepted', 'done']])
  assert.deepEqual(await seen('8'), arrived('8'))
  // Triggers keeps the two swept events. A new event joins them, and a replay adds none.
  for (const [id, known] of [['late', 3], ['late', 3], ['second', 4]]) {
    const own = await step('signal', id)
    assert.deepEqual((await seen('8')).turns, arrived('8').turns, 'the event itself adds no turn')
    assert.deepEqual(own, ['recovered', 'stopped turns', known])
    await step('sweep')
    // The booking is still valid, so Triggers allows a start each time. Only the turn limit in Runner refuses it.
    const rows = await step('start')
    assert.deepEqual((await seen('8')).turns, arrived('8').turns, 'one booking gives one turn')
    assert.deepEqual(rows, [['8', 'recovered', 'stopped turns'], ['9', 'recovered', 'stopped turns']])
  }
  for (const pr of ['8', '9']) assert.deepEqual(await seen(pr), arrived(pr))
}

/** The same events while Runner still allows more turns. Each one reaches the receiver by itself, without the pass. */
async function everyTurn(step, seen) {
  await step('sweep')
  await step('start')
  for (const [i, id] of ['late', 'late', 'second'].entries()) {
    assert.deepEqual((await step('signal', id)).slice(0, 2), ['recovered', 'done'])
    assert.equal((await seen('8')).turns.length, i + 2, 'event ' + id + ' gives its own turn')
  }
  assert.deepEqual((await step('start'))[0], ['8', 'recovered', 'done'])
  assert.equal((await seen('8')).turns.length, 5, 'the pass gives its own turn')
}

/** The host is killed at one point of PR 8. What the receiver has then, what the next pass says, and what the receiver has at the end. */
const kills = [
  ['booked', { opened: 0, guides: [], turns: [] }, 'done', arrived('8')],
  ['opened', { opened: 1, guides: [], turns: [] }, 'done', arrived('8')],
  ['first guide', { opened: 1, guides: [both[0]], turns: [] }, 'done', arrived('8')],
  // The next pass says the same about these two. Only the receiver's own record tells them apart.
  ['turn counted', { opened: 1, guides: both, turns: [] }, 'uncertain', unresolved],
  ['turn received', { opened: 1, guides: both, turns: arrived('8').turns }, 'uncertain', arrived('8')],
]
const killedAt = ([point, left, next, end]) => async (step, seen) => {
  await step('sweep')
  assert.equal(await step('start', point), 'SIGKILL', point)
  const { booked, turn: _, ...rest } = await seen('8')
  assert.deepEqual({ booked, ...rest }, { booked: 1, ...left }, point)
  await step('sweep')
  assert.deepEqual((await step('start'))[0], ['8', 'recovered', next], point)
  assert.deepEqual(await seen('8'), end, point)
  assert.deepEqual(await step('start'), [['8', 'recovered', next === 'done' ? 'stopped turns' : next], ['9', 'recovered', 'stopped turns']], point)
  for (const [pr, expected] of [['8', end], ['9', arrived('9')]]) assert.deepEqual(await seen(pr), expected, point)
}

test('a recovered ready event gives its reviewer one turn across restarts, and a turn that may be lost stays uncertain', async t => {
  await Promise.all([
    story(t, 1, lostEvent),
    ...kills.map(row => story(t, 1, killedAt(row))),
    // Controls: with room for more turns, each event and each later pass sends the same review again. So only the limit stopped them above.
    story(t, 5, everyTurn),
    assert.rejects(story(t, 2, lostEvent), ({ message, actual }) => {
      assert.match(message, /^the event itself adds no turn/)
      assert.deepEqual(actual, [...arrived('8').turns, ...arrived('8').turns])
      return true
    }),
  ])
})
