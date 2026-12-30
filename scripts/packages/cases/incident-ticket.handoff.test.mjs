import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { inbox } from '@aiur/attention-inbox/inbox'
import { readOutcomes, recordOutcomes } from '@aiur/group-intake/outcomes'
import { submitIntake } from '@aiur/group-intake/submit'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { intakeTracker } from '@aiur/group-tracker/submission'
import { commitObservation } from '@aiur/incident-alerts/coverage'
import { readOpen } from '@aiur/incident-alerts/open'
import { incidentTicket } from '@aiur/incident-alerts/ticket'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

const project = 'orchard', actor = 'lead'
const failure = n => ({
  kind: 'failure', project, resource: 'preview', code: 'no-route', owner: 'ops', nextAction: 'Check preview',
  origin: 'monitor', topic: 'health', streamGeneration: 'first', sequence: n,
  eventId: 'failure-' + n, run: 'run-' + n, evidenceRef: 'proof-' + n,
})

test('host replacement finds the one preview ticket while the matching creator request stays independent', async () => {
  // Only the saved owners survive the simulated restart. Time, grants and storage are local fixtures.
  let saved = {
    alerts: { episodes: new Map(), seen: new Map(), notices: new Map(), deployments: new Map(),
      heard: new Map(), refused: new Map(), checkpoints: new Map() },
    intake: { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(),
      claims: { leases: new Map(), receipts: new Map() } },
    ledger: { messages: new Map(), outcomes: new Map() }, serial: 0,
  }
  const next = () => String(++saved.serial)
  const observe = event => commitObservation(event, { transact: decide => decide(saved.alerts, p => p === project) })
  const outcomes = { transact: (asked, decide) => decide(saved.ledger, {
    ms: 20, access: asked === project ? 'publish' : 'denied', wording: true, release: false, next,
  }) }
  let grant = 1, sends = 0
  async function file(episode, mode) {
    const view = incidentTicket(project, episode, saved.alerts)
    if (view.kind !== 'open') return view.kind
    const pinned = grant
    const active = p => p === project && grant === pinned && saved.alerts.seen.get(episode).episode.active
    const store = { transact: (p, decide) => decide(saved.intake, {
      ms: 30, access: active(p) ? 'publish' : 'denied', grant: String(grant), next,
      canReceive: () => null, idle: () => null, recorded: () => null,
    }) }
    const owner = intakeTracker(store, {
      claim: input => claim(input, { transact: (p, decide) => store.transact(p, ({ claims }, now) =>
        input.action === 'acquire' && now.access !== 'publish' ? 'lost' : decide(claims, now.ms)) }),
      commit: commitEffect, close: closeIfCurrent,
    }, { id: actor, grant: String(pinned) })
    let disconnected = false
    return submitIntake({ ...view.request, actor }, {
      tracker: { ...owner,
        async create(...args) {
          sends++
          const reply = await owner.create(...args)
          if (mode === 'lose') { disconnected = true; throw Error('reply lost') }
          return reply
        },
        resolve: async (...args) => disconnected ? 'unknown' : owner.resolve(...args),
      },
      tell: owner.tell, grant: (who, p) => who === actor && active(p) ? grant : undefined,
      covers: (needs, ticket) => ticket.consumers.includes(view.request.consumer) ? needs.filter(k => ticket.needs.includes(k)) : [],
      approve: async proposal => {
        if (mode === 'replace') grant++
        return proposal.action === 'create'
      },
    })
  }

  const { episode } = await observe(failure(1))
  assert.equal((await file(episode, 'replace')).kind, 'denied')
  assert.equal(sends, 0)
  const lost = await file(episode, 'lose')
  assert.equal(lost.why, 'outcome unknown')
  const ref = saved.intake.keys.get(lost.key)
  assert.ok(ref)
  const original = structuredClone(saved.intake)
  const text = 'Check preview'
  const recorded = recordOutcomes({ project, source: 'message', revision: 1, by: 'creator', atMs: 20, text,
    pieces: [{ part: 'preview', kind: 'outcome', quote: text, summary: text, check: 'Preview loads',
      steps: [{ workKey: 'creator-request', needs: [text] }] }] }, outcomes)
  assert.equal(recorded.kind, 'saved')
  for (let n = 2; n <= 53; n++) await observe(failure(n))
  saved = deserialize(serialize(saved))
  await observe(failure(7))
  assert.deepEqual(await file(episode), { kind: 'already there', ref })
  const detail = incidentTicket(project, episode, saved.alerts)
  assert.deepEqual([detail.affectedRuns, detail.evidence.length, saved.alerts.notices.size], [53, 53, 1])
  assert.deepEqual([sends, saved.intake.tickets.size, saved.intake.effects.size], [1, 1, 1])
  assert.deepEqual(saved.intake, original)
  assert.deepEqual(saved.intake.tickets.get(ref).needs, [detail.request.workKey])
  assert.deepEqual(readOutcomes(project, outcomes).outcomes, recorded.outcomes)

  // The incident owner supplies this fixture's explicit decision for the current opening.
  const blocking = new Map([[episode, true]])
  const readers = {
    requests: p => ({ complete: true, items: readOutcomes(p, outcomes).outcomes.map(row => ({
      project: p, source: 'requests', object: row.ref, revision: row.version, createdMs: row.original[0].atMs,
      open: !row.withdrawn && row.steps.some(step => step.state === 'pending'),
    })) }),
    incidents: p => {
      const page = readOpen({ projects: [p], after: null, limit: 10 }, { read: select => select(saved.alerts), allowed: p => p === project })
      return { complete: page.next === null, items: page.rows.map(row => ({
        project: p, source: 'incidents', object: row.episode, revision: 1, open: true, createdMs: null,
        blocking: blocking.get(row.episode),
      })) }
    },
  }
  const rows = source => inbox({ projects: [project], sources: [source], nowMs: 100, limit: 1 }, readers).rows
  const request = { link: { project, source: 'requests', object: recorded.outcomes[0].ref, revision: 1 }, ageMs: 80 }
  const alert = { link: { project, source: 'incidents', object: episode, revision: 1 }, ageMs: null }
  assert.deepEqual(rows('requests'), [request])
  assert.deepEqual(rows('incidents'), [alert])
  const before = structuredClone(saved)
  const slot = { projects: [project], sources: ['requests', 'incidents'], nowMs: 100, limit: 1 }
  const first = { ...slot, order: 'blocking-first' }
  const gaps = [{ kind: 'more' }]
  const ordinary = { rows: [request], gaps }
  assert.deepEqual(inbox(slot, readers), ordinary)
  assert.deepEqual(inbox(first, readers), { rows: [alert], gaps })
  assert.deepEqual(inbox(slot, readers), ordinary)
  blocking.clear()
  assert.deepEqual(inbox(first, readers), ordinary)
  assert.deepEqual(saved, before)
  const other = await observe({ ...failure(54), code: 'quota' })
  const unknown = await observe({ ...failure(55), code: null })
  assert.equal(await file(unknown.episode), 'unconfirmed')
  await observe({ ...failure(56), kind: 'recovered', episode })
  assert.equal(await file(episode), 'recovered')
  const again = await observe(failure(57))
  for (const row of [other, again]) assert.equal((await file(row.episode)).kind, 'created')
  assert.deepEqual([sends, saved.intake.tickets.size], [3, 3])
})
