import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { commitQueue } from '@aiur/group-queue/commit'
import { coverageCheck } from '@aiur/group-queue/coverage'
import { readQueueGroups } from '@aiur/group-queue/queue'
import { restoreRank } from '@aiur/group-queue/restore'
import { runCheck } from '@aiur/group-triggers/audit'
import { windowStart } from '@aiur/group-triggers/plan'
import { dueWindow } from '@aiur/group-triggers/windows'
import { followStream } from '@aiur/incident-alerts/coverage'

const HOUR = 3_600_000, monday = Date.UTC(2026, 11, 21), at = hour => monday + hour * HOUR
const project = 'orchard', queue = 'main', actor = 'planner', sources = ['queue coverage']
// Only Queue and the host may see these names.
const T = 'pick pears', A = 'press apples', C = 'crate plums'
const bound = coverageCheck({ project, queue }, 'idle review'), { check } = bound
const noAlerts = () => serialize({ episodes: new Map(), seen: new Map(), notices: new Map(), deployments: new Map(), heard: new Map(), refused: new Map(), checkpoints: new Map() })

/** Queue edits this order. The host keeps the ticket, the clock and the time of each event. */
function orchard() {
  const w = {
    ms: at(0), revision: 1, complete: true, reads: 0, when: {},
    head: { queue, revision: 'q1', order: [T, A, C], holds: [], projects: { [T]: project, [A]: project, [C]: project }, weights: { [project]: 1 }, weeklyBps: {}, accounts: [] },
    // The start of eligibility is the event named here. Null while T is held.
    since: null, progressMs: null,
  }
  const writer = { transact: (_, decide) => decide({
    actor, nextRevision: 'q' + (w.revision + 1), allowed: name => name === queue, read: () => w.head, receipt: () => undefined,
    // The deferral of T ended and proposes its old rank. Nobody decided about T since.
    ticket: () => ({ scope: project, ref: 'ticket 1', generation: 'first', decision: 'planned', ended: { rank: 0, decision: 'planned' }, proposal: { version: 'v1', rank: 0, decision: 'planned' } }),
    save(_id, next) { w.revision++; w.head = { ...w.head, ...next } }, note() { throw Error('The order must move') },
  }) }
  const saved = (event, hour, answer) => { assert.equal(answer.revision, 'q' + w.revision, event); w.when[event] = at(hour) }
  w.edit = (event, hour, change, value) => {
    const { order, holds, weights, weeklyBps, revision } = w.head
    saved(event, hour, commitQueue({ queue, actor, key: event, expected: revision, preview: false, change, order, holds, weights, weeklyBps, [change === 'order' ? 'order' : 'holds']: value }, writer))
  }
  w.restore = hour => saved('restored', hour, restoreRank({
    queue, actor, work: T, ticket: { scope: project, ref: 'ticket 1', generation: 'first' }, restore: { version: 'v1', rank: 0, decision: 'planned' },
  }, writer))
  w.reader = (since = w.since) => {
    const page = () => ({ queue, project, revision: w.head.revision, workRevision: 'w' + w.revision, grant: 'g1', readMs: w.ms, complete: true })
    const item = (work, more) => ({ work, generation: 'first', membership: w.head.order.includes(work) ? 'added' : 'removed', ...more })
    const waits = { state: 'blocked', reason: 'other work', reviewAtMs: null }
    return {
      current: () => ({ ...page(), nowMs: w.ms, expiresAtMs: w.ms + HOUR }),
      order() {
        w.reads++
        const groups = readQueueGroups({ project, queue, expected: w.head.revision }, { allowed: name => name === queue, read: () => w.head })
        return { ...page(), order: groups.order, holds: w.head.holds, bindings: groups.order.map(work => ({ work, generation: 'first' })) }
      },
      tracked: () => ({ ...page(), complete: w.complete, items: [
        item(T, since ? { state: 'eligible', eligibleSinceMs: w.when[since], progressMs: w.progressMs } : { state: 'held', reason: 'review', reviewAtMs: null }),
        item(A, waits), item(C, waits),
      ] }),
    }
  }
  return w
}

/** T is held, restored to its rank, released and demoted. Only the release starts its 48 hours. */
function heldAndRestored(w) {
  w.edit('deferred', 1, 'order', [A, C, T])
  w.edit('held', 2, 'hold', [T])
  w.progressMs = at(59)
  w.restore(60)
  assert.deepEqual([w.head.order, w.head.holds], [[T, A, C], [T]])
  w.ms = at(71)
  assert.deepEqual(bound.read(w.ms, w.reader()).waits.map(({ work }) => work), [T, A, C])
  w.edit('released', 72, 'release', [])
  w.since = 'released'
  w.edit('demoted', 90, 'order', [A, T, C])
}

/** The saved IDs must be the ones that Triggers compared, not only as many. */
function proven(saved, runs) {
  const last = runs.findLast(({ evidence }) => evidence)
  const items = saved.findings.map(({ id }) => ({ id, digest: id, by: 'queue' }))
  const same = dueWindow({ enabled: true, nowMs: 0, sources: [{ name: sources[0], items }], ignoreBy: new Set(), checkpoint: { windowUtcMs: 0, evidence: last?.evidence ?? 'none' } })
  return items.length === saved.found && (last ? same === 'unchanged' : !items.length)
}

/** Only `disk` and `alerts` survive a host. One transaction saves the receipt of Triggers with the findings of Queue. */
function host(w) {
  const h = { alerts: noAlerts(), sent: [], lose: false, change: findings => findings,
    disk: serialize({ checks: new Map([[check, { period: 'daily', firstUtcMs: monday, withinMs: 24 * HOUR, sources, runs: [], looks: new Map(), clockMs: 0 }]]), findings: new Map() }) }
  /** A new process each time, so nothing is left in memory. */
  h.run = async (ms, run = 'first', windowUtcMs = windowStart('daily', ms)) => {
    w.ms = ms
    let found = []
    const store = { transact(asked, decide) {
      assert.equal(asked, project)
      const state = deserialize(h.disk)
      const answer = decide({ checks: state.checks }, { ms: w.ms, access: 'write', caller: 'timer', grant: 'g1', independent: false })
      const complete = answer.kind === 'saved' && answer.receipt.found !== undefined
      if (complete) {
        const kept = { found: answer.receipt.found, findings: h.change(found) }
        if (!proven(kept, state.checks.get(check).runs)) throw Error('findings do not match')
        state.findings.set(windowUtcMs, kept)
      }
      h.disk = serialize(state)
      if (complete && h.lose) { h.lose = false; throw Error('reply lost') }
      return answer
    } }
    const answer = await runCheck({ project, check, windowUtcMs, run }, store, async () => {
      const report = bound.read(w.ms, w.reader())
      found = report.findings ?? []
      return [report.reading]
    })
    return [answer.kind, answer.receipt.result, answer.receipt.found]
  }
  /** Every complete window with its original findings, from the disk alone. */
  h.saved = () => {
    const { checks, findings } = deserialize(h.disk), { runs } = checks.get(check)
    return runs.filter(({ found }) => found !== undefined).map(receipt => {
      const kept = findings.get(receipt.windowUtcMs)
      if (!kept || kept.found !== receipt.found || !proven(kept, runs.slice(0, runs.indexOf(receipt) + 1))) throw Error('findings do not match')
      return { receipt, findings: kept.findings }
    })
  }
  /** One incident per finding. Its ID is also the event, so Incident Alerts knows it again in a later window. */
  h.tell = () => page(h, h.saved().flatMap(({ findings }) => findings.map(({ id, kind }) => ({ id, code: kind }))))
  return h
}

async function page(box, rows) {
  const store = { transact(decide) {
    const state = deserialize(box.alerts), answer = decide(state, asked => asked === project)
    box.alerts = serialize(state)
    return answer
  } }
  const journal = { read({ after, limit }) {
    const from = after?.sequence ?? 0, events = rows.slice(from, from + limit).map(({ id }, i) => ({ eventId: id, ref: String(from + i) }))
    return { streamGeneration: 'first', through: from + events.length, events }
  } }
  const incident = ref => ({ kind: 'failure', resource: rows[ref].id, code: rows[ref].code, run: null, owner: 'operator', nextAction: 'Look at the work', evidenceRef: rows[ref].id })
  const delivery = { allowed: () => true, async send({ noticeKey, resource }) { box.sent.push(resource); return { noticeKey, receipt: 'page-' + box.sent.length } } }
  assert.deepEqual(await followStream({ project, origin: 'queue', topic: check }, journal, incident, store, delivery), { stopped: 'end', gap: false })
}

test('a reopened idle check recovers the work that it found and reports each finding once', async () => {
  const w = orchard(), h = host(w)
  heldAndRestored(w)
  // Two wrong clocks on the same order. The restored rank is twelve hours early, and the demotion misses the deadline.
  for (const [event, hour] of [['restored', 108], ['demoted', 138]]) for (const late of [0, 1]) {
    w.ms = at(hour) - 1 + late
    assert.equal(bound.read(w.ms, w.reader(event)).findings.length, late, event)
  }

  assert.deepEqual(await h.run(at(120) - 1), ['saved', 'unchanged', 0])
  // At hour 120 the result is saved and the reply is lost. Then C leaves the order, so a new read would name other work.
  h.lose = true
  await assert.rejects(h.run(at(120)), /reply lost/)
  w.edit('C removed', 121, 'order', [T, A])
  w.ms = at(122)
  const names = findings => findings.map(({ work, kind, generation }) => [work, kind, generation].join(', '))
  const idleT = T + ', idle, first', missingC = C + ', omitted, first'
  assert.deepEqual(names(bound.read(w.ms, w.reader()).findings), [idleT, missingC])
  const { reads } = w
  assert.deepEqual(await h.run(at(122)), ['already saved', 'changed', 1])
  await h.tell()
  assert.equal(w.reads, reads)
  const [first] = h.saved().at(-1).findings
  assert.deepEqual([names(h.saved().at(-1).findings), h.sent], [[idleT], [first.id]])

  // Half a read names nothing, clears nothing and sends nothing.
  w.complete = false
  const before = h.saved()
  assert.deepEqual(await h.run(at(145)), ['saved', 'incomplete', undefined])
  await h.tell()
  assert.deepEqual([h.saved(), h.sent.length], [before, 1])
  w.complete = true
  // Findings that are not the ones of the receipt save neither. One is missing, one is twice, or one has another ID.
  const disk = h.disk
  for (const change of [([a]) => [a], ([a, b]) => [a, b, b], ([a, b]) => [a, { ...b, id: 'other' }]]) {
    h.change = change
    await assert.rejects(h.run(at(146), 'second'), /do not match/)
    assert.deepEqual(h.saved(), before)
  }
  h.change = findings => findings
  assert.deepEqual(await h.run(at(146), 'second'), ['saved', 'changed', 2])
  const second = h.saved().at(-1).findings
  assert.deepEqual([names(second), second[0]], [[idleT, missingC], first])

  // T advances, and the order changes again. C is the same finding as before.
  w.progressMs = at(160)
  w.edit('A first', 161, 'order', [A, T])
  assert.deepEqual(await h.run(at(169)), ['saved', 'changed', 1])
  assert.deepEqual(h.saved().at(-1).findings, [second[1]])
  await h.tell()
  // Three changed lists, and two findings. A notice for each list would be one too many.
  const lists = h.saved().filter(({ receipt }) => receipt.result === 'changed'), whole = { alerts: noAlerts(), sent: [] }
  await page(whole, lists.map(({ receipt }) => ({ id: receipt.evidence, code: 'findings-changed' })))
  assert.deepEqual(lists.map(({ findings }) => names(findings)), [[idleT], [idleT, missingC], [missingC]])
  assert.deepEqual([whole.sent.length, h.sent], [3, second.map(({ id }) => id)])

  // The same list stays quiet until T was idle for 48 hours again. That is a new finding about the same work.
  assert.deepEqual(await h.run(at(208) - 1), ['saved', 'unchanged', 1])
  await h.tell()
  assert.equal(h.sent.length, 2)
  // Two hosts run this window at the same time, and C returns to the order between their reads. The first result stays.
  const earlier = w.reads, one = h.run(at(216), 'one')
  w.edit('C returned', 216, 'order', [A, T, C])
  const both = await Promise.all([one, h.run(at(216), 'two')])
  assert.deepEqual([both, w.reads - earlier], [[['saved', 'changed', 2], ['already saved', 'changed', 2]], 2])
  const again = h.saved().at(-1).findings
  await h.tell()
  await h.tell()
  assert.deepEqual([names(again), again[1], h.sent], [[idleT, missingC], second[1], [first.id, second[1].id, again[0].id]])
  assert.notEqual(again[0].id, first.id)

  // A disk whose findings are not the ones of a receipt is refused, and nothing is sent.
  const good = h.disk, state = deserialize(disk)
  state.findings.get(at(120)).findings[0].id = 'other'
  h.disk = serialize(state)
  await assert.rejects(async () => h.tell(), /do not match/)
  h.disk = good
  assert.equal(h.sent.length, 3)
  // Only the host knows the work and why it waits. Triggers and Incident Alerts have opaque IDs.
  const hidden = /pears|apples|plums|review|other work/
  assert.match(good.toString('latin1'), hidden)
  assert.doesNotMatch(JSON.stringify([deserialize(good).checks.get(check), h.sent]) + h.alerts.toString('latin1'), hidden)
})
