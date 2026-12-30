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
function open(state) {
  const next = () => String(++state.serial)
  const outcomes = { transact: (scope, apply) => apply(state.ledger, {
    ms: 20, access: scope === project ? state.access : 'denied', wording: false, release: true, next,
  }) }
  const store = { transact: (scope, apply) => {
    assert.equal(scope, project)
    const working = structuredClone(state.tracker)
    const result = apply(working, { access: state.access, grant: state.grant, ms: 30, next,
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
      resolve: (...args) => state.offline ? Promise.resolve('unknown') : tracker.resolve(...args),
    },
    tell: tracker.tell, grant: (who, scope) => scope === project && who === actor ? 1 : undefined,
    approve: async () => true, covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)),
  }
  function reserve(plan, login, lose = false) {
    let reason
    const result = claim({ repoId: project, workKey: plan.ticket, scopes: ['work ' + plan.ticket],
      holder: login, expectedGeneration: '0', op: 'reserve/' + login, action: 'acquire', ttlMs: 60_000 }, {
      transact: (scope, decide) => store.transact(scope, (data, now) => {
        if (now.access !== 'publish') return 'lost'
        const ticket = data.keys.get(JSON.stringify([scope, plan.workKey]))
        const current = data.tickets.get(ticket)
        const link = current && { ...current, ticket, project: scope, workKey: plan.workKey, complete: !state.offline }
        reason = checkPickup(plan, { project: scope, actor: login, access: now.access, grant: now.grant,
          ledger: state.ledger, complete: true, link })
        if (reason !== 'ready' || current.held) return 'lost'
        return decide(data.claims, now.ms)
      }),
    })
    if (lose) throw Error('reply lost')
    return { reason, result }
  }
  return { outcomes, reserve, cover: id => coverOutcome({ project, actor, ...id }, outcomes, desk) }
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
  const host = open(recovered)
  const coverage = await host.cover(id)
  assert.equal(coverage.kind, 'covered')
  const ticket = coverage.outcome.steps[0].ticket
  assert.equal(recovered.sends, 1)
  assert.equal(recovered.tracker.tickets.size, 1)
  const { generation, revision } = recovered.tracker.tickets.get(ticket)
  const plan = { ...id, actor, grant, project, generation, revision, ticket, workKey: step.workKey }

  for (const change of ['withdraw', 'reopen', 'access', 'grant', 'unknown', 'missing']) {
    const current = structuredClone(recovered), other = open(current)
    if (change === 'withdraw') {
      const withdrawn = { ...message, revision: 2, pieces: [
        { kind: 'withdrawal', part: 'undo', quote: 'Withdraw it.' },
      ], text: 'Withdraw it.' }
      assert.equal(recordOutcomes(withdrawn, other.outcomes).kind, 'saved')
    }
    if (change === 'reopen') current.tracker.tickets.get(ticket).generation = 'new'
    if (change === 'access') current.access = 'history'
    if (change === 'grant') current.grant = 'g2'
    if (change === 'unknown') current.offline = true
    if (change === 'missing') current.tracker.keys.clear()
    const before = structuredClone(current)
    assert.equal(coverage.kind, 'covered')
    assert.equal(other.reserve(plan, actor).result, 'lost', change)
    assert.deepEqual(current, before, change)
  }
  assert.throws(() => host.reserve(plan, actor, true), /reply lost/)
  const restored = deserialize(serialize(recovered)), second = open(restored)
  const reply = second.reserve(plan, actor)
  assert.deepEqual(reply, { reason: 'ready', result: { generation: '1', expiresAtMs: 60_030 } })
  assert.equal(second.reserve({ ...plan, actor: 'peer' }, 'peer').result, 'lost')
  const leases = restored.tracker.claims.leases
  assert.equal(leases.get(ticket).holder, actor)
  assert.equal([...leases.values()].filter(x => x.expiresAtMs > 30).length, 1)
  assert.equal(restored.sends, 1)
  assert.ok(!JSON.stringify([reply, plan]).includes('Private example'))
})
