// Exercise two independent local player routes against supplied controller evidence.
// No request here can ever ask for a rollout, retry, restore or promotion.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual as same } from 'node:util'
import { assess, requiredStates } from './assess.mjs'
import { clients, builds } from './local-player.mjs'
import { home, save } from './shared.mjs'

const logDir = join(home, 'serving')
mkdirSync(logDir)
const targets = ['A', 'B']
const route = { A: '/play', B: '/practice' }
const instance = host => 'local-' + host
const pin = tag => ({ source: builds[tag].revision, digest: builds[tag].digest })
const prior = pin('prior')
const target = pin('new')
const ok = 'matched locally'

function facts(host) {
  const project = 'game', environment = 'disposable'
  const key = 'game-controls-' + host
  const subject = { project, environment, host, instance: instance(host) }
  const id = 'second-' + host
  const intent = { ...subject, key, id, prior, target,
    routes: [{ path: route[host], instance: subject.instance, audience: 'fixture', share: 1 }] }
  const record = { ...subject, key, id, prior, target, complete: true, current: true, healthy: true }
  const page = { ...record, id: 'first-' + host, key: 'older-' + host, current: false, target: prior }
  const snapshot = { complete: true, pages: [[page], [record]], authorized: true, routes: intent.routes,
    serial: 42, through: 42, shared: 10, continuous: true, routesComplete: true }
  return { intent: structuredClone(intent), start: structuredClone(snapshot), end: structuredClone(snapshot) }
}
const samples = [
  ['healthy', ok],
  ['lost-id', ok],
  ['prior-good', 'different build'],
  ['first-patch', 'different build'],
  ['wrong-input', 'wrong behavior'],
  ['wrong-instance', 'different route or instance'],
  ['unavailable', 'no player read'],
  ['page-lost', 'incomplete history'],
  ['two-matches', 'ambiguous operation'],
  ['missing', 'missing operation'],
  ['other-build', 'different controller build'],
  ['extra-route', 'different exposure'],
  ['wrong-audience', 'different exposure'],
  ['tag-swap', 'changed or missing history'],
  ['fresh-pair', ok],
  ['gap', 'changed or missing history'],
  ['replaced', 'different operation'],
  ['permissions', 'no current decision'],
  ['ends-unhealthy', 'status incomplete'],
  ['earlier-probe', 'outside interval'],
  ['shared-change', 'changed or missing history']
]
const installed = tag => Object.fromEntries(targets.map(host => [route[host], { instance: instance(host), tag }]))
const beforeTable = installed('prior')
await clients(async call => {
  async function read(table, path) {
    const began = Date.now()
    const response = await call(table, path)
    return { ...response, began, ended: Date.now() }
  }
  // Both H3 routes actually run before claiming that the preview was a healthy predecessor.
  const initial = []
  for (const host of targets) {
    const original = await read(beforeTable, route[host])
    assert.equal(original.status, 200)
    assert.equal(original.receipt.instance, instance(host))
    assert.equal(original.receipt.digest, prior.digest)
    assert.equal(original.receipt.source, prior.source)
    assert.deepEqual(original.receipt.states, requiredStates)
    initial.push(original)
  }
  save(join(logDir, 'predecessors.json'), initial)

  let swapped
  for (const [mode, expected] of samples) {
    const both = Object.fromEntries(targets.map(host => [host, facts(host)]))
    const table = installed('new')
    const a = both.A, b = both.B
    if (mode === 'fresh-pair') {
      assert.equal(swapped.B.decision, 'changed or missing history')
      for (const host of targets) {
        assert.deepEqual(both[host].intent, swapped[host].intent)
        both[host].start = structuredClone(swapped[host].end)
        both[host].end = structuredClone(swapped[host].end)
      }
    }
    if (mode === 'lost-id') delete b.intent.id
    if (mode === 'prior-good') table['/practice'].tag = 'prior'
    if (mode === 'first-patch') table['/practice'].tag = 'old'
    if (mode === 'wrong-input') table['/practice'].dropPrevious = true
    if (mode === 'wrong-instance') table['/practice'].instance = instance('A')
    if (mode === 'unavailable') table['/practice'].unavailable = true
    if (mode === 'page-lost') b.end.complete = false
    if (mode === 'two-matches') b.end.pages[0].push({ ...b.end.pages[1][0], id: 'another' })
    if (mode === 'missing') b.end.pages[1] = []
    if (mode === 'other-build') b.end.pages[1][0].target = prior
    if (mode === 'extra-route') b.end.routes.push({ ...b.end.routes[0], path: '/unexpected' })
    if (mode === 'wrong-audience') b.end.routes[0].audience = 'another fixture group'
    if (mode === 'gap') b.end.continuous = false
    if (mode === 'replaced') b.end.pages[1][0].id = 'third-B'
    if (mode === 'permissions') b.end.authorized = false
    if (mode === 'ends-unhealthy') b.end.pages[1][0].healthy = false
    if (mode === 'shared-change') a.end.shared = b.end.shared = 11

    const intermediate = []
    a.start.at = b.start.at = Date.now()
    a.probe = await read(table, '/play')
    if (mode === 'tag-swap') {
      // The second route really serves the preceding build inside this joint read interval.
      table['/practice'].tag = 'prior'
      const transient = await read(table, '/practice')
      assert.equal(transient.receipt.digest, prior.digest)
      intermediate.push(transient)
      table['/practice'].tag = 'new'
      b.end.serial = b.end.through = 44
    }
    b.probe = await read(table, '/practice')
    a.end.at = b.end.at = Date.now()
    if (mode === 'earlier-probe') b.start.at = b.probe.began + 1
    for (const row of [a, b]) row.decision = assess(row.intent, row.start, row.end, row.probe)

    assert.equal(a.decision, mode === 'shared-change' ? 'changed or missing history' : ok, mode)
    assert.equal(b.decision, expected, mode)
    const joint = [a, b].every(r => r.decision === ok)
    const observed = b.probe.receipt
    const exact = observed?.digest === target.digest && observed?.source === target.source
    const works = same(observed?.states, requiredStates)
    if (mode === 'prior-good') assert(works && !exact)
    if (mode === 'first-patch') assert(!works && !exact)
    if (mode === 'wrong-input') assert(!works && exact)
    if (mode === 'tag-swap') {
      assert(works && exact && !joint)
      swapped = both
    }
    if (mode === 'fresh-pair') {
      assert.equal(b.start.serial, 44)
      for (const host of targets) {
        assert.notEqual(both[host].probe.id, swapped[host].probe.id)
        assert(both[host].start.at >= swapped[host].end.at)
      }
    }
    if (mode === 'lost-id') {
      const id = b.end.pages.flat().filter(r => r.key === b.intent.key).map(r => r.id)
      assert.deepEqual(id, ['second-B'])
      b.recovered = id[0]
    }
    save(join(logDir, mode + '.json'), { both, intermediate, joint })
    console.log(JSON.stringify({ mode, A: a.decision, B: b.decision, exact, works, joint,
      reads: 2 + intermediate.length, requestsForRollout: 0 }))
  }
})
