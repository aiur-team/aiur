import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { graph, read, root } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'
import { rows, note, validateMethods } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/methods.mts'
import { skillTree } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'

const { leaves } = skillTree(root + '/..')
const formal = leaves.filter(l => l.id === 'formal')
const byTicket = new Map(graph.tickets.map(t => [t.id, t.component]))

test('One shared procedure reaches exactly the selected unit of each conditional owner', () => {
  validateMethods(rows)
  assert.equal(formal.length, 1)
  const [route] = formal
  assert.equal(route.name, '/aiur-component-test formal')
  assert.equal(route.owner, 'BO-77')
  assert.equal(route.rule, 'counterexample')
  const [file, fragment] = route.guide.split('#')
  const guide = readFileSync(root + '/integration/' + file, 'utf8')
  assert(guide.toLowerCase().replaceAll(' ', '-').includes('##-' + fragment + '\n'))
  for (const row of rows) {
    const owner = byTicket.get(row.ticket)
    const branch = leaves.find(l => l.id === owner)
    const cues = (branch.when ?? []).filter(([, target]) => target === route.id)
    assert.deepEqual(cues, row.when ? [[row.when, route.id]] : [], owner)
    const doc = readFileSync(root + '/components/' + owner + '.md', 'utf8')
    const section = doc.split('### ' + row.ticket + '\n')[1].split('\n### ')[0]
    assert(section.includes(row.rule) && section.includes(row.boundary), row.ticket)
    assert.equal(section.includes('[' + route.name + '](../integration/' + route.guide + ')'), Boolean(row.when), row.ticket)
    assert.equal(note(owner), note(row.ticket))
    assert.equal(note(owner).includes(route.name), Boolean(row.when), owner)
  }
})

test('A missing trigger, stray trigger, invented checker or cross-owner edit fails the map', () => {
  const candidate = rows.find(r => r.when)
  const direct = rows.find(r => !r.when)
  for (const [row, change] of [
    [candidate,{when: undefined}], [candidate,{when:'  '}], [direct,{when:'Always'}],
    [direct,{method:'proof'}], [candidate,{ticket:direct.ticket}], [candidate,{boundary:''}]
  ]) {
    assert.throws(() => validateMethods(rows.map(r => r === row ? {...r,...change} : r)))
  }
})

test('A Rust harness follows a Rust implementation. Bash commands get direct host checks', () => {
  const languages = read('../../2026-12-17-reuse-options/languages.json')
  const byOwner = new Map(languages.map(r => [r.id,r.primary]))
  for (const row of rows) {
    const implementation = byOwner.get(byTicket.get(row.ticket))
    assert(implementation, row.ticket)
    if (row.method === 'Kani') assert.equal(implementation, 'Rust', row.ticket)
    if (implementation === 'Bash') assert.equal(row.method, 'Test', row.ticket)
  }
})
