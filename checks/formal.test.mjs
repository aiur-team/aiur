// Run only in a trusted checkout. All behavioral checks live with the corresponding model.
import assert from 'node:assert/strict'
import { relative, join } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'
import { select } from './verify-models.mjs'
import { test } from 'node:test'
import { bindings, catalog, files, flows, renderIndex, checkCoverage, validateFlow } from '../docs/formal/catalog.mts'

const dir = new URL('../docs/formal/', import.meta.url)
const source = (name) => readFileSync(new URL(name, dir), 'utf8')
const active = catalog.filter(row => !row.held)
const plan = '../research/2026-12-15-aiur-v1-component-review/implementation/'
const graph = JSON.parse(source(plan + 'graph.json'))

test('the V1 workflow runs this suite on pull requests, merges and the landing queue', () => {
  const workflow = source('../../.github/workflows/v1.yml')
  for (const event of ['pull_request', 'push']) assert.ok(workflow.includes(event + ':\n    branches: [v1]'))
  assert.match(workflow, /merge_group:\s+types: \[checks_requested\]/)
  assert.match(workflow, /node scripts\/ci\/run\.mts/)
})

test('the formal index follows the owner inventory and every work packet', () => {
  assert.equal(source('INDEX.md'), renderIndex(), 'Run node docs/formal/catalog.mts --write')
  const designIds = Array.from({ length: 78 }, (_, index) => 'BO-' + String(index + 1).padStart(2, '0'))
  assert.deepEqual(catalog.filter(row => row.graph).map(row => row.id), designIds)
  assert.deepEqual(catalog.filter(row => row.held).map(row => row.id), ['BO-70', 'BO-71'])
  assert.equal(new Set(active.map(row => row.group)).size, 48)
  assert.equal(active.filter(row => row.graph).length, 76)
  assert.deepEqual(active.filter(row => !row.graph).map(row => row.id).sort(), ['Aiur', 'BO-79', 'Donate', 'Updates', 'Verify'])
  assert.deepEqual(flows, ['Dispatch', 'Landing', 'Resume'])
  assert.equal(files.size, 84)
  assert.equal(graph.tickets.length, 285)
  assert.equal(graph.tickets.filter(t => !['BO-70', 'BO-71'].includes(t.component)).length, 279)
  for (const { id, tracker, component } of graph.tickets) {
    assert.equal('BO-' + id.split('-')[1], component)
    const expected = ['BO-70', 'BO-71'].includes(component) ? undefined : component
    for (const alias of [id, component, String(tracker), '#' + tracker]) assert.equal(bindings.get(alias), expected, alias)
  }
  const login = active.find(row => row.id === 'BO-79')
  assert.equal(login.group, 'Models')
  assert.deepEqual(login.tickets, ['V1-79-A', 'V1-79-B', 'V1-79-C', 'V1-79-D'])
  for (const [issue, owner] of Object.entries({ 9422: 'Aiur', 9544: 'Verify', 9400: 'Donate', 9419: 'Updates' })) {
    assert.equal(bindings.get(issue), owner)
    assert.equal(bindings.get('#' + issue), owner)
  }
  for (const row of active) {
    assert.equal(files.get(row.id), row.id + '.mts')
    for (const ticket of row.tickets) assert.equal(bindings.get(ticket), row.id, ticket)
  }
  for (const name of flows) assert.equal(files.get(name), 'flows/' + name + '.mts')
})

test('each active design and ticket section links back to its own reference model', () => {
  const prefix = 'https://github.com/aiur-team/aiur/blob/v1/docs/formal/'
  const targets = text => [...text.matchAll(/\[Reference model\]\(([^)]+)\)/g)].map(m => m[1])
  for (const row of catalog) {
    const expected = row.held ? [] : [prefix + files.get(row.id)]
    const design = source(row.source)
    assert.deepEqual(targets(design.split('\n## ')[0]), expected, row.source)
    if (row.graph || row.id === 'BO-79') {
      const page = row.graph ? design : source(plan + 'components/BO-79.md')
      for (const id of row.tickets) {
        const unit = page.split('\n### ' + id + '\n')[1]?.split('\n### ')[0]
        assert.ok(unit, id + ' missing')
        assert.deepEqual(targets(unit), expected, id)
      }
    }
  }
})

test('the inventory rejects missing, duplicate, unknown and held models', () => {
  const valid = [...files.values()]
  checkCoverage(valid)
  assert.throws(() => checkCoverage(valid.slice(1)), /missing/)
  assert.throws(() => checkCoverage(valid.slice(0, -1)), /missing/)
  assert.throws(() => checkCoverage([...valid, valid[0]]), /duplicate/)
  assert.throws(() => checkCoverage([...valid, 'BO-70.mts']), /hold/)
  assert.throws(() => checkCoverage([...valid, 'BO-80.mts']), /unexpected/)
  assert.throws(() => checkCoverage([...valid, 'flows/Other.mts']), /unexpected/)
})

test('a flow requires distinct owners, even when issues have multiple aliases', () => {
  const check = owners => validateFlow('Landing', {
    contract: { flow: 'Landing', owners, scope: 'one', progress: 'once', assumptions: ['on'], invariants: ['only'], exclusions: ['off'] },
    step() {},
  })
  check({ '#9544': 'Review proof', '#9340': 'Read the check' })
  check({ '#9544': 'Review proof', '#9400': 'Check volunteer limits' })
  assert.throws(() => check({ '#9544': 'Review', 9544: 'Also review' }), /duplicate/)
  assert.throws(() => check({ 'V1-01-A': 'Reserve', 9061: 'Also reserve' }), /duplicate/)
  assert.throws(() => check({ 'V1-01-A': 'Reserve', 'V1-01-B': 'Open' }), /handoff/)
  for (const ref of ['V1-70-A', 'BO-77', 'Dispatch', '#BO-01', '#09400'])
    assert.throws(() => check({ '#9544': 'Review', [ref]: 'Other' }), /unknown/)
})

const inputs = new Set(['README.md', 'INDEX.md', 'catalog.mts'])
function inventory(entries) {
  const roots = []
  for (const { path, file, directory } of entries) {
    if (directory) {
      assert.ok(path === 'flows' || files.get(path) === path + '.mts', 'orphan directory ' + path)
      continue
    }
    assert.ok(file, 'non-file in inventory ' + path)
    if (inputs.has(path)) continue
    const [owner, name, extra] = path.split('/')
    if (!name || owner === 'flows') roots.push(path)
    else assert.ok(!extra && files.has(owner) && name.endsWith('.mts'), 'unexpected helper ' + path)
  }
  checkCoverage(roots)
}

test('only registered roots and their own helpers occupy the model tree', () => {
  const root = join(import.meta.dirname, '../docs/formal')
  const entries = readdirSync(root, { recursive: true, withFileTypes: true }).map(entry => ({
    path: relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'),
    file: entry.isFile(), directory: entry.isDirectory(),
  }))
  inventory(entries)
  assert.throws(() => inventory([...entries, { path: 'BO-99', directory: true }]), /orphan/)
  assert.throws(() => inventory([...entries, { path: 'BO-77.ts', file: true }]), /unexpected/)
  assert.throws(() => inventory([...entries, { path: 'BO-03/link' }]), /non-file/)
})

test('a focused model selection cannot silently broaden to the whole inventory', () => {
  assert.deepEqual(select(['BO-03', 'Dispatch']), ['BO-03', 'Dispatch'])
  assert.deepEqual(select(['--all']), [...files.keys()])
  for (const invalid of [[], ['--all', 'BO-03'], ['unknown'], ['BO-70'], ['BO-03', 'BO-03']])
    assert.throws(() => select(invalid))
})
