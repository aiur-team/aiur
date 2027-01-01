import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { recordSignal, type Incidents, type Signal } from '../../incident-alerts/src/signal.ts'
import { createDesk, openDesk } from '../../work-claims/examples/desk.mts'
import { type Batch } from './maintainers.mts'
import type { QueuePage } from './queue.mts'
import { selectTeam } from './selection.mts'
import { type Host, type Step, prepareTeam } from './team.mts'

const queued = (base: string, order: number[]): QueuePage => ({
  queue: 'aiur/v1', project: 'aiur', base: base, revision: 'q1', order: order.map(String), holds: [], dependencies: {}, conflicts: [],
  priorities: Object.fromEntries(order.map(n => [n, 1])), claims: [],
})

function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'selection-'))
  t.after(() => rmSync(home, { force: true, recursive: true }))
  const repoId = 'repo', revision = 'a'.repeat(40), now = () => 10
  const location = createDesk(join(home, 'journal.sqlite'), repoId)
  const keys = [11, 12].map(number => ({ number, id: 'ticket-' + number, updated: 'r1' }))
  const batch: Batch = {
    revision, observedMs: 1, validUntilMs: 100, newWork: 1, claimed: [], checked: [9175],
    // Every ticket of a case stands in the queue in the order it was added.
    get queue() { return queued(revision, this.issues.map(issue => issue.number)) },
    issues: keys.map(key => ({ ...key, open: true, clear: true, pull: null })),
    jobs: keys.map(key => ({ ...key, operation: 'code', original: 9175,
      workers: ['one'], needs: [], scopes: ['src/' + key.number] })),
    offers: [{ gateway: 'local', optionId: 'one', budget: 'team', sampleId: 's1', slots: 1,
      binding: { host: 'local', instance: 'one', boot: 'current' },
      observedMs: 1, validUntilMs: 100, capabilities: ['code'] }],
  }
  const steps = new Map<number, Step>(keys.map(({ number }) => [number, {
    op: 'op-' + number, expectedGeneration: '0', ttlMs: 50, branch: 'aiur/' + number,
    scope: 'Approved file', check: 'Exercise the caller', stop: 'Stop on drift', languages: ['typescript'],
  }]))
  const probed: number[] = [], prepared: number[] = []
  const preflight: NonNullable<Host['preflight']> = {
    pass: 1, history: new Map(),
    inspect({ number }) {
      probed.push(number)
      return number === 11 ? 'declined' : 'eligible'
    },
  }
  const host: Host = {
    now, repoId, desk: openDesk(location, now), current: job => job.number !== 11, preflight,
    queue: async () => batch.queue!, exclusive: decide => decide(),
    instructions(input) {
      const text = JSON.stringify(input)
      return text + '\n\nPacket · sha256 ' + createHash('sha256').update(text).digest('hex')
    },
    async workspace({ number, base }, claim, branch) {
      prepared.push(number)
      assert.equal(host.desk.lookup(claim.op)?.live, true)
      return { base, path: join(home, branch), branch, ready: true }
    },
    async publish() { return true },
    async verify() { return true },
  }
  const run = () => prepareTeam(batch, [{ original: 9175, needs: [] }], steps, host)
  return { batch, host, steps, preflight, probed, prepared, run, reopen: () => openDesk(location, now) }
}

test('a definite decline before reservation lets the second ticket through on the first pass', async t => {
  const { batch, run, probed, prepared, reopen } = setup(t)
  const before = structuredClone(batch)
  const { ready, held } = await run()
  assert.deepEqual(ready.map(item => item.input.followUp), [12])
  assert.deepEqual(probed, [11, 12])
  assert.deepEqual(held, [{ number: 11, reason: 'selection declined' }])
  assert.deepEqual(prepared, [12])
  const desk = reopen()
  assert.equal(desk.lookup('op-11'), undefined)
  assert.equal(desk.lookup('op-12')?.assignment.digest, ready[0].assignment.digest)
  assert.deepEqual(batch, before)
})

test('a stale or inconclusive preflight cannot give the next ticket a slot', async t => {
  for (const mode of ['expired', 'unknown', 'throw', 'duplicate', 'missing', 'zero'] as const) {
    const { batch, steps, host, preflight, prepared, run, probed } = setup(t)
    host.current = () => true
    if (mode === 'expired') batch.validUntilMs = 10
    if (mode === 'unknown') preflight.inspect = () => 'unknown'
    if (mode === 'throw') preflight.inspect = () => { throw Error('no answer') }
    if (mode === 'duplicate') steps.get(12)!.op = 'op-11'
    if (mode === 'missing') steps.delete(11)
    if (mode === 'zero') batch.newWork = 0
    const result = await run()
    assert.deepEqual(result.ready, [], mode)
    assert.deepEqual(prepared, [], mode)
    assert.deepEqual(probed, [], mode)
    assert.equal(preflight.history.size, 0)
  }
})

test('an uncertain publication keeps its original operation even after the lead reopens the journal', async t => {
  const { host, preflight, prepared, run, reopen } = setup(t)
  let calls = 0
  host.current = () => true
  preflight.inspect = () => 'eligible'
  host.publish = async () => { throw Error('receipt lost') }
  assert.equal((await run()).held.find(row => row.number === 11)?.reason, 'reconcile publication')
  host.desk = reopen()
  preflight.inspect = () => { calls++; return 'declined' }
  const { ready, held } = await run()
  assert.deepEqual(ready, [])
  assert.equal(held.find(row => row.number === 11)?.reason, 'recover existing operation')
  assert.equal(calls, 0)
  assert.equal(host.desk.lookup('op-11')?.live, true)
  assert.equal(host.desk.lookup('op-12'), undefined)
  assert.deepEqual(prepared, [11])
})

test('replanning still respects dependency edges, prior claims and held PR footprints', async t => {
  for (const mode of ['parent', 'claimed', 'PR', 'role'] as const) {
    const { batch, run, probed, prepared } = setup(t)
    if (mode === 'parent') batch.jobs[1].needs.push(11)
    if (mode === 'claimed') batch.claimed.push('src/12')
    if (mode === 'role') batch.jobs[1].workers = ['someone-else']
    if (mode === 'PR') {
      const key = { id: 'ticket-13', number: 13, updated: 'r1' }
      const pr = { number: 88, head: 'f'.repeat(40), writer: 'one', action: 'repair' as const }
      batch.jobs.push({ ...batch.jobs[1], ...key, operation: 'repair', pull: 88, head: pr.head })
      batch.issues.push({ ...key, open: true, clear: false, pull: pr })
    }
    const { ready, held } = await run()
    assert.deepEqual(ready, [], mode)
    assert.ok(held.some(job => job.number === 12))
    assert.deepEqual(probed, [11], mode)
    assert.deepEqual(prepared, [])
  }
})

test('the third distinct decline opens one incident and the next probe can recover', async t => {
  const { batch, run, host, preflight, prepared, probed } = setup(t)
  batch.jobs.pop()
  const incidents: Incidents = { episodes: new Map(), seen: new Map() }
  const stalls: number[] = [], holds: string[] = []
  for (const pass of [1, 1, 2, 3, 3, 4, 5, 6, 7]) {
    preflight.pass = pass
    if (pass === 7) {
      host.current = () => true
      preflight.inspect = () => 'eligible'
    }
    const { ready, held } = await run()
    if (pass === 7) {
      assert.equal(ready[0]?.input.followUp, 11)
      break
    }
    assert.deepEqual(ready, [])
    holds.push(held[0].reason)
    if (held[0].reason !== 'selection stalled') continue
    stalls.push(pass)
    const signal: Signal = {
      kind: 'failure', project: 'repo', resource: 'ticket-11', code: 'selection-stalled',
      origin: 'lead', topic: 'dispatch', streamGeneration: 'run', sequence: pass,
      eventId: 'ticket-11-r1-' + pass, evidenceRef: 'ticket-11-r1', run: null,
      owner: 'lead', nextAction: 'Check why ticket 11 cannot start',
    }
    const first = recordSignal(signal, incidents)
    const replay = recordSignal(signal, incidents)
    assert.ok(typeof first === 'object' && first.noticeKey)
    assert.ok(typeof replay === 'object' && replay.duplicate && replay.noticeKey === null)
  }
  assert.deepEqual(stalls, [3])
  assert.deepEqual(probed, [11, 11, 11])
  assert.deepEqual(holds.slice(-3), Array(3).fill('selection cooldown'))
  assert.deepEqual(prepared, [11])
  assert.equal(preflight.history.size, 0)
})

test('a changed ticket gets a new check before the cooldown expires', async t => {
  const { batch, host, preflight, run } = setup(t)
  batch.jobs.pop()
  preflight.threshold = 1
  preflight.cooldown = 10
  assert.equal((await run()).held[0].reason, 'selection stalled')
  preflight.pass++
  assert.equal((await run()).held[0].reason, 'selection cooldown')
  batch.jobs[0].updated = batch.issues[0].updated = 'r2'
  preflight.pass++
  host.current = () => true
  preflight.inspect = () => 'eligible'
  assert.equal((await run()).ready[0].input.followUp, 11)
})

test('a reservation that appears during inspection cannot be recorded as a failed selection', async t => {
  const { batch, preflight, host, run, prepared } = setup(t)
  preflight.inspect = () => {
    host.desk.reserve({ op: 'op-11', holder: 'one', repoId: 'repo', workKey: '11', scopes: ['src/11'],
      expectedGeneration: '0', ttlMs: 50, action: 'acquire', base: batch.revision, packetDigest: 'f'.repeat(64) })
    return 'declined'
  }
  const { ready } = await run()
  assert.ok(host.desk.lookup('op-11')?.live)
  assert.deepEqual(ready, [])
  assert.deepEqual(prepared, [])
  assert.equal(preflight.history.size, 0)
})

test('all one-slot orderings choose the first admissible ticket and stop on uncertainty', async t => {
  const choices = ['declined', 'eligible', 'unknown'] as const
  for (const a of choices) for (const b of choices) for (const c of choices) {
    const { batch, steps, preflight, host, run, probed } = setup(t)
    const key = { id: 'ticket-13', number: 13, updated: 'r1' }
    batch.jobs.unshift({ ...batch.jobs[1], ...key, scopes: ['src/13'] })
    batch.issues.push({ ...key, open: true, clear: true, pull: null })
    steps.set(13, { ...steps.get(12)!, branch: 'aiur/13', op: 'op-13' })
    const answers = [a, b, c]
    host.current = () => true
    preflight.inspect = ({ number }) => {
      probed.push(number)
      return answers[number - 11]
    }
    const { ready } = await run()
    const index = answers.findIndex(answer => answer !== 'declined')
    const expected = answers[index] === 'eligible' ? [11 + index] : []
    assert.deepEqual(ready.map(item => item.input.followUp), expected, answers.join(' '))
    assert.deepEqual(probed, [11, 12, 13].slice(0, index < 0 ? 3 : index + 1))
    assert.deepEqual([11, 12, 13].filter(n => host.desk.lookup('op-' + n)), expected)
  }
})

test('an expired pass cannot consume the first warning for a future pass', async t => {
  const { host, preflight, batch, prepared, run } = setup(t)
  let time = 10
  host.now = () => time
  preflight.threshold = 1
  preflight.inspect = () => {
    time = batch.validUntilMs
    return 'declined'
  }
  assert.equal((await run()).problem, 'refresh snapshot')
  assert.deepEqual(prepared, [])
  assert.equal(preflight.history.size, 0)
})

test('a second ticket still needs its own current check after a successful preflight', async t => {
  const { host, prepared, run, probed, reopen } = setup(t)
  host.current = () => false
  const { ready, held } = await run()
  assert.deepEqual(probed, [11, 12])
  assert.deepEqual(ready, [])
  assert.deepEqual(prepared, [])
  assert.equal(held.find(row => row.number === 12)?.reason, 'refresh snapshot')
  assert.equal(reopen().lookup('op-12'), undefined)
})

test('a local uncertainty does not strand a second, independently selected worker', async t => {
  const { batch, host, preflight, run, prepared } = setup(t)
  batch.newWork = 2
  batch.jobs[1].workers = ['other']
  batch.offers.push({ ...batch.offers[0], optionId: 'other', budget: 'other', gateway: 'peer',
    binding: { host: 'peer', instance: 'other', boot: 'current' } })
  preflight.inspect = ({ number }) => number === 11 ? 'unknown' : 'eligible'
  const { ready, held } = await run()
  assert.deepEqual(prepared, [12])
  assert.deepEqual(held, [{ number: 11, reason: 'check selection' }])
  assert.equal(ready[0].assignment.holder, 'other')
  assert.equal(host.desk.lookup('op-11'), undefined)
})

test('delay settings and the pass must be finite whole counts', async t => {
  const { preflight, run, prepared, probed } = setup(t)
  for (const patch of [{ threshold: 0 }, { cooldown: -1 }, { pass: 1.1 }, { pass: NaN }, { cooldown: Infinity }]) {
    Object.assign(preflight, { threshold: 3, cooldown: 3, pass: 1 }, patch)
    assert.equal((await run()).problem, 'check selection settings')
  }
  assert.deepEqual(probed, [])
  assert.deepEqual(prepared, [])
})

function threeJobs(t: TestContext) {
  const f = setup(t), { batch, steps } = f
  batch.newWork = 2
  const key = { id: 'ticket-13', number: 13, updated: 'r1' }
  batch.jobs.push({ ...batch.jobs[0], ...key, scopes: ['src/13'] })
  batch.issues.push({ ...key, open: true, clear: true, pull: null })
  steps.set(13, { ...steps.get(12)!, branch: 'aiur/13', op: 'op-13' })
  batch.jobs[1].workers = ['two']
  batch.offers.push({ ...batch.offers[0], optionId: 'two', budget: 'y', gateway: 'peer',
    binding: { host: 'peer', instance: 'two', boot: 'current' } })
  return f
}

function fourJobs(t: TestContext) {
  const f = threeJobs(t), { batch, steps, preflight, probed } = f
  const key = { number: 14, id: 'ticket-14', updated: 'r1' }
  batch.jobs[1].scopes = ['src/11']
  batch.jobs[2].workers = ['two']
  batch.jobs.push({ ...batch.jobs[0], ...key, scopes: ['src/14'] })
  batch.issues.push({ ...key, open: true, clear: true, pull: null })
  steps.set(14, { ...steps.get(11)!, branch: 'aiur/14', op: 'op-14' })
  preflight.inspect = ({ number }) => {
    probed.push(number)
    if (number === 11) return 'declined'
    return number === 13 ? 'unknown' : 'eligible'
  }
  return f
}

test('releasing a file does not displace a pending worker or waste an independent place', async t => {
  const { batch, run, probed, prepared, reopen } = fourJobs(t)
  const original = structuredClone(batch)
  const { ready, held } = await run()
  assert.deepEqual(ready.map(item => [item.input.followUp, item.assignment.holder]), [[14, 'one']])
  assert.deepEqual(probed, [11, 13, 14])
  assert.deepEqual(prepared, [14])
  assert.equal(held.find(row => row.number === 13)?.reason, 'check selection')
  const desk = reopen()
  assert.deepEqual([11, 12, 13, 14].filter(n => desk.lookup('op-' + n)), [14])
  assert.equal(desk.lookup('op-14')?.assignment.digest, ready[0].assignment.digest)
  assert.deepEqual(batch, original)
})

test('with Y pending, only the first independent ticket for X can take its place', t => {
  const { batch: source } = fourJobs(t)
  const catalog = [{ original: 9175, needs: [] }]
  const workers = ['one', 'two']
  const constraints = ['free', 'claimed', 'overlap', 'blocked']
  let cases = 0
  for (const first of [12, 14]) for (const x of workers) for (const y of workers) {
    for (const a of constraints) for (const b of constraints) {
      const batch = structuredClone(source)
      batch.queue = queued(source.revision, first === 14 ? [11, 13, 14, 12] : [11, 12, 13, 14])
      batch.checked.push(9176)
      batch.jobs[2].scopes.push('src/shared')
      const offers = [{ number: 12, worker: x, limit: a }, { number: 14, worker: y, limit: b }]
      if (first === 14) offers.reverse()
      for (const { number, worker, limit } of offers) {
        const job = batch.jobs.find(j => j.number === number)!
        job.workers = [worker]
        if (limit === 'overlap') job.scopes.push('src/shared')
        if (limit === 'blocked') job.needs = [11]
        if (limit === 'claimed') {
          job.scopes.push('src/claimed')
          batch.claimed.push('src/claimed')
        }
      }
      batch.jobs.reverse()
      const calls: number[] = []
      const result = selectTeam(batch, catalog, () => 10, {
        pass: 1, history: new Map(),
        inspect({ number }) {
          calls.push(number)
          if (number === 11) return 'declined'
          return number === 13 ? 'unknown' : 'eligible'
        },
      }, () => undefined)
      // One open seat on X, one taken on Y. Read the two offers in their assigned priority order.
      const expected = offers.find(candidate => candidate.worker === 'one' && candidate.limit === 'free')
      assert.deepEqual(result.choices.map(job => [job.number, job.worker]),
        expected ? [[expected.number, 'one']] : [], JSON.stringify(offers))
      assert.deepEqual(calls, expected ? [11, 13, expected.number] : [11, 13], JSON.stringify(offers))
      cases++
    }
  }
  assert.equal(cases, 128)
})

test('a pending choice still consumes its shared capacity and one fresh start across gateways', async t => {
  for (const limit of ['budget', 'account', 'intake']) {
    const { batch, steps, probed, run, reopen } = fourJobs(t)
    batch.offers.push({ ...batch.offers[1], optionId: 'third', gateway: 'remote',
      binding: { host: 'remote', instance: 'third', boot: 'current' },
      budget: limit === 'budget' ? 'y' : 'remote' })
    if (limit === 'account') {
      for (const offer of batch.offers.slice(1)) offer.limits = [{ id: 'quota', sampleId: 'q1', remaining: 1 }]
    }
    batch.jobs[3].workers = ['third']
    if (limit === 'intake') {
      // Even though X is idle after 11 declines, 13 and 14 consume both available starts.
      const key = { number: 15, id: 'ticket-15', updated: 'r1' }
      batch.jobs.push({ ...batch.jobs[0], ...key, scopes: ['src/15'] })
      batch.issues.push({ ...key, open: true, clear: true, pull: null })
      steps.set(15, { ...steps.get(11)!, branch: 'aiur/15', op: 'op-15' })
    }
    const { ready, held } = await run()
    assert.deepEqual(ready.map(job => job.assignment.holder), limit === 'intake' ? ['third'] : [], limit)
    assert.deepEqual(probed, limit === 'intake' ? [11, 13, 14] : [11, 13], limit)
    const waiting = limit === 'intake' ? 15 : 14
    assert.equal(held.find(row => row.number === waiting)?.reason, limit === 'intake' ? 'intake limit' : 'full')
    assert.equal(reopen().lookup('op-' + waiting), undefined)
  }
})

test('an expired pending route keeps the previous hold instead of inspecting a substitute', async t => {
  const { batch, host, preflight, run, probed, prepared } = fourJobs(t)
  let time = 10
  host.now = () => time
  batch.offers[1].validUntilMs = 11
  const inspect = preflight.inspect
  preflight.inspect = ticket => {
    if (ticket.number === 13) time = 11
    return inspect(ticket)
  }
  assert.deepEqual((await run()).ready, [])
  assert.deepEqual(probed, [11, 13])
  assert.deepEqual(prepared, [])
})

test('reviews and repairs keep priority over pending work without spending a fresh start', async t => {
  for (const action of ['review', 'repair'] as const) {
    const { batch, run, probed } = fourJobs(t)
    batch.offers.push({ ...batch.offers[0], optionId: 'third', budget: 'z', gateway: 'remote',
      binding: { host: 'remote', instance: 'third', boot: 'current' }, capabilities: ['code', 'review'] })
    const writer = action === 'review' ? 'other' : 'third'
    batch.issues[1].pull = { number: 88, action, writer, head: batch.revision }
    Object.assign(batch.jobs[1], { operation: action, workers: ['third'], scopes: ['src/12'], pull: 88, head: batch.revision })
    const { ready } = await run()
    assert.deepEqual(ready.map(job => [job.input.followUp, job.assignment.holder]), [[12, 'third'], [14, 'one']], action)
    assert.deepEqual(probed, [11, 13, 14])
  }
})

test('a cycle blocks the substitute until resolved, even while the original ticket cools down', async t => {
  const { batch, preflight, run, probed } = fourJobs(t)
  preflight.threshold = 1
  batch.jobs[3].needs = [14]
  const first = await run()
  assert.deepEqual(first.ready, [])
  assert.equal(first.held.find(row => row.number === 14)?.reason, 'dependency cycle')
  preflight.pass++
  batch.jobs[3].needs = []
  const next = await run()
  assert.equal(next.held.find(row => row.number === 11)?.reason, 'selection cooldown')
  assert.deepEqual(next.ready.map(job => job.input.followUp), [14])
  assert.deepEqual(probed, [11, 13, 13, 14])
})

test('a review or repair cannot inherit a duplicate key when the other job is removed', async t => {
  for (const action of ['review', 'repair'] as const) {
    const { batch, steps, host, preflight, run, reopen } = threeJobs(t)
    const head = 'b'.repeat(40), writer = action === 'review' ? 'someone-else' : 'two'
    const pr = { number: 88, action, writer, head }
    batch.issues[1].pull = pr
    Object.assign(batch.jobs[1], { operation: action, pull: 88, head })
    batch.offers[1].capabilities = ['code', 'review']
    batch.jobs[2].workers = ['three']
    batch.offers.push({ ...batch.offers[0], optionId: 'three', budget: 'z', gateway: 'third',
      binding: { host: 'third', instance: 'three', boot: 'current' } })
    steps.get(12)!.op = 'op-11'
    host.current = () => true
    preflight.inspect = () => 'eligible'
    const result = await run()
    assert.deepEqual(result.ready.map(r => r.input.followUp), [13], action)
    assert.deepEqual(result.held.map(h => h.number).sort(), [11, 12])
    assert.ok(result.held.every(h => h.reason === 'check operation'))
    assert.equal(reopen().lookup('op-11'), undefined)
  }
})

test('uncertainty on Y holds its own footprint while X tries another eligible ticket', async t => {
  const { preflight, run, probed, prepared, reopen } = threeJobs(t)
  preflight.inspect = ({ number }) => {
    probed.push(number)
    if (number === 11) return 'declined'
    return number === 12 ? 'unknown' : 'eligible'
  }
  const result = await run()
  assert.deepEqual(result.ready.map(r => r.input.followUp), [13])
  assert.equal(result.ready[0].assignment.holder, 'one')
  assert.deepEqual(probed, [11, 12, 13])
  assert.deepEqual(prepared, [13])
  assert.equal(reopen().lookup('op-12'), undefined)
})

test('an unresolved choice keeps its worker even when it could fit the newly released place', async t => {
  const { batch, preflight, run, prepared, reopen } = threeJobs(t)
  batch.jobs[1].workers = ['one', 'two']
  batch.jobs[2].workers = ['two']
  batch.offers[0].priority = 1
  batch.offers[1].priority = 2
  preflight.inspect = ({ number }) => {
    if (number === 11) return 'declined'
    return number === 12 ? 'unknown' : 'eligible'
  }
  assert.deepEqual((await run()).ready, [])
  assert.deepEqual(prepared, [])
  assert.equal(reopen().lookup('op-13'), undefined)
})

test('the operation checked before inspection is the one offered to the desk', async t => {
  const { preflight, steps, run, reopen, host } = setup(t)
  host.current = () => true
  preflight.inspect = () => { steps.get(11)!.op = 'other-key'; return 'eligible' }
  const { ready } = await run()
  assert.equal(ready[0]?.assignment.op, 'op-11')
  assert.equal(reopen().lookup('other-key'), undefined)
})

test('an uncertain worker with two routes stays on Y so a substitute can use X', async t => {
  for (const state of ['unknown', 'threw'] as const) {
    const { batch, preflight, run, prepared, reopen } = threeJobs(t)
    batch.jobs[1].workers = ['one', 'two']
    batch.offers[0].priority = 1
    batch.offers[1].priority = 2
    const original = structuredClone(batch)
    preflight.inspect = ({ number }) => {
      if (number === 11) return 'declined'
      if (number === 13) return 'eligible'
      if (state === 'threw') throw Error('no answer')
      return 'unknown'
    }
    const result = await run()
    assert.deepEqual(result.ready.map(r => [r.input.followUp, r.assignment.holder]), [[13, 'one']], state)
    assert.deepEqual(prepared, [13])
    assert.equal(reopen().lookup('op-12'), undefined)
    assert.deepEqual(batch, original)
  }
})
