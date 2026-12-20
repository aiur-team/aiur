import assert from 'node:assert/strict'
import test from 'node:test'
import { currentId, currentHash, migrateReviewKeys } from '../docs/research/2026-12-15-aiur-v1-component-review/library/src/home/trials.js'
import { readGuides } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/guide.mjs'
import { root, plan, sources, read } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'
import { skillTree } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'

test('one registry keeps old bookmarks, conflicting notes and saved positions', () => {
  const aliases = ['model-registry', 'login-profiles', 'group-providers']
  for (const id of aliases) {
    assert.equal(currentId(id), 'group-providers')
    assert.equal(currentHash('#component/' + id), '#component/group-providers')
  }
  const before = { state: 'unsure', note: 'check identity' }
  const current = { state: 'ready', note: 'review route' }
  const prefs = { saved: aliases, reviews: {'login-profiles': before, 'group-providers': current} }
  migrateReviewKeys(prefs)
  assert.deepEqual(prefs.saved, ['group-providers'])
  assert.deepEqual(Object.keys(prefs.reviews), ['group-providers'])
  assert.equal(current.state, 'ready')
  assert.match(current.note, /review route/)
  assert.match(current.note, /check identity/)
  const once = structuredClone(prefs)
  migrateReviewKeys(prefs)
  assert.deepEqual(prefs, once)
})

test('account ordering and paying for more effort remain independent choices', () => {
  const guide = readGuides(root).get('BO-24')
  assert.equal(guide.config.section, 'providers')
  const values = Object.fromEntries(guide.config.entries.map(([key,value]) => [key,value]))
  assert.deepEqual(values, {route_priority:['review-work','general-team'], allocation:'ordered', boost:false})
  const { contract } = sources.find(s => s.id === 'BO-24')
  for (const term of ['registerRoute(', 'accountRef', 'billingRef', 'chooseProvider(', 'routePriority', 'allocation', 'boost']) {
    assert(contract.includes(term), term)
  }
  assert.equal(plan.tickets.find(t => t.id === 'BO-24').component, 'group-providers')
})

test('the read-only directory opens at /aiur while audit stays opt-in', () => {
  const { leaves } = skillTree(root + '/..')
  const route = id => leaves.find(leaf => leaf.id === id).name
  assert.equal(route('BO-42'), '/aiur')
  assert.equal(route('audit'), '/aiur-tools audit')
  const directory = read('integration/interfaces.json').find(c => c.capability === 'skill-directory')
  assert.deepEqual([directory.owner, directory.entry, directory.effect], ['BO-42',route('BO-42'),'read'])
  assert.equal(plan.tickets.find(t => t.id === 'BO-42').skill, '/aiur-tools discover')
})
