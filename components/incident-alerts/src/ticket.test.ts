import assert from 'node:assert/strict'
import test from 'node:test'
import { commitObservation, type CoverageState, type CoverageStore } from './coverage.ts'
import type { Signal } from './signal.ts'
import { incidentTicket } from './ticket.ts'
import { attention, linkIncident, type Local } from '../examples/ticket.mts'
import type { IntakeState } from '../../group-tracker/src/submission.ts'
import type { RepositoryState } from '../../work-claims/src/claim.ts'

const project = 'orchard'
const fail = (n: number): Signal => ({
  kind: 'failure', project, resource: 'preview', code: 'no-route', owner: 'ops', nextAction: 'Check the preview',
  origin: 'monitor', topic: 'health', streamGeneration: 'first', sequence: n, run: 'run-' + n,
  eventId: 'alarm-' + n, evidenceRef: 'proof-' + n,
})

function world() {
  const state: CoverageState = {
    episodes: new Map(), seen: new Map(), notices: new Map(), deployments: new Map(),
    heard: new Map(), refused: new Map(), checkpoints: new Map(),
  }
  const store: CoverageStore = { transact: decide => decide(state, () => true) }
  return { state, store, record: (signal: Signal) => commitObservation(signal, store) }
}

test('53 failures share one stable ticket request while distinct evidence and affected runs grow', async () => {
  const { state, record } = world()
  const first = await record(fail(1))
  assert.ok(typeof first === 'object')
  const initial = incidentTicket(project, first.episode, state)
  assert.equal(initial.kind, 'open')
  for (let n = 2; n <= 53; n++) await record(fail(n))
  await record(fail(7))
  const current = incidentTicket(project, first.episode, structuredClone(state))
  assert.equal(current.kind, 'open')
  assert.deepEqual([state.notices.size, state.seen.size, initial.affectedRuns, current.affectedRuns], [1, 53, 1, 53])
  assert.equal(current.evidence.length, 53)
  assert.deepEqual(current.evidence.map(row => row.evidenceRef), Array.from({ length: 53 }, (_, i) => 'proof-' + (i + 1)))
  assert.deepEqual(current.request, initial.request)
  assert.equal(current.request.needs.length, 1)
  assert.doesNotMatch(JSON.stringify(current.request), /Check the preview|proof-|run-|no-route/)
})

test('scope, another cause and reopening separate requests, unknown failures only retain their own proofs', async () => {
  const { state, store, record } = world()
  const open = async (signal: Signal) => {
    const saved = await record(signal)
    assert.ok(typeof saved === 'object')
    return incidentTicket(signal.project, saved.episode, state)
  }
  const first = await open(fail(1))
  assert.equal(first.kind, 'open')
  assert.equal(incidentTicket('other', first.episode, state).kind, 'unavailable')
  const repeated = await open({ ...fail(2), run: 'run-1' })
  assert.equal(repeated.kind, 'open')
  assert.deepEqual([repeated.affectedRuns, repeated.evidence.length], [1, 2])
  const keys = new Set([first.request.workKey])
  for (const signal of [{ ...fail(3), code: 'quota' }, { ...fail(4), resource: 'jobs' }, { ...fail(1), project: 'other' }]) {
    const next = await open(signal)
    assert.equal(next.kind, 'open')
    keys.add(next.request.workKey)
  }
  await open({ ...fail(5), code: null })
  const unknown = await open({ ...fail(6), code: null, run: null })
  assert.equal(unknown.kind, 'unconfirmed')
  assert.ok(!('request' in unknown))
  assert.deepEqual(unknown.evidence.map(row => [row.run, row.evidenceRef]), [['run-5', 'proof-5'], [null, 'proof-6']])
  await commitObservation({ ...fail(7), kind: 'recovered', episode: first.episode }, store)
  const old = incidentTicket(project, first.episode, state)
  assert.equal(old.kind, 'recovered')
  assert.deepEqual(old.evidence, repeated.evidence)
  assert.ok(!('request' in old))
  const again = await open(fail(8))
  assert.equal(again.kind, 'open')
  keys.add(again.request.workKey)
  assert.equal(keys.size, 5)
  assert.equal((await open(fail(1))).kind, 'recovered')
  const opening = state.notices.get(again.episode)!
  const damaged = structuredClone(state)
  damaged.seen.get(again.episode)!.content = '{'
  assert.equal(incidentTicket(project, again.episode, damaged).kind, 'unavailable')
  opening.notice = { ...opening.notice, code: 'another' }
  assert.equal(incidentTicket(project, again.episode, state).kind, 'unavailable')
  state.notices.delete(again.episode)
  assert.equal(incidentTicket(project, again.episode, state).kind, 'unavailable')
})

function desk(alerts: CoverageState) {
  let serial = 0
  const rights = { allow: true, grant: 'g1', loseReply: false, revokeOnLease: false }
  const saved: IntakeState<RepositoryState> = {
    tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(),
    claims: { leases: new Map(), receipts: new Map() },
  }
  const local: Local = { actor: 'lead', transact: (asked, decide) => {
    const effects = saved.effects.size
    const answer = decide(saved, {
      ms: 10, access: asked === project ? 'publish' : 'denied', grant: rights.grant, next: () => String(++serial),
      canReceive: () => null, idle: () => null, recorded: () => null,
    }, alerts, resource => rights.allow && resource === 'preview')
    if (rights.revokeOnLease && saved.claims.leases.size) rights.allow = false
    if (rights.loseReply && saved.effects.size > effects) throw Error('lost after commit')
    return answer
  } }
  return { local, rights, saved }
}

test('the caller checks the current grant, permission and active episode across approval', async () => {
  const { state, store, record } = world()
  const first = await record(fail(1))
  assert.ok(typeof first === 'object')
  const { local, rights, saved } = desk(state)
  const request = { project, episode: first.episode, actor: 'lead' }
  const attempt = (approve: () => Promise<boolean>) => linkIncident(request, local, approve)
  assert.equal((await linkIncident({ ...request, actor: 'other' }, local, async () => true)).kind, 'denied')
  assert.equal((await attempt(async () => false)).kind, 'not approved')
  rights.grant = ' '
  assert.equal((await attempt(async () => true)).kind, 'denied')
  rights.grant = 'g1'
  assert.equal((await attempt(async () => { rights.grant = 'g2'; return true })).kind, 'denied')
  assert.equal((await attempt(async () => { rights.allow = false; return true })).kind, 'denied')
  rights.allow = true
  assert.equal((await attempt(async () => {
    await commitObservation({ ...fail(2), kind: 'recovered', episode: first.episode }, store)
    return true
  })).kind, 'denied')
  assert.equal((await attempt(async () => true)).kind, 'denied')
  assert.deepEqual([saved.tickets.size, saved.claims.receipts.size], [0, 0])
})

test('loss of access after acquisition prevents the effect', async () => {
  const { state, record } = world()
  const first = await record(fail(1))
  assert.ok(typeof first === 'object')
  const { local, rights, saved } = desk(state)
  rights.revokeOnLease = true
  assert.equal((await linkIncident({ project, episode: first.episode, actor: 'lead' }, local, async () => true)).kind, 'denied')
  assert.equal(rights.allow, false)
  assert.deepEqual([saved.effects.size, saved.tickets.size], [0, 0])
})

test('independent inbox limits preserve the age of the request and show incomplete incident pages', () => {
  const query = (now: number) => attention(project, now, 1, {
    requests: () => ({ complete: true, items: [
      { project, source: 'requests', object: 'creator', revision: 1, open: true, createdMs: 20 },
    ] }),
    incidents: () => ({ complete: false, items: [
      { project, source: 'incidents', object: 'preview', revision: 1, open: true, createdMs: 10 },
    ] }),
  })
  for (const now of [30, 90]) {
    const { requests, incidents } = query(now)
    assert.ok(requests !== 'denied' && incidents !== 'denied')
    assert.deepEqual(requests.rows.map(row => [row.link.object, row.ageMs]), [['creator', now - 20]])
    assert.deepEqual(incidents.rows.map(row => row.link.object), ['preview'])
    assert.deepEqual(incidents.gaps, [{ kind: 'source', project, source: 'incidents' }])
  }
})

test('a lost reply and competing retries use the saved key without extending or promoting the ticket', async () => {
  const { state, record } = world()
  const first = await record(fail(1))
  assert.ok(typeof first === 'object')
  const { local, rights, saved } = desk(state)
  const attempt = () => linkIncident({ project, episode: first.episode, actor: 'lead' }, local, async () => true)
  rights.loseReply = true
  const answer = await attempt()
  assert.equal(answer.kind, 'already there')
  const before = structuredClone(saved)
  await record(fail(2))
  assert.deepEqual(await Promise.all([attempt(), attempt()]), [answer, answer])
  assert.deepEqual(saved, before)
  assert.deepEqual([saved.tickets.size, saved.keys.size, saved.effects.size], [1, 1, 1])
})
