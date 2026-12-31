// Recover the next step from the stored state. One script and no stage parameter at every opening.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { deserialize, serialize } from 'node:v8'
import { DatabaseSync } from 'node:sqlite'
import { readOutcomes, recordOutcomes, releaseOutcome } from '@aiur/group-intake/outcomes'
import { compareOrder } from '@aiur/group-build-order/compareOrder'
import { project, actor, grant, open, confirm } from './installed-host.mjs'
import { home, save } from './shared.mjs'

const step = { workKey: 'controls', needs: ['skip repeated frames', 'release fire on blur'] }
const title = { workKey: 'name', needs: ['show the title'] }
const prompt = 'Use Aiur to build a space combat game.'
// The split and the choice of the first change are supplied by the local host.
const parts = [
  ['code', 'Land the shared controls.', 'Shared controls', 'Lands on main', step],
  ['play', 'In play, move once per frame and release fire on blur.', 'Play controls', 'Check the play route', step],
  ['practice', 'Give practice the same behavior.', 'Practice controls', 'Check the practice route', step],
  ['title', 'Call the game Courier.', 'Title', 'Show Courier', title]
]
const pieces = parts.map(([part, quote, summary, check, work]) =>
  ({ part, quote, summary, check, kind: 'outcome', steps: [work] }))
const message = { project, source: 'local', revision: 1, by: 'creator', atMs: 1,
  text: [prompt, ...pieces.map(p => p.quote)].join(' '),
  pieces: [{ part: 'goal', quote: prompt, kind: 'context' }, ...pieces] }
const db = new DatabaseSync(join(home, 'request.sqlite'))
db.exec('CREATE TABLE IF NOT EXISTS creator (step INTEGER PRIMARY KEY, payload BLOB NOT NULL) STRICT')
const last = db.prepare('SELECT * FROM creator ORDER BY step DESC LIMIT 1').get()
const state = last ? deserialize(last.payload) : {
  serial: 0, access: 'publish', grant, sends: 0, offline: false,
  ledger: { messages: new Map(), outcomes: new Map() },
  tracker: { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(),
    claims: { leases: new Map(), receipts: new Map() } }
}
function keep(step) {
  db.prepare('INSERT INTO creator VALUES(?,?)').run(step, serialize(state))
}
const host = open(state)
if (!last) {
  const result = recordOutcomes(message, host.outcomes)
  assert.equal(result.kind, 'saved')
  assert.equal(recordOutcomes(message, host.outcomes).kind, 'already saved')
  assert.equal(result.outcomes.length, 4)
  state.ids = result.outcomes.map(({ ref, version }) => ({ ref, version }))
  for (const [index, id] of state.ids.entries()) {
    assert.equal((await host.cover(id)).kind, 'not released')
    const { summary, check, steps } = pieces[index]
    assert.equal(releaseOutcome({ ...id, project, by: actor, summary, check, steps }, host.outcomes).kind, 'released')
  }
  assert.equal((await host.cover(state.ids[0])).kind, 'pending')
  assert.equal(state.tracker.tickets.size, 1)
  assert.equal(state.sends, 1)
  keep(1)
  process.exit(61)
}

if (last.step === 1) {
  state.offline = false
  for (const id of state.ids) assert.equal((await host.cover(id)).kind, 'covered')
  for (const id of state.ids) assert.equal((await host.cover(id)).kind, 'covered')
  assert.equal(state.tracker.tickets.size, 2)
  assert.equal(state.sends, 2)
  const rows = readOutcomes(project, host.outcomes, message.source).outcomes
  assert(rows.every(row => !row.original && row.released && !row.unsettled.length))
  state.plans = []
  for (const [index, work] of [[0, step], [3, title]]) {
    const p = await confirm(state, state.ids[index], [work.workKey])
    assert.equal(p.coverage.kind, 'covered')
    const plan = p.planFor(work.workKey)
    assert(plan)
    state.plans.push(plan)
  }
  const [first, other] = state.plans
  assert.notEqual(first.ticket, other.ticket)
  assert(!JSON.stringify([...state.tracker.tickets]).includes(prompt))
  const tasks = state.plans.map((plan, i) => ({ id: plan.ticket, rank: i + 1, needs: [] }))
  const pin = { project, revision: 'r1', grant }
  const viewer = { ...pin, readable: tasks.map(t => t.id), asOfMs: 30, maxAgeMs: 5 }
  const snapshot = { ...pin, observedMs: 30, rows: tasks }
  const order = compareOrder(snapshot, viewer)
  assert.equal(order.kind, 'compared')
  assert.deepEqual(order.rows.map(t => [t.id, t.rank]), tasks.map(t => [t.id, t.rank]))
  assert.deepEqual(order.waves, [tasks.map(t => t.id).sort()])
  assert.deepEqual(order.holds, [])
  state.display = order.rows.map(row => row.id)
  state.order = order.waves
  assert.notEqual(compareOrder(snapshot, { ...viewer, revision: 'r2' }).kind, 'compared')
  const altered = structuredClone(state)
  altered.tracker.tickets.get(first.ticket).revision = 'later'
  assert.deepEqual(open(altered).reserve(first, actor), { reason: 'changed', result: 'lost' })
  assert.throws(() => host.reserve(first, actor, true), /reply lost/)
  assert.equal(state.tracker.claims.leases.get(first.ticket).holder, actor)
  keep(2)
  process.exit(62)
}

const pins = state.plans.map(plan => {
  const row = state.tracker.tickets.get(plan.ticket)
  assert.equal(row.generation, plan.generation)
  const reserved = host.reserve(plan, actor)
  assert.equal(reserved.reason, 'ready')
  const held = state.tracker.claims.leases.get(plan.ticket)
  assert.equal(held.holder, actor)
  assert.equal(held.generation, reserved.result.generation)
  assert.equal(host.reserve({ ...plan, actor: 'another' }, 'another').result, 'lost')
  return { ref: plan.ticket, generation: row.generation, revision: row.revision, claimGeneration: held.generation }
})
assert.equal([...state.tracker.claims.leases.values()].filter(x => x.expiresAtMs > 30).length, 2)
const [primary, side] = pins
assert.equal(primary.claimGeneration, side.claimGeneration)
assert.deepEqual(state.order, [[primary.ref, side.ref].sort()])
assert.deepEqual(state.display, [primary.ref, side.ref])
const ticket = { scope: project, ref: primary.ref, generation: primary.generation }
if (last.step === 2) {
  const agreedMs = Date.now()
  state.agreements = state.ids.slice(0, 3).map((id, i) => {
    const end = i === 0 ? { kind: 'landing', branch: 'main' } : {
      kind: 'live', branch: 'main', target: i === 1 ? '/play' : '/practice', cohort: 'fixture', check: 'frame-and-blur-v1'
    }
    return { ...ticket, outcome: id.ref, version: id.version, workKey: step.workKey, agreedMs, end }
  })
  state.ticket = ticket
  state.actor = actor
  keep(3)
  save(join(home, 'pins.json'), { primary, side, ticket })
} else assert.equal(last.step, 3)
assert.equal(state.sends, 2)
console.log(JSON.stringify({ created: state.sends, tickets: pins, commitments: state.ids.length, display: state.display, waves: state.order,
  claimGenerations: pins.map(p => p.claimGeneration), closureRequirements: state.agreements.map(a => a.end.target ?? a.end.branch) }))
db.close()
