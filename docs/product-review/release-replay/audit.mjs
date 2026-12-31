// Independent count from the files, local Git receipts, SQLite records and player observations.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { home, read, control, player, filesMatch, planPath } from './shared.mjs'

const records = name => readFileSync(join(home, name + '.jsonl'), 'utf8').trim().split('\n').map(row => JSON.parse(row))
const review = records('landing'), branch = records('branch'), registry = records('registry'), played = records('players')
assert.deepEqual(review.map(t => t.status), ['landed', 'landing association unavailable'])
assert(review.every(t => String(t.other) === '43'))
assert.equal(branch.filter(t => t.build).length, 1)
assert.equal(branch.filter(t => t.repairKeys).length, 1)
assert.equal(branch.filter(t => t.dispatches).length, 0)
assert.equal(registry.length, 15)
assert.equal(played.length, 21)
const plan = read(planPath)
const summary = { listeners: review.reduce((n,t) => n+t.listeners, 0), branches: branch.filter(t => t.verdict).length,
  registries: registry.length, callers: 0, exits: 0, refusedBeforeAcceptance: 0, accepted: 0,
  exactPairs: 0, selected: 0, retainedInSelected: 0, sessions: 0, joint: 0, oneRoute: 0,
  neither: 0, heldWithWorkingControls: 0, heldWithExpectedDigest: 0, realDeployments: 0 }
assert.equal(readdirSync(join(home, 'registry')).length, registry.length)
for (const row of registry) {
  const dir = join(home, 'registry', row.mode)
  using db = new DatabaseSync(join(dir, 'state.sqlite'), { readOnly: true })
  const { state } = read(join(dir, 'trace.json'))
  const accepted = db.prepare("SELECT scope FROM actions WHERE action='accepted' ORDER BY rowid").all().map(r => r.scope)
  const requested = db.prepare("SELECT count(*) AS n FROM actions WHERE action='requested'").get().n
  const stored = db.prepare("SELECT digest FROM dispatch WHERE kind='open' ORDER BY rowid").all().map(r => r.digest)
  assert.deepEqual(accepted, [control, player].slice(0, accepted.length))
  const selected = db.prepare('SELECT selected FROM channel').get().selected
  assert.equal(selected, row.final)
  assert.equal(state.length, row.decisions.length)
  summary.callers += state.length
  summary.exits += state.filter(t => t.exit > 0).length
  summary.accepted += accepted.length
  summary.refusedBeforeAcceptance += requested - accepted.length
  const exact = filesMatch(dir, plan.targets)
  assert.equal(exact, row.exact)
  if (exact) summary.exactPairs++
  if (selected === 2) {
    assert(exact)
    assert.deepEqual(stored.sort(), plan.targets.map(t => t.digest).sort())
    summary.selected++
    summary.retainedInSelected += stored.length
  }
}

const dir = join(home, 'serving')
const ids = new Set()
const countProbe = row => {
  assert(!ids.has(row.id))
  ids.add(row.id)
}
read(join(dir, 'predecessors.json')).forEach(countProbe)
for (const row of played) {
  const { both, intermediate, joint } = read(join(dir, row.mode + '.json'))
  const hits = Object.values(both).filter(t => t.decision === 'matched locally').length
  assert.equal(hits === 2, joint)
  assert.equal(joint, row.joint)
  if (hits === 2) summary.joint++
  else if (hits === 1) summary.oneRoute++
  else summary.neither++
  for (const shot of Object.values(both)) {
    countProbe(shot.probe)
    const actual = shot.probe.receipt
    const behavior = actual?.states.map(t => t.x).join() === '4,5,5,6' && actual.states.every(t => t.pressed === false)
    const digest = actual?.digest === shot.intent.target.digest
    if (shot.decision === 'matched locally') assert(digest && behavior)
    else {
      if (behavior) summary.heldWithWorkingControls++
      if (digest) summary.heldWithExpectedDigest++
    }
  }
  intermediate.forEach(countProbe)
}
summary.sessions = ids.size
assert.equal(summary.joint, 3)
assert.equal(summary.selected, 6)
assert.equal(summary.retainedInSelected, 12)
assert.equal(summary.sessions, 45)
assert.equal(summary.oneRoute, 17)
assert.equal(summary.neither, 1)
assert.equal(summary.callers, 50)
assert.equal(summary.exits, 4)
assert.equal(summary.accepted, 19)
assert.equal(summary.exactPairs, 8)
console.log(JSON.stringify(summary))
