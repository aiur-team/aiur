import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { configExample, checkGuide, readGuides } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/guide.mjs'
import { root, sources } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'

const guides = readGuides(root)

test('Every planned component explains features, judgment, settings and recovery in its spec', () => {
  for (const row of sources) {
    const {id, level} = row
    const guide = guides.get(id)
    const spec = readFileSync(root + '/components/' + id + '.md', 'utf8')
    assert.equal(guide.features.length, 3, id)
    for (const [action, detail] of guide.features) assert(spec.includes('**' + action + '** — ' + detail), id)
    assert.equal(guide.judgment.length > 0, level < 5, id)
    assert.equal(guide.rules.length > 0, level > 1, id)
    for (const part of [...guide.rules, ...guide.judgment, ...guide.recovery]) assert(spec.includes(part), id)
    if (!guide.config) {
      assert(spec.includes('No saved settings.'), id)
      continue
    }
    const yaml = spec.split('### Configuration\n')[1].split('```yaml\n')[1].split('\n```')[0]
    assert.equal(yaml, configExample(guide.config), id)
    for (const [name, , help] of guide.config.entries) assert(spec.includes('`' + name + '` — ' + help), id)
  }
})

test('a direct export used in an operation sketch matches the owning ticket and public entry', () => {
  const read = file => JSON.parse(readFileSync(root + '/' + file, 'utf8'))
  const tickets = new Map(read('graph.json').tickets.map(t => [t.id, t]))
  const contracts = new Map(sources.map(c => [c.id, c.contract]))
  const compared = new Set()
  for (const binding of read('integration/interfaces.json')) {
    if (!['view', 'export'].includes(binding.kind)) continue
    const ticket = tickets.get(binding.packet)
    const signature = ticket.symbol + '('
    // Some sketches document only the consumer, or expose an adapter with its own name.
    if (!contracts.get(binding.owner).split('. ').some(line => line.startsWith(signature))) continue
    assert.equal(binding.entry, ticket.symbol, binding.packet)
    compared.add(binding.capability)
  }
  assert(compared.has('build-activity-board'))
})

test('a lost launch reply is reconciled by task key and cursor', () => {
  const {contract} = sources.find(c => c.id === 'BO-01')
  const {steps} = JSON.parse(readFileSync(root + '/launch/journeys.json', 'utf8'))[0]
  const launch = steps.find(s => s.id === 'launch')
  assert.match(contract, /recoverAttempt\(key:string, after:number\)/)
  assert.match(launch.recovery[1], /task key.*cursor/i)
  assert.match(guides.get('BO-01').features.flat().join(' '), /task key/i)
})

test('Public examples keep typed values, protected cleanup and scoped tools', () => {
  const entry = (id, key) => guides.get(id).config.entries.find(([k]) => k === key)[1]
  const files = [...guides.values()].filter(g => !g.config).map(g => g.id)
  assert.deepEqual(files, ['BO-04', 'BO-32', 'BO-44', 'BO-61'])
  const registry = readFileSync(root + '/launch/MODEL-REGISTRY.md', 'utf8')
  const route = JSON.parse(registry.split('```json\n')[1].split('\n```')[0])
  assert.equal(entry('BO-01', 'model'), route.model)
  assert.equal(entry('BO-24', 'route_priority')[0], route.id)
  assert.notEqual(route.id, route.model)
  assert.equal(entry('BO-24', 'boost'), false)
  assert.equal(entry('BO-26', 'retention.mode'), 'report')
  const study = readFileSync(root + '/integration/RETENTION.md', 'utf8')
  const excerpt = study.split('### Proposed settings')[1].split('```yaml\n')[1].split('\n```')[0]
  const {section, entries} = guides.get('BO-26').config
  assert.equal(configExample({section, entries: entries.filter(([key]) => key.startsWith('retention.'))}), excerpt)
  const ports = readFileSync(root + '/integration/INTERFACES.md', 'utf8')
  for (const tool of entry('BO-53','exposed_tools')) assert(ports.includes('`' + tool + '`'), tool)
  assert.equal(configExample({section:'view', entries:[
    ['a','on','String'],['b',false,'Switch'],['c.limit',0,'Count'],['c.name','12','Item']
  ]}), 'view:\n  a: "on"\n  b: false\n  c:\n    limit: 0\n    name: "12"')
})

test('Inconsistent directions and ambiguous configuration fail before publication', () => {
  const guide = guides.get('BO-01')
  const withChange = change => () => checkGuide({...guide, ...change})
  assert.throws(withChange({diagram:{...guide.diagram, recipient:null}}), /destination/)
  assert.throws(withChange({diagram:{...guide.diagram, outputs:[]}}), /BO-01/)
  assert.throws(withChange({features:[...guide.features, guide.features[0]]}), /BO-01/)
  assert.throws(withChange({recovery:['See #9061','Open an implementation ticket.']}), /BO-01/)
  for (const names of [['io','io.limit'],['io.limit','io'],['k','k']]) {
    const entries = names.map(name => [name, false, 'Disabled'])
    assert.throws(withChange({config:{section:'runner',entries}}), /conflicting/i)
  }
})
