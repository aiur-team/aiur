import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { analyzeOrder } from '../group-build-order/planner/analyzeOrder.ts'
import { recordOperations } from '../group-telemetry/examples/invocations.mts'
import { activity, describe, readout, type Ticket } from '../group-delivery/examples/activity.mts'
import { applyMeasurement, assignAttempt, usage } from '../group-usage/events.ts'
import { activitySnapshot } from './examples/build/activity.mts'
import { selectActivity, type ActivityHost } from './src/build-ticket-activity.ts'

async function fixture() {
  const selection = {
    key: { project: 'sample', repository: 'repo', ticket: '023', generation: 'second' },
    viewer: { actor: 'Ada', account: 'private', grant: 'one', grantRevision: 'current', instance: 'west' },
    revision: 5, attempt: 'original',
  }
  const context = { project: 'sample', run: 'private-build', attempt: 'original', ticket: '023', target: 'v1', mode: 'fixture' } as const
  const permits = (c: { run: string }) => c.run === context.run
  let at = 100
  const log = recordOperations(context, permits, () => ++at)
  const header = { key: 'build-order.analyzeOrder', via: 'library', trigger: 'agent' } as const
  const result = await log.call(header, () => analyzeOrder({
    revision: 'one', gates: [], tickets: [{ id: 'B' }, { id: 'A' }],
    edges: [{ from: 'B', to: 'A', kind: 'depends_on' }],
  }), plan => plan.ok ? 'passed' : 'failed')
  assert.ok(result.ok)
  assert.deepEqual(result.waves, [['A'], ['B']])
  const batch = log.snapshot()!
  const ticket: Ticket = { context, expected: [header.key, 'claims.confirm'], coverage: 'complete',
    batches: [batch, batch], evidence: { context, steps: [{ ...header, atMs: 101, inspect: true }] } }
  const controller = new AbortController()
  const slot = { ...structuredClone(selection), signal: controller.signal, current: () => true }
  const snapshot = activitySnapshot(selection, ticket, permits)!
  const host: ActivityHost = { current: () => true, read: () => snapshot }
  return { ticket, permits, selection, controller, slot, snapshot, host }
}

test('Build and CLI receive one authorized planner call, with no private records', async () => {
  const { ticket, permits, slot, host } = await fixture()
  const expected = activity(ticket, permits)!
  const selected = selectActivity(slot, host)!
  assert.deepEqual(selected.report, readout(expected))
  assert.match(describe(expected), /1 observed call/)
  assert.equal(selected.report.operations.length, 1)
  assert.equal(selected.report.operations[0]?.key, 'build-order.analyzeOrder')
  assert.deepEqual(selected.report.unseen, ['claims.confirm'])
  assert.doesNotMatch(JSON.stringify(selected.report), /private|Ada|original|epoch|atMs|batch|revision|023/)
})

test('wrong ticket, opening, attempt, grant or reader has no report and no workflow link', async () => {
  const { ticket, permits, slot, selection, snapshot, host } = await fixture()
  assert.equal(activitySnapshot(selection, ticket, () => false), null)
  for (const change of [{ project: 'other' }, { ticket: '23' }, { attempt: 'new' }]) {
    const context = { ...ticket.context, ...change }
    const batches = ticket.batches.map(batch => ({ ...batch, context }))
    assert.equal(activitySnapshot(selection, { ...ticket, context, batches }, permits), null)
  }
  for (const change of [
    { key: { ...slot.key, generation: 'first' } }, { key: { ...slot.key, ticket: '23' } },
    { key: { ...slot.key, repository: 'other' } }, { key: { ...slot.key, project: 'elsewhere' } },
    { viewer: { ...slot.viewer, actor: 'other' } }, { viewer: { ...slot.viewer, account: 'elsewhere' } },
    { viewer: { ...slot.viewer, grantRevision: 'expired' } }, { viewer: { ...slot.viewer, instance: 'east' } },
    { viewer: { ...slot.viewer, grant: 'different' } }, { revision: 6 }, { attempt: 'retry' },
  ]) {
    host.read = () => ({ ...snapshot, selection: { ...selection, ...change } })
    assert.equal(selectActivity(slot, host), undefined)
  }
  let reads = 0
  host.read = () => { reads++; return snapshot }
  assert.equal(selectActivity({ ...slot, attempt: undefined }, host), undefined)
  assert.equal(selectActivity({ ...slot, current: () => false }, host), undefined)
  assert.equal(selectActivity(slot, { ...host, current: () => false }), undefined)
  assert.equal(reads, 0)
})

test('a saved selection and inspection cannot outlive the current grant or revision', async () => {
  const { slot, host, snapshot, controller } = await fixture()
  const visits: number[] = []
  host.inspect = (_, index) => visits.push(index)
  const selected = selectActivity(slot, host)!
  assert.equal(selected.inspect(1), false)
  assert.equal(selected.inspect(0), true)
  host.current = () => false
  assert.equal(selected.inspect(0), false)
  host.current = () => true
  assert.equal(selected.current(), false)
  const next = selectActivity(slot, host)!
  snapshot.report.operations[0]!.inspect = false
  assert.equal(next.report.operations[0]?.inspect, true, 'The rendered revision must keep its own immutable data')
  controller.abort()
  assert.equal(next.inspect(0), false)
  assert.deepEqual(visits, [0])
})

test('a scope change during read, malformed report or absent local source leaves the ordinary ticket alone', async () => {
  const { slot, host, snapshot } = await fixture()
  for (const read of [() => null, () => { throw Error('Access lost') },
    () => ({ ...snapshot, report: null! }), () => { slot.viewer.grant = 'revoked'; return snapshot }])
    assert.equal(selectActivity(slot, { ...host, read }), undefined)
})

test('one operation with an exclusive Usage Ledger assignment displays only the reported historical charge', async t => {
  const { ticket, permits, selection } = await fixture()
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const { context } = ticket
  const owner = { project: context.project, run: context.run, attempt: context.attempt, provider: 'private-route' }
  assert.equal(typeof assignAttempt({ ...owner, ticket: context.ticket!, version: 1, model: null }, db), 'object')
  const event = { ...owner, kind: 'event', epoch: 1, event: 1, version: 1, stream: 'private-stream',
    account: 'private-account', amount: 105, unit: 'charge.USD.3' } as const
  const saved = applyMeasurement(event, db)
  assert.ok(typeof saved === 'object')
  assert.equal(typeof applyMeasurement(event, db), 'object')
  const query = { project: context.project, ticket: context.ticket!, snapshot: saved.snapshot, rateRevision: 'none' }
  const ledger = { db, permits: (project: string) => project === context.project }
  const result = usage.ticketCosts(query, ledger, () => undefined)
  assert.ok(typeof result === 'object')
  const [only] = result.attempts
  assert.equal(only!.reported?.USD, '0.105')
  const evidence = { ...ticket.evidence!, usageSnapshot: result.snapshot, steps: [
    { ...ticket.evidence!.steps[0]!, charge: { currency: 'USD', amount: only!.reported!.USD } },
  ] }
  const held = activitySnapshot(selection, { ...ticket, evidence }, permits)!
  assert.equal(held.report.operations[0]?.detail, 'USD 0.105')
  assert.equal(held.report.charges, 'Reported charges · 1 priced')
  assert.doesNotMatch(JSON.stringify(held.report), /private|estimate|snapshot|usageRef/)
})

test('permission checks cannot relabel the original ticket, viewer or attempt', async () => {
  const { selection, ticket } = await fixture()
  for (const change of [
    { key: { ticket: 'other' } }, { key: { project: 'other' } }, { key: { repository: 'other' } },
    { key: { generation: 'other' } }, { viewer: { actor: 'other' } }, { viewer: { account: 'other' } },
    { viewer: { instance: 'other' } }, { viewer: { grant: 'other' } }, { viewer: { grantRevision: 'other' } },
    { revision: 6 }, { attempt: 'other' },
  ]) {
    const selected = structuredClone(selection)
    const result = activitySnapshot(selected, ticket, () => {
      if ('key' in change) Object.assign(selected.key, change.key)
      else if ('viewer' in change) Object.assign(selected.viewer, change.viewer)
      else Object.assign(selected, change)
      return true
    })
    assert.equal(result, null, JSON.stringify(change))
  }
  const selected = structuredClone(selection)
  let checks = 0
  const restored = activitySnapshot(selected, ticket, () => {
    selected.viewer.grant = ++checks === 1 ? 'revoked' : selection.viewer.grant
    return true
  })
  assert.equal(restored, null, 'A retired grant must not be revived by a later callback')
  const original = activitySnapshot(selection, ticket, () => true)!
  selection.viewer.grant = 'expired'
  selection.key.ticket = 'other'
  assert.equal(original.selection.viewer.grant, 'one')
  assert.equal(original.selection.key.ticket, '023')
})

test('the trusted adapter discards a report when the host grant revision changes', async () => {
  const { selection, ticket, snapshot, permits } = await fixture()
  let revision = 'one'
  const readRevision = () => revision
  assert.deepEqual(activitySnapshot(selection, ticket, permits, undefined, readRevision), snapshot)
  assert.equal(activitySnapshot(selection, ticket, () => {
    revision = 'two'
    return true
  }, undefined, readRevision), null)
})

test('a saved view requires current authorization and never opens workflow steps', async () => {
  const { slot, host, controller } = await fixture()
  const saved = { ...slot, current: () => false, saved: () => true }
  let allowed = true
  host.current = () => allowed
  host.inspect = () => assert.fail('Saved evidence cannot open a workflow step')
  const view = selectActivity(saved, host)
  assert.ok(view)
  assert.equal(view.inspect(0), false)
  assert.equal(view.report.operations.length, 1)
  allowed = false
  assert.equal(view.current(), false)
  assert.equal(selectActivity(saved, host), undefined)
  allowed = true
  assert.equal(view.current(), false)
  const reopened = selectActivity(saved, host)!
  controller.abort()
  assert.equal(reopened.current(), false)
})
