import assert from 'node:assert/strict'
import test from 'node:test'
import { freezeMeasurement, type Fact } from '../src/measure.ts'
import { analyzeOrder } from '../../group-build-order/planner/analyzeOrder.ts'
import { recordOperations, type Context } from '../../group-telemetry/examples/invocations.mts'
import { activity, compare, describe, readout, type Evidence, type Ticket } from './activity.mts'

const permits = () => true
const expected = ['build-order.analyzeOrder']
const header = { key: expected[0]!, trigger: 'system', via: 'library' } as const

async function example(run: string, end: number | null, quality: 0 | 1 | null, partial = false, checked = 95,
  unmerged = false, changed?: number): Promise<Ticket> {
  const context = { project: 'private', run, attempt: 'original', mode: 'live', ticket: run, target: 'v1' } as const satisfies Context
  const scope = ['factory', context.project, context.target] as const
  const milestone = (kind: 'requested' | 'created' | 'merged' | 'verified' | 'intermediate', at: number): Fact =>
    ({ kind, scope, subject: run, source: kind, occurredMs: at, observedMs: at })
  const check = { id: 'delivery/acceptance', version: 1, unit: 'flag' } as const
  const facts: Fact[] = [milestone('requested', unmerged ? 20 : 2), milestone('created', 5),
    unmerged ? milestone('intermediate', 55) : milestone('merged', 55)]
  if (changed !== undefined) facts.push({ ...milestone('intermediate', changed), source: 'second-change' })
  if (end !== null) facts.push(milestone('verified', end))
  facts.push({ ...milestone('created', checked), kind: 'sample', source: 'review', ...check, value: quality })
  const measurement = freezeMeasurement({
    scope, fromMs: 0, untilMs: 100, knownAtMs: 100, evidenceDigest: 'trusted-export',
    facts, definitions: [check],
  }, permits)
  if (typeof measurement === 'string') throw Error(measurement)
  let time = 10
  const log = recordOperations(context, permits, () => time++)
  const task = () => analyzeOrder({ revision: 'one', gates: [], tickets: [{ id: run }], edges: [] })
  const a = log.call(header, task, v => v.ok ? 'passed' : 'failed')
  const b = log.call({ ...header, trigger: 'retry' }, task)
  await Promise.all([a, b])
  log.note('claims.confirm', 'manual', 'human')
  return { context, batches: [log.snapshot()!], expected, coverage: partial ? 'partial' : 'complete',
    cohort: 'same-kind-and-acceptance', measurement }
}

test('show real operation calls separately from time to merge, proof, and quality', async () => {
  const ticket = await example('work-a', 82, 1)
  const view = activity(ticket, permits)!
  assert.deepEqual(view.counts, { called: 2, manual: 1, retries: 1, failed: 0, skipped: 0 })
  assert.equal(view.coverage, 'complete')
  assert.deepEqual(view.delivery, { status: 'verified', mergeMs: 50, verificationMs: 80, acceptance: 'passed' })
  assert.deepEqual(view.steps.map(s => s.elapsedMs), [2, 2, null])
  assert.doesNotMatch(JSON.stringify(view), /private|original|work-a|trusted-export/)
  assert.match(describe(view), /build-order\.analyzeOrder/)
  assert.match(describe(view), /manual/)
  assert.match(describe(view), /80 ms/)
})

test('a measurement beyond the ISO date range keeps the authorized operation history', async () => {
  const ticket = await example('wide', 82, 1)
  const scope = ['factory', 'private', 'v1'] as const
  const untilMs = Number.MAX_SAFE_INTEGER
  const measurement = freezeMeasurement({
    scope, fromMs: 0, untilMs, knownAtMs: untilMs, evidenceDigest: 'wide-window', definitions: [],
    facts: [{ scope, kind: 'created', subject: 'wide', source: 'creation', occurredMs: 5, observedMs: 5 }],
  }, permits)
  assert.ok(typeof measurement === 'object')
  const view = activity({ ...ticket, measurement }, permits)
  assert.ok(view)
  assert.match(describe(view), /1970-01-01T00:00:00.000Z to time unavailable · Evidence as of time unavailable · 1 ticket/)
  assert.equal(view.counts?.called, 2)
  assert.match(describe(view), /build-order\.analyzeOrder/)
})

test('a successful call cannot close a merged ticket, or imply a successful product check', async () => {
  const item = await example('pending', null, null)
  const pending = activity(item, permits)!
  assert.deepEqual(pending.delivery, { status: 'merged', mergeMs: 50, verificationMs: null, acceptance: 'unknown' })
  assert.match(describe(pending), /unknown/)
  const regression = await example('pending', 90, 0)
  assert.equal(activity(regression, permits)!.delivery?.acceptance, 'failed')
  assert.equal(activity(item, permits)!.delivery?.acceptance, 'unknown')
  assert.equal(activity({ ...item, measurement: undefined }, permits)!.delivery, undefined)
  assert.equal(activity({ ...item, measurement: { ...item.measurement!, data: '{}' } }, permits)!.delivery, undefined)
})

test('unobserved work, empty evidence and confirmed omissions keep different meanings', async () => {
  const item = await example('pending', 80, 1)
  const planned = [...expected, 'runner.start']
  const unseen = activity({ ...item, expected: planned }, permits)!
  assert.deepEqual(unseen.unseen, ['runner.start'])
  assert.equal(unseen.coverage, 'partial')
  const empty = activity({ ...item, batches: [] }, permits)!
  assert.equal(empty.counts, null)
  assert.equal(empty.coverage, 'partial')
  const log = recordOperations(item.context, permits)
  log.note('runner.start', 'skipped', 'system')
  const recorded = activity({ ...item, expected: planned, batches: [...item.batches, log.snapshot()!] }, permits)!
  assert.equal(recorded.counts!.skipped, 1)
  assert.equal(recorded.counts!.called, 2)
  assert.deepEqual(recorded.unseen, [])
})

test('recheck access, bind the ticket and fail closed on conflicting recorders', async () => {
  const first = await example('private-a', 60, 1), second = await example('private-b', 63, 1)
  assert.equal(activity(first, () => false), undefined)
  assert.equal(activity({ ...first, measurement: second.measurement }, permits)!.delivery, undefined)
  assert.equal(activity({ ...first, batches: second.batches }, permits), undefined)
  let reads = 0
  assert.equal(activity(first, () => ++reads < 3), undefined)
  assert.equal(compare(first, second, ctx => ctx.run === 'private-a'), undefined)
})

test('compare only distinct matched and verified live work, with known follow-up', async () => {
  const before = await example('a', 90, 1)
  const after = await example('b', 73, 0)
  assert.deepEqual(compare(before, after, permits), {
    pairs: 1, verificationDeltaMs: -17, manualDelta: 0, retryDelta: 0, acceptance: ['passed', 'failed'],
  })
  for (const pending of [before, await example('b', 80, null), await example('b', null, 1),
    await example('b', 73, 1, true), { ...after, cohort: 'unrelated' },
    { ...after, cohort: undefined }, { ...after, expected: [...expected, 'runner.start'] },
    { ...after, context: { ...after.context, mode: 'fixture' as const } }]) {
    assert.equal(compare(before, pending, permits), undefined)
  }
})

test('omit untrusted labels, missing scope and nonboolean authorization', async () => {
  const ticket = await example('ticket', 88, 1)
  const unsafe = activity({ ...ticket, expected: [...expected, 'private/key.json'] }, permits)!
  assert.doesNotMatch(describe(unsafe), /private/)
  assert.equal(unsafe.coverage, 'partial')
  assert.equal(activity({ ...ticket, expected: [] }, permits)?.coverage, 'partial')
  let reads = 0
  assert.equal(activity({ ...ticket, measurement: undefined },
    () => ++reads <= 2 || ('yes' as unknown as boolean)), undefined)
  const malformed = { ...ticket, measurement: { ...ticket.measurement!, receipt: null! } }
  assert.equal(activity(malformed, permits)?.delivery, undefined)
})

test('the quality reading must refer to the delivered work and occur after the request', async () => {
  const old = await example('after', 81, 1, false, 0)
  assert.equal(activity(old, permits)?.delivery?.acceptance, 'unknown')
  const current = await example('before', 79, 1)
  assert.equal(compare(current, old, permits), undefined)
})

test('compact report counts only visible activity and labels evidence gaps', async () => {
  const { context } = await example('work', 65, 1)
  const log = recordOperations(context, permits, () => 10)
  await log.call(header, () => 7)
  const ticket = { context, batches: [log.snapshot()!], expected, coverage: 'partial' } as const
  const compact = describe(activity(ticket, permits)!)
  assert.match(compact, /live · partial · 1 observed call$/m)
  assert.match(compact, /returned · <1 ms/)
  assert.doesNotMatch(compact, /0 manual|0 retr|1 calls|unknown .*unknown/)
  assert.match(compact, /Outcome unknown/)
})

test('a frozen comparison must name the same planned surface on both sides', async () => {
  const before = await example('a', 90, 1), after = await example('b', 73, 1)
  const different = { ...before, expected: ['claims.confirm'] }
  assert.equal(compare(different, after, permits), undefined)
})

test('an earlier acceptance cannot attest to a later request, change or verification', async () => {
  const first = await example('one', 90, 1)
  for (const checked of [10, 25, 70]) {
    const later = await example('two', 82, 1, false, checked, true)
    const view = activity(later, permits)!
    assert.equal(view.delivery?.verificationMs, 62)
    assert.equal(view.delivery?.acceptance, 'unknown')
    assert.equal(compare(first, later, permits), undefined)
  }
  const current = await example('two', 82, 1, false, 82, true)
  assert.equal(activity(current, permits)?.delivery?.acceptance, 'passed')
  const pending = await example('waiting', null, 1, false, 95, true)
  assert.equal(activity(pending, permits)?.delivery?.acceptance, 'unknown')
})

test('verification before a later change cannot time the delivery of that change', async () => {
  const changed = await example('candidate', 82, 1, false, 95, true, 90)
  const before = await example('baseline', 72, 1)
  const view = activity(changed, permits)!
  assert.notEqual(view.delivery?.status, 'verified')
  assert.equal(view.delivery?.verificationMs, null)
  assert.equal(view.delivery?.acceptance, 'unknown')
  assert.match(describe(view), /0\/1 verified/, 'A superseded proof cannot count towards coverage')
  assert.equal(compare(before, changed, permits), undefined)
})

test('attempt, run, ticket subject and measurement target are independent pins', async () => {
  const first = await example('case', 82, 1)
  const again = await example('case', 87, 1)
  const context = { ...again.context, attempt: 'second', run: 'retry' }
  const batches = again.batches.map(b => ({ ...b, context }))
  const second = { ...again, context, batches }
  const onlyFirst = (c: Context) => c.attempt === first.context.attempt && c.run === first.context.run
  assert.equal(activity(second, onlyFirst), undefined)
  assert.deepEqual(activity({ ...first, batches: [...first.batches, ...first.batches] }, onlyFirst), activity(first, permits))
  const separate = { ...context, run: first.context.run }
  const moved = batches.map(b => ({ ...b, context: separate }))
  assert.equal(activity({ ...first, batches: [...first.batches, ...moved] }, onlyFirst), undefined)
  assert.equal(activity({ ...first, context: { ...first.context, target: undefined } }, permits), undefined)
  assert.equal(activity(second, permits)?.delivery?.verificationMs, 85)
  assert.equal(activity({ ...first, batches: [...first.batches, ...batches] }, permits), undefined)
  assert.equal(compare(first, second, permits), undefined)
  for (const change of [{ ticket: 'other' }, { target: 'other' }]) {
    const wrong = { ...context, ...change }
    assert.equal(activity({ ...second, context: wrong }, permits), undefined)
    assert.equal(activity({ ...second, context: wrong,
      batches: batches.map(b => ({ ...b, context: wrong })) }, permits)?.delivery, undefined)
  }
})

test('ticket detail shows the frozen denominator and a failed acceptance beside a fast merge', async () => {
  const ticket = await example('subject', null, 0)
  const report = describe(activity(ticket, permits)!)
  assert.match(report, /merge 50 ms · verification unknown · acceptance failed/)
  assert.match(report, /1 ticket · 0\/1 verified · 1 unmatched/)
  assert.match(report, /Charges unknown/)
  assert.doesNotMatch(report, /subject|private|trusted-export/)
})

test('two saved reports of one window show their own evidence time, whenever they are opened', async t => {
  const ticket = await example('subject', null, null, true)
  const scope = ['factory', 'private', 'v1'] as const
  const fact = (subject: string, kind: 'requested' | 'created' | 'merged' | 'verified', occurredMs: number, observedMs = occurredMs): Fact =>
    ({ scope, subject, source: kind, kind, occurredMs, observedMs })
  // The later export has a corrected verification. Another ticket has no creation time in either of them.
  function saved(knownAtMs: number, verification: Fact): Ticket {
    const measurement = freezeMeasurement({ scope, fromMs: 0, untilMs: 100, knownAtMs, evidenceDigest: 'export-' + knownAtMs, definitions: [],
      facts: [fact('subject', 'requested', 2), fact('subject', 'created', 5), fact('subject', 'merged', 8), verification, fact('other', 'merged', 50)] }, permits)
    assert.ok(typeof measurement === 'object')
    return { ...ticket, batches: [...ticket.batches, ...ticket.batches], measurement }
  }
  const earlier = saved(110, fact('subject', 'verified', 11)), later = saved(140, fact('subject', 'verified', 14, 130))
  const before = structuredClone([earlier, later])
  const line = (time: string) => 'Factory cohort · 1970-01-01T00:00:00.000Z to 1970-01-01T00:00:00.100Z · Evidence as of ' + time +
    ' · 2 tickets · 1/2 verified · 2 unmatched · incomplete measurement'
  t.mock.timers.enable({ apis: ['Date'] })
  for (let i = 1; i <= 20; i++) {
    t.mock.timers.setTime(i * 1_000_000)
    for (const [item, ms, time] of [[earlier, 9, '1970-01-01T00:00:00.110Z'], [later, 12, '1970-01-01T00:00:00.140Z']] as const) {
      const view = activity(item, permits)!, { cohort, coverage, outcome } = readout(view)
      assert.deepEqual([cohort, coverage, view.delivery?.verificationMs, view.counts?.called, view.counts?.retries], [line(time), 'partial', ms, 2, 1])
      assert.ok(describe(view).includes(outcome + '\n' + cohort + '\n'), 'the terminal shows the same line')
    }
  }
  assert.deepEqual([earlier, later], before, 'opening a report adds nothing to it')

  // Only the evidence time is outside the dates that can be shown. The window stays.
  const unknown = readout(activity(saved(Number.MAX_SAFE_INTEGER, fact('subject', 'verified', 11)), permits)!)
  assert.equal(unknown.cohort, line('time unavailable'))
  // Without a readable measurement there is no evidence time either.
  const { receipt } = earlier.measurement!
  for (const measurement of [undefined, { receipt, data: '{}' }, { ...earlier.measurement!, receipt: { ...receipt, knownAtMs: 111 } }])
    assert.equal(readout(activity({ ...earlier, measurement }, permits)!).cohort, 'Cohort unknown')
})

test('the same authorized operation identifies its child and reported charge exactly once', async () => {
  const ticket = await example('visible', 73, 1)
  const { context } = ticket
  const child = { ...context, attempt: 'private-child' }
  const steps = [
    { ...header, atMs: 10, inspect: true, charge: { currency: 'USD', amount: '0.20' } },
    { ...header, atMs: 11, trigger: 'retry', charge: 'included', child: {
      context: child, parent: 4, attempt: 7, state: 'returned', notice: 'truncated', consumption: 'unread',
    } },
  ] as const
  const evidence = { context, usageSnapshot: 'private-ledger', steps }
  const once = activity({ ...ticket, evidence }, permits)!
  const report = describe(once)
  assert.match(report, /Parent attempt 4 → child attempt 7 · returned · notice truncated · unread · delivery unknown/)
  assert.match(report, /1 priced · 1 included in parent/)
  assert.match(report, /USD 0.20/)
  assert.doesNotMatch(report, /private|consumed/)
  const again = activity({ ...ticket, evidence, batches: [...ticket.batches, ...ticket.batches] }, permits)
  assert.deepEqual(again, once)
  const denyChild = activity({ ...ticket, evidence }, c => c.attempt !== child.attempt)!
  assert.doesNotMatch(describe(denyChild), /child|included|truncated/)
  const wrong = { ...evidence, context: { ...context, run: 'other' } }
  assert.doesNotMatch(describe(activity({ ...ticket, evidence: wrong }, permits)!), /USD|child/)
})

test('unseen, skipped, manual and ambiguous calls disclose no linked information', async () => {
  const ticket = await example('visible', 73, 1)
  const { context } = ticket
  const log = recordOperations(context, permits, () => 10)
  log.note('claims.skip', 'skipped', 'system')
  await log.call(header, () => 3)
  const steps = [
    { ...header, atMs: 10 },
    { ...header, atMs: 10, key: 'claims.skip', via: null },
    { ...header, atMs: 14, key: 'claims.confirm', trigger: 'human', via: null },
    { ...header, atMs: 10, key: 'missing.step' },
  ] as const
  const evidence = { context, usageSnapshot: 'ledger', steps: steps.map(step => ({ ...step,
    charge: { currency: 'USD', amount: '7' }, inspect: true,
    child: { context: { ...context, attempt: 'other' }, parent: 1, attempt: 2, state: 'queued' as const },
  })) }
  const result = activity({ ...ticket, batches: [...ticket.batches, log.snapshot()!],
    expected: [...expected, 'missing.step'], evidence }, c => { assert.equal(c.attempt, context.attempt); return true })!
  const report = describe(result)
  assert.match(report, /missing.step · unobserved/)
  assert.match(report, /skipped/)
  assert.doesNotMatch(report, /child|queued|USD|notice/)
  assert.equal(result.counts?.called, 3)
})

test('an explicit free call, an unpriced observation and missing evidence remain distinct', async () => {
  const ticket = await example('visible', 73, 1)
  const evidence = { context: ticket.context, usageSnapshot: 'ledger', steps: [
    { ...header, atMs: 10, charge: { currency: 'USD', amount: '0' } },
    { ...header, atMs: 11, trigger: 'retry', charge: 'unpriced' },
  ] } as const
  assert.match(describe(activity({ ...ticket, evidence }, permits)!), /1 priced · 1 unpriced/)
  assert.match(describe(activity({ ...ticket, evidence }, permits)!), /USD 0\b/)
  for (const change of [{ usageSnapshot: '' }, { steps: [] }, { steps: [evidence.steps[0], evidence.steps[0]] }]) {
    const unknown = activity({ ...ticket, evidence: { ...evidence, ...change } }, permits)!
    assert.match(describe(unknown), /Charges unknown/)
    assert.doesNotMatch(describe(unknown), /USD/)
  }
})

async function matchedPair() {
  const before = await example('a', 87, 1), after = await example('b', 72, 0)
  const scope = ['factory', 'private', 'v1'] as const
  const metric = { id: 'delivery/acceptance', version: 1, unit: 'flag' } as const
  function facts(subject: string, verified: number, value: number): Fact[] {
    const mark = (kind: 'created' | 'requested' | 'merged' | 'verified', at: number) =>
      ({ subject, source: subject + kind, scope, occurredMs: at, observedMs: at, kind })
    return [mark('requested', 1), mark('created', 2), mark('merged', 40), mark('verified', verified),
      { ...mark('created', 95), ...metric, kind: 'sample', source: subject + 'quality', value }]
  }
  const unmatched: Fact = { kind: 'created', source: 'new', subject: 'private-unfinished', scope, occurredMs: 2, observedMs: 2 }
  const measurement = freezeMeasurement({ scope, facts: [...facts('a', 87, 1), ...facts('b', 72, 0), unmatched],
    definitions: [metric], fromMs: 0, untilMs: 100, knownAtMs: 100, evidenceDigest: 'private-digest' }, permits)
  assert.ok(typeof measurement === 'object')
  return { current: { ...after, measurement }, baseline: { ...before, measurement }, before, measurement }
}

test('a matched pair from one export reports a faster verification alongside a quality regression', async () => {
  const { current, baseline, before, measurement } = await matchedPair()
  const view = activity(current, permits, baseline)!
  assert.deepEqual(view.comparison, compare(baseline, current, permits))
  assert.match(describe(view), /3 tickets · 2\/3 verified · 1 unmatched/)
  assert.match(describe(view), /1 matched live pair, current minus baseline · verification -15 ms/)
  assert.match(describe(view), /passed → failed · quality regression/)
  assert.doesNotMatch(describe(view), /private|same-kind/)
  assert.equal(activity(current, permits, before)?.comparison, undefined)
  assert.equal(activity(current, c => c.run === 'b', baseline)?.comparison, undefined)
  assert.equal(activity(current, permits, { ...baseline, coverage: 'partial' })?.comparison, undefined)
  assert.deepEqual(activity(current, permits, structuredClone(baseline))?.comparison, view.comparison)
  for (const changed of [
    { knownAtMs: 101 }, { scope: ['factory', 'another', 'v1'] as const },
    { fromMs: 1 }, { untilMs: 99 }, { evidenceDigest: 'different' },
  ]) {
    const receipt = { ...measurement.receipt, ...changed }
    const revised: Ticket = { ...baseline, measurement: { ...measurement, receipt } }
    assert.equal(compare(revised, current, permits), undefined)
    assert.equal(activity(current, permits, revised)?.comparison, undefined)
    assert.match(describe(activity(current, permits, revised)!), /3 unmatched/)
  }
  const damaged = { ...current, measurement: { ...measurement, data: '{}' } }
  assert.equal(activity(damaged, permits, baseline)?.cohort, undefined)
})

test('compare checks both original runs even if a permission callback replaces a context', async () => {
  for (const replaced of ['a', 'b']) {
    const { baseline, current } = await matchedPair()
    let readingCurrent = false, revoked = false
    const result = compare(baseline, current, scope => {
      if (scope.run === 'b' && !readingCurrent) {
        readingCurrent = true
        const ticket = replaced === 'a' ? baseline : current
        ticket.context = { ...ticket.context, run: 'other' }
      }
      if (readingCurrent && (replaced === 'a' || scope.run === 'a')) revoked = true
      return !revoked || scope.run !== replaced
    })
    assert.equal(revoked, true)
    assert.equal(result, undefined, replaced)
  }
})

test('one grant revision covers both tickets, child attempts, charges and the matched count', async () => {
  const { baseline, current } = await matchedPair()
  const { context } = current
  const child = (run: string, attempt: number) => ({ context: { ...context, run }, parent: 1, attempt, state: 'returned' } as const)
  const charge = { currency: 'USD', amount: '1.50' }
  const selected = { ...current, evidence: { context, usageSnapshot: 'private', steps: [
    { ...header, atMs: 10, child: child('left', 2), charge },
    { ...header, atMs: 11, trigger: 'retry' as const, child: child('right', 3), charge },
  ] } }
  const checks: string[] = []
  const held = activity(selected, scope => { checks.push(scope.run); return true }, baseline, () => 'one')!
  assert.match(describe(held), /2 priced/)
  assert.deepEqual(held.comparison, compare(baseline, selected, permits))
  assert.deepEqual(new Set(checks), new Set(['a', 'b', 'left', 'right']))
  // Retire a different scope at the last check of each subject, in both directions.
  for (const [checking, lost] of [
    ['a', 'left'], ['left', 'a'], ['a', 'b'], ['b', 'a'], ['b', 'right'], ['right', 'b'],
    ['right', 'left'], ['left', 'right'],
  ] as const) {
    let revision = 'one', index = 0
    const result = activity(selected, scope => {
      if (index++ === checks.lastIndexOf(checking)) revision = 'two'
      return revision === 'one' || scope.run !== lost
    }, baseline, () => revision)
    assert.equal(revision, 'two')
    assert.equal(result, undefined, checking + ' revoked ' + lost)
  }
})

test('compare discards its result when the final permission check retires the grant', async () => {
  const { baseline, current } = await matchedPair()
  const checks: string[] = []
  const stable = compare(baseline, current, scope => { checks.push(scope.run); return true }, () => 'one')
  assert.equal(stable?.verificationDeltaMs, -15)
  let remaining = checks.length
  assert.equal(compare(baseline, current, () => { remaining--; return true },
    () => remaining === 0 ? 'two' : 'one'), undefined)
  assert.equal(remaining, 0)
  for (const revision of [() => null, () => ' ', () => { throw Error('Grant unavailable') }]) {
    assert.equal(activity(current, permits, baseline, revision), undefined)
    assert.equal(compare(baseline, current, permits, revision), undefined)
  }
})

test('a child read cannot release a revoked baseline comparison or its matched count', async () => {
  const { current, baseline } = await matchedPair()
  const { context } = current
  const child = { context: { ...context, run: 'private-child' }, parent: 1, attempt: 2, state: 'returned' } as const
  const selected = { ...current, evidence: { context, steps: [{ ...header, atMs: 10, child }] } }
  const visible = describe(activity(selected, permits, baseline)!)
  assert.match(visible, /child attempt 2/)
  assert.match(visible, /1 unmatched/)
  assert.match(visible, /verification -15 ms/)
  for (const relabel of [false, true]) {
    const prior = structuredClone(baseline)
    let revoked = false
    const result = activity(selected, scope => {
      if (scope.run === child.context.run && !revoked) {
        revoked = true
        if (relabel) prior.context.run = 'other'
      }
      return !revoked || scope.run !== baseline.context.run
    }, prior)
    assert.equal(revoked, true)
    assert.equal(result, undefined, 'Loss of comparison access retires the entire reading')
  }
})

test('a child read cannot transfer the selected ticket to another run’s grant', async () => {
  const { current, baseline } = await matchedPair()
  const { context } = current
  const child = { context: { ...context, run: 'private-child' }, parent: 1, attempt: 2, state: 'returned' } as const
  for (const replace of [true, false]) {
    const selected = structuredClone({ ...current, evidence: { context, steps: [{ ...header, atMs: 10, child }] } })
    let revoked = false
    const result = activity(selected, scope => {
      if (scope.run === child.context.run && !revoked) {
        revoked = true
        if (replace) selected.context = { ...context, run: 'other' }
        else selected.context.run = 'other'
      }
      return !revoked || scope.run !== context.run
    }, baseline)
    assert.equal(revoked, true)
    assert.equal(result, undefined, 'A grant for another run cannot release the selected ticket')
  }
})

test('dispatch, observed start, return, consumption and delivery are separate facts', async () => {
  const ticket = await example('parent', 90, 1)
  const { context } = ticket
  const child = { context: { ...context, run: 'private-child' }, parent: 2, attempt: 3 }
  const read = (fields: Omit<NonNullable<Evidence['child']>, keyof typeof child>) =>
    describe(activity({ ...ticket, evidence: { context, steps: [
      { ...header, atMs: 10, child: { ...child, ...fields } },
    ] } }, permits)!)
  for (const state of ['queued', 'started', 'failed', 'unknown'] as const) {
    const waiting = read({ state, notice: 'intact', consumption: 'consumed', delivery: 'verified' })
    assert.match(waiting, new RegExp('child attempt 3 · ' + state + ' · delivery unknown'))
    assert.doesNotMatch(waiting, /consumed|intact|delivery verified/)
  }
  assert.match(read({ state: 'returned' }), /notice unknown · consumption unknown · delivery unknown/)
  assert.match(read({ state: 'returned', notice: 'intact', consumption: 'consumed', delivery: 'verified' }),
    /notice intact · consumed · delivery verified/)
  assert.match(read({ state: 'returned', notice: 'truncated', consumption: 'consumed' }),
    /notice truncated · consumption unknown · delivery unknown/)
  assert.match(read({ state: 'returned', startedMs: 40, returnedMs: 65 }),
    /started 1970-01-01T00:00:00.040Z · returned 1970-01-01T00:00:00.065Z/)
  assert.doesNotMatch(read({ state: 'queued', startedMs: 40, returnedMs: 65 }), /040Z|065Z/)
})

test('loss of a child grant during projection retires the relationship, charges and cohort together', async () => {
  const ticket = await example('parent', 90, 1)
  const { context } = ticket
  const child = { context: { ...context, attempt: 'private-child' }, parent: 1, attempt: 2, state: 'returned' } as const
  const evidence = { context, usageSnapshot: 'private-usage', steps: [
    { ...header, atMs: 10, child, inspect: true, charge: { currency: 'USD', amount: '1.31' } },
  ] }
  const selected = { ...ticket, evidence }
  assert.match(describe(activity(selected, permits)!), /child attempt 2.*USD 1.31/)
  let grants = 0
  assert.equal(activity(selected, c => c.attempt !== child.context.attempt || ++grants === 1), undefined)
  let linked = false, revoked = false
  const lostAfterParent = activity(selected, c => {
    if (c.attempt === child.context.attempt) {
      linked = true
      return !revoked
    }
    if (linked) revoked = true
    return true
  })
  assert.equal(lostAfterParent, undefined)
  assert.doesNotMatch(describe(activity(selected, c => c.attempt !== child.context.attempt)!), /child|USD/)
})

test('retries retain separate operations while one child has one observed charge per usage snapshot', async () => {
  const ticket = await example('parent', 90, 1)
  const { context } = ticket
  const child = { context: { ...context, run: 'private-run', attempt: 'child' }, parent: 1, attempt: 2, state: 'returned' } as const
  const charge = { currency: 'USD', amount: '0.75' }
  const first = { ...header, atMs: 10, child, charge }
  const retry = { ...header, trigger: 'retry', atMs: 11, child: structuredClone(child), charge } as const
  const report = (steps: Evidence[]) => activity({ ...ticket, batches: [...ticket.batches, ...ticket.batches],
    evidence: { context, usageSnapshot: 'private-usage', steps } }, permits)!
  const once = report([first, retry])
  assert.equal(once.counts?.called, 2)
  assert.equal(once.counts?.retries, 1)
  assert.equal(describe(once).match(/USD 0\.75/g)?.length, 1)
  assert.match(describe(once), /1 priced · 1 repeated child link/)
  for (const charge of ['included', 'unpriced'] as const) {
    const linked = report([{ ...first, charge }, { ...retry, charge }])
    assert.match(describe(linked), /1 (?:included in parent|unpriced) · 1 repeated child link/)
  }
  assert.deepEqual(report([retry, first]), once)
  assert.doesNotMatch(describe(report([first, { ...retry, charge: { ...charge, amount: '0.80' } }])), /USD|priced/)
  const distinct = { ...child, context: { ...child.context, attempt: 'different' }, attempt: 3 }
  assert.match(describe(report([first, { ...retry, child: distinct }])), /2 priced/)
  const free = { ...charge, amount: '0' }
  assert.equal(describe(report([{ ...first, charge: free }, { ...retry, charge: free }])).match(/USD 0\b/g)?.length, 1)
})

test('equal amounts of one child agree in any spelling, and everything else stays apart', async () => {
  const ticket = await example('parent', 90, 1)
  const { context } = ticket
  const child = { context: { ...context, run: 'private-run', attempt: 'child' }, parent: 1, attempt: 2, state: 'returned' } as const
  type Charge = Evidence['charge']
  const usd = (amount: string) => ({ currency: 'USD', amount })
  // The last argument changes the order of the evidence and repeats each record, as a mirror does. Neither may change the reading.
  function read(first: Charge, retry: Charge, mirrored = false) {
    const steps: Evidence[] = [{ ...header, atMs: 10, child, charge: first }, { ...header, trigger: 'retry', atMs: 11, child: structuredClone(child), charge: retry }]
    const { batches } = ticket
    const view = activity({ ...ticket, batches: mirrored ? [...batches, ...batches] : batches,
      evidence: { context, usageSnapshot: 'private-usage', steps: mirrored ? steps.reverse() : steps } }, permits)!
    assert.deepEqual([view.counts?.called, view.counts?.retries], [2, 1])
    // The third step is a manual note and never has a charge.
    return { charges: readout(view).charges, usage: view.notes.slice(0, 2).map(note => note?.usage) }
  }
  const one = 'Reported charges · 1 priced · 1 repeated child link', unknown = 'Charges unknown'
  const rows: [Charge, Charge, string, (string | undefined)[]][] = [
    // The spelling of the first call is shown.
    [usd('0.7500'), usd('0.75'), one, ['USD 0.7500', 'same child']],
    [usd('0.75'), usd('0.7500'), one, ['USD 0.75', 'same child']],
    [usd('0'), usd('0.00'), one, ['USD 0', 'same child']],
    [usd('0.00'), usd('0'), one, ['USD 0.00', 'same child']],
    [usd('10'), usd('10.0'), one, ['USD 10', 'same child']],
    // Binary floating point cannot tell these two apart.
    [usd('0.75000000000000001'), usd('0.75'), unknown, [undefined, undefined]],
    [usd('9007199254740993'), usd('9007199254740992.0'), unknown, [undefined, undefined]],
    [usd('10'), usd('1.0'), unknown, [undefined, undefined]],
    [usd('0.75'), { currency: 'EUR', amount: '0.75' }, unknown, [undefined, undefined]],
    [usd('0'), { currency: 'EUR', amount: '0.00' }, unknown, [undefined, undefined]],
    // A known zero is a price. No price, usage of the parent and no record are not.
    [usd('0'), 'unpriced', unknown, [undefined, undefined]],
    [usd('0.00'), 'included', unknown, [undefined, undefined]],
    ['unpriced', 'included', unknown, [undefined, undefined]],
    ['unpriced', 'unpriced', 'Reported charges · 1 unpriced · 1 repeated child link', ['unpriced', 'same child']],
    ['included', 'included', 'Reported charges · 1 included in parent · 1 repeated child link', ['included in parent', 'same child']],
    [usd('0.7500'), undefined, 'Reported charges · 1 priced · 1 unknown', ['USD 0.7500', undefined]],
    [undefined, usd('0.00'), 'Reported charges · 1 priced · 1 unknown', [undefined, 'USD 0.00']],
    [undefined, undefined, unknown, [undefined, undefined]],
    // An amount that is not a plain decimal is no record.
    [usd('0.75'), usd('.75'), 'Reported charges · 1 priced · 1 unknown', ['USD 0.75', undefined]],
  ]
  for (const [first, retry, charges, usage] of rows) for (const mirrored of [false, true])
    assert.deepEqual(read(first, retry, mirrored), { charges, usage }, JSON.stringify([first, retry, mirrored]))
})

test('every record of one child counts, its charge is read once, and the notes carry only public fields', async () => {
  const context = { project: 'private', run: 'parent', attempt: 'original', mode: 'live' } as const satisfies Context
  let time = 10
  const log = recordOperations(context, permits, () => time++)
  for (const trigger of ['agent', 'retry', 'retry'] as const) await log.call({ ...header, trigger }, () => 'same child')
  const batch = log.snapshot()!, child = { context: { ...context, run: 'private-run' }, parent: 1, attempt: 2, state: 'returned' } as const
  function read(amounts: string[], during = (_check: number, _charges: { currency: string, amount: string }[]) => {}) {
    const charges = amounts.map(amount => ({ currency: 'USD', amount }))
    const calls = batch.events.filter(({ outcome }) => outcome === 'running')
    let checks = 0
    const view = activity({ context, batches: [batch], expected: [header.key], coverage: 'complete', evidence: { context, usageSnapshot: 'private-usage',
      steps: calls.map(({ key, atMs, trigger, via }, i) => ({ key, atMs, trigger, via, child, charge: charges[i] })) } }, scope => {
      if (scope.run === child.context.run) during(++checks, charges)
      return true
    })!
    assert.deepEqual([view.counts?.called, view.counts?.retries], [3, 2])
    for (const note of view.notes) assert.deepEqual(Object.keys(note!).sort(), ['inspect', 'recovered', 'relation', 'usage'])
    return view.notes.map(note => note!.usage)
  }
  assert.deepEqual(read(['0.75', '0.750', '0.7500']), ['USD 0.75', 'same child', 'same child'])
  for (const amounts of [['0.75', '0.750', '0.80'], ['0.75', '0.80', '0.750'], ['0.80', '0.75', '0.750']])
    assert.deepEqual(read(amounts), [undefined, undefined, undefined], amounts.join(' '))
  // The host changes the first charge while the second child is checked. The value that was read first stays.
  const changed = read(['0.75', '0.750', '0.7500'], (check, charges) => { if (check === 2) charges[0]!.amount = '0.80' })
  assert.deepEqual(changed, ['USD 0.75', 'same child', 'same child'])
})
