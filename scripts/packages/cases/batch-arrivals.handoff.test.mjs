import assert from 'node:assert/strict'
import test from 'node:test'
import { measureLanding } from '@aiur/group-delivery/landing'
import { previewBatch } from '@aiur/merge-queue/admit'
import { confirmLanding } from '@aiur/merge-queue/observe-landing'

// OGM-08. One simulated runner. All groups pay six minutes, even on a stale base.
const minute = 60_000, service = 6, cap = 4
const target = { repo: 'demo/app', branch: 'main' }
const check = { name: 'test', producer: 'ci' }

function snapshot(pending, base) {
  const revision = { ...target, base, policyRev: 'rules' }
  return { ...revision, current: true, protected: true, enforced: true, writers: ['native'],
    actor: 'operator', principals: [], allowAuthorMerge: false, required: [check],
    members: pending.map(({ pr, ready }) => {
      // Model fresh approvals and member checks at zero cost on each exact base.
      const approved = { ...revision, pr, head: 'head-' + pr }
      return { ...approved, readyAtMs: ready * minute, draft: false, internal: true, author: 'writer', carried: [],
        review: { ...approved, approved: true, independentHuman: true },
        checks: [{ ...approved, ...check, result: 'success' }] }
    }) }
}

function observe(request, parent, id) {
  const { members } = request
  const route = { kind: 'group', sha: 'tested-' + id, entries: members.map(m => 'entry-' + m.pr) }
  const commit = 'commit-' + id, tree = 'tree-' + id
  const history = { ...target, path: [{ parent, tree, commit }], tip: commit }
  const checked = { request, tree, members, route, authorized: true, result: 'success' }
  const association = { ...target, base: parent, commit, members, route }
  // The integrated test alone cannot establish a single member on the target.
  const incomplete = { ...association, members: members.slice(1) }
  const partial = confirmLanding(request, { history, mappings: [{ test: checked, association: incomplete }] })
  assert.equal(partial.verifiedMembers.length, 0)
  return confirmLanding(request, { history, mappings: [{ test: checked, association }] })
}

// Keep one job per run, including work wasted on a base change. The member list can overlap.
function costs(verified, receipts) {
  const day = 1440 * minute, atMs = day + 360 * minute
  const scope = ['factory',target.repo,target.branch]
  const members = [...verified].map(([pr, at]) => ({ key:String(pr), landedMs:at*minute, observedMs:at*minute }))
  const sample = measureLanding({
    scope, atMs, revision:'rules', historyDays:1,
    history:{ scope, source:'checks', complete:true, daysMs:[0], members, jobs:receipts },
    current:{ scope, source:'next', complete:true, fromMs:day, untilMs:atMs, pulls:[], outstanding:[] },
    share:{ scope, revision:'rules', atMs, allocatedMsPerHour:60*minute, poolMsPerHour:60*minute },
  }, () => true)
  assert.equal(sample.complete,true)
  assert.equal(sample.baseline.members,verified.size)
  assert.equal(sample.baseline.jobs,receipts.length)
  return sample.baseline
}

function replay(arrivals, window, movedAt) {
  const tickets = arrivals.map((ready, index) => ({ ready, pr: index + 1 }))
  const starts = new Map(), verified = new Map(), receipts = []
  let active
  let base = 'initial', jobs = 0, stale = 0
  for (let now = 0; now <= 60; now++) {
    if (now === movedAt) base = 'outside'
    if (active && now === active.finish) {
      const result = observe(active.request, base, jobs)
      receipts.push({ run:active.request.key, job:'integration', members:active.request.members.map(m=>String(m.pr)),
        outcome:active.request.base === base ? 'passed' : 'superseded', occurredMs:now*minute, observedMs:now*minute,
        runnerMs:service*minute, queueMs:0 })
      if (active.request.base !== base) {
        assert.equal(result.kind, 'uncertain')
        assert.equal(result.verifiedMembers.length, 0)
        stale++
      } else {
        assert.equal(result.kind, 'landed')
        assert.deepEqual(result.verifiedMembers, active.request.members)
        base = result.commit
        for (const { pr } of result.verifiedMembers) {
          assert.equal(verified.has(pr), false)
          verified.set(pr, now)
        }
      }
      active = undefined
    }
    if (active) continue
    const pending = tickets.filter(t => t.ready <= now && !verified.has(t.pr))
    if (!pending.length) continue
    const plan = previewBatch(snapshot(pending, base), { cap, nowMs: now * minute, maxWaitMs: window * minute })
    assert.equal(plan.kind, 'preview')
    assert.equal(plan.path, 'native')
    if (plan.timing === 'wait') continue
    assert.equal(plan.timing, 'available')
    for (const { pr } of plan.members) if (!starts.has(pr)) starts.set(pr, now)
    // Simulated admissions and host observations. The preview itself issues no request.
    const request = { ...target, base, policyRev: plan.policyRev, members: plan.members,
      action: 'merge_queue', key: 'job-' + ++jobs, provider: 'native', generation: 1, method: 'merge',
      entry: 'entry-' + plan.members[0].pr, authorityRef: 'fixture', proofRefs: plan.members.map(m => m.head) }
    active = { request, finish: now + service }
  }
  assert.deepEqual([...verified.keys()], tickets.map(t => t.pr))
  const sinceReady = (times) => tickets.map(t => times.get(t.pr) - t.ready)
  const waits = sinceReady(starts), delivery = sinceReady(verified)
  const p90 = delivery.toSorted((a, b) => a - b)[Math.ceil(delivery.length * 0.9) - 1]
  const baseline = costs(verified,receipts)
  assert.equal(baseline.discardedMs,stale*service*minute)
  return { waits, delivery, p90, jobs, runnerMinutes: baseline.runnerMs / minute, stale, verified: [...verified.keys()] }
}

test('installed OGM-08 replay varies only the grouping window and checks every member at landing', t => {
  function compare(name, arrivals, movedAt) {
    const immediate = replay(arrivals, 0, movedAt), grouped = replay(arrivals, 2, movedAt)
    t.diagnostic(JSON.stringify({ name, arrivals, movedAt, immediate, grouped }))
    return [immediate, grouped]
  }
  for (const arrivals of [[0], [0, 15, 30]]) {
    const [now, later]= compare(arrivals.length === 1 ? 'single' : 'sparse', arrivals)
    assert.deepEqual([now.waits, later.waits], [arrivals.map(() => 0), arrivals.map(() => 2)])
    assert.deepEqual([now.p90, later.p90], [6, 8])
    assert.equal(now.runnerMinutes, later.runnerMinutes)
  }
  const [now, later]= compare('burst', [0, 1, 1, 1, 2, 2, 2, 2])
  assert.deepEqual([now.waits, later.waits], [[0, 5, 5, 5, 4, 10, 10, 10], [1, 0, 0, 0, 5, 5, 5, 5]])
  assert.deepEqual([now.p90, later.p90, now.runnerMinutes, later.runnerMinutes], [16, 11, 18, 12])
  const shifted = compare('outside commit', [0, 1, 1, 1], 4)
  for (const result of shifted) assert.deepEqual([result.jobs, result.stale, result.runnerMinutes], [2, 1, 12])
  assert.deepEqual(shifted.map(row => row.p90), [12, 13])

  const initial = snapshot([{ pr: 3, ready: 0 }], 'original')
  const delayed = { cap, nowMs: 5 * minute, maxWaitMs: 2 * minute }
  const fresh = previewBatch(structuredClone(initial), delayed)
  assert.equal(fresh.kind, 'preview')
  assert.equal(fresh.timing, 'available')
  assert.equal(fresh.dueAtMs, 2 * minute)
  assert.equal(previewBatch({ ...initial, base: 'new' }, delayed).kind, 'stale')
  assert.equal(previewBatch({ ...initial, writers: ['external'] }, delayed).kind, 'blocked')
})
