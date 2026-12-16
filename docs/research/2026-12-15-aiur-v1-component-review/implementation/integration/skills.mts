// Offline research index. No installation, skill loading or operation dispatch.
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {plan, read} from '../tools/graph.mts'
import {skillAliases, skillRoute} from '../../../../../website/src/home/trials.js'

type Branch = {id: string, task?: string, when?: [string, string][]}
type Leaf = Branch & {name: string, owner: string, guide: string, rule?: string}
const local = (name: string) => join(import.meta.dirname, name)
const text = (name: string) => readFileSync(local(name), 'utf8')
const catalog = read('../library/src/catalog.json')
const {skillLibrary: library, recipes} = read('../library/src/policies.json')
const rules: Record<string, {owner: string, text: string}> = library.shared
const actions = library.study.actions
const links: Branch[] = read('integration/skill-links.json')
const branches = new Map(links.map(b => [b.id, b]))
const items = new Map([...catalog.items, ...catalog.groups].map(item => [item.id, item]))
const owners = new Map<string,string>(plan.tickets.map(t => [t.component, t.id]))
const leaves: Leaf[] = []
const study = '../../studies/skills.md'
const anchor = (s: string) => s.toLowerCase().replace(/[/?]/g, '').replaceAll(' ', '-')
const hints = new Map<string, Set<string>>()
function suggest(term: string, id: string) {
  const ids = hints.get(term) ?? new Set<string>()
  ids.add(id)
  hints.set(term, ids)
}

assert.equal(branches.size, links.length, 'Duplicate skill selector')
assert.equal(owners.size, 78)
const members = new Map<string,string>()
for (const t of plan.tickets) {
  const {command, reference} = skillRoute(items.get(t.component))
  assert.equal(command, t.skill)
  assert(branches.get(t.id)?.task, t.id)
  leaves.push({...branches.get(t.id)!, owner: t.id, name: command, rule: reference,
    guide: '../components/' + t.id + '.md#design'})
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
assert.equal(new Set(leaves.map(l=>l.name.split(' ')[0])).size, 37)
assert.equal(actions.length, 15)
for (const action of actions) {
  const owner = owners.get(action.owner)!
  const entry = skillRoute(items.get(action.owner)).entry
  leaves.push({...branches.get(action.action), id: action.action, owner, name: entry + ' ' + action.action,
    rule: action.rule, task: action.title, guide: study + '#' + anchor(action.title)})
}
const checkpoint = recipes.find(r => r.skill === '/aiur-meta-improve')
assert.equal(recipes.filter(r => r.skill).length, 1)
for (const term of skillAliases(checkpoint)) suggest(term, 'meta-improve')
leaves.push(
  {...branches.get('deep')!, owner:'BO-14', name:'/aiur-pr-review deep', rule:'revision',
    guide:study + '#deep-review-as-an-optional-action'},
  {...branches.get('meta-improve')!, owner:'BO-19', name:checkpoint.skill, guide:'OPTIMIZE.md#where-the-judgement-lives'},
  {...branches.get('improve')!, owner:'aiur-improve', name:'/aiur-improve',
    guide:'../../../../../.claude/skills/aiur-improve/SKILL.md'}
)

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
    assert(l.task && l.owner && /^\/aiur-[a-z-]+( [a-z-]+)?$/.test(l.name), l.name)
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
  if (kind === 'skill') assert.equal(entry === '/aiur' ? 'BO-42' : routes.get(entry)?.owner,owner,entry)
}
for (const [id, rule] of Object.entries(rules)) {
  assert(owners.has(rule.owner) && rule.text && leaves.some(l=>l.rule===id),id)
  assert(text(study).includes('### Rule ' + id + '\n'), id)
}
assert.equal(new Set(Object.values(rules).map(r=>r.text.trim())).size,21)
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
assert.equal(routes.get('/aiur-tools discover')?.id,'BO-42')
assert.equal(routes.get('/aiur-tools audit')?.id,'audit')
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
    out.push('### ' + l.name, '', line, '')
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
console.log(members.size,'capabilities,',owners.size,'components,',leaves.length,'routes,',
  Object.keys(rules).length,'shared rules,',links.flatMap(l=>l.when??[]).length,'conditional links,',
  hints.size,'lookup terms checked.')
