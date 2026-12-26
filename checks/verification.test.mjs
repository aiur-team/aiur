import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { graph, read, root } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'
import { rows, note, probes, verificationCue, validateMethods } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/methods.mts'
import { skillTree } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'
import { catalog, groupLookup } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/groups.mts'

const { leaves } = skillTree(root + '/..')
const formal = leaves.filter(l => l.id === 'formal')
const byTicket = new Map(graph.tickets.map(t => [t.id, t.component]))

test('One shared procedure reaches exactly the selected unit of each conditional owner', () => {
  validateMethods(rows)
  assert.equal(formal.length, 1)
  const [route] = formal
  assert.equal(route.name, '/aiur-verify')
  assert.equal(route.owner, 'verify')
  assert.equal(route.rule, 'counterexample')
  const [file, fragment] = route.guide.split('#')
  const guide = readFileSync(root + '/integration/' + file, 'utf8')
  const table = readFileSync(root + '/integration/METHODS.md', 'utf8').split('\n')
  assert(guide.toLowerCase().replaceAll(' ', '-').includes('##-' + fragment + '\n'))
  for (const row of rows) {
    const owner = byTicket.get(row.ticket)
    const branch = leaves.find(l => l.id === owner)
    const cues = (branch.when ?? []).filter(([, target]) => target === route.id)
    assert.deepEqual(cues, row.when ? [[row.when, route.id]] : [], owner)
    const doc = readFileSync(root + '/components/' + owner + '.md', 'utf8')
    const section = doc.split('### ' + row.ticket + '\n')[1].split('\n### ')[0]
    const decision = table.find(line => line.includes(' · ' + row.ticket + ' · '))
    for (const detail of [row.rule, row.model, row.assumes, row.how, row.boundary]) {
      assert(section.includes(detail) && decision?.includes(detail) && note(owner).includes(detail), row.ticket)
    }
    assert(note(row.ticket, 'brief').includes('node docs/v1.mts ' + owner), row.ticket)
    assert.equal(section.includes('[' + route.name + '](../integration/' + route.guide + ')'), Boolean(row.when), row.ticket)
    assert.equal(note(owner), note(row.ticket))
    assert.equal(note(owner).includes(route.name), Boolean(row.when), owner)
  }
})

test('Verify is discoverable independently without duplicating Tests or Dashboard', () => {
  const { capability, members, category } = catalog.find(g => g.name === 'Verify')
  assert.equal(category, 'ship')
  assert.deepEqual(members, [])
  assert.deepEqual(capability.uses, ['group-testing', 'dashboard'])
  assert.equal(capability.ticket, 9544)
  assert.equal(capability.skill, formal[0].name)
  assert.equal(capability.command.effect, 'read')
  assert.match(groupLookup('verify'), /#9544/)
  assert.match(readFileSync(capability.spec, 'utf8'), /\/aiur-component-test formal/)
  assert.match(readFileSync('components/verify/SKILL.md','utf8'), /^name: aiur-verify$/m)
})

test('The design points from one checkable rule to its owning unit and keeps extra checks optional', () => {
  const guide = readFileSync(root + '/integration/VERIFICATION.md', 'utf8')
  assert(guide.includes('## Design for verification\n'))
  for (const row of rows) {
    const ticket = graph.tickets.find(t => t.id === row.ticket)
    const spec = readFileSync(root + '/components/' + ticket.component + '.md', 'utf8')
    const design = spec.split('## Design\n')[1].split('\n## ')[0]
    const rule = design.split('\n').find(line => line.includes('VERIFICATION.md#design-for-verification'))
    const cue = verificationCue(ticket.component)
    assert.equal(cue, verificationCue(ticket.id))
    assert(cue.includes('#' + ticket.tracker) && cue.includes(row.rule), row.ticket)
    assert.equal(cue.includes('Optional'), Boolean(row.when), row.ticket)
    assert(rule?.includes(row.rule), row.ticket)
    assert(rule.includes('[#' + ticket.tracker + '](#' + row.ticket.toLowerCase() + ')'), row.ticket)
    assert(rule.includes('Direct test'), row.ticket)
    assert.equal(rule.includes('Optional'), Boolean(row.when), row.ticket)
    if (row.when) {
      assert(rule.includes(row.method), row.ticket)
      assert(rule.toLowerCase().includes(row.when.toLowerCase()), row.ticket)
    }
  }
})

test('Prior experiments are linked only from the units they inform', () => {
  assert(probes['V1-01-C'].includes('RUNNER.md'))
  assert(probes['V1-77-A'].includes('EVIDENCE.md'))
  for (const ticket of graph.tickets) {
    const spec = readFileSync(root + '/components/' + ticket.component + '.md', 'utf8')
    const section = spec.split('### ' + ticket.id + '\n')[1].split(/\n#{2,3} /)[0]
    const links = [...section.matchAll(/\(\.\.\/\.\.\/\.\.\/2026-12-17-reuse-options\/probes\/([^)]+)\)/g)]
    assert.deepEqual(links.map(match => match[1]), probes[ticket.id] ?? [], ticket.id)
  }
})

test('A missing model or assumption, invalid trigger, invented checker or cross-owner edit fails the map', () => {
  const candidate = rows.find(r => r.when)
  const direct = rows.find(r => !r.when)
  for (const [row, change] of [
    [candidate,{when: undefined}], [candidate,{when:'  '}], [direct,{when:'Always'}],
    [direct,{method:'proof'}], [candidate,{ticket:direct.ticket}], [candidate,{boundary:''}],
    [direct,{model:undefined}], [candidate,{model:'input → '}], [candidate,{model:'no result'}],
    [direct,{assumes:''}], [candidate,{assumes:'one|two'}]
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
