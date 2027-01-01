import assert from 'node:assert/strict'
import test from 'node:test'
import { snapshot, type Request, type RunEvent, type Snapshot } from './snapshot.ts'

const x = { project: 'game', run: 'r1', attempt: 'X' }, y = { ...x, attempt: 'Y' }
const event = (position: number, seq: number, kind: string, change: Partial<RunEvent> = {}): RunEvent =>
  ({ scope: x, source: 'runner', epoch: 'e1', seq, revision: 1, position, occurredMs: seq * 1000, kind, ...(kind === 'wait' && { reason: 'review' }), ...change })
const end = (position: number, throughSeq: number, change = {}) => ({ scope: x, position, source: 'runner', epoch: 'e1', throughSeq, ...change })
function show(events: RunEvent[], change: Partial<Request> = {}) {
  const result = snapshot({ ...x, through: 100, asOfMs: 10_000, maxAgeMs: 5000, events, terminal: null, ...change })
  assert.ok(typeof result !== 'string', String(result))
  return result
}
const brief = ({ phase, waitReasons, coverage }: Snapshot) => [phase, waitReasons, coverage]

test('feature: a past view shows its gap and ignores a later correction', () => {
  // Another attempt holds position 2. The runner's own event 2 never arrived.
  const events = [event(1, 1, 'start'), event(2, 1, 'start', { scope: y }), event(3, 3, 'wait'),
    event(4, 3, 'resume', { revision: 2 }), event(5, 2, 'progress', { percent: 10, step: 'build' })]
  const past = show(events, { through: 3 })
  assert.deepEqual(past, {
    position: 3, phase: 'waiting', waitReasons: ['review'], progress: null, terminalRecorded: false, exit: null, verified: null,
    coverage: 'partial', freshness: 'stale', ageMs: 7000, reasons: ['missing 2 from runner e1', 'no end from runner e1'],
  })
  assert.deepEqual(show(events.slice(0, 3), { through: 3 }), past)
  assert.deepEqual(brief(show(events, { ends: [end(6, 3)] })), ['running', [], 'complete'])
})

test('another attempt between two events is not a gap', () => {
  const other = event(2, 1, 'wait', { scope: y }), ends = [end(3, 2)]
  assert.deepEqual(brief(show([event(1, 1, 'start'), other, event(3, 2, 'wait')], { ends })), ['waiting', ['review'], 'complete'])
  const gap = show([event(1, 1, 'start'), other, event(3, 3, 'wait')], { ends: [end(3, 3)] })
  assert.deepEqual([gap.coverage, gap.reasons], ['partial', ['missing 2 from runner e1']])
  // The same attempt name in another project or run is not this attempt either.
  for (const change of [{ project: 'other' }, { run: 'r2' }]) {
    assert.equal(show([event(1, 1, 'start', { scope: { ...x, ...change } })]).coverage, 'unavailable')
  }
})

test('the end of another attempt cannot complete this one', () => {
  // X and Y share a source and an epoch, and both sent two events.
  const events = [event(1, 1, 'start'), event(2, 1, 'start', { scope: y }), event(3, 2, 'wait'), event(4, 2, 'wait', { scope: y })]
  for (const scope of [y, { ...x, run: 'r2' }, { ...x, project: 'other' }]) {
    assert.deepEqual(show(events, { ends: [end(5, 2, { scope })] }).reasons, ['no end from runner e1'])
    // It cannot make a complete attempt look unfinished either.
    assert.equal(show(events, { ends: [end(5, 2), end(6, 9, { scope })] }).coverage, 'complete')
  }
})

test('a wait that is saved late cannot come back after the resume', () => {
  const events = [event(1, 1, 'start'), event(2, 3, 'resume'), event(3, 2, 'wait')]
  assert.deepEqual(brief(show(events, { through: 3, ends: [end(3, 3)] })), ['running', [], 'complete'])
})

test('every wait since the last run is listed once', () => {
  const events = [event(1, 1, 'wait', { reason: 'old' }), event(2, 2, 'resume'), event(3, 3, 'wait'), event(4, 4, 'heartbeat'),
    event(5, 5, 'wait', { reason: 'budget' }), event(6, 6, 'wait'), event(7, 7, 'wait', { reason: ' ' })]
  const result = show(events)
  assert.deepEqual(result.waitReasons, ['review', 'budget'])
  assert.ok(result.reasons.includes('a wait has no reason'))
})

test('an estimate can go down, keeps its own age and proves nothing', () => {
  const report = (position: number, seq: number, percent: number | null, change = {}) => event(position, seq, 'progress', { percent, step: 'build', ...change })
  const events = [event(1, 1, 'start'), report(2, 2, 60), report(3, 2, 40, { revision: 2 }), event(4, 9, 'heartbeat')]
  assert.equal(show(events, { through: 2 }).progress?.percent, 60)
  const later = show(events)
  assert.deepEqual(later.progress, { percent: 40, step: 'build', source: 'runner', observedMs: 2000, ageMs: 8000, freshness: 'stale' })
  assert.deepEqual([later.ageMs, later.freshness], [1000, 'fresh'])

  const full = show([event(1, 1, 'start'), report(2, 2, 100)], { ends: [end(3, 2)] })
  assert.deepEqual([full.progress?.percent, full.phase, full.exit, full.verified], [100, 'running', null, null])
  assert.equal(show([report(1, 1, null)]).progress?.percent, null)
  for (const change of [{ percent: 101 }, { percent: 1.5 }, { percent: undefined }, { step: ' ' }]) {
    const result = show([report(1, 1, 30), report(2, 2, 50, change)])
    assert.deepEqual([result.progress?.percent, result.reasons[0]], [30, 'unusable progress ignored'])
  }
})

test('an exit is shown apart from the phase and only once it was saved', () => {
  const events = [event(1, 1, 'start')], terminal = { scope: x, position: 5, exit: 0 }
  const before = show(events, { through: 4, terminal })
  assert.deepEqual([before.terminalRecorded, before.exit], [false, null])
  const done = show(events, { through: 5, terminal })
  assert.deepEqual([done.terminalRecorded, done.exit, done.verified, done.phase, done.coverage], [true, 0, null, 'running', 'partial'])
  const ended = show(events, { terminal: { ...terminal, exit: null } })
  assert.deepEqual([ended.terminalRecorded, ended.exit, ended.phase, ended.verified], [true, null, 'running', null])
})

test('a missing or future time gives an unknown age without losing the attempt', () => {
  for (const [occurredMs, reason] of [[null, 'the last event has no time'], [10_001, 'the last event is later than the clock']] as const) {
    const result = show([event(1, 1, 'start'), event(2, 2, 'wait', { occurredMs })])
    assert.deepEqual([result.phase, result.ageMs, result.freshness], ['waiting', null, 'unknown'])
    assert.ok(result.reasons.includes(reason))
  }
  // The newest evidence of any source sets the age.
  assert.equal(show([event(1, 1, 'start', { occurredMs: 1000 }), event(2, 1, 'heartbeat', { source: 'host', occurredMs: 9000 })]).ageMs, 1000)
  assert.equal(show([event(1, 1, 'start', { occurredMs: 5000 })]).freshness, 'fresh')
  assert.equal(show([event(1, 1, 'start', { occurredMs: 4999 })]).freshness, 'stale')
})

test('a missing beginning, a missing tail or a late event is never complete', () => {
  const reasons = (events: RunEvent[], ends = [end(9, 3)]) => { const { coverage, reasons } = show(events, { ends }); return [coverage, reasons] }
  assert.deepEqual(reasons([event(1, 3, 'wait')]), ['partial', ['missing 1-2 from runner e1']])
  assert.deepEqual(reasons([event(1, 1, 'start')]), ['partial', ['missing 2-3 from runner e1']])
  assert.deepEqual(reasons([1, 2, 3, 4].map(seq => event(seq, seq, 'start'))), ['partial', ['events after the end of runner e1']])
  assert.deepEqual(reasons([0, 1, 2, 3].map(seq => event(seq + 1, seq, 'start'))), ['complete', []])
  assert.deepEqual(reasons([1, 2, 3].map(seq => event(seq, seq, 'start')), [end(9, 3), end(8, 2)]), ['complete', []])
  // An end that was saved after the chosen point is not known yet.
  assert.deepEqual(show([event(1, 1, 'start')], { through: 2, ends: [end(3, 1)] }).reasons, ['no end from runner e1'])
  // A source that ended without one saved event is missing too.
  assert.deepEqual(reasons([event(1, 1, 'start')], [end(2, 1), end(3, 2, { source: 'host' })]), ['partial', ['missing 1-2 from host e1']])
  assert.deepEqual(brief(show([], { ends: [end(1, 3)] })), [null, [], 'unavailable'])
  assert.deepEqual(brief(show([])), [null, [], 'unavailable'])
})

test('a restarted source is ranked by event time, never by import order', () => {
  const before = [event(5, 1, 'start', { occurredMs: 1000 }), event(6, 2, 'wait', { occurredMs: 2000 })]
  const after = [event(1, 1, 'start', { epoch: 'e2', occurredMs: 3000 })]
  assert.equal(show([...before, ...after]).phase, 'running')
  assert.equal(show([...after, ...before]).phase, 'running')
  for (const occurredMs of [null, 2000]) {
    const unclear = show([...before, { ...after[0], occurredMs }])
    assert.deepEqual([unclear.phase, unclear.waitReasons, unclear.reasons[0]], [null, [], 'unknown order of phase from several sources'])
  }
  // A heartbeat from another source does not compete.
  assert.equal(show([...before, event(9, 1, 'heartbeat', { source: 'host', occurredMs: null })]).phase, 'waiting')
})

test('a request for the wrong attempt or an impossible position is refused', () => {
  const base: Request = { ...x, through: 5, asOfMs: 10, maxAgeMs: 5, events: [event(1, 1, 'start')], terminal: null }
  const give = (change: object) => snapshot({ ...base, ...change })
  assert.equal(give({ attempt: ' ' }), 'wrong-scope')
  assert.equal(give({ terminal: { scope: y, position: 1, exit: 0 } }), 'wrong-scope')
  for (const bad of [-1, 1.5, NaN]) {
    assert.equal(give({ through: bad }), 'bad-position')
    assert.equal(give({ events: [event(bad, 1, 'start')] }), 'bad-position')
    assert.equal(give({ ends: [end(bad, 1)] }), 'bad-position')
    assert.equal(give({ terminal: { scope: x, position: bad, exit: 0 } }), 'bad-position')
    assert.throws(() => give({ maxAgeMs: bad }), /invalid clock/)
    assert.throws(() => give({ events: [event(1, bad, 'start')] }), /invalid event/)
    assert.throws(() => give({ events: [event(1, 1, 'start', { revision: bad })] }), /invalid event/)
    assert.throws(() => give({ ends: [end(1, bad)] }), /invalid end/)
  }
  assert.throws(() => give({ asOfMs: NaN }), /invalid clock/)
  assert.throws(() => give({ events: [event(1, 1, 'start', { source: '' })] }), /invalid event/)
  assert.throws(() => give({ events: [event(1, 1, 'start', { occurredMs: 0.5 })] }), /invalid event/)
})

// Every order in which any of five saved events can be committed, viewed at
// every position, with no end, or an end after event 2 or 3. The expected view
// is worked out from the visible events alone.
function checkViews(view: typeof snapshot) {
  const all = [event(0, 1, 'start'), event(0, 2, 'wait'), event(0, 3, 'resume'), event(0, 3, 'wait', { revision: 2, reason: 'budget' }),
    event(0, 2, 'resume', { scope: y })]
  const orders: RunEvent[][] = []
  const extend = (order: RunEvent[]) => { orders.push(order); for (const next of all) if (!order.includes(next)) extend([...order, next]) }
  extend([])
  let views = 0
  for (const order of orders) for (let through = 0; through <= 5; through++) for (const last of [null, 2, 3]) {
    const visible = order.slice(0, through), [start, wait, resume, corrected] = all.map(item => visible.includes(item))
    const third = corrected ? 'budget' : resume ? 'resume' : null, seen = [start, wait, third !== null]
    const phase = third === 'resume' || (!third && !wait && start) ? 'running' : third || wait ? 'waiting' : null
    const waits = phase === 'waiting' ? [...wait ? ['review'] : [], ...third === 'budget' ? ['budget'] : []] : []
    const coverage = !seen.includes(true) ? 'unavailable'
      : last && seen.every((known, index) => known === index < last) ? 'complete' : 'partial'
    const result = view({ ...x, through, asOfMs: 10_000, maxAgeMs: 5000, terminal: null,
      events: order.map((item, index) => ({ ...item, position: index + 1 })), ends: last ? [end(0, last)] : [] })
    assert.ok(typeof result !== 'string')
    assert.deepEqual(brief(result), [phase, waits, coverage], JSON.stringify({ order, through, last }))
    views++
  }
  return views
}

test('bounded: every commit order of up to five events at every position', () => {
  // 1 + 5 + 20 + 60 + 120 + 120 orders, 6 positions, 3 ends.
  assert.equal(checkViews(snapshot), 326 * 6 * 3)
})

test('negative control: the same views catch four wrong replays', () => {
  const wrong: (typeof snapshot)[] = [
    // Shows later corrections, trusts commit order, mixes attempts, and
    // reports a missing event as complete.
    request => snapshot({ ...request, through: 100 }),
    request => snapshot({ ...request, events: request.events.map(item => ({ ...item, seq: item.position })) }),
    request => snapshot({ ...request, events: request.events.map(item => ({ ...item, scope: x })) }),
    request => { const result = snapshot(request); return typeof result === 'string' ? result : { ...result, coverage: 'complete' } },
  ]
  for (const view of wrong) assert.throws(() => checkViews(view), assert.AssertionError)
})
