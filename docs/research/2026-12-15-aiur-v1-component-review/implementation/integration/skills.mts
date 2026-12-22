// Offline research index. No installation, skill loading or operation dispatch.
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {plan, read} from '../tools/graph.mts'
import {skillAliases} from '../../library/src/home/trials.js'

import {skillTree, anchor, study, type Leaf} from './skill-tree.mts'
import {syncSkillStudy} from './skill-study.mts'
import {syncSkillStatus} from './skill-status.mts'

const local = (name: string) => join(import.meta.dirname, name)
const text = (name: string) => readFileSync(local(name), 'utf8')
const tree = skillTree(local('../..'))
const {leaves, items, owners, rules, links, checkpoint, catalog} = tree
const hints = new Map<string, Set<string>>()
function suggest(term: string, id: string) {
  const ids = hints.get(term) ?? new Set<string>()
  ids.add(id)
  hints.set(term, ids)
}

for (const term of skillAliases(checkpoint)) suggest(term, 'meta-improve')
const members = new Map<string,string>()
for (const t of plan.tickets) {
  if (leaves.find(l => l.id === t.id)?.name !== t.skill) suggest(t.skill, t.id)
  for (const id of t.members) {
    assert(!members.has(id) && items.has(id), id)
    members.set(id, t.id)
  }
  for (const key of new Set([t.component,...t.members])) {
    const item = items.get(key)
    for (const term of [item.skill, ...skillAliases(item)]) suggest(term, t.id)
  }
}
assert.equal(members.size, 113)
assert.deepEqual([...members.keys()].sort(), catalog.items.map(i=>i.id).filter(id=>!catalog.internal.includes(id)).sort())

function validate(list: Leaf[]) {
  const byId = new Map(list.map(l => [l.id,l]))
  const seen = new Set<string>()
  const visiting = new Set<string>()
  function visit(id: string) {
    if (seen.has(id)) return
    assert(!visiting.has(id), 'Cycle through ' + id)
    visiting.add(id)
    const leaf = byId.get(id)
    assert(leaf, 'Missing target ' + id)
    const cues = new Set<string>(), targets = new Set<string>()
    for (const [cue, target] of leaf.when ?? []) {
      assert(cue.trim() && !cues.has(cue) && !targets.has(target), 'Duplicate branch ' + id)
      cues.add(cue)
      targets.add(target)
      visit(target)
    }
    visiting.delete(id)
    seen.add(id)
  }
  assert.equal(byId.size,list.length,'Duplicate action ID')
  assert.equal(new Set(list.map(l=>anchor(l.name))).size,list.length,'Duplicate skill route')
  for (const l of list) {
    const validName = l.id === 'BO-42' ? l.name === '/aiur'
      : l.id === 'donate' || l.id === 'updates' ? l.name === '/aiur ' + l.id
      : /^\/aiur-[a-z-]+( [a-z-]+)?$/.test(l.name)
    assert(l.task && l.owner && validName, l.name)
    if (l.rule) assert(Object.hasOwn(rules,l.rule),'Unowned rule ' + l.rule)
    visit(l.id)
  }
  return byId
}

const index = validate(leaves)
for (const {id} of links) assert(index.has(id), 'Orphan branch ' + id)
const routes = new Map(leaves.map(l=>[l.name,l]))
for (const {capability, kind, owner, entry} of read('integration/interfaces.json')) {
  assert.equal(members.get(capability),owner)
  if (kind === 'skill') assert.equal(routes.get(entry)?.owner,owner,entry)
}
for (const [id, rule] of Object.entries(rules)) {
  assert(owners.has(rule.owner) && rule.text && leaves.some(l=>l.rule===id),id)
}
assert.equal(new Set(Object.values(rules).map(r=>r.text.trim())).size,21)
syncSkillStudy(process.argv.includes('--write'), tree)
for (const leaf of leaves) {
  const [path, section] = leaf.guide.split('#')
  const content = text(path)
  if (section) assert(content.split('\n').some(line => /^#+ /.test(line) &&
    anchor(line.replace(/^#+ /,''))===section), leaf.guide)
  if (leaf.id.startsWith('BO-')) suggest(leaf.name.split(' ')[0],leaf.id)
}
for (const [hint,ids] of hints) {
  const exact = routes.get(hint)
  if (exact) assert.deepEqual([...ids],[exact.owner], 'Alias shadows ' + hint)
}
assert.deepEqual([...hints.get('/aiur')!],['BO-42'])
assert.equal(routes.get('/aiur')?.id,'BO-42')
assert.deepEqual([...hints.get('/aiur-tools discover')!],['BO-42'])
assert.equal(routes.get('/aiur-tools audit')?.id,'audit')
assert.equal(routes.get('/aiur-voice adapters')?.id,'BO-74')
assert.deepEqual([...hints.get('/aiur-voice elevenlabs')!],['BO-74'])
assert.deepEqual([...hints.get('/host-jobs')!].sort(), ['BO-18','BO-64'])
assert.deepEqual([...hints.get('/aiur-delivery-report')!].sort(), ['BO-31','BO-33'])
assert(!routes.has('/aiur-command') && routes.get('/aiur-request')?.owner==='BO-15')

// Negative controls use the real records. No recursive loading follows a link.
const ci = index.get('BO-34')!
assert.throws(()=>validate([...leaves,{...ci,id:'copy'}]),/Duplicate skill route/)
const replace = (patch: Partial<Leaf>) => validate(leaves.map(l=>l===ci ? {...l,...patch} : l))
assert.throws(()=>replace({when:[['back','BO-11']]}),/Cycle/)
assert.throws(()=>replace({when:[['missing','BO-00']]}),/Missing target/)
assert.throws(()=>replace({rule:'missing'}),/Unowned rule/)
assert.throws(()=>replace({when:[['if stale','BO-10'],['if stale','BO-14']]}),/Duplicate branch/)
// Compare the selected source IDs in two branch examples. This is a
// fixture for the directory, not a measurement of agent behavior.
function selectedRules(...path: string[]) {
  const selected = new Set<string>()
  for (const [i,id] of path.entries()) {
    const leaf = index.get(id)!
    if (i) assert(index.get(path[i-1])!.when?.some(([,target])=>target===id), 'Unrelated guide')
    if (leaf.rule) selected.add(leaf.rule)
  }
  return [...selected]
}
assert.deepEqual(selectedRules('BO-34'), ['revision'])
assert.deepEqual(selectedRules('BO-11','BO-34','BO-10'), ['revision'])
assert.deepEqual(selectedRules('BO-08','delta','decisions'), ['intent'])
// Work discovery and wake diagnosis are conditional. Neither route imports the other.
selectedRules('BO-01','BO-08','BO-03')
selectedRules('BO-01','handoff')
selectedRules('BO-01','BO-65','BO-39')
selectedRules('BO-52','BO-65')
selectedRules('BO-12','BO-55')
assert.throws(()=>selectedRules('BO-01','BO-78'), /Unrelated guide/)
selectedRules('BO-40','BO-08','delta')
assert.deepEqual(selectedRules('proof','scenarios','formal'),['counterexample'])
assert.deepEqual(selectedRules('proof','formal'),['counterexample'])
assert.equal(routes.get('/aiur-component-test formal')?.owner,'BO-77')
selectedRules('BO-77','formal')
selectedRules('BO-10','formal')
assert.throws(()=>selectedRules('BO-52','formal'), /Unrelated guide/)
selectedRules('BO-19','BO-18','BO-17','BO-16')
selectedRules('BO-19','BO-09','BO-07')
assert.throws(()=>selectedRules('BO-01','BO-18'), /Unrelated guide/)
// A host can supply a personal preference without a settings lookup or an analytics report.
const request = new Map(index.get('BO-15')!.when)
assert.equal(request.get('A typed setting or enforced bound is unclear'), 'BO-21')
assert.equal(request.get('The review needs aggregate evidence of approvals or corrections'), 'BO-33')
assert.deepEqual(selectedRules('BO-15','brief'), ['intent'])
// Quiet checks never enter this graph. A changed source can leave just one open question.
assert.deepEqual(selectedRules('updates'), [])
assert.deepEqual(selectedRules('BO-42','updates','BO-20'), ['discovery'])
assert.throws(()=>selectedRules('updates','BO-01'), /Unrelated guide/)
// Quota loss and stale data are different questions, even if both targets resolve.
const dashboard = new Map(index.get('BO-48')!.when)
assert.equal(dashboard.get('Navigation coincides with GitHub quota loss'), 'BO-02')
assert.equal(dashboard.get('The data appears stale'), 'BO-32')
assert.deepEqual(selectedRules('BO-48','BO-02','BO-17'), ['observation','ticket-id'])
assert.throws(()=>selectedRules('BO-34','BO-11'), /Unrelated guide/)
assert.deepEqual(index.get('BO-23')?.when ?? [], [])

const ref = (id: string) => index.get(id)!
const code = (s: string) => '`' + s + '`'
const link = (id: string, label = ref(id).name) => '[' + label + '](#' + anchor(ref(id).name) + ')'
const families = Map.groupBy(leaves, l=>l.name.split(' ')[0])
const sorted = [...families].sort(([a],[b])=>a.localeCompare(b))
const out: string[] = []
for (const [name,group] of sorted) {
  const choices = group.map(l=>link(l.id,l.name.split(' ')[1] ?? l.task))
  out.push('| ' + code(name) + ' | ' + choices.join(' · ') + ' |')
}
out.push('', '## Actions', '')
for (const [,group] of sorted) {
  for (const l of group) {
    const owner = '[' + l.owner + '](' + l.guide + ')'
    const rule = l.rule ? ' · [' + l.rule + '](' + study + '#rule-' + l.rule + ')' : ''
    const choices = (l.when ?? []).map(([cue,target])=>cue+' → '+link(target))
    const line = [l.task + ' · ' + owner + rule, ...choices].join('<br>')
    out.push('### ' + l.name, line, '')
  }
}
const marker = '<!-- Generated by skills.mts. -->'
const [intro,old,duplicate] = text('SKILLS.md').split(marker)
assert(old !== undefined && duplicate === undefined)
const body = intro + marker + '\n\n| Family | Choose one action |\n| --- | --- |\n' + out.join('\n')
const headings = new Set(body.split('\n').filter(line=>line.startsWith('#')).map(line=>anchor(line.replace(/^#+ /,''))))
for (const [,target] of body.matchAll(/\]\(#([^)]+)\)/g)) assert(headings.has(target),target)
assert(body.split('\n').length<=500)
if (process.argv.includes('--write')) writeFileSync(local('SKILLS.md'),body)
else assert.equal(text('SKILLS.md')===body,true,'Run node skills.mts --write')
syncSkillStatus(process.argv.includes('--write'))
console.log(members.size,'capabilities,',owners.size,'components,',leaves.length,'routes,',
  Object.keys(rules).length,'shared rules,',leaves.flatMap(l=>l.when??[]).length,'conditional links,',
  hints.size,'lookup terms checked.')
