import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { observe } from '@aiur/repository-mirror/observe'
import { checkpointSweep } from '@aiur/repository-mirror/sweep'
import { deliver, readReceipt } from '@aiur/message-delivery/receipts'
import { mayDispatchRepair, mayDispatchReview, reviewPass } from '@aiur/group-triggers/review'
import { receiveReady, reconcileReady } from '@aiur/group-triggers/ready-inbox'
import { reconcileTicket } from '@aiur/group-tickets/reconcile'
import { advance } from '@aiur/group-workflow/graph'
import { resumeStep } from '@aiur/group-workflow/instance'
import { reviewRound } from '@aiur/group-workflow/round'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { evaluateReview } from '@aiur/review-policy/policy'
import { sessionStore } from '@aiur/group-runner/store'
import { runProfiledTurn } from '@aiur/group-runner/profile'

const hash = text => createHash('sha256').update(text).digest('hex')
const scope = { scope: 'game', repoId: '7', visibility: 'private' }
const project = { repoId: scope.repoId, scope: scope.scope, ref: '42', generation: 'one' }
const writer = { ...project, actor: 'writer', claimGeneration: '5' }
const steps = [
  { id: 'make', kind: 'work', by: { id: 'writer', family: 'A' }, needs: [], instructions: 'build', retries: 0 },
  { id: 'check', kind: 'review', by: { id: 'reader', family: 'B' }, needs: ['make'], reviews: ['make'],
    instructions: 'report findings', differentFamily: true, retries: 0 },
]
const available = new Set(['writer', 'reader'])
const { definition } = advance({ steps, available })
const pull = head => ({ id: '8', head, base: 'B' })
const F1 = { id: 'F1', revision: 'F1-r1' }, F2 = { id: 'F2', revision: 'F2-r1' }, F3 = { id: 'F3', revision: 'F3-r1' }

// A restart reconstructs every client. Only the owners' committed records survive.
function desk(root, mode) {
  const db = new DatabaseSync(join(root, 'host.sqlite'), { timeout: 1000 })
  db.exec('CREATE TABLE IF NOT EXISTS journal (id TEXT PRIMARY KEY, value BLOB NOT NULL)')
  const get = (id, fallback) => {
    const row = db.prepare('SELECT value FROM journal WHERE id = ?').get(id)
    return row ? deserialize(row.value) : fallback
  }
  const save = (id, value) => db.prepare('REPLACE INTO journal VALUES (?,?)').run(id, serialize(value))
  function change(id, initial, decide) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const state = get(id, initial), reply = decide(state)
      save(id, state)
      db.exec('COMMIT')
      return reply
    } finally { if (db.isTransaction) db.exec('ROLLBACK') }
  }
  return { get, save, change, sessions: sessionStore(db, mode), [Symbol.dispose]: () => db.close() }
}

function initial() {
  return {
    enabled: true, complete: true, review: null, reviewer: null,
    writer: { ...writer, actions: ['requestReview', 'repair'], expiresAtMs: 90 },
    ticket: {
      ...project, revision: '1', atMs: 10, attempt: 'W1', publishedHead: 'H1',
      wait: { id: 'park', attempt: 'W1', claimGeneration: writer.claimGeneration },
      holds: {}, notifications: new Map(), receipts: new Map(),
      evidence: {
        complete: true, closed: false, ready: true, automatic: false, confirmedLaunch: true,
        owner: 'self', granted: true, competingOffer: false, attempt: 'waiting',
        labels: [], children: [], proof: null,
        steps: [{ id: 'make', prerequisites: [], prerequisiteCoverage: 'complete' }],
        prs: [{ ...pull('H1'), state: 'readyForReview', contribution: 'work-1' }],
      },
    },
  }
}

function notification(state, pr, finding) {
  const event = {
    ...writer, ref: state.ticket.ref, claimGeneration: state.writer.claimGeneration,
    kind: 'wake', pull: pr, attempt: state.ticket.attempt,
    ...(finding && { finding: finding.revision, wait: state.ticket.wait.id }) }
  const result = reconcileTicket(event, { transact: (_, apply) => apply(state.ticket, state.writer, state.ticket.revision + '+') })
  assert.notEqual(result.status, 'uncertain')
  return result.notification ?? null
}

function prepareReview(state, head, history = []) {
  const pr = { ...pull(head), id: state.ticket.evidence.prs[0].id }
  const notice = notification(state, pr)
  const target = { ...project, ref: state.ticket.ref, pull: pr, writer: 'writer', reviewer: 'reader',
    definition, step: 'check', round: history.length + 1, claimGeneration: state.writer.claimGeneration, notification: notice }
  const approved = { target, feedback: hash(JSON.stringify(history)), change: 'patch-' + head }
  state.review = {
    steps, available, receipts: [{ step: 'make', definition, by: 'writer' }],
    approved, current: structuredClone(approved), open: true, ready: true, eligible: true,
    complete: state.complete, previous: history,
  }
  const result = reviewRound(state.review)
  state.reviewer = result.status !== 'ready' ? null
    : { handoff: result.handoff, actor: 'reader', role: 'review', readOnly: true, expiresAtMs: 80 }
  if (notice) assert.equal(state.ticket.notifications.get(notice).repoId, scope.repoId)
  return notice
}

function ready(head, id, round = 1) {
  return { ...project, kind: 'review', pull: pull(head), round, origin: 'hook', signalId: id }
}

function finding(state, row) {
  const pr = state.ticket.evidence.prs[0], at = { ...pull(pr.head), id: pr.id }, { ref, attempt, wait } = state.ticket
  pr.state = 'review'
  pr.finding = { ...at, contribution: 'work-1', step: 'make', revision: row.revision, actionable: true, handled: false }
  const notificationId = notification(state, at, row)
  assert.ok(notificationId)
  return {
    ...project, ref, kind: 'repair', origin: 'hook', signalId: 'hook-' + ref + '-' + row.id, pull: at,
    notification: notificationId, finding: row.revision, attempt, wait: wait.id, step: 'make',
  }
}

function changeHead(state, head, stop, handoff) {
  state.ticket.publishedHead = head
  Object.assign(state.ticket.evidence, { attempt: 'stopped', prs: [{ ...pull(head), state: 'readyForReview', contribution: 'work-' + head }] })
  if (head === 'H2') state.ticket.evidence.prs[0].finding =
    { ...pull('H1'), step: 'make', revision: F2.revision, actionable: true, handled: false }
  const { attempt } = stop, answers = (head === 'H2' ? [F1] : [F1, F2]).map(f => ({
    ...f, head, outcome: 'fixed', commit: 'fix-' + f.id, test: 'green-' + f.id + head,
  }))
  return prepareReview(state, head, [{
    attempt, handoff, change: 'patch-H1', stop,
    report: { attempt, complete: true, findings: [F1, F2] }, answers,
    observed: [F1, F2].map(f => ({ ...f, publication: 'posted', comment: 'comment-' + f.id, thread: 'thread-' + f.id })),
  }])
}

async function offer(d, order, allowed) {
  const review = order.work.kind === 'review', step = review ? 'check' : 'make'
  const id = review ? order.work.handoff.key : order.work.notification, key = 'workflow/' + id
  const attempts = review ? { make: [{ key: 'verified/' + id, verified: true, deadlineMs: 8 }] } : {}
  const run = { id, version: 0, attempts, definition }
  const result = await resumeStep({ steps, available, step, nowMs: 10, deadlineMs: 50 }, {
    async load() { return d.get(key, run) },
    async commit(next, expected) {
      const free = next.id === id && d.get(key, run).version === expected
      if (free) d.save(key, next)
      return free
    },
    async mayStart(s) { return s === step && allowed() },
    async lookup() { assert.fail('a restart must inspect the original admission') },
  })
  assert.equal(result.status, 'start', JSON.stringify(result))
  return result
}

function intentFor(d, key) {
  const entry = d.get('intent/' + key), digest = hash(key)
  return entry?.intent?.intentDigest === digest && entry.binding?.payload?.inputHash === digest ? entry : null
}

// Reserve and admit one attempt in the real local store.
function book(d, runner, id, coordinated, limits, signal, holdsClear = () => true) {
  const intent = { key: coordinated.child, coordinated, intentDigest: hash(id) }
  const { attempt } = reserveAttempt(intent, runner)
  assert.ok(attempt)
  const binding = { attempt, payload: { inputHash: hash(id), limitRef: 'offline', ...limits } }
  d.save('intent/' + id, { intent, binding, signal })
  const grant = { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear: holdsClear() }
  assert.deepEqual(reserveAttempt(intent, runner, { ...binding, grant }), { attempt, admitted: true })
  return binding
}

const noLedger = () => ({ observations: new Map(), receipts: new Map() })

// Every call opens all stores again. The host serializes these local calls. It never invents a receipt when the destination is unreachable.
async function restart(root, options, run) {
  using d = desk(root)
  using runner = new DatabaseSync(join(root, 'runner.sqlite'))
  let failure
  const result = await run(d, {
    async admit(order, signal, allowed) {
      try {
        if (options.change) d.change('view/' + signal.ref, null, options.change)
        if (!allowed()) return 'refused'
        if (signal.kind === 'repair' && mustWait(d, signal, await stopsOf(root, d))) return 'refused'
        const start = await offer(d, order, allowed)
        const { claimGeneration: generation } = order.work.kind === 'review' ? order.work.handoff : order.work
        const coordinated = { work: signal.ref, generation, child: start.key }
        const { attempt } = book(d, runner, order.key, coordinated, { revision: signal.pull.head, deadlineMs: start.deadlineMs }, signal, allowed)
        d.change('admissions', [], events => events.push({ key: order.key, attempt, kind: signal.kind, head: signal.pull.head, ref: signal.ref }))
        if (!options.drop) return { key: order.key, attempt }
      } catch (error) { failure = error }
      throw Error('lost admission reply')
    },
    async lookup(key) {
      const entry = options.unavailable ? null : intentFor(d, key)
      if (!entry || inspectAdmission(entry.intent, runner, entry.binding) !== 'admitted') return null
      return { key, attempt: entry.binding.attempt }
    },
  })
  if (failure) throw failure
  return result
}

const pass = (root, signal, options = {}) => restart(root, options, (d, { admit, lookup }) => reviewPass(signal, {
  transact: (_, apply) => d.change('ledger', noLedger(), ledger => apply(ledger, d.get('view/' + signal.ref))),
  admit: (order, recheck) => admit(order, signal, () => recheck(d.get('view/' + signal.ref))), lookup,
}))

async function reviewerStop(root, receipt, proof) {
  using d = desk(root)
  using reservations = new DatabaseSync(join(root, 'runner.sqlite'))
  const { intent, binding } = intentFor(d, receipt.key) ?? {}
  if (binding?.attempt !== receipt.attempt || inspectAdmission(intent, reservations, binding) !== 'admitted') return null
  const recovered = await recoverAttempt(intent.key, 0, {
    reservations, sessions: d.sessions,
    access: (id, generation) => id === receipt.attempt && generation === intent.coordinated.generation ? 'status' : undefined,
    async lookup({ attempt }) { return proof ?? d.get('provider/' + attempt) },
    async cancel() { throw Error('reading the stop must never cancel a worker') },
  })
  return recovered !== 'uncertain' && recovered.disposition === 'Terminal' && recovered.attempt === receipt.attempt
    ? { attempt: recovered.attempt, confirmed: true } : null
}

function approval(currentHead, approvedHead) {
  return evaluateReview({
    repository: 'game', pr: 8, head: currentHead, policyRev: 'policy', ticket: '42', linked: [],
    policy: { repository: 'game', revision: 'policy', mode: 'required', humanOnly: true, owner: 'owner', humans: ['owner'], tickets: [] },
    author: 'writer', provenance: 'internal', coverage: { reviews: true, threads: true, findings: true },
    approvals: [{ by: 'owner', head: approvedHead }],
  })
}

async function profile(d, receipt, revoke) {
  const { key, attempt } = receipt
  const { binding, intent, signal } = intentFor(d, key)
  const { work, generation } = intent.coordinated, { pull: { id, head }, ref, scope: project } = signal, refused = signal.kind !== 'review'
  assert.deepEqual([ref, binding.payload.revision, binding.attempt], [work, head, attempt])
  const brief = 'Independent review. Read the assigned revision only.'
  const guide = 'Compare approved behavior with this exact commit and report findings.'
  const path = '.agents/skills/review/SKILL.md'
  const pins = [{ id: 'review', action: 'aiur-review', path, sha256: hash(guide), clients: ['codex'] }]
  const input = {
    project, ticket: 'Review PR ' + id + ' at ' + head + ' for ticket ' + ref,
    profile: { project, revision: 'policy', checkout: head, role: 'review', step: 'check', pins,
      blocks: [{ origin: 'role/review', body: brief, digest: hash(brief) }], requiredTools: ['read'],
      guides: [{ origin: 'role/review', query: '/review', operation: 'guide.review', major: 1, id: 'review' }] },
    skills: { client: 'codex', files: new Map([[path, Buffer.from(guide)]]), grants: new Set(['review']),
      manifest: structuredClone(pins), maxBytes: 1000 },
    directory: { host: 'local', installed: {},
      catalog: [{ operation: 'guide.review', major: 1, guide: 'aiur-review', hosts: ['local'],
        effect: 'read', aliases: ['/review'], example: path }] },
    run: { binding: { attempt, generation, route: 'fixture', account: 'private', model: 'reader', role: 'review' },
      step: 'check', revision: head, hosted: false, progressIntervalMs: 0, optional: [], maxGuideBytes: 1000,
      tools: { required: [], permitted: ['read'] }, limits: { turns: 1, callsPerTurn: 1, deadlineMs: 50, spendCap: '0' } },
  }
  const receipts = []
  const owns = (id, epoch) => {
    const state = d.get('view/' + work), saved = intentFor(d, key)
    return id === attempt && epoch === generation && state?.writer?.claimGeneration === epoch &&
      saved?.binding.attempt === id && saved.intent.coordinated?.work === work &&
      saved.intent.coordinated.generation === epoch && mayDispatchReview(signal, receipt, state, d.get('ledger'))
  }
  const provider = {
    async open() { return 'session-' + attempt },
    async find() { return null },
    async restrict(session, rules) {
      assert.deepEqual(rules, { tools: ['read'], callsPerTurn: 1 })
      return { ...rules, session, role: 'review', model: 'reader', revision: head }
    },
    async receipts() { return receipts },
    async deliver(session, step, item, scope) {
      assert.equal(hash(item.body), item.digest)
      receipts.push({ session, step, scope, digest: item.digest })
      if (revoke && receipts.length === 2) d.change('view/' + work, null, revoke)
    },
    async turn(session, { prompt }) {
      assert.equal(prompt, input.ticket)
      assert.deepEqual(receipts.map(r => r.digest), [hash(brief), hash(guide)])
      d.save('provider/' + attempt,
        { ...binding.payload, binding: input.run.binding, generation, session, turn: 1, disposition: 'Started', events: [] })
      d.change('turns', [], turns => turns.push({ work, prompt }))
      return { output: 'reviewed' }
    },
  }
  const result = await runProfiledTurn(input, provider, { ...d.sessions, owns }, () => 10)
  if (revoke || refused) {
    assert.deepEqual([receipts.length, result.kind, result.unmet], [refused ? 0 : 2, 'unsupported', ['permissions']])
    return
  }
  assert.equal(result.kind, 'done', JSON.stringify(result))
}

// The writer's session, current rights and the delivery record share one transaction. Sending comes after it.
function listen(d, signal, receipt, key, target, stops) {
  let action
  const { attempt, ref } = signal
  const result = deliver({ ...key, operation: 'dispatch', settingsRevision: 3 }, {
    transact: (_, __, decide) => d.sessions.transact(attempt, row => {
      const view = d.get('view/' + ref)
      const allowed = mayDispatchRepair(signal, receipt, view, d.get('ledger')) &&
        row?.binding.generation === view.writer.claimGeneration &&
        JSON.stringify(address(row, signal, receipt)) === JSON.stringify(key) && isParked(view, key) && !mustWait(d, signal, stops, key, target)
      const step = record(d, key, decide, { target, sendUntilMs: allowed ? 40 : undefined })
      action = step.dispatch
      return { result: step.result }
    }),
  })
  return result.receipt && action
}

// An earlier message holds the next finding of its repair until its read, a later repair until its receipt, and another writer until the first stopped.
function mustWait(d, { ref, generation, pull, attempt }, stops, key, target) {
  const samePull = id => d.get('ledger').observations.values().some(({ key: saved, signal: s }) =>
    saved === id && s.ref === ref && s.generation === generation && s.pull.id === pull.id)
  return d.get('listener', new Map()).values().some(({ key: other, issued, status }) => {
    if (!issued || other.messageId === key?.messageId) return false
    if (other.targetAttempt !== attempt) return samePull(operation(other)) && !stops.has(other.targetAttempt)
    return key && operation(other) === operation(key) ? status.receipt !== 'consumed' || target !== 'active' || place(other) !== place(key)
      : !['delivered', 'consumed'].includes(status.receipt)
  })
}

// Only Runner's terminal receipt for the exact attempt proves a stop. A message receipt or a newer claim does not.
async function stopsOf(root, d) {
  const stops = new Set()
  for (const { key: { targetAttempt: attempt } } of d.get('listener', new Map()).values())
    if (await reviewerStop(root, { key: 'writer', attempt })) stops.add(attempt)
  return stops
}

// The saved events and the ledger of the hooks change in one transaction. Its methods need their own object.
class ReadyStore {
  constructor(d) { this.d = d }
  read() { return { ready: this.d.get('ready', new Map()), ledger: this.d.get('ledger', noLedger()) } }
  change(edit) { return this.d.change('ready', new Map(), ready => {
    const ledger = this.d.get('ledger', noLedger()), reply = edit({ ready, ledger })
    this.d.save('ledger', ledger)
    return reply
  }) }
}

// PR 8 is at this head and PR 9 stays at H1.
async function sweepReady(root, head, round, acknowledge = () => true) {
  const at = minute => '2026-06-24T12:0' + minute + ':00Z'
  const item = (objectId, head, minute) => ({ ...scope, kind: 'pullRequest', objectId, source: 'sweep', version: at(minute),
    head, normalizedHash: hash(head), draft: false, open: true })
  const repeats = (input, known) => observe(input, () => known).action === 'duplicate'
  using mirror = new DatabaseSync(join(root, 'mirror.sqlite'))
  using d = desk(root)
  return (await checkpointSweep(scope, mirror, {
    async read() { return { next: null, until: at(round), items: [item('8', head, round), item('9', 'H1', 1)] } },
    async reread() { assert.fail('no disputed revisions') },
    deliver: async (id, change) => receiveReady(new ReadyStore(d), id, change, repeats) && acknowledge(id),
  }, 1)).undelivered
}

const reconcile = (root, options = {}) => restart(root, options, (d, { admit, lookup }, store = new ReadyStore(d)) => reconcileReady(store, {
  facts: (_, { objectId }) => d.get('view/' + { 8: '42', 9: '43' }[objectId]), lookup,
  admit: (order, recheck, signal) => admit(order, signal, () => recheck(store.read())),
}))
const statuses = lines => lines.map(({ pull, status }) => pull + ' ' + status)

async function rejectDuplicateSource(root, d, admitted, stop) {
  const state = d.get('view/42')
  const { review, reviewer: { handoff } } = state, { attempt } = admitted.receipt
  const history = structuredClone(review.previous), extra = F3
  for (const row of history[0].answers) row.head = 'H4'
  history.push({
    handoff, attempt, change: review.current.change, stop,
    report: { attempt, complete: true, findings: [extra] },
    observed: [{ ...extra, publication: 'posted', comment: 'comment-F1', thread: 'thread-F1' }],
    answers: [{ ...extra, outcome: 'fixed', head: 'H4', test: 'green-F3', commit: 'fix-F3' }],
  })
  state.ticket.publishedHead = 'H4'
  state.ticket.evidence.prs = [{ ...pull('H4'), state: 'readyForReview', contribution: 'work-H4' }]
  assert.ok(prepareReview(state, 'H4', history))
  d.save('view/42', state)
  assert.deepEqual(await pass(root, ready('H4', 'third', 3)), { status: 'held' })
  assert.equal(d.get('ledger').receipts.size, 4)
}

function create(t) {
  const root = mkdtempSync(join(tmpdir(), 'review-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  using d = desk(root, 'create')
  const fresh = initial()
  assert.ok(prepareReview(fresh, 'H1'))
  park(root, d, fresh)
  return root
}

async function checkWithdrawals(t) {
  for (const revoke of [
    state => { state.review.ready = false },
    state => { state.ticket.holds.pause = { actor: 'owner', version: '1', reason: 'wait' } },
    state => { state.writer.claimGeneration = '6' },
    state => { state.writer.actions = ['repair'] },
    state => { state.reviewer.actor = 'another-reader' },
    state => { state.complete = false },
    state => { state.enabled = false },
  ]) {
    const root = create(t), admission = await pass(root, ready('H1', 'ready'))
    using d = desk(root)
    await profile(d, admission.receipt, revoke)
    assert.deepEqual([d.get('turns', []), await reviewerStop(root, admission.receipt)], [[], null])
  }
}

async function checkFreshGeneration(t) {
  const root = create(t)
  using d = desk(root)
  d.change('view/42', null, state => {
    state.writer.claimGeneration = state.ticket.wait.claimGeneration = '9'
    state.ticket.notifications.clear()
    assert.ok(prepareReview(state, 'H1'))
  })
  const outcome = await pass(root, ready('H1', 'later'))
  assert.deepEqual([outcome.status, d.get('intent/' + outcome.receipt.key).intent.coordinated.generation], ['accepted', '9'])
  await profile(d, outcome.receipt)
}

async function rejectSwappedIntent(root, d, hook, alongside) {
  const id = 'intent/' + d.get('admissions').find(a => a.ref === hook.ref).key, original = d.get(id)
  d.save(id, d.get('intent/' + alongside.key))
  assert.deepEqual(await pass(root, hook), { status: 'pending' })
  d.save(id, original)
}

function finish(d, attempt) {
  d.change('provider/' + attempt, null, receipt => {
    assert.equal(receipt.disposition, 'Started')
    Object.assign(receipt, { disposition: 'Terminal', exit: 0 })
  })
}

test('a lost ready event, two findings and a lost writer converge on one new review', async t => {
  await checkWithdrawals(t)
  await checkFreshGeneration(t)
  const root = create(t), hook = ready('H1', 'lost')
  using d = desk(root)
  const other = initial()
  other.writer.ref = other.ticket.ref = '43'
  other.ticket.evidence.prs[0].id = '9'
  assert.ok(prepareReview(other, 'H1'))
  d.save('view/43', other)
  const offerReview = open => d.change('view/42', null, state => {
    state.review.ready = open
    state.ticket.evidence.prs[0].state = open ? 'readyForReview' : 'checks'
  })
  offerReview(false)
  // The control acknowledges only a recovered review, so PR 9 stays behind the withdrawn PR 8.
  for (let i = 0; i < 2; i++) assert.equal(await sweepReady(root, 'H1', 1, async id =>
    (await reconcile(root)).find(line => line.id === id).status === 'recovered'), 2)
  assert.equal(await sweepReady(root, 'H1', 1), 0)
  assert.deepEqual([[...d.get('ready').values()].map(({ objectId }) => objectId), d.get('admissions', [])], [['8', '9'], []])
  assert.deepEqual(statuses(await reconcile(root, { drop: true })), ['8 held', '9 pending'])
  // The saved events and the ledger stay whole if one of them cannot be saved.
  const saved = new ReadyStore(d).read()
  for (const damage of [s => { s.ledger.receipts.clear(); s.ready.set('bad', () => {}) }, s => { s.ready.clear(); s.ledger.receipts.set('bad', () => {}) }])
    assert.throws(() => new ReadyStore(d).change(damage))
  assert.deepEqual(new ReadyStore(d).read(), saved)
  assert.equal(receiveReady(new ReadyStore(d), ...[...saved.ready][0], () => false), false)
  const lines = await reconcile(root), [, { signal, receipt: alongside }] = lines
  assert.deepEqual([statuses(lines), await reconcile(root)], [['8 held', '9 recovered'], lines])
  assert.deepEqual(d.get('admissions').map(({ key, attempt, ref }) => [{ key, attempt }, ref]), [[alongside, '43']])
  assert.deepEqual(intentFor(d, alongside.key).signal, signal)
  assert.deepEqual(['43', '42'].map(ref => mayDispatchReview(signal, alongside, d.get('view/' + ref), d.get('ledger'))), [true, false])
  await profile(d, alongside)
  assert.deepEqual(d.get('turns'), [{ work: '43', prompt: 'Review PR 9 at H1 for ticket 43' }])
  offerReview(true)
  assert.deepEqual(statuses(await reconcile(root, { drop: true })), ['8 pending', '9 recovered'])
  assert.deepEqual(await pass(root, hook, { unavailable: true }), { status: 'pending' })
  await rejectSwappedIntent(root, d, hook, alongside)
  finish(d, alongside.attempt)
  assert.deepEqual(await reviewerStop(root, alongside), { attempt: alongside.attempt, confirmed: true })
  const [{ status, receipt }] = await reconcile(root), first = await pass(root, hook)
  assert.deepEqual([first.status, first], ['recovered', { status, receipt }])
  assert.deepEqual(await pass(root, hook), first)
  offerReview(false)
  assert.deepEqual(await pass(root, { ...hook, signalId: 'withdrawn' }), { status: 'held' })
  offerReview(true)
  assert.deepEqual(await pass(root, { ...hook, signalId: 'ready-again' }), first)
  const { handoff } = d.get('view/42').reviewer
  await profile(d, first.receipt)
  assert.equal(await reviewerStop(root, first.receipt), null)
  const f1 = d.change('view/42', null, state => finding(state, F1))
  const repair = await deliverRepair(root, f1)
  assert.equal(repair.status, 'accepted')
  assert.deepEqual(await deliverRepair(root, sweep(f1)), { ...repair, status: 'recovered' })
  assert.deepEqual(inbox(root), [toWriter(F1, 'wake')])
  receive(root)
  const f2 = d.change('view/42', null, state => finding(state, F2))
  assert.equal(f2.notification, f1.notification)
  assert.deepEqual(await deliverRepair(root, f2), { ...repair, status: 'recovered' })
  assert.deepEqual(inbox(root), [toWriter(F1, 'wake'), toWriter(F2, 'nextTurn')])
  assert.deepEqual(outstanding(d), [['F1-r1', 'consumed'], ['F2-r1', 'unknown']])
  finish(d, first.receipt.attempt)
  const stopped = await reviewerStop(root, first.receipt)
  assert.deepEqual(stopped, { attempt: first.receipt.attempt, confirmed: true })
  assert.equal(await reviewerStop(root, { ...first.receipt, attempt: alongside.attempt }), null)
  const proof = d.get('provider/' + first.receipt.attempt), binding = { ...proof.binding, attempt: alongside.attempt }
  assert.equal(await reviewerStop(root, first.receipt, { ...proof, binding }), null)
  const two = d.get('view/42')
  assert.deepEqual([changeHead(two, 'H2', stopped, handoff), two.reviewer], [null, null])
  d.save('view/42', two)
  assert.deepEqual(await pass(root, ready('H2', 'partial', 2)), { status: 'held' })
  assert.deepEqual(await pass(root, f1), { status: 'held' })
  const dispute = structuredClone(two)
  dispute.review.previous[0].answers = [{ ...F1, outcome: 'disputed', head: 'H2' }]
  for (const facts of [dispute.review.approved, dispute.review.current]) {
    assert.equal(facts.target.notification, null)
    facts.feedback = hash(JSON.stringify(dispute.review.previous))
  }
  d.save('view/42', dispute)
  assert.deepEqual(await pass(root, ready('H2', 'disputed', 2)), { status: 'human' })
  d.change('view/42', null, s => { s.writer.expiresAtMs = s.ticket.atMs })
  assert.deepEqual(await pass(root, ready('H2', 'expired', 2)), { status: 'held' })
  const three = structuredClone(two)
  assert.ok(changeHead(three, 'H3', stopped, handoff) && three.reviewer)
  const now = ready('H3', 'latest', 2), original = d.get('ledger')
  d.save('view/42', three)
  d.change('ledger', null, log => { log.receipts.get(first.receipt.key).receipt = null })
  assert.deepEqual(await pass(root, now), { status: 'held' })
  d.save('ledger', original)
  const substituted = structuredClone(two)
  assert.ok(changeHead(substituted, 'H3', { ...stopped, attempt: alongside.attempt }, handoff))
  d.save('view/42', substituted)
  assert.deepEqual(await pass(root, now), { status: 'held' })
  for (const invalidate of [
    s => { s.complete = false },
    s => { s.review.previous[0].report = null },
    s => { s.review.previous[0].stop.confirmed = false },
    s => { s.writer.claimGeneration = '6' },
    s => { s.reviewer.readOnly = false },
    s => { s.review.previous[0].observed[0].publication = 'unknown' },
  ]) {
    const broken = structuredClone(three)
    invalidate(broken)
    d.save('view/42', broken)
    assert.deepEqual(await pass(root, now), { status: 'held' })
  }
  d.save('view/42', three)
  assert.deepEqual(await pass(root, now, { change(s) { s.reviewer = null } }), { status: 'held' })
  d.save('view/42', three)
  assert.deepEqual(statuses(await reconcile(root)), ['8 another head', '9 recovered'])
  assert.equal(await sweepReady(root, 'H3', 2), 0)
  assert.deepEqual(statuses(await reconcile(root, { drop: true })), ['8 superseded', '9 recovered', '8 pending'])
  const renewed = (await reconcile(root))[2], last = await pass(root, now)
  assert.deepEqual([last, intentFor(d, last.receipt.key).signal], [{ status: 'recovered', receipt: renewed.receipt }, renewed.signal])
  assert.notEqual(first.receipt.attempt, last.receipt.attempt)
  await profile(d, last.receipt)
  assert.deepEqual(['H1', 'H3'].map(head => approval(d.get('view/42').ticket.publishedHead, head).approvedBy), [undefined, 'owner'])
  assert.deepEqual([await pass(root, now), await pass(root, hook)], [last, { status: 'held' }])
  assert.deepEqual(d.get('admissions').filter(row => row.ref === project.ref).map(row => [row.kind, row.head]),
    [['review', 'H1'], ['repair', 'H1'], ['review', 'H3']])
  assert.deepEqual(d.get('turns'), [
    { work: '43', prompt: 'Review PR 9 at H1 for ticket 43' },
    { work: '42', prompt: 'Review PR 8 at H1 for ticket 42' },
    { work: '42', prompt: 'Review PR 8 at H3 for ticket 42' },
  ])
  finish(d, last.receipt.attempt)
  const finalStop = await reviewerStop(root, last.receipt)
  assert.equal(finalStop.attempt, last.receipt.attempt)
  await rejectDuplicateSource(root, d, last, finalStop)
  assert.equal(d.get('ledger').receipts.size, 4)
  await checkRepairs(t)
})

// The approved writer is parked in its own saved session. The repair admission never becomes the recipient.
function park(root, d, state) {
  const { ref, wait: { id, attempt, claimGeneration } } = state.ticket
  const binding = { attempt, generation: state.writer.claimGeneration, route: 'local', account: 'team', model: 'maker', role: 'writer' }
  const session = 'session-' + attempt
  d.sessions.transact(attempt, () => ({ save: { binding, session, delivered: [], turns: 1, turnOpen: false } }))
  const key = { ...binding, targetAttempt: attempt, session }
  state.parked = { wait: id, claim: claimGeneration, place: place(key) }
  d.save('view/' + ref, state)
  report(root, key, 'idle')
}

// A provider can reuse a session name. The host saves the full destination together with the wait.
const place = ({ targetAttempt, account, route, session }) => JSON.stringify([targetAttempt, account, route, session])
const isParked = ({ parked, ticket: { wait } }, key) =>
  parked?.wait === wait.id && parked.claim === wait.claimGeneration && parked.place === place(key)

function address(row, signal, receipt) {
  if (!row?.session || row.retired) return null
  const { finding, notification, pull: pr, step } = signal
  const { account, route, attempt } = row.binding
  return {
    source: 'repo-7', channel: 'review', messageId: JSON.stringify([receipt.key, finding]),
    digest: hash(JSON.stringify([notification, finding, pr.id, pr.head, pr.base, step])),
    recipient: writer.actor, account, session: row.session, targetAttempt: attempt, route, addressed: true, fromAgent: true,
  }
}

const operation = key => JSON.parse(key.messageId)[0]

// Run inside the caller's transaction. Leaving out sendUntilMs refuses a send without closing the message.
function record(d, key, decide, current) {
  const box = d.get('listener', new Map()), saved = box.get(key.messageId)
  const step = decide({
    lookup: saved ? 'existing' : 'first', saved, origin: key, current: key,
    nowMs: 10, readByMs: 30, readUntilMs: 40, hold: false, target: 'idle', observations: [],
    event: { attention: 'immediate', revision: 3 },
    settings: { channel: key.channel, listener: key.recipient, revision: 2, mode: 'sync', locked: true },
    adapter: { verified: true, ping: true, queue: true, wake: true, steer: false }, ...current,
  })
  if (step.save) d.save('listener', box.set(key.messageId, step.save))
  return step
}

// A separate file stands in for the writer's endpoint. It keeps every arrival, including a duplicate.
function endpoint(root, use) {
  using db = new DatabaseSync(join(root, 'endpoint.sqlite'))
  for (const table of ['inbox (seq INTEGER PRIMARY KEY, data BLOB)', 'facts (seq INTEGER PRIMARY KEY, data BLOB)',
    'activity (place TEXT PRIMARY KEY, state TEXT)']) db.exec('CREATE TABLE IF NOT EXISTS ' + table)
  return use(db)
}

const add = (root, table, row) =>
  endpoint(root, db => db.prepare('INSERT INTO ' + table + ' (data) VALUES (?)').run(serialize(row)))
const send = (root, key, action, finding) => add(root, 'inbox', { key, action, finding })
const witness = (root, key, turn, kind = 'consumed') => add(root, 'facts', { key, kind, turn, atMs: 10 })

const rows = (root, table) =>
  endpoint(root, db => db.prepare('SELECT data FROM ' + table + ' ORDER BY seq').all().map(row => deserialize(row.data)))
const arrivals = root => rows(root, 'inbox')
const facts = root => rows(root, 'facts')
const inbox = root => arrivals(root).map(({ key, action, finding }) => [finding, action, key.targetAttempt, key.session])
const toWriter = (row, action, attempt = 'W1') => [row.revision, action, attempt, 'session-' + attempt]

const report = (root, key, state) =>
  endpoint(root, db => db.prepare('REPLACE INTO activity VALUES (?,?)').run(place(key), state))

// Only an explicit reading for this exact destination counts. Without one, nothing may be sent.
function activity(root, key) {
  const state = endpoint(root, db => db.prepare('SELECT state FROM activity WHERE place = ?').get(place(key))?.state)
  return ['idle', 'active'].includes(state) ? state : null
}

const arrived = (root, index = 0) => arrivals(root).at(index).key

// The simulated writer reads its latest message, and the endpoint reports it active.
function receive(root) {
  const key = arrived(root, -1)
  witness(root, key, 'turn-' + key.targetAttempt)
  report(root, key, 'active')
  settle(root)
}

function settle(root) {
  using d = desk(root)
  const observations = facts(root)
  for (const { key } of d.get('listener', new Map()).values()) {
    deliver({ ...key, operation: 'reconcile', settingsRevision: 3 }, {
      transact: (_, __, decide) => d.sessions.transact(key.targetAttempt, () =>
        ({ result: record(d, key, decide, { observations }).result })),
    })
  }
}

// lose names the last step that finished before the caller disappeared. Every call opens the stores again.
async function deliverRepair(root, signal, { lose, before } = {}) {
  settle(root)
  const admission = await pass(root, signal)
  if (!admission.receipt || lose === 'admission') return admission
  using d = desk(root)
  const { receipt } = admission, key = d.sessions.transact(signal.attempt, row => ({ result: address(row, signal, receipt) }))
  const target = key && activity(root, key)
  if (!target) return admission
  before?.(d)
  const action = listen(d, signal, receipt, key, target, await stopsOf(root, d))
  if (action && lose !== 'reservation') send(root, key, action, signal.finding)
  return admission
}

// Every finding in the notice stays visible until its own delivery is known.
function outstanding(d, ref = '42') {
  const box = d.get('listener', new Map()), admissions = [...d.get('ledger', { receipts: new Map() }).receipts]
  return [...d.get('view/' + ref).ticket.notifications].filter(([, notice]) => notice.kind === 'repair').flatMap(([id, { findings }]) => {
    const key = admissions.find(([, { work }]) => work.notification === id)?.[0]
    return findings.map(finding => {
      const saved = box.get(JSON.stringify([key, finding]))
      if (!saved) return [finding, 'held']
      return [finding, readReceipt(saved.key, { lookup: 'existing', saved, origin: saved.key, nowMs: 10, readUntilMs: 40, observations: [] }).receipt]
    })
  })
}

const sweep = signal => ({ ...signal, origin: 'sweep', signalId: 'sweep-9' })

async function checkRepairs(t) {
  for (const check of [sources, separateChecks, rights, heldFinding, unseenFinding, lostCaller, exactReceiver, staleTarget,
    otherTicket, laterRepair, writerState, failedWake,
    nextTurn(writerState), nextTurn(writerState, true), nextTurn(failedWake), nextTurn(failedWake, true), lockedEndpoint, otherWriter, newClaim]) {
    const root = create(t)
    using d = desk(root)
    await check(root, d, row => d.change('view/42', null, state => finding(state, row)), t)
  }
}

async function sources(root, d, raise) {
  const hook = raise(F1)
  assert.equal((await deliverRepair(root, sweep(hook))).status, 'accepted')
  assert.equal((await deliverRepair(root, hook)).status, 'recovered')
  assert.deepEqual([...d.get('ledger').observations.values()].map(({ signal: s }) => [s.origin, s.signalId, s.finding]),
    [['sweep', 'sweep-9', 'F1-r1'], ['hook', 'hook-42-F1', 'F1-r1']])
  assert.deepEqual(d.get('admissions').map(row => [row.kind, row.ref]), [['repair', '42']])
  assert.deepEqual(inbox(root), [toWriter(F1, 'wake')])
  // An edit changes this digest. Another source of the same finding does not.
  assert.deepEqual(arrivals(root).map(({ key }) => key.digest),
    [hash(JSON.stringify([hook.notification, 'F1-r1', '8', 'H1', 'B', 'make']))])
  receive(root)
  await deliverRepair(root, { ...hook, signalId: 'hook-again' })
  assert.deepEqual(inbox(root), [toWriter(F1, 'wake')])
}

async function separateChecks(root, d, raise) {
  const review = ready('H1', 'hook-ready')
  const reader = await pass(root, review)
  const allowed = (check, signal, { receipt }) => check(signal, receipt, d.get('view/42'), d.get('ledger'))
  assert.deepEqual([mayDispatchReview, mayDispatchRepair].map(check => allowed(check, review, reader)), [true, false])
  const signal = raise(F1), repair = await pass(root, signal)
  assert.deepEqual([mayDispatchReview, mayDispatchRepair].map(check => allowed(check, signal, repair)), [false, true])
  await profile(d, repair.receipt)
  assert.deepEqual(d.get('turns', []), [])
}

async function rights(root, d, raise) {
  const signal = raise(F1), { actions } = d.get('view/42').writer
  const grant = value => d.change('view/42', null, state => { state.writer.actions = value })
  grant(['requestReview'])
  assert.deepEqual(await deliverRepair(root, signal), { status: 'held' })
  assert.deepEqual([d.get('ledger').receipts.size, d.get('listener'), inbox(root)], [0, undefined, []])
  grant(actions)
  assert.equal((await deliverRepair(root, signal, { before: () => grant(['requestReview']) })).status, 'accepted')
  assert.deepEqual([outstanding(d), d.get('listener'), inbox(root)], [[['F1-r1', 'held']], undefined, []])
  grant(actions)
  await deliverRepair(root, signal)
  assert.deepEqual(inbox(root), [toWriter(F1, 'wake')])
}

// Tickets confirms one current finding. F2 can neither replace F1 nor settle it.
async function heldFinding(root, d, raise, _, admitted = true) {
  const first = raise(F1)
  if (admitted) assert.equal((await deliverRepair(root, first, { lose: 'admission' })).status, 'accepted')
  const second = raise(F2)
  assert.deepEqual(await deliverRepair(root, first), { status: 'held' })
  assert.deepEqual([inbox(root), outstanding(d)], [[], [['F1-r1', 'held'], ['F2-r1', 'held']]])
  await deliverRepair(root, second)
  receive(root)
  assert.deepEqual(await deliverRepair(root, first), { status: 'held' })
  assert.deepEqual([inbox(root), outstanding(d)], [[toWriter(F2, 'wake')], [['F1-r1', 'held'], ['F2-r1', 'consumed']]])
  await deliverRepair(root, raise(F1))
  assert.deepEqual(inbox(root), [toWriter(F2, 'wake'), toWriter(F1, 'nextTurn')])
}

const unseenFinding = (root, d, raise) => heldFinding(root, d, raise, null, false)

async function lostCaller(root, d, raise) {
  const signal = raise(F1)
  await deliverRepair(root, signal, { lose: 'reservation' })
  await deliverRepair(root, signal)
  assert.deepEqual([inbox(root), outstanding(d)], [[], [['F1-r1', 'unknown']]])
  const second = raise(F2)
  assert.deepEqual(await deliverRepair(root, signal), { status: 'held' })
  await deliverRepair(root, second)
  assert.deepEqual([inbox(root), outstanding(d)], [[], [['F1-r1', 'unknown'], ['F2-r1', 'held']]])
}

async function exactReceiver(root, d, raise) {
  const signal = raise(F1)
  assert.notEqual((await deliverRepair(root, signal)).receipt.attempt, 'W1')
  await deliverRepair(root, signal)
  // The endpoint saved its receipt, but nobody read it before the next caller started.
  witness(root, arrived(root), 'turn-W1')
  await deliverRepair(root, signal)
  assert.deepEqual([inbox(root), outstanding(d)], [[toWriter(F1, 'wake')], [['F1-r1', 'consumed']]])
}

async function staleTarget(root, d, raise) {
  const signal = raise(F1), sessions = d.sessions, saved = sessions.transact('W1', row => ({ result: row }))
  const replace = row => sessions.transact('W1', () => ({ save: row }))
  const at = ({ binding, session }, reading) => report(root, { ...binding, targetAttempt: 'W1', session }, reading)
  const unsent = async (before, event = signal) => {
    await deliverRepair(root, event, { before })
    assert.deepEqual([inbox(root), outstanding(d)], [[], [['F1-r1', 'held']]])
  }
  // The first call meets the change. Later ones find it in place, from either source and in reopened stores.
  for (const moved of [{ ...saved, session: 'session-other' }, { ...saved, binding: { ...saved.binding, account: 'other' } },
    { ...saved, binding: { ...saved.binding, route: 'other' } }]) {
    replace(saved)
    at(moved, 'idle')
    await unsent(() => replace(moved))
    await unsent()
    await unsent(undefined, sweep(signal))
  }
  for (const lost of [{ ...saved, retired: true }, { ...saved, binding: { ...saved.binding, generation: '4' } }]) {
    replace(lost)
    await unsent()
  }
  replace(saved)
  at(saved, null)
  await unsent()
  at(saved, 'idle')
  const view = d.get('view/42')
  await unsent(() => d.change('view/42', null, state => { state.ticket.publishedHead = 'H2' }))
  d.save('view/42', view)
  // Back at the original destination, one wake is sent. Neither source repeats it, even after another move.
  for (const row of [saved, { ...saved, session: 'session-other' }]) {
    replace(row)
    for (const event of [signal, sweep(signal), signal]) await deliverRepair(root, event)
    assert.deepEqual([inbox(root), outstanding(d)], [[toWriter(F1, 'wake')], [['F1-r1', 'unknown']]])
  }
}

// Admission alone is no destination. Only a parking saved with this wait and claim releases the message.
async function needsParking(root, d, signal) {
  const before = inbox(root)
  for (const removed of [false, true]) {
    if (removed) d.change('view/42', null, state => { delete state.parked })
    assert.ok((await deliverRepair(root, signal)).receipt)
    assert.deepEqual(inbox(root), before)
  }
  park(root, d, d.get('view/42'))
  await deliverRepair(root, signal)
  await deliverRepair(root, sweep(signal))
  assert.deepEqual(inbox(root), [...before, toWriter(F1, 'wake')])
}

async function newClaim(root, d, raise) {
  d.change('view/42', null, state => {
    state.writer.claimGeneration = state.ticket.wait.claimGeneration = '6'
    state.ticket.notifications.clear()
  })
  d.sessions.transact('W1', row => ({ save: { ...row, binding: { ...row.binding, generation: '6' } } }))
  await needsParking(root, d, raise(F1))
}

async function otherTicket(root, d, raise) {
  await deliverRepair(root, raise(F1), { lose: 'reservation' })
  const other = initial(), wait = { ...other.ticket.wait, id: 'park-43', attempt: 'W2' }
  Object.assign(other.ticket, { ref: other.writer.ref = '43', attempt: 'W2', wait })
  other.ticket.evidence.prs[0].id = '9'
  const signal = finding(other, F1)
  park(root, d, other)
  await deliverRepair(root, signal)
  assert.deepEqual(inbox(root), [toWriter(F1, 'wake', 'W2')])
  assert.deepEqual([outstanding(d), outstanding(d, '43')], [[['F1-r1', 'unknown']], [['F1-r1', 'unknown']]])
}

// A later repair has its own notice and wait. Nothing about it settles an earlier wake.
function nextRepair(root, d, head, attempt, row, parked = true) {
  const state = d.get('view/42'), { ticket, writer: { claimGeneration } } = state
  const claim = attempt === ticket.attempt ? claimGeneration : String(Number(claimGeneration) + 1)
  Object.assign(ticket, { attempt, publishedHead: head, wait: { id: 'park-' + attempt + head, attempt, claimGeneration: claim } })
  ticket.evidence.prs = [{ ...pull(head), state: 'review', contribution: 'work-' + head }]
  state.writer.claimGeneration = claim
  const signal = { ...finding(state, row), signalId: 'hook-' + attempt + head }
  if (parked) park(root, d, state)
  else d.save('view/42', state)
  return signal
}

async function laterRepair(root, d, raise) {
  await deliverRepair(root, raise(F1))
  receive(root)
  report(root, arrived(root), 'idle')
  await needsParking(root, d, nextRepair(root, d, 'H2', 'W1', F1, false))
}

// F1 is read and F2 went out for the next turn. The same checks then hold for F2 and F3, from either source first.
const second = { first: F1, next: F2, sent: [toWriter(F1, 'wake')], read: [], order: hook => [hook] }
const nextTurn = (check, sweepFirst) => async (root, d, raise) => {
  await deliverRepair(root, raise(F1))
  receive(root)
  await check(root, d, raise, null, { first: F2, next: F3, sent: [toWriter(F1, 'wake'), toWriter(F2, 'nextTurn')], read: [['F1-r1', 'consumed']],
    order: hook => sweepFirst ? [sweep(hook), hook] : [hook, sweep(hook)] })
}

// Tickets and the endpoint each report the writer. The next finding needs both answers and the read of the first one.
async function writerState(root, d, raise, _, { first, next, sent, read, order } = second) {
  await deliverRepair(root, raise(first))
  const events = order(raise(next)), key = arrived(root, -1)
  // Others can share the session name. Their receipts and activity say nothing about this writer.
  const others = [{ account: 'other' }, { targetAttempt: d.get('admissions')[0].attempt }, { account: 'other', targetAttempt: 'W9' },
    { route: 'other' }, { session: 'session-other' }].map(other => ({ ...key, ...other }))
  for (const other of others) for (const messageId of ['unrelated', key.messageId]) witness(root, { ...other, messageId }, 'turn-other')
  const held = async (attempt, reading, receipt) => {
    d.change('view/42', null, state => { state.ticket.evidence.attempt = attempt })
    report(root, key, reading)
    for (const other of others) report(root, other, 'active')
    for (const event of events) await deliverRepair(root, event)
    assert.deepEqual([inbox(root), outstanding(d)], [sent, [...read, [first.revision, receipt], [next.revision, 'held']]], attempt + ' ' + reading)
  }
  await held('waiting', 'active', 'unknown')
  receive(root)
  for (const attempt of ['running', 'stopped', 'waiting'])
    for (const reading of ['active', 'idle', null, 'unclear'])
      if (attempt !== 'waiting' || reading !== 'active') await held(attempt, reading, 'consumed')
  // Parked anew and active under another account, route or session, this writer has not read the first finding there.
  for (const at of [others[0], others[3], others[4], key]) {
    d.sessions.transact('W1', row => ({ save: { ...row, session: at.session, binding: { ...row.binding, account: at.account, route: at.route } } }))
    d.change('view/42', null, ({ parked }) => { parked.place = place(at) })
    if (at !== key) await held('waiting', 'active', 'consumed')
  }
  for (const event of [...events, ...events]) await deliverRepair(root, event)
  assert.deepEqual([inbox(root), d.get('admissions').length], [[...sent, toWriter(next, 'nextTurn')], 1])
}

// Activity, a new wait or a new head cannot explain a message that never arrived. Its delivery alone is no read.
async function failedWake(root, d, raise, _, { first, next, sent, read, order } = second) {
  await deliverRepair(root, raise(first))
  const key = arrived(root, -1), saved = d.get('listener'), events = order(raise(next)), view = d.get('view/42')
  for (const kind of ['unknown', 'failed', 'superseded', 'delivered']) {
    d.save('listener', saved)
    d.save('view/42', view)
    endpoint(root, db => db.exec('DELETE FROM facts'))
    if (kind !== 'unknown') witness(root, key, undefined, kind)
    const old = [...read, [first.revision, kind], [next.revision, 'held']]
    report(root, key, 'active')
    for (const event of events) await deliverRepair(root, event)
    assert.deepEqual([inbox(root), outstanding(d)], [sent, old])
    const known = kind === 'delivered', later = nextRepair(root, d, 'H2', 'W1', next)
    report(root, key, 'active')
    assert.equal((await deliverRepair(root, later)).status, known ? 'accepted' : 'held')
    assert.deepEqual([d.get('admissions').length, inbox(root).slice(sent.length), outstanding(d)], [known ? 2 : 1,
      known ? [toWriter(next, 'nextTurn')] : [], [...old, [next.revision, known ? 'unknown' : 'held']]])
    assert.deepEqual(await deliverRepair(root, nextRepair(root, d, 'H3', 'W1', first)), { status: 'held' })
  }
}

async function lockedEndpoint(root, d, raise) {
  const signal = raise(F1)
  using other = new DatabaseSync(join(root, 'endpoint.sqlite'))
  const locked = async () => {
    other.exec('BEGIN EXCLUSIVE')
    await assert.rejects(deliverRepair(root, signal), /database is locked/)
    other.exec('ROLLBACK')
  }
  await locked()
  assert.deepEqual([inbox(root), d.get('listener')], [[], undefined])
  await deliverRepair(root, signal)
  witness(root, arrived(root), 'turn-W1')
  await locked()
  assert.deepEqual(outstanding(d), [['F1-r1', 'unknown']])
  await deliverRepair(root, signal)
  assert.deepEqual([inbox(root), outstanding(d)], [[toWriter(F1, 'wake')], [['F1-r1', 'consumed']]])
  report(root, arrived(root), 'active')
  // Locked only after the reservation: F2 stays unknown and is never sent again.
  const second = raise(F2)
  await assert.rejects(deliverRepair(root, second, { before: () => other.exec('BEGIN EXCLUSIVE') }), /database is locked/)
  other.exec('ROLLBACK')
  await deliverRepair(root, second)
  await deliverRepair(root, raise(F3))
  assert.deepEqual([inbox(root), outstanding(d)], [[toWriter(F1, 'wake')], [['F1-r1', 'consumed'], ['F2-r1', 'unknown'], ['F3-r1', 'held']]])
}

// The first writer gets a real reservation, so Runner can read its stop.
function launch(root, d) {
  using runner = new DatabaseSync(join(root, 'runner.sqlite'))
  const state = d.get('view/42'), { ticket, writer: { claimGeneration: generation } } = state
  const { attempt, payload } = book(d, runner, 'writer', { work: ticket.ref, generation, child: 'make' }, { revision: 'H1', deadlineMs: 50 })
  ticket.attempt = ticket.wait.attempt = attempt
  park(root, d, state)
  const { binding: place, session } = d.sessions.transact(attempt, row => ({ result: row }))
  return { ...payload, binding: place, generation, session, turn: 1, disposition: 'Started', events: [] }
}

// Neither a receipt nor a newer claim frees another writer. A finding stays visible until the first one has stopped.
async function otherWriter(_, __, ___, t) {
  for (const [first, head, row] of [['reservation', 'H2', F1], ['unknown', 'H2', F1], ['failed', 'H1', F2], ['superseded', 'H2', F2],
    ['delivered', 'H1', F2], ['consumed', 'H2', F1], ['queued', 'H2', F2]]) {
    const root = create(t)
    using d = desk(root)
    const started = launch(root, d), { attempt } = started.binding, queued = first === 'queued'
    if (queued) report(root, { ...started.binding, targetAttempt: attempt, session: started.session }, 'active')
    await deliverRepair(root, d.change('view/42', null, state => finding(state, F1)), { lose: first })
    if (!['reservation', 'unknown', 'queued'].includes(first)) witness(root, arrived(root), first === 'consumed' ? 'turn-1' : undefined, first)
    const sent = first === 'reservation' ? [] : [['F1-r1', queued ? 'nextTurn' : 'wake', attempt, 'session-' + attempt]]
    const next = nextRepair(root, d, head, 'W3', row), stopped = { ...started, disposition: 'Terminal', exit: 0 }
    for (const proof of [null, { ...stopped, binding: { ...started.binding, attempt: 'W9' } }, started]) {
      d.save('provider/' + attempt, proof)
      for (const event of [next, sweep(next)]) assert.deepEqual(await deliverRepair(root, event), { status: 'held' })
      assert.deepEqual([inbox(root), d.get('admissions').length, outstanding(d)],
        [sent, 1, [['F1-r1', queued || first === 'reservation' ? 'unknown' : first], [row.revision, 'held']]])
    }
    // The wake asks again. An admission alone does not release it.
    for (const [proof, options, status, wakes] of [[stopped, { lose: 'admission' }, 'accepted', []], [started, {}, 'recovered', []],
      [stopped, {}, 'recovered', [toWriter(row, 'wake', 'W3')]], [stopped, {}, 'recovered', [toWriter(row, 'wake', 'W3')]]]) {
      d.save('provider/' + attempt, proof)
      assert.equal((await deliverRepair(root, next, options)).status, status)
      assert.deepEqual([inbox(root), d.get('admissions').length], [[...sent, ...wakes], 2])
    }
    // The second wake is unknown too. The first writer's stop says nothing about it.
    assert.deepEqual(await deliverRepair(root, nextRepair(root, d, 'H3', 'W5', F2)), { status: 'held' })
  }
}
