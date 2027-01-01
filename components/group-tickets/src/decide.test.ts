import assert from 'node:assert/strict'
import test from 'node:test'
import { decide, type Snapshot } from './decide.ts'
import { sampleIntake } from './intake.ts'

const enumerated = { prerequisiteCoverage: 'complete', prerequisites: [] } as const
const ticket: Snapshot = {
  ref: 'R/1', revision: 'r1', generation: 'g1', scope: 'R', atMs: 10,
  evidence: {
    complete: true, closed: false, confirmedLaunch: false, attempt: 'none',
    owner: 'free', ready: true, automatic: true, granted: true, competingOffer: false,
    labels: [], steps: [{ ...enumerated, id: 'build' }], children: [], prs: [], proof: null,
  },
}
const project = (changes: Partial<Snapshot['evidence']>) =>
  decide({ ...ticket, evidence: { ...ticket.evidence, ...changes } })

test('only enumerated prerequisites with positive delivery admit their step', () => {
  const free = { id: 'other', ...enumerated }
  for (const gap of [{}, { prerequisites: [] }, { prerequisiteCoverage: 'complete' },
    ...(['unknown', 'stale', 'partial', 'unavailable'] as const).map(prerequisiteCoverage => ({ ...enumerated, prerequisiteCoverage })),
    { ...enumerated, prerequisites: [{ id: ' ', delivered: true }] },
    { ...enumerated, prerequisites: [{ id: 'parent', delivered: null }] }] as const) {
    const step = { id: 'build', ...gap }
    assert.equal(project({ steps: [step] }).action, 'none')
    const choice = project({ steps: [step, free] })
    assert.deepEqual([choice.action, choice.runnable, choice.coverage.complete], ['start', ['other'], false])
  }
  assert.equal(project({ steps: [free] }).action, 'start')
})

const active = { confirmedLaunch: true, owner: 'self', attempt: 'waiting' } as const

test('a no-change proof that also lists a merged PR needs reconciliation before it closes or delivers', () => {
  const merged = { id: '8', head: 'H1', base: 'B', state: 'merged' } as const, open = { ...merged, id: '9', state: 'checks' } as const
  const done = { confirmedLaunch: true, attempt: 'stopped', owner: 'self', steps: [] } as const
  const cases = [
    ['noChange', [], 'close', 'delivery verified', true],
    ['merged', [merged], 'close', 'delivery verified', true],
    ['merged', [merged, { ...merged, id: '9' }], 'close', 'delivery verified', true],
    // closeIfCurrent refuses these too.
    ['noChange', [merged], 'none', 'reconcile prior work', null],
    ['merged', [], 'none', 'reconcile prior work', null],
    ['noChange', [merged, open], 'none', 'await checks or review', null],
    ['merged', [merged, open], 'none', 'await checks or review', null],
  ] as const
  for (const [proof, prs, action, reason, delivered] of cases) {
    const now = project({ ...done, proof, prs }), name = proof + ' with ' + prs.length
    assert.deepEqual([now.action, now.reason, now.delivered], [action, reason, null], name)
    const later = project({ ...done, proof, prs, closed: true })
    assert.deepEqual([later.action, later.reason, later.delivered], ['none', 'already closed', delivered], name)
  }
})

test('optional feedback, a start offer and a queued launch all leave the ticket open', () => {
  const layout = { id: 'layout', required: false, answered: false }
  const optional = project({ steps: [{ ...enumerated, id: 'build', requests: [layout] }] })
  assert.equal(optional.action, 'start')
  assert.equal(optional.phase, 'open')
  const required = project({ steps: [{ ...enumerated, id: 'build', requests: [{ ...layout, required: true }] }] })
  assert.equal(required.phase, 'open')
  assert.equal(required.action, 'none')
  assert.deepEqual(required.blockers, [{ step: 'build', reason: 'request:layout' }])
  for (const change of [{ automatic: false }, { competingOffer: true }, { ready: false },
    { granted: false }, { owner: 'other' }, { attempt: 'queued' }, { attempt: 'unknown' },
    { labels: ['aiur:paused'] }, { complete: false }] as const) {
    const result = project(change)
    assert.equal(result.phase, 'open')
    assert.equal(result.action, 'none')
  }
})

test('capitalization cannot hide a ticket hold or turn two spellings into two stops', () => {
  const blocked = 'Aiur:BloCKed', paused = 'AIUR:PAUSED'
  const labels = Object.freeze([blocked, 'aiur:blocked', paused, 'aiur:Paused'])
  for (const changes of [{}, active]) {
    const result = project({ ...changes, labels })
    assert.deepEqual(result.pauses, [{ reason: 'aiur:paused' }])
    assert.deepEqual(result.blockers, [{ reason: 'aiur:blocked' }])
    assert.deepEqual([result.action, result.eligible, result.runnable, result.key], ['none', false, [], undefined])
  }
  for (const remaining of [blocked, paused]) {
    assert.equal(project({ labels: [remaining] }).action, 'none')
    assert.equal(project({ labels: [remaining], complete: false }).eligible, false)
  }
  assert.equal(project({ labels: ['aiur:paused-old', 'xaiur:blocked', 'aiur:bloc\u212Aed'] }).action, 'start')
  assert.equal(project({ labels: [], granted: false }).action, 'none')
})

test('manual holds survive time and independent releases', () => {
  const dep = { id: 'native', delivered: false }
  const question = { id: 'approval', required: true, answered: false }
  const step = { ...enumerated, id: 'integration', prerequisites: [dep], requests: [question] }
  const held = { ...ticket.evidence, ...active, labels: ['aiur:paused', 'aiur:blocked'], steps: [step] }
  for (const atMs of [10, 999999]) {
    const view = decide({ ...ticket, atMs, evidence: held })
    assert.equal(view.phase, 'in_progress')
    assert.equal(view.action, 'none')
    assert.deepEqual(view.pauses, [{ reason: 'aiur:paused' }])
    assert.deepEqual(view.blockers.map(c => c.reason), ['aiur:blocked', 'prerequisite:native', 'request:approval'])
  }
  const released = project({ ...held, labels: ['aiur:blocked'],
    steps: [{ ...step, requests: [{ ...question, answered: true }] }] })
  assert.deepEqual(released.blockers.map(c => c.reason), ['aiur:blocked', 'prerequisite:native'])
  assert.equal(project({ steps: [{ ...enumerated, id: 'test', prerequisites: [{ ...dep, delivered: null }] }] }).eligible, null)
})

test('a ticket control cannot become a step hold through an extra field', () => {
  const control = { version: 'v2', actor: 'owner', reason: 'manual', step: 'build' }
  const timed = { ...control, untilMs: 20, ownerExited: true }
  const steps = ticket.evidence.steps.concat({ ...enumerated, id: 'docs' })
  for (const holds of [{ block: control }, { pause: control }, { timed }]) {
    const view = decide({ ...ticket, holds, evidence: { ...ticket.evidence, steps } })
    assert.deepEqual([view.action, view.runnable], ['none', []])
    const [cause] = [...view.pauses, ...view.blockers]
    assert.equal(cause.step, undefined)
    assert.equal(cause.reason, 'manual')
  }
})

test('a blocked integration does not hold the independent fixture', () => {
  const integration = { ...enumerated, id: 'integration', deferred: 'waiting for device' }
  const view = project({ ...active, steps: [integration, { ...enumerated, id: 'fixture' }] })
  assert.deepEqual(view.runnable, ['fixture'])
  assert.equal(view.action, 'attach')
  assert.equal(project({ ...active, steps: [integration] }).action, 'none')
})

test('pending review stays active and only a current actionable finding permits repair', () => {
  const pr = { id: 'PR1', head: 'h', base: 'b', state: 'review' } as const
  const waiting = project({ ...active, prs: [pr] })
  assert.equal(waiting.phase, 'in_progress')
  assert.equal(waiting.action, 'none')
  const finding = { revision: 'f1', head: 'h', base: 'b', actionable: true, handled: false }
  const repair = { ...active, prs: [{ ...pr, finding }] }
  assert.equal(project(repair).action, 'repair')
  const key = project(repair).key
  assert.ok(key)
  assert.equal(project(repair).key, key)
  assert.notEqual(decide({ ...ticket, generation: 'g2', evidence: { ...ticket.evidence, ...repair } }).key, key)
  assert.equal(project({ ...repair, labels: ['aiur:paused'] }).action, 'none')
  for (const change of [{ handled: true }, { actionable: false }, { head: 'old' }]) {
    assert.equal(project({ ...active, prs: [{ ...pr, finding: { ...finding, ...change } }] }).action, 'none')
  }
})

test('only complete delivery proof permits closure, native close may lack proof', () => {
  const done = { ...active, attempt: 'stopped', steps: [], proof: 'merged',
    prs: [{ id: 'PR1', head: 'h', base: 'b', state: 'merged' }], children: [true] } as const
  assert.equal(project(done).action, 'close')
  assert.equal(project({ ...done, children: [true, false] }).action, 'none')
  assert.equal(project({ ...done, complete: false }).action, 'none')
  assert.equal(project({ ...done, closed: true, children: [true, null] }).delivered, null)
  assert.equal(project({ closed: true }).phase, 'closed')
  assert.equal(project({ closed: true }).delivered, null)
  assert.equal(project({ closed: true, proof: 'cancelled' }).delivered, false)
})

test('intake advice counts a draft and its reservation once and requires sustained recovery', () => {
  const intake = {
    target: 'R/main', revision: 'v1', previous: 'finish', places: ['a', 'a'], window: 1,
    conflicts: 0, complete: true, calmSamples: 1, stalled: false, progress: true,
    baseIncident: false, overdue: false, arrivalsAheadTwice: false,
  } as const
  const severe = { ...intake, places: ['a', 'b', 'c', 'd'], stalled: true, progress: false }
  assert.equal(project({ intake: severe }).intake?.mode, 'stop')
  const configured = { ...severe, mode: 'observe', diagnosing: true }
  assert.deepEqual(project({ intake: configured }).intake, project({ intake: severe }).intake)
  assert.equal(project({ intake: { ...severe, previous: 'stop', progress: true } }).intake?.mode, 'finish')
  assert.equal(project({ intake }).intake?.mode, 'finish')
  assert.equal(project({ intake: { ...intake, calmSamples: 2 } }).intake?.mode, 'normal')
  assert.equal(project({ intake: { ...intake, previous: 'stop', complete: false } }).intake?.mode, 'stop')
})

test('a measured zero cannot release a pressure stop in the existing ticket preview', () => {
  const intake = {
    target: 'R/main', revision: 'settings-4', previous: 'stop', places: [], window: 0,
    conflicts: 0, complete: true, calmSamples: 2, stalled: false, progress: true,
    baseIncident: false, overdue: false, arrivalsAheadTwice: false,
  } as const
  assert.deepEqual(project({ intake }).intake, {
    target: 'R/main', revision: 'settings-4', mode: 'stop', reasons: ['no fresh capacity'],
  })
  const normal = { ...intake, previous: 'normal' as const, places: ['a', 'b', 'c', 'd'] }
  assert.deepEqual(project({ intake: normal }).intake, {
    target: 'R/main', revision: 'settings-4', mode: 'normal', reasons: ['no fresh capacity'],
  })
})

test('the ticket projects the target settings and reasons without changing pickup, authority or a hold', () => {
  const sample = {
    target: 'R/main', revision: 'settings-4', atMs: 0, sampleMs: 10, horizonMs: 100,
    window: 10, arrivals: 2, landed: 2, complete: true, places: ['a', 'a', 'b', 'c'],
    conflicts: 3, oldestActionableMs: 0, baseIncident: false, progress: false,
  }
  const limits = { conflictRatio: .2, severeConflictRatio: .2, minimumStallMs: 10, landingIntervals: 1 }
  const first = sampleIntake(undefined, sample, limits)
  assert.equal(first.mode, 'finish')
  const intake = sampleIntake(first, { ...sample, atMs: 10 }, limits)
  assert.equal(intake.count, 3)
  assert.equal(intake.mode, 'stop')
  assert.deepEqual(project({ intake }).intake, {
    target: 'R/main', revision: 'settings-4', mode: 'stop', reasons: ['severe pressure without progress'],
  })
  for (const change of [{}, { granted: false }, { labels: ['aiur:paused'] }]) {
    const { intake: advice, ...result } = project({ ...change, intake })
    assert.deepEqual({ ...result, intake: undefined }, project(change))
    assert.equal(advice?.mode, 'stop')
  }
})

test('a known ticket hold wins over missing evidence without erasing the gap', () => {
  const result = project({ labels: ['aiur:paused'], complete: false })
  assert.equal(result.eligible, false)
  assert.equal(result.coverage.complete, false)
  assert.equal(result.action, 'none')
})

test('checks wait for the current writer and do not start another attempt', () => {
  const pr = { id: 'PR1', head: 'h', base: 'b', state: 'checks' } as const
  assert.equal(project({ ...active, prs: [pr] }).action, 'none')
  const ready = { ...pr, state: 'readyForReview' } as const
  assert.equal(project({ ...active, prs: [ready] }).action, 'requestReview')
  assert.equal(project({ ...active, prs: [ready], owner: 'other' }).action, 'none')
})

test('a new ticket revision keeps the key of the same operation', () => {
  const pr = { id: 'PR1', head: 'h', base: 'b', state: 'readyForReview' } as const
  const finding = { revision: 'f1', head: 'h', base: 'b', actionable: true, handled: false }
  for (const [action, changes] of [['start', {}], ['requestReview', { ...active, prs: [pr] }],
    ['repair', { ...active, prs: [{ ...pr, finding }] }]] as const) {
    const evidence = { ...ticket.evidence, ...changes }
    const first = decide({ ...ticket, evidence })
    assert.equal(first.action, action)
    assert.ok(first.key)
    assert.equal(decide({ ...ticket, revision: 'r2', evidence }).key, first.key)
  }
})

test('an open finding on the current head prevents another review request', () => {
  const finding = { revision: 'f1', head: 'h', base: 'b', actionable: true, handled: false }
  const pr = { id: 'PR1', head: 'h', base: 'b', state: 'readyForReview', finding } as const
  assert.equal(project({ ...active, attempt: 'running', prs: [pr] }).action, 'none')
  assert.equal(project({ ...active, prs: [{ ...pr, base: 'b2' }] }).action, 'none')
  assert.equal(project({ ...active, prs: [{ ...pr, head: 'h2' }] }).action, 'requestReview')
  assert.equal(project({ ...active, prs: [{ ...pr, finding: { ...finding, handled: true } }] }).action, 'requestReview')
})

test('time ends a timed wait but no manual hold', () => {
  const evidence = { ...ticket.evidence, steps: [{ ...enumerated, id: 'build', deferred: 'retry later', deferredUntilMs: 100 }] }
  assert.equal(decide({ ...ticket, atMs: 99, evidence }).action, 'none')
  assert.equal(decide({ ...ticket, atMs: 100, evidence }).action, 'start')
  const held = decide({ ...ticket, atMs: 100, evidence: { ...evidence, labels: ['aiur:paused', 'aiur:blocked'] } })
  assert.equal(held.action, 'none')
  assert.deepEqual(held.pauses, [{ reason: 'aiur:paused' }])
  assert.deepEqual(held.blockers, [{ reason: 'aiur:blocked' }])
})

const finding = { revision: 'f1', head: 'h', base: 'b', actionable: true, handled: false }
const pull = { id: 'PR1', head: 'h', base: 'b', state: 'review' } as const
const paused = { ...enumerated, id: 'export', paused: 'owner wants to look first' }, free = { ...enumerated, id: 'docs' }

test('an unknown prerequisite, a time, a question or a device holds only its own step', () => {
  const waits: Omit<Snapshot['evidence']['steps'][number], 'id'>[] = [
    { prerequisites: [{ id: 'native', delivered: null }] }, { deferred: 'later', deferredUntilMs: 99 },
    { requests: [{ id: 'q', required: true, answered: false }] }, { deferred: 'waiting for device' }]
  for (const wait of waits) {
    const held = { ...enumerated, id: 'integration', ...wait }
    const both = project({ steps: [held, free] })
    assert.deepEqual([both.action, both.runnable, both.eligible], ['start', ['docs'], true])
    assert.deepEqual(both.blockers.map(cause => cause.step), ['integration'])
    assert.equal(project({ ...active, steps: [held, free] }).action, 'attach')
    // Alone it never starts, and an open pull request still gets its review or repair.
    const alone = project({ steps: [held] })
    assert.deepEqual([alone.action, alone.reason], ['none', 'all remaining steps held'])
    assert.equal(project({ ...active, steps: [held], prs: [{ ...pull, state: 'readyForReview' }] }).action, 'requestReview')
    assert.equal(project({ ...active, steps: [held], prs: [{ ...pull, finding }] }).action, 'repair')
  }
  const unknown = project({ steps: [{ ...enumerated, id: 'integration', ...waits[0] }, free] })
  assert.deepEqual(unknown.coverage, { complete: false, gaps: ['prerequisite:native'] })
  // Evidence that is missing for the whole ticket still stops every step and every pull request.
  for (const change of [{ complete: false }, { owner: 'unknown' }, { attempt: 'unknown' }, { children: [null] }] as const) {
    assert.equal(project({ steps: [free], ...change }).reason, 'reconcile missing evidence')
    assert.equal(project({ ...active, steps: [free], prs: [{ ...pull, finding }], ...change }).action, 'none')
  }
})

test('a repair needs a listed step that no person paused, while any step is paused', () => {
  const fix = (steps: Snapshot['evidence']['steps'], step?: string) =>
    project({ ...active, steps, prs: [{ ...pull, finding: { ...finding, step } }] })
  for (const step of ['export', undefined, 'dosc', '']) {
    for (const steps of [[paused], [paused, free], [free, paused]]) {
      const view = fix(steps, step)
      assert.deepEqual([view.action, view.reason, view.key], ['none', 'repair waits for a paused step', undefined])
      assert.deepEqual(view.pauses, [{ step: 'export', reason: paused.paused }])
    }
  }
  assert.equal(fix([paused, free], 'docs').action, 'repair')
  // Without a pause there is nothing to prove.
  for (const step of ['docs', undefined, 'dosc']) assert.equal(fix([free], step).action, 'repair')
  // The proof replaces no other check.
  const stale = [{ head: 'old' }, { base: 'old' }, { handled: true }, { actionable: false }]
  for (const change of stale) {
    const prs = [{ ...pull, finding: { ...finding, step: 'docs', ...change } }]
    assert.equal(project({ ...active, steps: [paused, free], prs }).action, 'none')
  }
  for (const change of [{ owner: 'other' }, { granted: false }, { labels: ['aiur:paused'] }, { attempt: 'running' }] as const) {
    const prs = [{ ...pull, finding: { ...finding, step: 'docs' } }]
    assert.equal(project({ ...active, steps: [paused, free], prs, ...change }).action, 'none')
  }
})

test('a withheld repair does not hide an independent repair or a review by a person', () => {
  const mine = { ...pull, finding: { ...finding, step: 'export' } }
  const other = { ...pull, id: 'PR2', finding: { ...finding, revision: 'f2', step: 'docs' } }
  const ready = { ...pull, id: 'PR3', state: 'readyForReview' } as const
  for (const prs of [[mine, other], [other, mine]]) {
    const view = project({ ...active, steps: [paused, free], prs })
    assert.deepEqual([view.action, JSON.parse(view.key!).slice(3)], ['repair', ['repair', 'PR2', 'b', 'h', 'f2']])
  }
  // A review changes no code, so it is allowed even when only the paused step is left.
  for (const steps of [[paused], [paused, free]]) for (const prs of [[ready], [mine, ready]]) {
    const view = project({ ...active, steps, prs })
    assert.deepEqual([view.action, JSON.parse(view.key!)[4]], ['requestReview', 'PR3'])
  }
  // The withheld finding is still open, so nobody is asked to review its own head.
  assert.equal(project({ ...active, steps: [paused], prs: [{ ...mine, state: 'readyForReview' }] }).action, 'none')
})

test('a step without a name or listed twice withholds the ticket until the list is repaired', () => {
  const x = { ...enumerated, id: 'X' }, stopped = { ...enumerated, id: 'X', paused: 'owner' }, unnamed = {} as { id: string }
  const review = { ...pull, state: 'readyForReview' } as const, repair = { ...pull, finding: { ...finding, step: 'docs' } }
  // The same facts with a sound list lead to each of the four actions.
  const cases = [['start', {}], ['attach', active], ['requestReview', { ...active, prs: [review] }],
    ['repair', { ...active, prs: [repair] }]] as const
  for (const [action, facts] of cases) {
    for (const steps of [[stopped, x], [x, stopped], [x, x], [{ id: '' }], [{ id: ' ' }], [unnamed], [unnamed, unnamed]]) {
      for (const list of [steps, [...steps, free], [free, ...steps]]) {
        const view = project({ ...facts, steps: list })
        assert.deepEqual([view.action, view.key, view.reason, view.eligible, view.runnable],
          ['none', undefined, 'reconcile missing evidence', null, []])
        assert.deepEqual(view.coverage, { complete: false, gaps: ['step identity'] })
        assert.deepEqual(view.pauses, list.includes(stopped) ? [{ step: 'X', reason: 'owner' }] : [])
      }
    }
    // The next read has one entry for X. Its pause, or another step's unknown prerequisite, holds only that step.
    for (const held of [stopped, { ...enumerated, id: 'X', prerequisites: [{ id: 'native', delivered: null }] }]) {
      const view = project({ ...facts, steps: [held, free] })
      assert.deepEqual([view.action, view.runnable], [action, ['docs']])
    }
  }
  // A hold on the ticket keeps its own reason beside the gap.
  const held = project({ steps: [stopped, x], labels: ['aiur:paused'] })
  assert.deepEqual([held.reason, held.eligible, held.coverage.gaps], ['ticket held', false, ['step identity']])
  assert.deepEqual(held.pauses, [{ reason: 'aiur:paused' }, { step: 'X', reason: 'owner' }])
})

test('a malformed clock never expires a ticket stop or a step deferral', () => {
  const step = { ...enumerated, id: 'build', deferred: 'waiting', deferredUntilMs: 8 }
  const timed = { actor: 'operator', reason: 'wait', version: 't', untilMs: 8, ownerExited: false }
  for (const invalid of [-1, 1.5, NaN, Infinity]) {
    assert.equal(decide({ ...ticket, atMs: invalid, holds: { timed } }).action, 'none')
    assert.deepEqual(project({ steps: [{ ...step, deferredUntilMs: invalid }, { ...enumerated, id: 'separate' }] }).runnable, ['separate'])
  }
})

const deferral = { version: 'd1', actor: 'planner', reason: 'needs release 5', reviewAtMs: 100,
  end: { kind: 'release', target: 'prod', release: '5' }, priority: { rank: 3, decision: 'p1' } } as const

test('a managed deferral holds its exact scope until it is cleared, beside every other stop', () => {
  for (const atMs of [10, 1e12]) {
    const view = decide({ ...ticket, atMs, deferrals: [deferral], holds: { pause: { version: 'h', actor: 'owner', reason: 'look first' } } })
    assert.deepEqual([view.action, view.reason], ['none', 'ticket held'])
    assert.deepEqual([view.pauses.map(c => c.reason), view.blockers.map(c => c.reason)], [['look first'], ['needs release 5']])
  }
  // Even a date that has passed holds until it is cleared, because clearing also restores the priority.
  assert.equal(decide({ ...ticket, atMs: 50, deferrals: [{ ...deferral, end: { kind: 'date', atMs: 20 } }] }).action, 'none')
  const steps = [{ ...enumerated, id: 'build' }, { ...enumerated, id: 'docs' }]
  const step = decide({ ...ticket, evidence: { ...ticket.evidence, steps }, deferrals: [{ ...deferral, step: 'build' }] })
  assert.deepEqual([step.action, step.runnable, step.blockers.map(c => c.step)], ['start', ['docs'], ['build']])
  for (const name of ['', ' ', null]) {
    assert.equal(decide({ ...ticket, evidence: { ...ticket.evidence, steps }, deferrals: [{ ...deferral, step: name as never }] }).reason, 'ticket held')
  }
})

test('a hold without a testable end and an overdue one are listed for review, and both still hold', () => {
  const review = (changes: Partial<Snapshot>) => {
    const view = decide({ ...ticket, ...changes })
    assert.equal(view.action, 'none')
    return view.review
  }
  assert.equal(review({ deferrals: [deferral] }), undefined)
  assert.deepEqual(review({ atMs: 100, deferrals: [deferral] }), [{ version: 'd1', reason: 'review due' }])
  for (const end of [undefined, null, {}, { kind: 'someday' }, { kind: 'release', target: 'prod' }, { kind: 'release', target: ' ', release: '5' },
    { kind: 'release', target: 'prod', release: 5 }, { kind: 'release', target: 'prod', release: '5', orLater: true }, { kind: 'date', atMs: NaN }, { kind: ['date'], atMs: 5 },
    { kind: 'landing', target: 'R:main', pull: '8' }, { kind: 'answer', request: 'q', revision: 0, choice: 'go' }]) {
    assert.deepEqual(review({ deferrals: [{ ...deferral, end: end as never }] }), [{ version: 'd1', reason: 'no testable end' }], JSON.stringify(end))
  }
  const old = (deferredUntilMs?: number) => ({ evidence: { ...ticket.evidence, steps: [{ ...enumerated, id: 'build', deferred: 'old freeze', deferredUntilMs }] } })
  assert.deepEqual(review(old()), [{ step: 'build', reason: 'no testable end' }])
  assert.equal(review(old(50)), undefined)
})
