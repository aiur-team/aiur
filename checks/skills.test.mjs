import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { pluginName, skillIndex } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-index.mts'
import { anchor } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'
import { syncSkillStatus } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-status.mts'

const here = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/integration'
const text = file => readFileSync(here + '/' + file, 'utf8')
const { rows, byId, rules } = skillIndex()

test('the hierarchy counts each guide once and distinguishes draft files from proposals', () => {
  syncSkillStatus()
  const files = globSync('**/SKILL.md', {cwd:here + '/..'}).map(path => '../' + path)
  assert.deepEqual(rows.filter(s=>s.status==='File').map(s=>s.guide).sort(), files.sort())
  const plan = JSON.parse(text('../../plan.json'))
  assert.deepEqual(rows.filter(s=>s.status==='Outline').map(s=>s.id).sort(), plan.tickets.map(t=>t.id).sort())
  const routes = byId.get('/aiur-login').when.map(([,id])=>id)
  assert.deepEqual(new Set(routes), new Set(rows.filter(r=>r.status==='File' && r.id!=='/aiur-login').map(r=>r.id)))
  assert.equal(byId.get('/artifact-sync').owner, 'BO-63')
  assert.equal(byId.get('/new').owner, 'BO-24')
  assert(!byId.get('BO-01').when.some(([,target])=>target==='/aiur-login'))
  assert(!byId.has('/aiur-command'))
})

test('Donate branches from the directory to one planned guide and keeps existing tool ownership', () => {
  const { capability } = JSON.parse(text('groups.json')).find(g => g.name === 'Donate')
  const guide = byId.get(capability.id)
  assert.ok(guide, 'Missing Donate guide')
  assert.equal(guide.name, capability.skill)
  assert.equal(guide.owner, 'donate')
  assert.equal(guide.status, 'Guide')
  assert.equal(guide.family, '/aiur')
  assert.equal(guide.area, 'root')
  assert.equal(guide.guide, '../../../2026-12-17-volunteer-agents/GUIDE.md')
  assert.match(text(guide.guide), /^## Donate$/m)
  assert(byId.get('BO-42').when.some(([,id]) => id === guide.id))
  const owners = JSON.parse(text('../../plan.json')).tickets
  const branches = guide.when.map(([,id]) => byId.get(id).owner)
  for (const slug of capability.uses) {
    assert(branches.includes(owners.find(t => t.component === slug).id), slug)
  }
  assert(text('SKILLS.md').includes('](' + guide.guide + ')'))
  assert(text('SKILL-MAP.svg').includes('id="entry-' + guide.number + '"'))
})

test('Updates opens one Integrate guide and consults only the skill for the outstanding question', () => {
  const { capability, category } = JSON.parse(text('groups.json')).find(g => g.name === 'Updates')
  const guide = byId.get(capability.id)
  assert.ok(guide, 'Missing Updates guide')
  assert.equal(guide.name, '/aiur updates')
  assert.equal(guide.name, capability.skill)
  assert.equal(guide.owner, 'updates')
  assert.equal(guide.status, 'Guide')
  assert.equal(guide.area, category)
  assert.equal(guide.area, 'extend')
  assert.equal(pluginName(guide.name), 'aiur:discover updates')
  assert.equal(guide.guide, '../../../../spec/updates.md#agent-brief')
  const spec = text(guide.guide.split('#')[0])
  assert.equal(spec, readFileSync(capability.spec, 'utf8'))
  assert.match(spec, /^## Agent brief$/m)
  assert.match(spec, /\/issues\/9419\)/)
  assert(byId.get('BO-42').when.some(([,id]) => id === guide.id))
  assert.deepEqual(guide.when.map(([,id])=>id), ['BO-55','BO-20','BO-15'])
  assert(text('SKILLS.md').includes('](' + guide.guide + ')'))
})

test('every rule points back to its exact consumers and every map target resolves', () => {
  const study = text('../../studies/skills.md')
  const map = text('SKILL-MAP.svg')
  const report = text('SKILL-STATUS.md')
  for (const rule of Object.keys(rules)) {
    const section = study.split('### Rule ' + rule + '\n')[1].split(/### Rule |<!-- skill-study:end/)[0]
    const links = Array.from(section.matchAll(/\[`([^`]+)`\]\(/g), m=>m[1])
    assert.deepEqual(links.sort(), rows.filter(s=>s.rule===rule).map(s=>s.name).sort())
  }
  for (const s of rows) {
    const item = map.split('<g id="entry-'+s.number+'">')[1].split('</g>')[0]
    assert(item.includes('SKILL-STATUS.md#'+anchor(s.name)+'"'), s.name)
    for (const [,target] of s.when ?? []) {
      assert(item.includes('SKILL-STATUS.md#'+anchor(byId.get(target).name)+'"'),s.name+' → '+target)
    }
    const detail = report.split('### '+s.name+'\n')[1].split('\n')[0]
    for (const c of s.citations) assert(detail.includes(']('+c.url+')'),c.url)
  }
  assert(byId.get('BO-67').citations.some(c=>c.name==='mcp-builder'))
  assert(!byId.get('BO-53').citations.some(c=>c.name==='mcp-builder'))
})

test('plugin hosts qualify each export once while action arguments and standalone names survive', () => {
  const exported = new Map()
  const actions = new Set()
  for (const row of rows) {
    const route = pluginName(row.name)
    const [qualified, ...args] = route.split(' ')
    const [source, ...expected] = row.name.split(' ')
    assert.match(qualified, /^aiur:[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert(!qualified.startsWith('aiur:aiur-'))
    assert(qualified.split(':')[1].length <= 64)
    assert.deepEqual(args, expected)
    assert.equal(exported.get(qualified) ?? source, source, 'Two files share ' + qualified)
    exported.set(qualified, source)
    assert(!actions.has(route), route)
    actions.add(route)
  }
  assert.equal(pluginName('/aiur'), 'aiur:discover')
  assert.equal(pluginName('/aiur-agent-run run'), 'aiur:agent run')
  assert.equal(pluginName('/aiur-research-spike reconcile'), 'aiur:research-spike reconcile')
  assert.equal(pluginName('/artifact-bridge'), 'aiur:artifact-bridge')
  assert.equal(pluginName('/aiur-artifact-bridge'), 'aiur:artifacts')
  assert.deepEqual(skillIndex(here).rows, rows)
})

test('the website can group the same skills on its Node 20 build host', t => {
  t.mock.method(Map, 'groupBy', () => assert.fail('Map.groupBy is unavailable on the website build host'))
  assert.deepEqual(skillIndex(here).rows, rows)
})
