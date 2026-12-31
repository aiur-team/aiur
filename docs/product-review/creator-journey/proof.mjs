// Bind the tracker snapshot to the review and the actual local result of a player read.
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deserialize } from 'node:v8'
import { isDeepStrictEqual as same } from 'node:util'
import { readOutcomes, recordOutcomes } from '@aiur/group-intake/outcomes'
import { acceptance } from '@aiur/group-tickets/acceptance'
import { open, project } from './installed-host.mjs'
import { original, pins, requireSame } from './identity.mjs'
import { fixture, git, home, read } from './shared.mjs'
import { assess } from './assess.mjs'

const start = original()
const { primary, side, ticket } = pins
const { tip, H3 } = read(fixture)
const projects = readdirSync(tmpdir()).filter(n => n.startsWith('game-check-')).map(n => join(tmpdir(), n))
const confirmed = projects.filter(dir => read(join(dir, 'fixture.json')).mode === 'cold')
assert.equal(confirmed.length, 1)
const root = confirmed[0]
const { B } = read(join(root, 'evidence.json'))
const landing = read(join(root, 'landing.json'))
assert.equal(landing.commit, tip)
assert.equal(landing.kind, 'landed')
assert.equal(git(join(root, 'origin'), 'rev-parse', 'main').trim(), tip)
assert.equal(git(join(root, 'origin'), 'rev-parse', 'main^').trim(), B)
assert.equal(git(join(root, 'origin'), 'rev-parse', H3 + '^{tree}').trim(), landing.tree)

function loadView() {
  using db = new DatabaseSync(join(root, 'host', 'host.sqlite'), { readOnly: true })
  const get = id => deserialize(db.prepare('SELECT value FROM journal WHERE id=?').get(id).value)
  for (const pin of [primary, side]) {
    const { ticket: row, writer } = get('view/' + pin.ref)
    assert.equal(row.ref, pin.ref)
    assert.equal(row.generation, pin.generation)
    assert.equal(row.revision, pin.revision)
    assert.equal(writer.claimGeneration, pin.claimGeneration)
    assert.equal(writer.actor, start.actor)
  }
  const review = get('view/' + primary.ref)
  assert.equal(review.ticket.publishedHead, H3)
  assert.equal(review.ticket.evidence.attempt, 'stopped')
  assert.deepEqual(get('admissions').filter(r => r.ref === primary.ref).map(r => r.kind), ['review', 'repair', 'review'])
  return review.ticket
}
const source = loadView()
const current = { ...ticket, revision: primary.revision }
const pull = source.evidence.prs[0]
assert.equal(pull.head, H3)
assert.equal(pull.base, B)
export const member = { id: pull.id, base: B, head: H3, commit: tip }
export const intent = { ...current, holder: start.actor, claimGeneration: primary.claimGeneration,
  key: 'controls/' + ticket.ref + '/' + tip, proof: { ...current, kind: 'merged', id: 'local/' + tip,
    target: 'main', members: [member], children: [] } }

function readable(state) {
  return readOutcomes(project, open(state).outcomes, 'local').outcomes
}
export function withCorrection() {
  const state = original()
  requireSame(state)
  const previous = readable(state).find(r => r.ref === state.ids[3].ref)
  assert(previous.released)
  const quote = 'Change the working title to Meridian.'
  const correction = { project, source: 'follow', revision: 1, atMs: 10, by: 'creator', text: quote,
    pieces: [{ part: 'title', kind: 'outcome', of: state.ids[3], quote, summary: 'New title', check: 'Show Meridian',
      steps: [{ workKey: 'name', needs: ['show the title'] }] }] }
  const store = open(state).outcomes
  assert.equal(recordOutcomes(correction, store).kind, 'saved')
  assert.equal(recordOutcomes(correction, store).kind, 'already saved')
  titleOpen(state)
  return state
}
export function titleOpen(state) {
  const updated = readable(state).find(row => row.ref === state.ids[3].ref)
  assert.equal(updated.version, 2)
  assert.equal(updated.released, false)
  assert(state.tracker.tickets.get(side.ref).open)
  assert.deepEqual(state.tracker.tickets.get(side.ref), start.tracker.tickets.get(side.ref))
}

// The owner supplies a complete list separately from the evidence. Do not drop a missing step.
function promises(state) {
  const rows = readable(state)
  const saved = state.tracker.tickets.get(primary.ref)
  const { agreements } = state
  const steps = agreements.map(({ end, agreedMs, ...step }) => {
    const row = rows.find(r => r.ref === step.outcome)
    const linked = row?.steps.find(s => s.workKey === step.workKey && s.ticket === primary.ref)
    const active = row?.version === step.version && row.released && !row.unsettled.length &&
      linked && !linked.disputed && linked.state !== 'pending'
    return { ...step, status: active ? 'active' : 'unsettled' }
  })
  const complete = saved.generation === primary.generation && rows.length === state.ids.length &&
    same(new Set(steps.map(s => s.outcome)), new Set(saved.consumers)) && saved.consumers.length === steps.length
  return { ...ticket, complete, agreements, steps, version: JSON.stringify(rows) }
}

// Use an independent comparison of the returned frames. Unknown history cannot supply a current read.
function facts(shot) {
  const { intent, start, end, probe } = shot
  const decision = assess(intent, start, end, probe)
  assert.equal(decision, shot.decision)
  const received = probe.receipt
  if (!['matched locally', 'wrong behavior', 'different build'].includes(decision)) {
    return { serving: null, exposure: null, use: null }
  }
  const target = received.path, build = received.digest, at = end.serial
  const cohort = end.routes[0].audience
  const changes = received.source === tip && build === intent.target.digest ? [tip] : []
  const passed = same(received.states.map(row => [row.x, row.pressed]), [[4,false],[5,false],[5,false],[6,false]])
  return {
    serving: { target, at, changes, build },
    exposure: { target, at, cohort, enabled: true },
    use: { target, at, build, cohort, passed, check: 'frame-and-blur-v1', independent: true, receipt: received.id }
  }
}

export function inspect(state, mode) {
  const set = promises(state)
  const { both } = read(join(home, 'serving', mode + '.json'))
  const byPath = new Map(Object.values(both).map(t => [t.intent.routes[0].path, t]))
  const landing = { branch: 'main', landed: true, changes: [tip] }
  const evidence = state.agreements.map(({ end, agreedMs, ...step }) => {
    const shot = byPath.get(end.target)
    const observedMs = shot ? shot.start.at : both.A.start.at
    assert(observedMs >= agreedMs)
    return { ...step, observedMs, facts: end.kind === 'landing' ? { kind: 'landing', landing } :
      { kind: 'live', landing, ...facts(shot) } }
  })
  return { set, evidence, decision: acceptance(ticket, set, evidence) }
}
