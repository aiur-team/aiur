import assert from 'node:assert/strict'
import test from 'node:test'
import { freezeMeasurement, type Fact } from '../src/measure.ts'
import { analyzeOrder } from '../../group-build-order/planner/analyzeOrder.ts'
import { recordOperations, type Context } from '../../group-telemetry/examples/invocations.mts'
import { activity, compare, describe, type Ticket } from './activity.mts'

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
