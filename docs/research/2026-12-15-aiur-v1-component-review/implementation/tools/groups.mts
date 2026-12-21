// The public directory and the design handoff share one map. Member slugs
// still identify the original specifications and the exact ticket subjects.
import { plan, read } from './graph.mts'
import { displayName } from './presentation.mjs'

type Card = {
  name:string, category:string, members:string[], summary:string,
  choice:'keep'|'list'|'preset'|'share', boundary:string
}
export const catalog:Card[]=read('integration/groups.json')
const labels={
  keep:'Separate', list:'Browse together', preset:'Optional setup', share:'Shared code candidate'
}
const bySlug=new Map<string, {id:string,title:string}>(
  plan.tickets.map(t=>[t.component,t])
)
const members=(g:Card)=>g.members.map(slug=>bySlug.get(slug)!)
const owner=new Map(catalog.flatMap(g=>members(g).map(t=>[t.id,g] as const)))

export function groupLink(id:string) {
  const g=owner.get(id)
  return g?'['+g.name+' group](../integration/GROUPS.md#'+g.name.toLowerCase()+') · ':''
}

// A grouping never expands a ticket's allowed paths or grants.
export function groupContext(id:string, brief=false) {
  const g=owner.get(id)
  if(!g)return ''
  return 'Catalog group '+g.name+(brief?'':' ('+labels[g.choice]+'). '+g.boundary)
}

export function groupLookup(key?:string) {
  if(!key) return [
    'Choose a group with node docs/v1.mts groups voice',
    ...plan.epics.map(e=>e.title+' — '+catalog.filter(g=>g.category===e.key).map(g=>g.name).join(', '))
  ].join('\n')
  const g=catalog.find(g=>g.name.toLowerCase()===key.toLowerCase())
  if(!g)throw new Error('Unknown group. List names with node docs/v1.mts groups.')
  return [
    g.name+' — '+labels[g.choice], g.summary, g.boundary,
    ...members(g).map(t=>displayName(t)+' — node docs/v1.mts '+t.id),
    'Read one brief. A group grants no installation or implementation approval.'
  ].filter(Boolean).join('\n')
}

export function groupGuide(){
  const count=(choice:Card['choice'])=>catalog.filter(g=>g.choice===choice).length
  const sections=plan.epics.map(e=>{
    const entries=catalog.filter(g=>g.category===e.key).map(g=>{
      const links=members(g).map(t=>'['+displayName(t)+'](../components/'+t.id+'.md)').join(' / ')
      return '### '+g.name+'\n\n**'+labels[g.choice]+'** — '+links+'\n\n'+g.boundary
    })
    return '## '+e.title+'\n\n'+entries.join('\n\n')
  })
  return [
    '# The '+catalog.length+' Aiur groups',
    'Use the [catalog](groups.json) to find one of '+owner.size+' active tools. Open its specification before choosing a ticket. Each group has one card, three features and one diagram. A group is a way to find a tool. It adds no prerequisite, permission, service or release.',
    '**'+count('keep')+' separate** groups have one member. **'+count('list')+' browsing groups** collect related operations. **'+count('preset')+' optional setups** suggest tools for a job. **'+count('share')+' shared code candidates** have a specific reuse test. See the [packaging rules](../requirements.md#component-packages) and [independent jobs](INDEPENDENT.md).',
    'Use `node docs/v1.mts groups voice` for a short handoff. Keep the original ID, scope, underlying guide links and provider restrictions. The two deferred device apps stay outside the active list.',
    plan.epics.map(e=>'['+e.title+'](#'+e.title.toLowerCase()+')').join(' / '),
    ...sections
  ].join('\n\n')
}
