// Run only in a trusted checkout. All behavioral checks live with the corresponding model.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { bindings, catalog, files, flows, renderIndex, checkCoverage, validateFlow } from '../docs/formal/catalog.mts'

const dir = new URL('../docs/formal/', import.meta.url)
const source = (name) => readFileSync(new URL(name, dir), 'utf8')
const active = catalog.filter(row => !row.held)
const graph = JSON.parse(source('../research/2026-12-15-aiur-v1-component-review/implementation/graph.json'))

test('the V1 workflow runs this suite on pull requests, merges and the landing queue', () => {
  const workflow = source('../../.github/workflows/v1.yml')
  for (const event of ['pull_request', 'push']) assert.ok(workflow.includes(event + ':\n    branches: [v1]'))
  assert.match(workflow, /merge_group:\s+types: \[checks_requested\]/)
  assert.match(workflow, /^      - run: node --test checks\/\*\.test\.mjs$/m)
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

test('every selected model runs exactly once in a read-only process', async () => {
  const root = join(import.meta.dirname, '..')
  const worker = join(root, 'checks/run-formal.mjs')
  const allowed = [worker, join(root, 'components/verify/tools'), join(root, 'docs')]
  const actual = readdirSync(dir).filter(file => file.endsWith('.mts') && file !== 'catalog.mts')
  const flowDir = new URL('flows/', dir)
  if (lstatSync(flowDir, { throwIfNoEntry: false })?.isDirectory())
    actual.push(...readdirSync(flowDir).filter(name => name.endsWith('.mts')).map(name => 'flows/' + name))
  checkCoverage(actual)
  // Keep each process isolated. In a large checkout one serial check competes with the entire CI budget.
  const groups = Array.from({ length: Math.min(3, availableParallelism()) }, () => [])
  let index = 0
  for (const id of files.keys()) groups[index++ % groups.length].push(id)
  const results = await Promise.all(groups.map(async ids => {
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--permission', ...allowed.map(path => '--allow-fs-read=' + path), worker, ...ids,
    ], { cwd: root, env: {}, timeout: 180_000, encoding: 'utf8' })
    const rows = JSON.parse(stdout)
    assert.deepEqual(rows.map(row => row.file), ids.map(id => join(root, 'docs/formal', files.get(id))))
    return rows
  }))
  const all = results.flat()
  assert.deepEqual(all.map(row => row.file).sort(), [...files.values()].map(path => join(root, 'docs/formal', path)).sort())
  for (const row of all) {
    assert.match(row.sha256, /^[a-f0-9]{64}$/)
    assert.ok(Number.isSafeInteger(row.passed) && row.passed > 0, row.file)
    assert.equal(row.failed, 0, row.file)
    console.log('model', row.file.slice(root.length + 1), row.sha256, row.passed, 'passed')
  }
  console.log(all.length + ' reference models · ' + all.reduce((n, row) => n + row.passed, 0) + ' named checks')
})
