import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { commitQueue } from '@aiur/group-queue/commit'
import { restoreRank } from '@aiur/group-queue/restore'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { checkDeferrals, currentProposal, deferTicket } from '@aiur/group-tickets/deferral'
import { mayStartStep, reconcileTicket } from '@aiur/group-tickets/reconcile'
import { advance } from '@aiur/group-workflow/graph'
import { resumeStep } from '@aiur/group-workflow/instance'

test('Overlapping Workflow resumes share one Runner admission after a lost save reply', async t => {
  const steps = [{ id: 'build', kind: 'work', by: { id: 'worker' }, needs: [], instructions: 'build-r1', retries: 1 }]
  const input = { steps, available: new Set(['worker']), step: 'build', nowMs: 100, deadlineMs: 500 }
  const { definition } = advance(input)
  const scope = { scope: 'repo', ref: 'ticket', generation: 'g', actor: 'worker', claimGeneration: '1' }
  const pull = { id: 'P', base: 'b', head: 'h' }
  const finding = { ...pull, revision: 'change', step: 'build', contribution: 'c', actionable: true, handled: false }
  const wake = { ...scope, kind: 'wake', attempt: 'writer', wait: 'review', pull, finding: finding.revision }
  const grant = { ...scope, actions: ['start', 'repair'], expiresAtMs: 200 }
  const work = { id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }
  const evidence = { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'self',
    ready: true, automatic: true, granted: true, competingOffer: false, labels: [], children: [], proof: null,
    steps: [work], prs: [] }
  const ticket = { ...scope, attempt: null, revision: 'r', atMs: 100, publishedHead: null, evidence,
    holds: {}, receipts: new Map(), notifications: new Map() }
  const start = { ...scope, kind: 'start', step: 'build' }
  const first = structuredClone(ticket)
  assert.equal(mayStartStep(ticket, grant, start), true)
  assert.equal(mayStartStep(ticket, grant, { ...start, step: 'other' }), false)
  evidence.steps = [{ id: 'build' }]
  assert.equal(mayStartStep(ticket, grant, start), false)

  Object.assign(ticket, { attempt: 'writer', publishedHead: 'h', wait: { id: 'review', attempt: 'writer', claimGeneration: '1' } })
  Object.assign(evidence, { attempt: 'waiting', confirmedLaunch: true, steps: [work],
    prs: [{ ...pull, state: 'review', contribution: 'c', finding }] })
  const notify = () => reconcileTicket(wake, { transact: (_, apply) => apply(ticket, grant, 'r2') })
  const { notification } = notify()
  assert.ok(notification)
  assert.equal(notify().status, 'recovered')
  const allowed = step => mayStartStep(ticket, grant, { ...wake, step })
  let saved = { id: notification, definition, version: 1, attempts: {} }
  const ready = Promise.withResolvers()
  let readers = 0, writes = 0
  const store = {
    async load() {
      const snapshot = structuredClone(saved)
      if (snapshot.version === 1) {
        if (++readers === 2) ready.resolve()
        await ready.promise
      }
      return snapshot
    },
    async commit(next, expected) {
      // Only one version can win. Neither caller receives its write result.
      if (saved.version === expected) {
        saved = structuredClone(next)
        writes++
      }
      throw Error('lost save reply')
    },
    async lookup() { assert.fail('no previous attempt') },
    async mayStart(step) { return allowed(step) },
  }
  const dependency = { id: 'base', delivered: null }
  work.prerequisites.push(dependency)
  const fresh = { ...store, load: async () => structuredClone(saved), commit() { assert.fail('blocked turn') } }
  for (const delivered of [null, false]) {
    dependency.delivered = delivered
    assert.deepEqual(await resumeStep(input, fresh), { status: 'held', reason: 'notAllowed' })
  }
  dependency.delivered = true
  const results = await Promise.all([resumeStep(input, store), resumeStep(input, store)])
  for (const result of results) {
    if (result.status !== 'start') assert.deepEqual(result, { status: 'stale' })
  }
  const offers = results.filter(result => result.status === 'start')
  assert.ok(offers.length > 0)
  const { key } = offers[0]
  assert.match(key, /\S/)
  assert.deepEqual([readers, writes, saved.version], [2, 1, 2])
  assert.deepEqual(saved.attempts, { build: [{ key, deadlineMs: 500 }] })
  for (const offer of offers) assert.deepEqual(offer, { status: 'start', key, deadlineMs: 500 })

  const dir = mkdtempSync(join(tmpdir(), 'resume-'))
  const file = join(dir, 'runner.db')
  let db
  t.after(() => {
    if (db?.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db = new DatabaseSync(file)
  const coordinated = { work: 'ticket', generation: '1', child: 'build' }
  const intent = { key, intentDigest: definition, coordinated }
  const { attempt } = reserveAttempt(intent, db)
  assert.match(attempt, /\S/)
  const payload = { inputHash: definition, revision: 'r1', deadlineMs: offers[0].deadlineMs, limitRef: 'local' }
  function admit(holdsClear = allowed(input.step)) {
    const grant = { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear }
    return reserveAttempt(intent, db, { attempt, payload, grant })
  }
  checkStartOrder(dir, first, grant, start, payload)
  checkRepair(ticket, grant, { ...wake, step: input.step }, notification, admit)
  assert.equal(inspectAdmission(intent, db, { attempt, payload }), 'reserved')
  // A control arrives after Workflow's offer but before the Runner admission.
  evidence.labels = ['aiur:paused', 'aiur:blocked']
  assert.equal(admit(), 'denied')
  evidence.labels = ['aiur:blocked']
  assert.equal(admit(), 'denied')
  evidence.labels = []
  grant.claimGeneration = '2'
  assert.equal(admit(), 'denied')
  grant.claimGeneration = '1'
  for (const [index, offer] of offers.entries()) {
    assert.deepEqual(reserveAttempt({ ...intent, key: offer.key }, db), { attempt })
    assert.deepEqual(admit(), { attempt, admitted: index === 0 })
  }
  db.close()

  // A durable admission does not tell the restarted caller whether a worker launched.
  db = new DatabaseSync(file)
  const checkpoint = structuredClone(saved)
  const lookedUp = []
  const recovered = await resumeStep({ ...input, nowMs: 600, deadlineMs: 900 }, {
    async load() { return structuredClone(checkpoint) },
    async lookup(original) {
      lookedUp.push(original)
      assert.deepEqual(reserveAttempt({ ...intent, key: original }, db), { attempt })
      assert.deepEqual(admit(), { attempt, admitted: false })
      return { key: original, state: 'unknown' }
    },
    async mayStart() { assert.fail('uncertainty cannot authorize a retry') },
    async commit() { assert.fail('uncertainty cannot spend a retry') },
  })
  assert.deepEqual(lookedUp, [key])
  assert.deepEqual(recovered, { status: 'unknown', key, deadlineMs: 500, overdue: true })
  await returnAfterRelease(db)
  await restoreSiblings()
  await returnOnceAfterReload()
})

// Both steps can run. The repair still belongs to just one step of one waiting writer.
function checkRepair(original, grant, request, notification, admit) {
  const ticket = structuredClone(original)
  ticket.evidence.steps.push({ id: 'docs', prerequisiteCoverage: 'complete', prerequisites: [] })
  assert.equal(mayStartStep(ticket, grant, request), true)
  const docs = structuredClone(ticket)
  docs.evidence.prs[0].finding.step = 'docs'
  assert.equal(mayStartStep(docs, grant, { ...request, step: 'docs' }), true)
  for (const [name, change] of [
    ['requested wait', ({ turn }) => { turn.wait = 'other' }],
    ['requested attempt', ({ turn }) => { turn.attempt = 'old' }],
    ['another ticket', ({ turn, permission }) => { turn.ref = permission.ref = 'other' }],
    ['saved attempt', ({ wait }) => { wait.attempt = 'old' }],
    ['saved claim', ({ wait }) => { wait.claimGeneration = '2' }],
    ['finding step', ({ pr }) => { pr.finding.step = 'docs' }],
    ['current PR head', ({ pr }) => { pr.head = pr.finding.head = 'new' }],
    ['notice kind', ({ sent }) => { sent.kind = 'requestReview' }],
    ['notice writer', ({ sent }) => { sent.writer = 'other' }],
    ['notice claim', ({ sent }) => { sent.claimGeneration = '2' }],
    ['notice wait', ({ sent }) => { sent.wait = 'other' }],
    ['notice attempt', ({ sent }) => { sent.attempt = 'old' }],
    ['notice head', ({ sent }) => { sent.pull.head = 'old' }],
  ]) {
    const [current, permission, turn] = structuredClone([ticket, grant, request])
    change({ turn, permission, wait: current.wait, pr: current.evidence.prs[0], sent: current.notifications.get(notification) })
    const before = structuredClone(current)
    const allowed = mayStartStep(current, permission, turn)
    assert.equal(allowed, false, name)
    assert.equal(admit(allowed), 'denied', name)
    assert.deepEqual(current, before, name)
  }
}

// The authority has two competing connections. Runner commits on its own database.
function checkStartOrder(dir, ticket, grant, start, payload) {
  for (const order of ['pause first', 'grant expired', 'admit first', 'release too early']) {
    const file = join(dir, order + '.db')
    const reader = new DatabaseSync(file)
    const writer = new DatabaseSync(file, { timeout: 0 })
    const runner = new DatabaseSync(join(dir, order + '-runner.db'))
    try {
      reader.exec('CREATE TABLE authority (snapshot BLOB NOT NULL) STRICT')
      reader.prepare('INSERT INTO authority VALUES (?)').run(serialize({ ticket, grant }))
      const read = db => deserialize(db.prepare('SELECT snapshot FROM authority').get().snapshot)
      const operator = { scope: start.scope, ref: start.ref, generation: start.generation, actor: 'operator' }
      function pause() {
        writer.exec('BEGIN IMMEDIATE')
        const current = read(writer)
        const control = { ...operator, kind: 'pause', reason: 'wait', revision: ticket.revision, key: 'pause-1' }
        const result = reconcileTicket(control, { transact(_, apply) {
          const decision = apply(current.ticket, { ...operator, actions: ['pause'], expiresAtMs: 300 }, 'paused')
          writer.prepare('UPDATE authority SET snapshot = ?').run(serialize(current))
          writer.exec('COMMIT')
          return decision
        } })
        assert.equal(result.status, 'applied')
      }
      const coordinated = { work: start.ref, generation: start.claimGeneration, child: start.step }
      const intent = { key: 'first', intentDigest: payload.inputHash, coordinated }
      const { attempt } = reserveAttempt(intent, runner)
      assert.match(attempt, /\S/)
      const inspect = () => inspectAdmission(intent, runner, { attempt, payload })
      function admit(holdsClear) {
        return reserveAttempt(intent, runner, { attempt, payload,
          grant: { ...coordinated, attempt, owned: true, host: true, spend: true, holdsClear } })
      }
      const pauseOnly = { ...grant, actions: ['pause'] }
      const canStart = mayStartStep(ticket, pauseOnly, start)
      assert.equal(canStart, false, 'a pause grant cannot start a worker')
      assert.equal(admit(canStart), 'denied')
      assert.equal(inspect(), 'reserved')

      // A stored timestamp can still look valid after the right to start has expired.
      let now = ticket.atMs
      function allowed() {
        const current = read(reader)
        current.ticket.atMs = now
        return mayStartStep(current.ticket, current.grant, start)
      }
      function lockedPermission() {
        assert.equal(reader.isTransaction, true)
        if (order === 'admit first') assert.throws(pause, { errcode: 5 }) // SQLITE_BUSY
        return allowed()
      }
      assert.equal(allowed(), true)
      if (order === 'pause first') pause()
      if (order === 'grant expired') now = grant.expiresAtMs
      reader.exec('BEGIN IMMEDIATE')
      const permitted = lockedPermission()
      if (order === 'release too early') {
        // Negative control. Runner only sees the caller's stale positive answer.
        reader.exec('COMMIT')
        pause()
        assert.equal(allowed(), false)
        assert.deepEqual(admit(permitted), { attempt, admitted: true })
        assert.equal(inspect(), 'admitted')
        continue
      }
      const result = admit(permitted)
      assert.equal(reader.isTransaction, true)
      reader.exec('COMMIT')
      if (order === 'pause first' || order === 'grant expired') {
        assert.equal(result, 'denied')
        assert.equal(inspect(), 'reserved')
      } else {
        assert.deepEqual(result, { attempt, admitted: true })
        pause()
        assert.equal(inspect(), 'admitted')
        assert.deepEqual(admit(allowed()), { attempt, admitted: false })
      }
      assert.equal(allowed(), false)
    } finally {
      runner.close()
      writer.close()
      reader.close()
    }
  }
}

/** Work held until release 5 returns after a missed event, and only the Runner admits it. */
async function returnAfterRelease(db) {
  const id = { scope: 'repo', ref: 'ticket', generation: 'g' }, planner = { ...id, actor: 'planner' }
  const start = { ...id, kind: 'start', actor: 'worker', claimGeneration: '1', step: 'build' }
  const evidence = { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'self', ready: true, automatic: true,
    granted: true, competingOffer: false, labels: [], children: [], proof: null, prs: [],
    steps: [{ id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }] }
  // Simulated: one store for the ticket and the queue, the grants and the owner of the releases. The Runner journal is a real local file.
  let ticket = { ...id, revision: 'r1', atMs: 0, attempt: null, publishedHead: null, evidence, holds: {}, receipts: new Map(),
    notifications: new Map(), deferrals: [], deferralReceipts: new Map(), priority: { rank: 2, decision: 'p1' } }
  let grant = { ...planner, actions: ['defer', 'end'], expiresAtMs: 1e12 }, lost = false, revisions = 1
  const authority = { transact(_, apply) {
    const next = structuredClone(ticket), answer = apply(next, grant, 'r' + ++revisions)
    ticket = next
    if (lost) throw Error('lost reply')
    return answer
  } }
  let queue = { queue: 'main', revision: 'q1', order: ['a', 'b', 'ticket', 'c', 'd'], holds: ['c'], weights: { p: 1 }, weeklyBps: {}, accounts: [],
    projects: { a: 'p', b: 'p', ticket: 'p', c: 'p', d: 'p' } }
  let allowed = true, dropped = false
  const receipts = new Map()
  const writer = actor => ({ transact(_, apply) {
    const mark = ({ restored }) => {
      const { decision, applied } = ticket.priority
      ticket.priority = { rank: queue.order.indexOf('ticket'), decision,
        applied: restored?.outcome === 'applied' ? { ...id, version: restored.version, decision: restored.decision } : applied }
    }
    const answer = apply({ actor, nextRevision: 'q' + ++revisions, allowed: name => allowed && name === 'main', read: () => queue,
      receipt: key => receipts.get(key),
      save(key, next, receipt) { queue = { ...queue, ...next }; receipts.set(key, receipt); mark(receipt) },
      note(key, receipt) { receipts.set(key, receipt); mark(receipt) },
      ticket(work, version) {
        if (work !== 'ticket') return
        const ended = [...ticket.deferralReceipts.values()].find(saved => saved.version === version)?.ended?.restore
        return { ...id, decision: ticket.priority.decision, ended, proposal: currentProposal(ticket) }
      } })
    if (dropped) { dropped = false; throw Error('lost reply') }
    return answer
  } })
  const reorder = order => {
    const { revision, holds, weights, weeklyBps } = queue
    const edit = { queue: 'main', actor: 'auto', key: 'auto-' + revision, expected: revision, preview: false, change: 'order', order, holds, weights, weeklyBps }
    assert.equal(typeof commitQueue(edit, writer('auto')), 'object')
  }
  const live = new Set(), end = { kind: 'release', target: 'prod', release: '5' }
  const observe = async asked => live.has(asked.target + '/' + asked.release) ? { end: asked, receipt: 'deploy' } : null
  const check = () => checkDeferrals(planner, { observe }, authority)
  const intent = { key: 'job', intentDigest: 'd', coordinated: { work: 'ticket', generation: '1', child: 'held' } }
  const { attempt } = reserveAttempt(intent, db)
  const admit = () => reserveAttempt(intent, db, { attempt, payload: { inputHash: 'd', revision: 'r1', deadlineMs: 1e12, limitRef: 'local' },
    grant: { ...intent.coordinated, attempt, owned: true, host: true, spend: true,
      holdsClear: mayStartStep(ticket, { ...start, actions: ['start'], expiresAtMs: 1e12 }, start) } })

  assert.equal(deferTicket({ ...planner, key: 'hold', revision: 'r1', reason: 'needs release 5', reviewAtMs: 1e9, end }, authority).status, 'held')
  reorder(['a', 'b', 'c', 'd', 'ticket'])
  live.add('staging/5')
  const { nextCheckAtMs } = await check()
  assert.equal(nextCheckAtMs, 300_000)
  assert.equal(admit(), 'denied')
  // Release 5 goes live and nobody listens. Without the right to end holds, the catch-up changes nothing.
  live.add('prod/5')
  ticket.atMs = nextCheckAtMs
  const { actions } = grant
  grant = { ...grant, actions: ['defer'] }
  assert.deepEqual(await check(), { status: 'withheld' })
  assert.equal(admit(), 'denied')
  grant = { ...grant, actions }
  // Two checks overlap, and the save that ends the hold loses its reply. The other one still proposes the rank from the receipt.
  const both = Promise.withResolvers()
  let looking = 0
  const together = () => checkDeferrals(planner, { async observe(asked) {
    if (++looking === 2) { lost = true; both.resolve() }
    await both.promise
    return observe(asked)
  } }, { transact(where, apply) { try { return authority.transact(where, apply) } finally { if (looking === 2) lost = false } } })
  const restore = { version: 'r2', rank: 2, decision: 'p1' }, proposed = { status: 'checked', ended: [], waiting: [], restore, nextCheckAtMs: 600_000 }
  assert.deepEqual(await Promise.all([together(), together()]), [{ status: 'uncertain' }, proposed])
  assert.deepEqual([ticket.deferrals, ticket.priority.rank, ticket.attempt], [[], 4, null])
  // The Queue was not reached. The next due check proposes the same version again, with no event.
  ticket.atMs = proposed.nextCheckAtMs
  const later = await check()
  assert.deepEqual(later, { ...proposed, nextCheckAtMs: 900_000 })
  // The queue happens to put the ticket at its old place and moves it away again. Without a record, the proposal stays.
  for (const order of [['a', 'b', 'ticket', 'c', 'd'], ['a', 'b', 'c', 'd', 'ticket']]) {
    reorder(order)
    assert.deepEqual(await check(), later)
  }
  const ask = actor => restoreRank({ queue: 'main', actor, work: 'ticket', ticket: id, restore: later.restore }, writer(actor))
  // Without the right to edit the queue, nothing moves. Then the first reader applies it and loses the reply.
  allowed = false
  assert.equal(ask('one'), 'denied')
  assert.equal(ticket.priority.rank, 4)
  allowed = true
  dropped = true
  assert.equal(ask('one'), 'unavailable')
  const done = ask('two')
  assert.deepEqual([done.actor, done.restored.outcome, done.restored.version, queue.order], ['one', 'applied', 'r2', ['a', 'b', 'ticket', 'c', 'd']])
  // The queue moves on by itself. Both readers get the first receipt, and the ticket asks for no more checks.
  reorder(['ticket', 'a', 'b', 'c', 'd'])
  assert.deepEqual([ask('one'), ask('two'), ticket.priority.rank], [done, done, 0])
  assert.deepEqual(await check(), { status: 'checked', ended: [], waiting: [] })
  assert.deepEqual([queue.holds, ticket.attempt], [['c'], null])
  assert.deepEqual([admit(), admit()], [{ attempt, admitted: true }, { attempt, admitted: false }])
}

/** Two holds on one ticket return it once, also if the store reloads their receipts by key. The store and the release owner are simulated. */
async function returnOnceAfterReload() {
  const id = { scope: 'repo', ref: 'T', generation: 'g' }, planner = { ...id, actor: 'planner' }, end = { kind: 'release', target: 'prod', release: '5' }
  let ticket = { ...id, revision: 'r0', atMs: 0, evidence: { closed: false, steps: [] }, deferrals: [], deferralReceipts: new Map(), priority: { rank: 3, decision: 'p1' } }
  let queue = { queue: 'main', revision: 'q0', order: [...'ABCTDEF'], holds: [], weights: { p: 1 }, weeklyBps: {}, accounts: [],
    projects: Object.fromEntries([...'ABCTDEF'].map(key => [key, 'p'])) }
  let serial = 0, lost = false, older = false
  const receipts = new Map()
  // Simulated reload, in memory: every look gets the receipts in the order of their keys.
  const load = () => ({ ...ticket, deferralReceipts: new Map([...ticket.deferralReceipts].sort(([a], [b]) => a < b ? -1 : 1)) })
  const tickets = { transact(_, apply) {
    const next = structuredClone(load()), answer = apply(next, { ...planner, actions: ['defer', 'end'], expiresAtMs: 1e12 }, 'r' + ++serial)
    ticket = next
    return answer
  } }
  const writer = { transact(_, apply) {
    const keep = (key, receipt) => {
      receipts.set(key, receipt)
      const { restored } = receipt, { decision, applied } = ticket.priority
      ticket.priority = { rank: queue.order.indexOf('T'), decision,
        applied: restored?.outcome === 'applied' ? { ...id, version: restored.version, decision: restored.decision } : applied }
    }
    const answer = apply({ actor: 'reader', nextRevision: 'q' + ++serial, allowed: () => true, read: () => queue, receipt: key => receipts.get(key),
      save(key, next, receipt) { queue = { ...queue, ...next }; keep(key, receipt) }, note: keep,
      ticket(_work, version) {
        const saved = load(), ended = [...saved.deferralReceipts.values()].find(receipt => receipt.version === version)?.ended?.restore
        // Simulated: the version before positions proposed the last receipt in the order of the map.
        const past = [...saved.deferralReceipts.values()].findLast(receipt => receipt.ended?.restore.decision === saved.priority.decision)
        return { ...id, decision: saved.priority.decision, ended, proposal: older ? { version: past.version, ...past.ended.restore } : currentProposal(saved) }
      } })
    if (lost) { lost = false; throw Error('lost reply') }
    return answer
  } }
  const demote = () => {
    const { revision, holds, weights, weeklyBps } = queue
    assert.equal(typeof commitQueue({ queue: 'main', actor: 'reader', key: 'auto-' + revision, expected: revision, preview: false, change: 'order',
      order: [...'ABCDEFT'], holds, weights, weeklyBps }, writer), 'object')
  }
  const hold = (key, more) => deferTicket({ ...planner, key, revision: ticket.revision, reason: 'needs release 5', reviewAtMs: 1e9, end, ...more }, tickets)
  const check = () => checkDeferrals(planner, { observe: async asked => ({ end: asked, receipt: 'deploy' }) }, tickets)
  const ask = restore => restoreRank({ queue: 'main', actor: 'reader', work: 'T', ticket: id, restore }, writer)

  const versions = [hold('z').version, hold('a').version]
  demote()
  const { restore } = await check()
  assert.deepEqual(restore, { version: versions[1], rank: 3, decision: 'p1' })
  lost = true
  assert.equal(ask(restore), 'unavailable')
  assert.equal(queue.order.join(''), 'ABCTDEF')
  demote()
  assert.deepEqual(await check(), { status: 'checked', ended: [], waiting: [] })
  assert.equal(ask({ ...restore, version: versions[0] }), 'stale')
  assert.equal(ask(restore).restored.version, versions[1])
  assert.equal(queue.order.join(''), 'ABCDEFT')

  // Receipts from before positions, with a link that another change cut: nobody guesses, and nothing moves.
  for (const receipt of ticket.deferralReceipts.values()) delete receipt.position
  ticket.deferralReceipts.get('a').intent.revision = 'other'
  for (const receipt of ticket.deferralReceipts.values()) delete receipt.ended.settled
  const { nextCheckAtMs, ...open } = await check()
  assert.deepEqual([open, nextCheckAtMs], [{ status: 'checked', ended: [], waiting: [], unclear: [versions[0]] }, 300_000])
  assert.deepEqual([hold('new'), ask({ ...restore, version: versions[0] }), queue.order.join('')], [{ status: 'uncertain' }, 'stale', 'ABCDEFT'])

  // A person decides, so the old question is over. The receipt of the next hold gets lost while it is held.
  ticket.priority = { ...ticket.priority, rank: 6, decision: 'p2' }
  const { version } = hold('next'), receipt = ticket.deferralReceipts.get('next'), own = { version, rank: 6, decision: 'p2' }
  ticket.deferralReceipts.delete('next')
  const ended = await check()
  assert.deepEqual([ended.ended, ended.unclear, ended.restore, ticket.deferrals, currentProposal(ticket)], [[version], [version], undefined, [], undefined])
  assert.equal(ask(own), 'stale')
  // The owner of the record puts the original request back, with the end that the check saved.
  const [key, saved] = [...ticket.deferralReceipts].find(([, { rebuilt }]) => rebuilt)
  ticket.deferralReceipts.delete(key)
  ticket.deferralReceipts.set('next', { ...receipt, ended: saved.ended })
  assert.deepEqual((await check()).restore, own)
  assert.equal(ask(own).restored.outcome, 'applied')
  assert.deepEqual(await check(), { status: 'checked', ended: [], waiting: [] })

  // Three returns were missed and the queue applied the second one. A link says that the third is older than the first.
  ticket.priority = { ...ticket.priority, rank: 6, decision: 'p3' }
  const three = []
  for (const key of ['one', 'two', 'three']) {
    three.push(hold(key).version)
    await check()
  }
  ticket.priority = { ...ticket.priority, applied: { ...id, version: three[1], decision: 'p3' } }
  ticket.deferralReceipts.get('one').intent.revision = three[2]
  const { unclear, restore: none } = await check()
  assert.deepEqual([unclear.toSorted(), none, ask({ version: three[2], rank: 6, decision: 'p3' })], [[three[0], three[2]].toSorted(), undefined, 'stale'])

  // Before the update, the older version applied the first of two overlapping holds, because its key came last.
  ticket.priority = { ...ticket.priority, rank: 3, decision: 'p4' }
  const pair = [hold('zz').version, hold('aa').version]
  for (const key of ['zz', 'aa']) delete ticket.deferralReceipts.get(key).position
  await check()
  older = lost = true
  assert.equal(ask({ version: pair[0], rank: 3, decision: 'p4' }), 'unavailable')
  assert.equal(queue.order.join(''), 'ABCTDEF')
  demote()
  older = false
  const after = await check()
  assert.deepEqual([after.unclear, after.restore, ask({ version: pair[1], rank: 3, decision: 'p4' })], [[pair[1]], undefined, 'stale'])
  assert.equal(queue.order.join(''), 'ABCDEFT')

  // The older version also copied that used rank into one more hold. Renewing it after the update never returns the rank.
  ticket.priority = { ...ticket.priority, rank: 3, decision: 'p5' }
  const used = hold('used').version
  await check()
  const copied = hold('copied').version
  for (const key of ['used', 'copied']) delete ticket.deferralReceipts.get(key).position
  ticket.deferralReceipts.get('used').ended.settled = true
  ticket.priority = { ...ticket.priority, applied: { ...id, version: used, decision: 'p5' } }
  const renewed = hold('renewed', { replaces: copied }).version, late = await check()
  assert.deepEqual([late.unclear, late.restore, ask({ version: renewed, rank: 3, decision: 'p5' })], [[renewed], undefined, 'stale'])
  assert.equal(queue.order.join(''), 'ABCDEFT')

  // The key of a later hold loaded first, so the older version settled its rank together with the applied one. It is still owed.
  ticket.priority = { ...ticket.priority, rank: 3, decision: 'p6' }
  const { version: paid } = hold('q'), { restore: back } = await check()
  assert.equal(ask(back).restored.version, paid)
  demote()
  const { version: owed } = hold('b')
  await check()
  for (const key of ['q', 'b']) {
    const receipt = ticket.deferralReceipts.get(key)
    delete receipt.position
    receipt.ended.settled = true
  }
  const kept = await check()
  assert.deepEqual([kept.unclear, kept.restore, hold('more'), ask({ version: owed, rank: 6, decision: 'p6' })], [[owed], undefined, { status: 'uncertain' }, 'stale'])
  assert.equal(queue.order.join(''), 'ABCDEFT')

  // An old receipt and the one of an open hold got lost. The renewal is newer than the applied one, so its rank is still owed.
  ticket.priority = { ...ticket.priority, rank: 3, decision: 'p7' }
  hold('early')
  const { restore: due } = await check()
  assert.equal(ask(due).restored.version, due.version)
  demote()
  const gone = hold('gone').version
  for (const key of ['z', 'gone']) assert.ok(ticket.deferralReceipts.delete(key))
  const kin = hold('kin', { replaces: gone }).version, left = await check()
  assert.deepEqual([left.unclear, left.restore, ask({ version: kin, rank: 6, decision: 'p7' })], [[kin], undefined, 'stale'])
  assert.equal(queue.order.join(''), 'ABCDEFT')
}

// Installed Tickets and Queue. The journal, release source and writer lock are simulated.
async function restoreSiblings() {
  const queue = 'main', revision = 'initial', actor = 'coordinator', order = [...'ABCDEF']
  const ids = new Map([...'BCD'].map(ref => [ref, { scope: 'studio', ref, generation: '1' }]))
  const before = { queue, revision, complete: true, order, members: [] }
  let head = { queue, revision, order, holds: ['E'], weights: { game: 1 }, weeklyBps: {}, accounts: [],
    projects: Object.fromEntries(order.map(key => [key, 'game'])) }
  let receipts = new Map(), tickets = new Map(), serial = 0, allowed = true
  const target = work => ({ ...ids.get(work), actor })
  const authority = {
    transact(who, apply) {
      const record = tickets.get(who.ref)
      record.priority.rank = head.order.indexOf(who.ref)
      return apply(record, { ...who, actions: ['defer', 'end'], expiresAtMs: 1e9 }, 't' + ++serial)
    },
  }
  function writer(reader, drop = false) {
    function save(key, event) {
      assert.equal(receipts.has(key), false)
      receipts.set(key, structuredClone(event))
      const r = event.restored
      if (r?.outcome === 'applied')
        tickets.get(r.work).priority.applied = { ...ids.get(r.work), decision: r.decision, version: r.version }
    }
    return { transact(_, run) {
      const answer = run({
        actor: reader, nextRevision: 'q' + ++serial, allowed: () => allowed, read: () => head, receipt: id => receipts.get(id),
        before: key => key === revision ? before : undefined,
        ticket(work, version) {
          const t = tickets.get(work)
          if (!t) return
          const records = [...t.deferralReceipts.values()].filter(record => record.version === version)
          const ended = records[0]?.ended?.restore
          const active = t.deferrals.some(hold => hold.version === version)
          const known = records.length === 1 && active !== Boolean(ended)
          const { decision, applied } = t.priority
          const { scope, ref, generation } = t
          const result = { scope, ref, generation, decision, ended, proposal: currentProposal(t), batch: null }
          if (!known || typeof t.evidence?.closed !== 'boolean') return result
          if (t.evidence.closed) return { ...result, batch: { revision, state: 'retired' } }
          // The receipt belongs to the original decision even after a new one replaced it.
          if (applied !== undefined && (applied?.scope !== scope || applied.ref !== ref || applied.generation !== generation ||
            applied.version !== version || !ended || applied.decision !== ended.decision)) return result
          return { ...result, batch: { revision, state: applied ? 'applied' : 'pending' } }
        },
        save(key, next, receipt) { head = { ...head, ...next }; save(key, receipt) }, note: save,
      })
      if (drop) throw Error('lost reply')
      return answer
    } }
  }
  function demote(work) {
    const order = [...head.order.filter(key => key !== work), work]
    const change = { queue, key: head.revision, expected: head.revision, actor, order, change: 'order', preview: false,
      holds: head.holds, weights: head.weights, weeklyBps: head.weeklyBps }
    assert.equal(typeof commitQueue(change, writer(actor)), 'object')
  }
  for (const [work, id] of ids) {
    tickets.set(work, { ...id, revision: 'v1', atMs: 0, deferrals: [], deferralReceipts: new Map(), evidence: { closed: false },
      priority: { rank: 0, decision: 'owner' } })
    const end = { kind: 'release', target: 'prod', release: '5' }
    const ask = { ...target(work), key: work, revision: 'v1', reason: 'wait for release', reviewAtMs: 1000, end }
    const hold = deferTicket(ask, authority)
    assert.equal(hold.status, 'held')
    writer(actor).transact(queue, tx => {
      assert.equal(tx.ticket(work, hold.version).batch.state, 'pending')
      assert.equal(tx.ticket(work, 'missing').batch, null)
    })
    demote(work)
  }
  // Membership and the original order come from the locked host. Tickets contribute only their hold evidence.
  const observe = async end => ({ end, receipt: 'published' })
  for (const [work, ticket] of ids) {
    const { restore } = await checkDeferrals(target(work), { observe }, authority)
    assert.equal(restore.rank, 1)
    before.members.push({ work, ticket, restore })
  }
  const ask = (ref, reader, lost) => restoreRank({ queue, actor: reader, ...before.members.find(m => m.work === ref) }, writer(reader, lost))
  assert.equal(ask('B', actor, true), 'unavailable')
  demote('B')
  ;[head, tickets, receipts] = structuredClone([head, tickets, receipts])
  allowed = false
  assert.equal(ask('B', 'new'), 'denied')
  assert.equal(ask('C', 'new'), 'denied')
  allowed = true
  assert.equal(ask('B', 'new').actor, actor)
  assert.equal(head.order.join(''), 'AEFCDB')
  const prior = before.members.find(m => m.work === 'B')
  const correct = prior.restore
  const unchanged = structuredClone({ head, receipts })
  for (const change of [{ decision: 'different' }, { version: 'missing' }]) {
    prior.restore = { ...correct, ...change }
    assert.equal(ask('C', 'new'), 'unavailable', JSON.stringify(change))
    assert.deepEqual({ head, receipts }, unchanged)
  }
  prior.restore = correct
  const afterB = structuredClone([head, tickets, receipts])
  const incoming = tickets.get('C')
  delete incoming.evidence.closed
  assert.equal(ask('C', 'new'), 'unavailable')
  incoming.evidence.closed = true
  assert.equal(ask('C', 'new'), 'stale')
  incoming.evidence.closed = false
  assert.deepEqual([head, tickets, receipts], afterB)
  for (const situation of ['closed', 'unknown', 'changed', 'missing receipt', 'missing mark', 'wrong ticket', 'wrong decision']) {
    const b = tickets.get('B')
    if (situation === 'closed') b.evidence.closed = true
    if (situation === 'unknown') delete b.evidence.closed
    if (['changed', 'missing receipt', 'missing mark'].includes(situation)) b.priority.decision = 'later'
    if (situation === 'missing mark') delete b.priority.applied
    if (situation === 'missing receipt') {
      const [key] = [...receipts].find(([, r]) => r.restored?.work === 'B')
      receipts.delete(key)
    }
    if (situation === 'wrong ticket') b.priority.applied.generation = 'older'
    if (situation === 'wrong decision') b.priority.applied.decision = 'other'
    const snapshot = structuredClone({ head, receipts })
    const reply = ask('C', 'new')
    if (situation === 'closed' || situation === 'changed') {
      assert.equal(reply.restored?.outcome, 'applied', situation)
      assert.equal(head.order.join(''), 'AECFDB', situation)
    } else {
      assert.equal(reply, 'unavailable', situation)
      assert.deepEqual({ head, receipts }, snapshot)
    }
    ;[head, tickets, receipts] = structuredClone(afterB)
  }
  for (const work of ['C', 'D']) assert.equal(ask(work, 'new').restored.outcome, 'applied')
  assert.deepEqual(head.order, order)
  assert.deepEqual(head.holds, ['E'])
  assert.equal([...receipts.values()].filter(r => r.restored).length, 3)
  for (const work of ids.keys()) assert.equal(currentProposal(tickets.get(work)), undefined)
}
