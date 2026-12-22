// Build-time inputs for the research map and the small public component excerpts.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import type {Method} from '../launch/examples.mts'
import {skillRoute} from '../../library/src/home/trials.js'

type Branch = {id: string, name?: string, task?: string, when?: [string, string][]}
export type Leaf = Branch & {name: string, owner: string, guide: string, rule?: string}
export const study = '../../studies/skills.md'
export const anchor = (s: string) => s.toLowerCase().replace(/[/?]/g, '').replaceAll(' ', '-')

export function skillTree(directory: string) {
  const read = (name: string) => JSON.parse(readFileSync(join(directory, name), 'utf8'))
  const plan: {tickets: {id: string, component: string, skill: string}[]} = read('plan.json')
  const catalog = read('library/src/catalog.json')
  const policies = read('library/src/policies.json')
  const recipes: {skill?: string, searchAliases?: string[]}[] = policies.recipes
  const rules: Record<string, {owner: string, text: string}> = policies.skillLibrary.shared
  const actions: {owner: string, action: string, rule: string, title: string}[] = policies.skillLibrary.study.actions
  const links: Branch[] = read('implementation/integration/skill-links.json')
  const branches = new Map(links.map(b => [b.id, b]))
  const items = new Map([...catalog.items, ...catalog.groups].map(item => [item.id, item]))
  const owners = new Map<string,string>(plan.tickets.map(t => [t.component, t.id]))
  const leaves: Leaf[] = []
  // Only attach an optional guide to an owner with a specific unresolved question.
  const tickets: {id:string, component:string}[] = read('implementation/graph.json').tickets
  const ownersByTicket = new Map(tickets.map(t=>[t.id,t.component]))
  const methods: Method[] = read('implementation/integration/methods.json')
  const conditions = new Map(methods.filter(m=>m.when).map(m=>[ownersByTicket.get(m.ticket),m.when!]))
  assert.equal(branches.size, links.length, 'Duplicate skill selector')
  assert.equal(owners.size, 78)
  for (const t of plan.tickets) {
    const {command, reference} = skillRoute(items.get(t.component))
    assert.equal(command, t.skill)
    assert(branches.get(t.id)?.task, t.id)
    const name = branches.get(t.id)?.name ?? command
    // The directory is the root shortcut. Keep its qualified name as a lookup alias.
    if (t.id === 'BO-42') assert.equal(name, '/aiur')
    else assert.equal(name.split(' ')[0], command.split(' ')[0], t.id + ' skill family')
    const branch = branches.get(t.id)!
    const condition = conditions.get(t.id)
    const when: [string,string][] | undefined = condition ? [...(branch.when ?? []), [condition,'formal']] : branch.when
    leaves.push({...branch, when, owner: t.id, name, rule: reference,
      guide: '../components/' + t.id + '.md#design'})
  }
  assert.equal(new Set(leaves.filter(l=>l.name!=='/aiur').map(l=>l.name.split(' ')[0])).size, 37)
  assert.equal(actions.length, 15)
  for (const action of actions) {
    const owner = owners.get(action.owner)!
    const entry = skillRoute(items.get(action.owner)).entry
    leaves.push({...branches.get(action.action), id: action.action, owner, name: entry + ' ' + action.action,
      rule: action.rule, task: action.title, guide: study + '#' + anchor(action.title)})
  }
  const checkpoints = recipes.filter(r => r.skill)
  assert.equal(checkpoints.length, 1)
  const [checkpoint] = checkpoints
  assert.equal(checkpoint.skill, '/aiur-meta-improve')
  leaves.push(
    {...branches.get('donate')!, owner:'donate', name:'/aiur donate',
      guide:'../../../2026-12-17-volunteer-agents/GUIDE.md'},
    {...branches.get('updates')!, owner:'updates', name:'/aiur updates',
      guide:'../../../../spec/updates.md#agent-brief'},
    {...branches.get('formal')!, owner:'BO-77', name:'/aiur-component-test formal', rule:'counterexample',
      guide:'VERIFICATION.md#one-procedure-for-any-repository'},
    {...branches.get('deep')!, owner:'BO-14', name:'/aiur-pr-review deep', rule:'revision',
      guide:study + '#deep-review-as-an-optional-action'},
    {...branches.get('meta-improve')!, owner:'BO-19', name:checkpoint.skill, guide:'OPTIMIZE.md#where-the-judgement-lives'},
    {...branches.get('improve')!, owner:'aiur-improve', name:'/aiur-improve',
      guide:'OPTIMIZE.md#start-with-a-factory-request'}
  )

  return {leaves, items, owners, rules, links, checkpoint, catalog}
}
