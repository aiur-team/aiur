import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { inspect, type Plan } from '../../verify/src/evidence.ts'
import { checkTable } from '../../verify/src/table.ts'
import { decide } from './decide.ts'
import { recoverPromise, type PromiseJournal } from './promises.ts'

const ticket = { scope: 'game', ref: 'T', generation: '1' }
const step = { ...ticket, outcome: 'door', version: 1, workKey: 'paint', attempt: 'A' }
const binding = { ...step, claimGeneration: 'c1', recipient: 'creator', destination: 'inbox-1', status: 'active' } as const
const input = { ...step, actor: 'first' }
const grant = { ...binding, actor: input.actor, revision: 'r1', expiresAtMs: 20, notify: true }

function journal(): PromiseJournal {
  return {
    ...ticket, revision: 'r1', atMs: 10, attempt: 'A', publishedHead: null,
    promises: [binding], holds: {}, notifications: new Map(), receipts: new Map(),
    report: { ...ticket, revision: 'r1', attempt: 'A', claimGeneration: 'c1', stop: 'interrupted', progress: null, branch: null },
    evidence: { complete: true, closed: false, confirmedLaunch: true, owner: 'self', attempt: 'stopped',
      ready: true, automatic: true, granted: true, competingOffer: false, labels: ['aiur:paused'],
      steps: [{ id: 'paint', prerequisiteCoverage: 'complete', prerequisites: [] }], children: [], prs: [], proof: null },
  }
}

test('a stopped worker left nothing during a freeze, the open promise is back in the queue', () => {
  const saved = journal(), before = structuredClone(saved)
  const result = decide(saved)
  assert.equal(result.phase, 'in_progress')
  assert.equal(result.delivered, null)
  assert.equal(result.action, 'none')
  const open = recoverPromise(input, saved, grant)
  assert.equal(open.status, 'interrupted')
  assert.equal(open.work, 'queued')
  assert.equal(open.phase, 'in_progress')
  assert.equal(open.attempt, 'A')
  assert.equal(open.held, true)
  assert.equal(open.notice?.recipient, 'creator')
  assert.equal(open.notice?.destination, 'inbox-1')
  assert.ok(open.notice?.messageId)
  const reader = { ...input, actor: 'second' }
  assert.deepEqual(recoverPromise(reader, structuredClone(saved), { ...grant, actor: 'second' }), open)
  assert.deepEqual(saved, before)
})

const pull = { id: '4', head: 'h1', base: 'main', contribution: 'private-change', state: 'review' } as const

test('each login keeps all progress, the published head and the same pull without declaring delivery', () => {
  const saved = journal()
  saved.holds.block = { version: 'b1', actor: 'owner', reason: 'private-hold' }
  saved.report!.progress = 'checkpoint'
  const view = () => {
    const open = recoverPromise(input, saved, grant)
    assert.equal(open.status, 'interrupted')
    assert.equal(open.held, true)
    assert.equal(open.progress, 'checkpoint')
    assert.doesNotMatch(JSON.stringify(open), /private|delivered|ready|action/)
    return open
  }
  const first = view()
  assert.equal(first.work, 'progress')
  saved.report!.branch = 'feature'
  assert.equal(view().work, 'branch')
  saved.publishedHead = 'h1'
  saved.evidence.prs = [pull]
  const next = view()
  assert.equal(next.work, 'pull')
  assert.equal(next.branch, 'feature')
  assert.equal(next.publishedHead, 'h1')
  assert.deepEqual(next.pulls, [{ id: '4', head: 'h1', base: 'main' }])
  assert.deepEqual(next.notice, first.notice)
})

test('an old report cannot explain a new attempt or hide a hold, and a missing report stays unknown', () => {
  const saved = journal()
  for (const change of [{ revision: 'r0' }, { attempt: 'prior' }, { generation: 'prior' }, { scope: 'other' }, { ref: 'U' }]) {
    const report = { ...saved.report!, progress: 'private', ...change }
    const view = recoverPromise(input, { ...saved, report }, grant)
    assert.equal(view.status, 'unresolved')
    assert.equal(view.reason, 'stale')
    assert.equal(view.held, true)
    assert.equal(view.work, 'unknown')
    assert.doesNotMatch(JSON.stringify(view), /private|notice/)
  }
  const unknown = recoverPromise(input, { ...saved, report: null }, grant)
  assert.equal(unknown.status, 'unresolved')
  assert.equal(unknown.reason, 'attempt')
  saved.publishedHead = pull.head
  saved.evidence.prs = [pull]
  const stale = recoverPromise(input, { ...saved, report: { ...saved.report!, revision: 'r0', branch: 'private' } }, grant)
  assert.equal(stale.status, 'unresolved')
  assert.equal(stale.branch, null)
  assert.equal(stale.work, 'pull')
  assert.equal(stale.pulls[0].id, pull.id)
})

test('incomplete, conflicting or settled work never yields a new notice or an empty queue entry', () => {
  const saved = journal()
  for (const change of [{ complete: false }, { confirmedLaunch: false }, { competingOffer: true }, { proof: 'merged' },
    { closed: true }, { children: [null] }, { attempt: 'waiting' }, { attempt: 'running' }, { attempt: 'none' },
    { prs: [pull] }, { prs: [{ ...pull, state: 'merged' }] }] as const) {
    const view = recoverPromise(input, { ...saved, evidence: { ...saved.evidence, ...change } }, grant)
    assert.equal(view.status, 'unresolved', JSON.stringify(change))
    assert.equal(view.held, true)
    assert.notEqual(view.work, 'queued')
    assert.equal('notice' in view, false)
  }
  saved.publishedHead = pull.head
  saved.evidence.prs = [pull, pull]
  assert.equal(recoverPromise(input, saved, grant).status, 'unresolved')
})

test('each read binds the original recipient, outcome version, ticket, attempt and destination', () => {
  const saved = journal(), denied = { status: 'withheld' }
  for (const change of [{ scope: 'other' }, { ref: 'U' }, { generation: '2' }, { outcome: 'other' },
    { version: 2 }, { workKey: 'step' }, { attempt: 'B' }, { actor: 'next' }]) {
    assert.deepEqual(recoverPromise({ ...input, ...change }, saved, grant), denied)
    assert.deepEqual(recoverPromise(input, saved, { ...grant, ...change }), denied)
  }
  for (const change of [{ recipient: 'other' }, { destination: 'other' }, { expiresAtMs: 10 },
    { expiresAtMs: NaN }, { revision: 'old' }]) assert.deepEqual(recoverPromise(input, saved, { ...grant, ...change }), denied)
  for (const change of [{ scope: 'other' }, { ref: 'other' }, { generation: 'other' }, { attempt: 'B' },
    { promises: [binding, binding] }, { promises: [{ ...binding, status: 'withdrawn' }] },
    { promises: [{ ...binding, status: 'replaced' }] }, { promises: [binding, { ...binding, version: 2 }] }] as const)
    assert.deepEqual(recoverPromise(input, { ...saved, ...change }, grant), denied)
  assert.deepEqual(recoverPromise(input, saved, null), denied)
  assert.deepEqual(recoverPromise(input, { ...saved, evidence: { ...saved.evidence, granted: false } }, grant), denied)
  const read = recoverPromise(input, saved, { ...grant, notify: false })
  assert.equal(read.status, 'interrupted')
  assert.equal('notice' in read, false)
})

test('an unsettled promise with a conflicting destination prevents the first notice', () => {
  const state = journal()
  state.promises = [binding, { ...binding, outcome: 'window', destination: 'inbox-2', status: 'unsettled' }]
  assert.deepEqual(recoverPromise(input, state, grant), { status: 'withheld' })
})

test('after a lost reply the next active promise can recover only the original notice', () => {
  const state = journal()
  const next = { ...binding, outcome: 'window' }
  state.promises = [binding, { ...next, status: 'unsettled' }]
  const first = recoverPromise(input, state, grant)
  assert.equal(first.status, 'interrupted')
  assert.ok(first.notice)
  state.revision = state.report!.revision = 'r2'
  const reader = { ...input, outcome: next.outcome, actor: 'second' }
  const current = { ...grant, ...reader, revision: state.revision }
  for (const status of ['withdrawn', 'replaced'] as const) {
    const prior = { ...binding, status }
    state.promises = [prior, { ...next, destination: 'inbox-2' }]
    assert.deepEqual(recoverPromise(reader, state, { ...current, destination: 'inbox-2' }), { status: 'withheld' })
    state.promises = [prior, next]
    const recovered = recoverPromise(reader, state, current)
    assert.equal(recovered.status, 'interrupted')
    assert.deepEqual(recovered.notice, first.notice)
  }
})

test('a different ticket, attempt or recipient has independent destination history', () => {
  const state = journal()
  const original = recoverPromise(input, state, grant)
  assert.equal(original.status, 'interrupted')
  const other = { ...binding, outcome: 'window', destination: 'inbox-2', status: 'withdrawn' } as const
  for (const change of [{ scope: 'other' }, { ref: 'U' }, { generation: '2' }, { attempt: 'B' }, { recipient: 'other' }]) {
    state.promises = [{ ...other, ...change }, binding]
    assert.deepEqual(recoverPromise(input, state, grant), original)
  }
})

test('a new claim by the same holder cannot establish ownership of the stopped attempt', () => {
  const state = journal()
  state.report!.claimGeneration = 'c2'
  state.report!.stop = 'spending'
  state.report!.progress = 'p'
  for (const owner of ['self', 'free'] as const) {
    state.evidence.owner = owner
    const result = recoverPromise(input, state, grant)
    assert.equal(result.status, 'unresolved')
    assert.equal(result.reason, 'claim')
    assert.equal(result.spending, true)
    assert.equal(result.progress, 'p')
    assert.equal('notice' in result, false)
  }
})

test('a saved promise cannot requeue or notify after its work key leaves the current ticket', () => {
  const state = journal()
  state.evidence.labels = []
  const other = { ...state.evidence.steps[0], id: 'assemble' }
  for (const steps of [[], [other]]) {
    state.evidence.steps = steps
    for (const progress of [null, 'checkpoint']) {
      state.report!.progress = progress
      const result = recoverPromise(input, state, grant)
      assert.equal(result.status, 'unresolved')
      assert.equal(result.reason, 'coverage')
      assert.equal(result.held, true)
      assert.equal(result.work, progress ? 'progress' : 'unknown')
      assert.equal('notice' in result, false)
    }
  }
})

test('a hold for another step is private and applies only to that step', () => {
  const state = journal()
  state.evidence.labels = []
  state.evidence.steps = [...state.evidence.steps, { id: 'assemble', paused: 'private',
    prerequisiteCoverage: 'complete', prerequisites: [] }]
  const result = recoverPromise(input, state, grant)
  assert.equal(result.status, 'interrupted')
  assert.equal(result.held, false)
  assert.equal(result.paused, false)
})

test('a prerequisite gap holds its own promise while another step can recover', () => {
  const state = journal()
  state.evidence.labels = []
  const [paint] = state.evidence.steps
  for (const gap of [
    { prerequisiteCoverage: 'complete', prerequisites: [{ id: 'private-input', delivered: null }] },
    { prerequisiteCoverage: 'stale', prerequisites: [] }, {},
  ] as const) {
    state.evidence.steps = [{ id: 'assemble', ...gap, paused: 'private' }, paint]
    const before = structuredClone(state)
    assert.equal(decide(state).coverage.complete, false)
    const recovered = recoverPromise(input, state, grant)
    assert.equal(recovered.status, 'interrupted')
    assert.deepEqual([recovered.work, recovered.held, recovered.paused, recovered.blocked], ['queued', false, false, false])
    assert.equal(recovered.notice?.recipient, 'creator')
    assert.doesNotMatch(JSON.stringify(recovered), /private|assemble/)
    assert.deepEqual(state, before)

    state.evidence.steps = [{ ...paint, id: 'assemble' }, { id: 'paint', ...gap }]
    const held = recoverPromise(input, state, grant)
    assert.equal(held.status, 'unresolved')
    assert.deepEqual([held.reason, held.held, held.blocked, held.work], ['coverage', true, true, 'unknown'])
    assert.equal('notice' in held, false)
  }
})

test('ticket holds, selected holds and ambiguous step identities survive a sibling gap', () => {
  const state = journal()
  const [paint] = state.evidence.steps
  const sibling = { id: 'assemble' }
  state.evidence.steps = [paint, sibling]
  state.evidence.labels = ['aiur:paused', 'aiur:blocked']
  const ticket = recoverPromise(input, state, grant)
  assert.equal(ticket.status, 'interrupted')
  assert.deepEqual([ticket.paused, ticket.blocked, ticket.held], [true, true, true])
  state.evidence.labels = []
  state.evidence.steps = [{ ...paint, paused: 'private', prerequisites: [{ id: 'base', delivered: false }] }, sibling]
  const selected = recoverPromise(input, state, grant)
  assert.equal(selected.status, 'interrupted')
  assert.deepEqual([selected.paused, selected.blocked, selected.held], [true, true, true])
  for (const change of [{ steps: [paint, sibling, sibling] }, { steps: [paint, paint] },
    { steps: [paint, { id: ' ' }] }, { complete: false }, { children: [null] }]) {
    const result = recoverPromise(input, { ...state, evidence: { ...state.evidence, steps: [paint, sibling], ...change } }, grant)
    assert.equal(result.status, 'unresolved')
    assert.equal(result.held, true)
    assert.equal('notice' in result, false)
  }
})

test('unreadable references stay unknown and cannot return an owner record as an ID', () => {
  const state = journal()
  Object.assign(state.report!, { branch: { body: 'private' } })
  const view = recoverPromise(input, state, grant)
  assert.equal(view.status, 'unresolved')
  assert.equal(view.work, 'unknown')
  assert.doesNotMatch(JSON.stringify(view), /private|notice/)
  state.report!.branch = null
  Object.assign(state.evidence, { children: [undefined] })
  assert.equal(recoverPromise(input, state, grant).status, 'unresolved')
  Object.assign(state.evidence, { children: [], prs: Array(1) })
  assert.equal(recoverPromise(input, state, grant).status, 'unresolved')
  Object.assign(state.evidence, { prs: [], attempt: { body: 'private' } })
  const missing = recoverPromise(input, state, grant)
  assert.equal(missing.status, 'unresolved')
  assert.equal(missing.disposition, 'unknown')
  assert.doesNotMatch(JSON.stringify(missing), /private|notice/)
})

test('separate interruptions and recipients have separate notice keys', () => {
  function key(attempt: string, recipient: string) {
    const state = journal()
    state.attempt = state.report!.attempt = attempt
    state.promises = [{ ...binding, attempt, recipient }]
    const answer = recoverPromise({ ...input, attempt }, state, { ...grant, attempt, recipient })
    assert.equal(answer.status, 'interrupted')
    assert.ok(answer.notice)
    return answer.notice.messageId
  }
  const original = key('A', 'creator')
  assert.notEqual(key('B', 'creator'), original)
  assert.notEqual(key('A', 'other'), original)
})

type Facts = {
  stop: 'interrupted' | 'spending' | 'missing' | 'unconfirmed'
  owner: PromiseJournal['evidence']['owner']
  saved: 'none' | 'progress' | 'branch' | 'pull'
  pause: boolean, notify: boolean
}

function observe({ stop, owner, saved, pause, notify }: Facts) {
  const state = journal()
  state.evidence.owner = owner
  state.report!.claimGeneration = owner === 'free' ? null : 'c1'
  state.evidence.labels = pause ? ['aiur:paused'] : []
  state.evidence.attempt = stop === 'missing' ? 'unknown' : 'stopped'
  state.report!.stop = stop === 'unconfirmed' ? null : stop === 'spending' ? 'spending' : 'interrupted'
  if (saved === 'progress') state.report!.progress = 'p'
  if (saved === 'branch') state.report!.branch = 'b'
  if (saved === 'pull') {
    state.publishedHead = 'h1'
    state.evidence.prs = [pull]
  }
  const before = structuredClone(state)
  const result = recoverPromise(input, state, { ...grant, notify })
  assert.deepEqual(state, before)
  assert.ok(result.status !== 'withheld')
  return [result.status, result.work, result.held, result.spending,
    result.status === 'interrupted' && !!result.notice].join(' ')
}

// Independent table of visible outcomes. A missing heartbeat leaves even a reported stop in doubt.
function rows() {
  const cases = []
  for (const stop of ['interrupted', 'missing', 'spending', 'unconfirmed'] as const)
    for (const owner of ['free', 'self', 'other', 'unknown'] as const)
      for (const saved of ['none', 'progress', 'branch', 'pull'] as const)
        for (const pause of [false, true]) for (const notify of [true, false]) {
          const confirmed = ['interrupted', 'spending'].includes(stop) && ['self', 'free'].includes(owner)
          const work = saved === 'none' ? (confirmed ? 'queued' : 'unknown') : saved
          const expected = [confirmed ? 'interrupted' : 'unresolved', work, !confirmed || pause || stop === 'spending',
            stop === 'spending', confirmed && notify].join(' ')
          const input = { stop, owner, saved, pause, notify }
          cases.push({ label: Object.values(input).join(' '), input, expected })
        }
  return cases
}

test('Tickets → Verify compares 256 interrupted promises and catches the heartbeat shortcut', () => {
  const hash = (...paths: string[]) => paths.reduce((digest, path) =>
    digest.update(readFileSync(new URL(path, import.meta.url))), createHash('sha256')).digest('hex')
  const plan: Plan = {
    project: 'aiur', subject: 'Tickets', operation: 'recoverPromise', environment: 'fixture',
    digest: hash('./promises.ts', './decide.ts', './intake.ts'), harness: hash('./promises.test.ts'),
    method: 'typescript', checker: process.version, producer: 'local-comparison',
    rule: 'Only a confirmed interruption with settled ownership may queue missing work or propose a notice.',
    assumptions: 'One open ticket, a current authorized reader and one saved outcome for one attempt.',
    bounds: 'Four stops, four owners, four saved results, freeze on or off, notification allowed or refused.', cases: 256,
    outside: 'Other snapshots, grant authentication, durable storage and message transport.',
  }
  const premature = (facts: Facts) => observe(facts.stop === 'missing' ? { ...facts, stop: 'interrupted' } : facts)
  const label = 'missing free none false true', wrong = 'interrupted queued false false true'
  const table = { plan, rows: rows(), positive: 'interrupted free none false true',
    trace: { observationId: 'read', attempt: 'local', evidence: 'promise-recovery' },
    control: { label, wrong, run: premature } }
  const result = inspect(plan, [checkTable(table, observe)])
  assert.equal(result.status, 'passed', JSON.stringify(result.failure ?? result.reason))
  assert.equal(result.checked, 256)
  const control = inspect(plan, [checkTable(table, premature)])
  assert.equal(control.status, 'failed')
  assert.deepEqual(control.failure, { input: label, actual: wrong, expected: 'unresolved unknown true false false' })
})
