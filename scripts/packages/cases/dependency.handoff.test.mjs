import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { analyzeOrder } from '@aiur/group-build-order/analyzeOrder'
import { readOrder } from '@aiur/group-build-order/readOrder'
import { place } from '@aiur/group-scheduler/place'
import { rankWork } from '@aiur/group-scheduler/service'
import { rankHosts } from '@aiur/group-scheduler/targets'
import { decide } from '@aiur/group-tickets/decide'
import { mayStartStep } from '@aiur/group-tickets/reconcile'
import { githubTracker } from '@aiur/group-tracker/github'
import { read } from '@aiur/group-tracker/tracker'
import { checkpointSweep, record } from '@aiur/repository-mirror/sweep'

const project = 'studio/game', atMs = 100
const target = number => ({ provider: 'github', instance: 'github.com', project, nativeId: String(number) })

// The provider, delivery proofs and claim grant are simulated. Revision labels are opaque.
async function issue(number, { revision = 'base', labels = ['todo'], closed = false, needs = [], relations } = {}) {
  const tracker = githubTracker({
    host: 'github.com', repo: project, launch: async () => null,
    pickup: { label: 'todo', publicOffer: 'donate:open', trusted: id => id === 7 },
    async get(path) {
      const events = labels.map((name, i) => ({ id: i + 1, event: 'labeled', actor: { id: 7 }, label: { name } }))
      if (closed) events.push({ id: 99, event: 'closed' })
      const body = path.includes('/events?') ? events : {
        number, repository_url: 'https://api.github.com/repos/' + project, state: closed ? 'closed' : 'open', labels,
      }
      return { status: 200, etag: revision, body }
    },
    prerequisites: relations ?? (async page => ({ ...page, items: needs.map(target), coverage: 'complete' })),
  })
  const view = await read({ ...target(number), fields: ['ready', 'launch', 'prerequisites'] }, tracker.fetchPage)
  assert.equal(view.kind, 'ok')
  return view
}

const mirror = { repoId: '17', scope: project, visibility: 'private' }

async function refresh(db, number, needs, revision) {
  // Drain the actual notices while the next remote page is deferred. Read the ticket again at its source.
  const notices = []
  const result = await checkpointSweep(mirror, db, {
    read: async () => 'deferred',
    reread: async () => assert.fail('unanticipated dispute'),
    async deliver(_, item) {
      notices.push(item)
      return true
    },
  }, 1)
  assert.equal(result.undelivered, 0)
  assert.equal(notices.length, 1)
  const view = await issue(number, { revision, needs })
  assert.equal(notices[0].objectId, view.ref)
  assert.equal(notices[0].normalizedHash, view.revision)
  return view
}

function snapshot(view, delivered = new Map(), pulls = []) {
  const { generation, ref, revision, labels, lifecycle, values, coverage } = view
  const step = { id: 'build', prerequisiteCoverage: coverage.prerequisites,
    prerequisites: view.prerequisites?.map(id => ({ id, delivered: delivered.get(id) ?? null })) }
  return { scope: project, atMs, generation, ref, revision, evidence: {
    complete: [coverage.incarnation, coverage.labels, coverage.history].every(value => value === 'complete'),
    closed: lifecycle === 'Done', confirmedLaunch: lifecycle === 'Active', owner: 'free',
    attempt: values.launch === 'none' ? 'none' : 'unknown', granted: true, automatic: true, ready: values.ready,
    competingOffer: labels.includes('donate:open'), labels, children: [], steps: lifecycle === 'Done' ? [] : [step],
    prs: pulls, proof: pulls.length ? 'merged' : null,
  } }
}

function delivery(view) {
  assert.equal(view.lifecycle, 'Done')
  assert.equal(decide(snapshot(view)).delivered, null)
  const merged = { id: 'pr-' + view.ref, head: 'tip', base: 'main', state: 'merged' }
  return decide(snapshot(view, new Map(), [merged])).delivered
}

function order(revision, work, other) {
  const tickets = [work.ref, other.ref, ...work.prerequisites].map(id => ({ id }))
  const edges = work.prerequisites.map(to => ({ from: work.ref, to, kind: 'depends_on' }))
  edges.push({ from: work.ref, to: other.ref, kind: 'suggested_after' })
  const plan = readOrder({ revision, tickets, edges, gates: [] })
  assert.equal(plan.ok, true)
  return plan.value
}

function preview(plan, work, other, delivered) {
  const checks = [...delivered].filter(([, result]) => result === true).map(([id]) => id)
  const verified = { revision: plan.revision, checks, gates: [] }
  const analysis = analyzeOrder(plan, verified)
  assert.equal(analysis.ok, true)
  const route = { gateway: 'desk', binding: { host: 'desk', instance: 'app', boot: 'one' }, optionId: 'worker' }
  const current = snapshot(work, delivered), advice = decide(current)
  const tasks = [current, snapshot(other)].map((ticket, order) => {
    const decision = order === 0 ? advice : decide(ticket)
    return { work: ticket.ref, order, initiative: project, urgency: 1,
      eligible: decision.eligible && decision.action === 'start' && !analysis.holds.some(row => row.ticket === ticket.ref),
      requires: ['cpu'], routes: [{ ...route, fit: 'yes', funded: true }] }
  })
  const choice = place({ revision: plan.revision, tasks, atMs,
    offers: [{ ...route, budget: 'desk', sampleId: 'sample', slots: 3, observedMs: 90, validUntilMs: 110, capabilities: ['cpu'] }],
    rankWork: group => rankWork(group, { initiatives: { [project]: { weight: 1, slotMs: '0', occupied: 0 } } }),
    rankHosts: (task, hosts) => rankHosts(task, hosts, { atMs }),
  })
  return { choice, current, advice, verified, holds: analysis.holds }
}

function canStart(current, turn, claimGeneration = '1') {
  const grant = { scope: project, ref: current.ref, generation: current.generation, actor: 'worker',
    claimGeneration, actions: ['start'], expiresAtMs: 110 }
  const journal = { ...current, attempt: null, publishedHead: null, holds: {}, receipts: new Map(), notifications: new Map(),
    evidence: { ...current.evidence, owner: 'self' } }
  return mayStartStep(journal, grant, turn)
}

function* orders(todo) {
  if (!todo.length) yield []
  for (const item of todo) {
    for (const rest of orders(todo.filter(row => row !== item))) yield [item, ...rest]
  }
}

test('INT-06 and OPS-20: older blockers cannot undo a refresh, replace a pause or admit a stale preview', async t => {
  const needs = [1, 2, 3, 4, 5]
  const done = await Promise.all(needs.map(id => issue(id, { closed: true, labels: [] })))
  const other = await issue(7)
  const open = await issue(6, { labels: [] })
  assert.equal(open.lifecycle, 'Open')
  assert.equal(decide(snapshot(open)).action, 'none')

  const release = Promise.withResolvers(), waiting = Promise.withResolvers()
  const late = issue(6, { revision: 'z', async relations(page) {
    waiting.resolve()
    await release.promise
    return { ...page, items: needs.map(target), coverage: 'unknown' }
  } })
  await waiting.promise
  const work = await issue(6, { revision: 'a', needs })
  const first = order('plan-1', work, other)
  const delivered = new Map()
  let sequences = 0
  for (const sequence of orders(done)) {
    delivered.clear()
    for (const item of sequence) {
      const held = preview(first, work, other, delivered)
      assert.equal(held.holds.length, 5 - delivered.size)
      assert.equal(held.advice.eligible, null)
      assert.equal(held.choice.work, other.ref)
      delivered.set(item.ref, delivery(item))
    }
    assert.equal(preview(first, work, other, delivered).choice.work, work.ref)
    sequences++
  }
  assert.equal(sequences, 120)

  // Only provider timestamps are comparable. The earlier response has a lexically greater ETag.
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  // The fixture uses different ETags as stand-ins for content fingerprints.
  const observe = (view, version) => record(db, { ...mirror, source: 'sweep',
    kind: 'issue', objectId: view.ref, version, normalizedHash: view.revision })
  const fresh = () => observe(work, '2026-12-15T00:02:00Z')
  assert.equal(fresh(), 'emit')
  release.resolve()
  const older = await late
  assert.equal(older.coverage.prerequisites, 'unknown')
  assert.deepEqual(older.prerequisites, work.prerequisites)
  assert.equal(decide(snapshot(older, delivered)).eligible, null)
  assert.equal(observe(older, '2026-12-15T00:01:00Z'), 'older')
  assert.equal(fresh(), 'duplicate')

  const refreshed = await refresh(db, 6, needs, 'a')
  const available = preview(first, refreshed, other, delivered)
  assert.deepEqual(available.holds, [])
  assert.equal(available.advice.action, 'start')
  // The same suggestion must still pass the separate ticket and grant check at the turn boundary.
  const turn = { scope: project, ref: available.choice.work, generation: work.generation, actor: 'worker',
    claimGeneration: '1', kind: 'start', step: available.advice.runnable[0] }
  assert.equal(canStart(available.current, turn), true)

  const stale = await issue(6, { revision: 'a', relations: async page => ({ ...page, revision: 'z', coverage: 'complete', items: [] }) })
  const gap = preview(first, stale, other, delivered)
  assert.equal(gap.advice.eligible, null)
  assert.equal(gap.choice.work, other.ref)
  assert.equal(canStart(gap.current, turn), false)

  for (const blocked of [true, false]) {
    const labels = ['todo', 'aiur:paused']
    if (blocked) labels.push('aiur:blocked')
    const held = preview(first, await issue(6, { revision: blocked ? 'held' : 'paused', labels, needs }), other, delivered)
    assert.equal(held.advice.phase, 'open')
    assert.deepEqual(held.advice.pauses, [{ reason: 'aiur:paused' }])
    assert.deepEqual(held.advice.blockers, blocked ? [{ reason: 'aiur:blocked' }] : [])
    assert.equal(held.choice.work, other.ref)
    assert.equal(canStart(held.current, turn), false)
  }

  const changed = await issue(6, { revision: 'next', needs: [...needs, 8] })
  const latest = () => observe(changed, '2026-12-15T00:03:00Z')
  assert.equal(latest(), 'emit')
  assert.equal(fresh(), 'older')
  assert.equal(latest(), 'duplicate')
  const updated = await refresh(db, 6, [...needs, 8], 'next')
  const next = order('plan-2', updated, other)
  assert.deepEqual(analyzeOrder(next, available.verified), { ok: false, path: 'verified.revision', message: 'Stale revision' })
  // Re-read the five proofs against the changed plan. Do not retag the earlier result with a newer revision.
  const current = await Promise.all(needs.map(id => issue(id, { closed: true, labels: [] })))
  const renewed = new Map(current.map(view => [view.ref, delivery(view)]))
  const gated = preview(next, updated, other, renewed)
  const last = await issue(8, { closed: true, labels: [] })
  assert.deepEqual(gated.holds, [{ kind: 'check', ticket: work.ref, on: last.ref }])
  assert.equal(gated.choice.work, other.ref)
  assert.equal(canStart(gated.current, turn), false)
  renewed.set(last.ref, delivery(last))
  const resumed = preview(next, updated, other, renewed)
  assert.equal(resumed.choice.work, work.ref)
  assert.equal(resumed.choice.revision, 'plan-2')
  const newTurn = { ...turn, ref: resumed.choice.work, claimGeneration: '2', step: resumed.advice.runnable[0] }
  assert.equal(canStart(resumed.current, turn, '2'), false)
  assert.equal(canStart(resumed.current, newTurn, '2'), true)
})
