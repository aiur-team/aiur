import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { catalog, groupGuide, groupLookup } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/groups.mts'
import { displayName, isDeferred } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'
import { plan, root } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'

const read = file => readFileSync(root + '/' + file, 'utf8')
const active = plan.tickets.filter(t => !isDeferred(t.id))
const run = (...args) => execFileSync(process.execPath, ['--permission', '--allow-fs-read=.', 'docs/v1.mts', ...args],
  { encoding:'utf8', timeout:45_000, stdio:'pipe' }).trim()

test('each active tool has exactly one public group and a link back from its specification', () => {
  assert.equal(catalog.length, 48)
  assert.equal(new Set(catalog.map(g => g.name.toLowerCase())).size, catalog.length)
  assert.deepEqual(new Set(catalog.map(g => g.category)), new Set(plan.epics.map(e => e.key)))
  assert.deepEqual(catalog.flatMap(g => g.members).sort(), active.map(t => t.component).sort())
  const guide = groupGuide()
  assert.equal(guide, read('integration/GROUPS.md').trimEnd())
  for (const group of catalog) {
    assert.match(group.name, /^[a-z]+$/i)
    assert.ok(group.boundary.trim())
    const section = guide.split('\n### ' + group.name + '\n')[1].split('\n#')[0]
    for (const slug of group.members) {
      const t = active.find(t => t.component === slug)
      assert.ok(section.includes('[' + displayName(t) + '](../components/' + t.id + '.md)'))
      assert.ok(read('components/' + t.id + '.md').includes('(../integration/GROUPS.md#' + group.name.toLowerCase() + ')'))
    }
  }
})

test('Aiur reuses the setup and help entries without registering a new tool or alias', () => {
  const products = catalog.filter(g => g.choice === 'composition')
  assert.deepEqual(products.map(g => g.name), ['Aiur','Verify','Donate','Updates'])
  const aiur = catalog.find(g => g.category === 'run')
  assert.equal(aiur.name, 'Aiur')
  assert.deepEqual(aiur.members, [])
  const {id, icon, level, skill, cli, interfaces, uses, spec, ticket} = aiur.capability
  assert.deepEqual([id, icon, level, spec, ticket], ['aiur','aiur',4,'docs/spec/aiur.md',9422])
  assert.deepEqual(uses, ['project-setup','cli','executor-fallback'])
  assert.deepEqual(interfaces, ['Skill','CLI'])
  assert.deepEqual([skill, cli], ['/aiur-init','aiur --help'])
  const ports = JSON.parse(read('integration/interfaces.json')).flatMap(row => [row,...row.more ?? []])
  for (const [entry, owner] of [[skill,'BO-54'], [cli,'BO-45'], ['/aiur','BO-42']]) {
    assert.deepEqual(ports.filter(p=>p.entry===entry || p.cli===entry).map(p=>p.owner), [owner])
  }
  const handoff = run('groups', 'aiur')
  assert.match(handoff, /#9422.+design review only/)
  for (const slug of uses) {
    const owner = active.find(t=>t.component===slug)
    assert.ok(handoff.includes('node docs/v1.mts '+owner.id))
  }
  assert.equal(JSON.parse(read('integration/scopes.json')).aiur.product, null)
  assert.ok(groupGuide().includes('../../../../spec/aiur.md'))
})

test('Donate is discoverable without taking over a tool or authorizing work', () => {
  const donate = catalog.find(g=>g.name==='Donate')
  assert.deepEqual(donate.members, [])
  assert.equal(donate.category, 'usage')
  const { id, level, ticket, uses } = donate.capability
  assert.deepEqual([id, level, ticket], ['donate', 4, 9400])
  assert.equal(new Set(uses).size, uses.length)
  for (const slug of uses) assert.ok(active.some(t => t.component === slug), slug)
  assert.ok(uses.includes('group-quota') && uses.includes('spend-limits') && uses.includes('group-runner'))
  assert.equal(catalog.flatMap(g => g.members).includes(id), false)
  const page = groupGuide().split('### Donate')[1].split('###')[0]
  assert.ok(page.includes('../../../../spec/volunteer-agents.md'))
  assert.ok(page.includes('/issues/' + ticket))
  assert.match(groupLookup('donate'), /docs\/spec\/volunteer-agents\.md/)
  assert.match(groupLookup('Donate'), /#9400.+standalone helper/)
  assert.ok(read('../../../spec/volunteer-agents.md').includes('GROUPS.md#donate'))
})

test('related tools have one compact feature list and one combined diagram without changing install scope', () => {
  const choices = Object.groupBy(catalog, g => g.choice)
  assert.equal(choices.keep.length, 21)
  assert.equal(choices.list.length, 14)
  assert.deepEqual(choices.preset.map(g => g.name).sort(), ['Chat','Dashboard','Gateway','Request','Tickets','Voice'])
  assert.deepEqual(choices.share.map(g => g.name).sort(), ['History','Review','Workspaces'])
  for (const g of catalog) {
    assert.equal(g.members.length === 1, g.choice === 'keep')
    if (g.members.length === 1) {
      assert.equal(g.diagram, undefined)
      assert.equal(g.features, undefined)
      continue
    }
    assert.ok(g.summary.length && g.summary.length < 110, g.name)
    assert.equal(g.features.length, 3)
    assert.equal(new Set(g.features).size, g.features.length)
    const {input, center, work, outputs, signal, recipient} = g.diagram
    assert.ok(center && outputs.length && outputs.length <= 3, g.name)
    assert.equal(Boolean(signal), Boolean(recipient))
    for (const [icon, label] of [input, work, ...outputs, signal, recipient].filter(Boolean)) {
      assert.match(icon, /^[a-z][a-z0-9-]+$/)
      assert.ok(label.length && label.length <= 26, g.name)
    }
  }
})

test('group lookup finds a bounded tool brief without replacing the original ticket or command', () => {
  const voice = run('groups', 'Voice')
  assert.equal(groupLookup('voice'), voice)
  assert.match(voice, /Speech Synthesis — node docs\/v1.mts BO-73/)
  assert.match(voice, /microphone only for input/)
  const narration = run('9327')
  assert.match(narration, /Catalog group Voice/)
  assert.match(narration, /components\/BO-73.md#v1-73-a/)
  assert.doesNotMatch(narration, /components\/speech-transcription\//)
  assert.throws(() => groupLookup('nonexistent'), /Unknown group/)
  assert.throws(() => run('groups', 'voice', '--install'), /Choose one component/)
})

test('every group defines its factory role, optional product use and permission boundary', () => {
  const scopes = JSON.parse(read('integration/scopes.json'))
  assert.deepEqual(Object.keys(scopes).sort(), catalog.map(g=>g.name.toLowerCase()).sort())
  for (const [key,s] of Object.entries(scopes)) {
    assert(['code','skill','both'].includes(s.boundary),key)
    const notes = groupLookup(key)
    for(const value of [s.factory,s.guard,...(s.product === null ? [] : [s.product])]) {
      assert(value && value.split(/\s+/).length <= 20,key)
      assert(notes.includes(value) && groupGuide().includes(value),key)
    }
  }
  assert.equal(scopes.analytics.boundary,'code')
  assert.equal(scopes.optimize.boundary,'skill')
  assert.equal(scopes.experiments.boundary,'both')
  assert.equal(scopes.merge.product,null)
})
