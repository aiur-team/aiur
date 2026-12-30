import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { coverOutcome, recordOutcomes, releaseOutcome } from '@aiur/group-intake/outcomes'
import { checkPickup } from '@aiur/group-intake/pickup'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

const project = 'editor', actor = 'agent', grant = 'g1'
const step = { workKey: 'undo', needs: ['restore a brush stroke'] }
const message = {
  project, source: 'creator', revision: 1, by: 'writer', atMs: 1, text: 'Private example. Is it safe?',
  pieces: [
    { kind: 'outcome', part: 'undo', quote: 'Private example.', summary: 'Undo', check: 'Stroke returns', steps: [step] },
    { kind: 'question', part: 'question', quote: 'Is it safe?' },
  ],
}

// The disposable host serializes one project. Intake owns the link and Work Claims owns the lease.
function open(state, afterResolve) {
  const next = () => String(++state.serial)
  const outcomes = { transact: (scope, apply) => apply(state.ledger, {
    ms: 20, access: scope === project ? state.access : 'denied', wording: false, release: true, next,
  }) }
  const store = { transact: (scope, apply) => {
    assert.equal(scope, project)
    const working = structuredClone(state.tracker)
    const result = apply(working, { access: state.access, grant: state.grant, ms: state.now ?? 30, next,
      canReceive: () => null, idle: () => null, recorded: () => null })
    state.tracker = working
    return result
  } }
  const tracker = intakeTracker(store, {
    claim: input => claim(input, { transact: (scope, apply) =>
      store.transact(scope, (data, now) => apply(data.claims, now.ms)) }),
    commit: commitEffect, close: closeIfCurrent,
  }, { id: actor, grant })
  const desk = {
    tracker: {
      ...tracker,
      async create(...args) {
        const result = await tracker.create(...args)
        state.sends++
        if (state.sends === 1) {
          state.offline = true
          throw Error('reply lost')
        }
        return result
      },
      async resolve(...args) {
        if (state.offline) return 'unknown'
        const found = await tracker.resolve(...args)
        afterResolve?.(found)
        return found
      },
    },
    tell: tracker.tell, grant: (who, scope) => scope === project && who === actor ? 1 : undefined,
    approve: async () => true, covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)),
  }
  function reserve(plan, login, lose = false) {
    let reason = 'denied'
    const op = JSON.stringify(['reserve', login, plan.reservation, plan.ref, plan.version, plan.workKey, plan.ticket,
      plan.generation, plan.revision, plan.grant])
    const result = claim({ repoId: project, workKey: plan.ticket, scopes: ['work ' + plan.ticket],
      holder: login, expectedGeneration: plan.expectedGeneration, op, action: 'acquire', ttlMs: 60_000 }, {
      transact: (scope, decide) => store.transact(scope, (data, now) => {
        if (now.access !== 'publish') {
          if (now.access === 'unknown') reason = 'unavailable'
          return 'lost'
        }
        const ticket = data.keys.get(JSON.stringify([scope, plan.workKey]))
        const current = data.tickets.get(ticket)
        const link = current && { ...current, ticket, project: scope, workKey: plan.workKey, complete: !state.offline }
        reason = checkPickup(plan, { project: scope, actor: login, access: now.access, grant: now.grant,
          ledger: state.ledger, complete: true, link })
        if (reason !== 'ready') return 'lost'
        if (current.held) { reason = 'held'; return 'lost' }
        return decide(data.claims, now.ms)
      }),
    })
    if (lose) throw Error('reply lost')
    return { reason, result }
  }
  function pin(workKeys) {
    return store.transact(project, (data, now) => {
      const pins = new Map()
      if (now.access !== 'publish' || now.grant !== grant || state.offline) return pins
      for (const workKey of workKeys) {
        const ticket = data.keys.get(JSON.stringify([project, workKey]))
        const row = data.tickets.get(ticket)
        if (!row?.open) continue
        const expectedGeneration = data.claims.leases.get(ticket)?.generation ?? '0'
        pins.set(workKey, { ticket, generation: row.generation, revision: row.revision,
          expectedGeneration, reservation: now.next() })
      }
      return pins
    })
  }
  return { outcomes, reserve, pin, cover: id => coverOutcome({ project, actor, ...id }, outcomes, desk) }
}

// Bind only already-open targets before confirming. A later search for a sibling cannot add a pin.
async function confirm(state, id, workKeys, afterResolve) {
  const host = open(state, afterResolve), targets = host.pin(workKeys)
  const coverage = await host.cover(id)
  function planFor(workKey) {
    if (coverage.kind !== 'covered' && !coverage.ready?.includes(workKey)) return
    const ticket = coverage.outcome.steps.find(row => row.workKey === workKey)?.ticket
    const pin = targets.get(workKey)
    if (pin && pin.ticket === ticket) return { ...id, actor, grant, project, ...pin, workKey }
  }
  return { coverage, planFor }
}

test('one creator ticket and one reservation even when both replies are lost', async () => {
  const state = {
    serial: 0, access: 'publish', grant, sends: 0, offline: false,
    ledger: { messages: new Map(), outcomes: new Map() },
    tracker: { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(),
      claims: { leases: new Map(), receipts: new Map() } },
  }
  const first = open(state)
  const recorded = recordOutcomes(message, first.outcomes)
  assert.equal(recorded.kind, 'saved')
  assert.equal(recorded.outcomes.length, 1)
  const { ref, version } = recorded.outcomes[0], id = { ref, version }
  const { summary, check, steps } = message.pieces[0]
  assert.equal(releaseOutcome({ ...id, project, by: actor, summary, check, steps }, first.outcomes).kind, 'released')
  assert.equal((await first.cover(id)).kind, 'pending')
  assert.equal(state.tracker.tickets.size, 1)
  const recovered = deserialize(serialize(state))
  recovered.offline = false
  await checkSeparateLookups(structuredClone(recovered))
  const host = open(recovered)
  const { coverage, planFor } = await confirm(recovered, id, [step.workKey])
  assert.equal(coverage.kind, 'covered')
  const ticket = coverage.outcome.steps[0].ticket
  assert.equal(recovered.sends, 1)
  assert.equal(recovered.tracker.tickets.size, 1)
  for (const field of ['generation', 'revision']) {
    const current = structuredClone(recovered)
    current.tracker.tickets.get(ticket)[field] = 'changed before the plan'
    const candidate = planFor(step.workKey)
    assert.deepEqual(open(current).reserve(candidate, actor), { reason: 'changed', result: 'lost' })
  }
  const plan = planFor(step.workKey)
  assert.equal(planFor('not covered'), undefined)

  const expected = { withdraw: 'changed', reopen: 'changed', access: 'denied', grant: 'denied',
    unreadable: 'unavailable', unknown: 'unavailable', missing: 'unavailable', hold: 'held' }
  for (const [change, reason] of Object.entries(expected)) {
    const current = structuredClone(recovered), other = open(current)
    if (change === 'withdraw') {
      const withdrawn = { ...message, revision: 2, pieces: [
        { kind: 'withdrawal', part: 'undo', quote: 'Withdraw it.' },
      ], text: 'Withdraw it.' }
      assert.equal(recordOutcomes(withdrawn, other.outcomes).kind, 'saved')
    }
    if (change === 'hold') current.tracker.tickets.get(ticket).held = true
    if (change === 'reopen') current.tracker.tickets.get(ticket).generation = 'new'
    if (change === 'access') current.access = 'history'
    if (change === 'unreadable') current.access = 'unknown'
    if (change === 'grant') current.grant = 'g2'
    if (change === 'unknown') current.offline = true
    if (change === 'missing') current.tracker.keys.clear()
    const before = structuredClone(current)
    assert.equal(coverage.kind, 'covered')
    assert.deepEqual(other.reserve(plan, actor), { result: 'lost', reason }, change)
    assert.deepEqual(current, before, change)
  }
  assert.throws(() => host.reserve(plan, actor, true), /reply lost/)
  const restored = deserialize(serialize(recovered)), second = open(restored)
  const reply = second.reserve(plan, actor)
  assert.deepEqual(reply, { reason: 'ready', result: { generation: '1', expiresAtMs: 60_030 } })
  assert.deepEqual(second.reserve({ ...plan, actor: 'peer' }, 'peer'), { reason: 'ready', result: 'lost' })
  const leases = restored.tracker.claims.leases
  assert.equal(leases.get(ticket).holder, actor)
  assert.equal([...leases.values()].filter(x => x.expiresAtMs > 30).length, 1)
  assert.equal(restored.sends, 1)
  assert.ok(!JSON.stringify([reply, plan]).includes('Private example'))

  // A second item for the same worker needs its own operation, even during recovery.
  const redo = { workKey: 'redo', needs: ['reapply a brush stroke'] }
  const piece = { kind: 'outcome', part: 'redo', quote: 'Redo.', summary: 'Redo',
    check: 'Stroke reapplied', steps: [redo] }
  const extra = recordOutcomes({ ...message, source: 'creator-2', text: piece.quote, pieces: [piece] }, second.outcomes)
  assert.equal(extra.kind, 'saved')
  const outcome = extra.outcomes[0], next = { ref: outcome.ref, version: outcome.version }
  assert.equal(releaseOutcome({ ...next, project, by: actor, summary: piece.summary, check: piece.check,
    steps: piece.steps }, second.outcomes).kind, 'released')
  assert.equal((await second.cover(next)).kind, 'covered')
  const confirmed = await confirm(restored, next, [redo.workKey]), another = confirmed.planFor(redo.workKey)
  assert.notEqual(another.ticket, ticket)
  assert.deepEqual(second.reserve(another, actor), reply)
  assert.deepEqual(second.reserve(plan, actor), reply)
  const active = restored.tracker.claims.leases
  assert.equal(active.get(another.ticket).holder, actor)
  assert.equal(active.get(ticket).holder, actor)
  assert.equal(restored.sends, 2)

  // A replay is a historical answer. Only a new reservation can take the next generation.
  restored.now = reply.result.expiresAtMs
  const resumed = (await confirm(restored, id, [step.workKey])).planFor(step.workKey)
  assert.notEqual(resumed.reservation, plan.reservation)
  assert.equal(resumed.expectedGeneration, reply.result.generation)
  const successor = second.reserve(resumed, actor)
  assert.deepEqual(successor, { reason: 'ready', result: { generation: '2', expiresAtMs: 120_030 } })
  assert.deepEqual(second.reserve(plan, actor), reply)
  assert.equal(restored.tracker.claims.leases.get(ticket).generation, '2')
})

async function checkPartial(state, id) {
  const host = open(state)
  const before = await confirm(state, id, ['first', 'second'])
  const old = before.planFor('first')
  const piece = { ...message.pieces[0], part: 'cancel', quote: 'Skip the first step.', steps: [
    { workKey: 'without', needs: ['only the second'], conflicts: [{ of: id.ref, workKey: 'first' }] },
  ] }
  const dispute = recordOutcomes({ ...message, source: 'objection', text: piece.quote, pieces: [piece] }, host.outcomes)
  assert.equal(dispute.kind, 'saved')
  assert.deepEqual(host.reserve(old, actor), { reason: 'conflict', result: 'lost' })
  const current = await confirm(state, id, ['first', 'second'])
  assert.equal(current.coverage.kind, 'conflict')
  assert.deepEqual(current.coverage.ready, ['second'])
  assert.equal(current.planFor('first'), undefined)
  assert.equal(host.reserve(current.planFor('second'), actor).result.generation, '1')
}

async function checkSeparateLookups(state) {
  const steps = ['first', 'second'].map(workKey => ({ workKey, needs: [workKey] }))
  const piece = { ...message.pieces[0], steps }
  const host = open(state)
  const extra = recordOutcomes({ ...message, source: 'two changes', text: piece.quote, pieces: [piece] }, host.outcomes)
  assert.equal(extra.kind, 'saved')
  const { ref, version } = extra.outcomes[0], id = { ref, version }
  assert.equal(releaseOutcome({ ...id, project, by: actor, summary: piece.summary, check: piece.check,
    steps }, host.outcomes).kind, 'released')
  const made = await confirm(state, id, ['first', 'second'])
  assert.equal(made.coverage.kind, 'covered')
  assert.equal(made.planFor('first'), undefined)
  await checkPartial(structuredClone(state), id)
  const previous = made.coverage.outcome.steps[0].ticket
  state.tracker.tickets.get(previous).open = false
  const confirmed = await confirm(state, id, ['first', 'second'], found => {
    if (found?.ref !== previous || !found.done) return
    Object.assign(state.tracker.tickets.get(previous), { open: true, generation: 'reopened', revision: 'edited' })
  })
  assert.equal(confirmed.coverage.kind, 'covered')
  assert.equal(state.tracker.tickets.get(previous).generation, 'reopened')
  assert.equal(confirmed.planFor('first'), undefined)
  assert.equal(host.reserve(confirmed.planFor('second'), actor).result.generation, '1')
  const again = await confirm(state, id, ['first'])
  assert.equal(again.planFor('first').generation, 'reopened')
}
