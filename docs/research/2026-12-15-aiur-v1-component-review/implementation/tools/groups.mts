// The public directory and the design handoff share one map. Member slugs
// still identify the original specifications and the exact ticket subjects.
import { plan, read } from './graph.mts'
import { displayName } from './presentation.mjs'

type Card = {
  name:string, category:string, members:string[], summary:string,
  choice:'keep'|'list'|'preset'|'share'|'composition', boundary:string
  capability?:{ id:string, spec:string, ticket:number, uses:string[], level:number }
}
export const catalog:Card[]=read('integration/groups.json')
type Scope = {factory:string,product:string|null,boundary:'skill'|'code'|'both',guard:string}
const scopes:Record<string,Scope>=read('integration/scopes.json')
function scopeLines(g:Card) {
  const s=scopes[g.name.toLowerCase()]
  const owner={skill:'Skill',code:'Code',both:'Skill and code'}[s.boundary]
  return ['Factory — '+s.factory, s.product?'Product — '+s.product:'Factory use only in V1.',owner+' — '+s.guard]
}
const labels={
  keep:'Separate', list:'Browse together', preset:'Optional setup', share:'Shared code candidate', composition:'Product workflow'
}
const label=(g:Card)=>g.capability?.id==='aiur'?'Factory package':g.capability?.id==='verify'?'Formal verification':labels[g.choice]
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
    g.name+' — '+label(g), g.summary, g.boundary, ...scopeLines(g),
    ...(g.capability ? [g.capability.spec, '#'+g.capability.ticket+' — '+
      (g.capability.id==='donate'?'standalone helper':g.capability.id==='verify'?'skill and proof viewer':'design review only')+' outside the launch order'] : []),
    ...(g.capability?.id==='aiur' ? g.capability.uses.map(slug=>bySlug.get(slug)!) : members(g))
      .map(t=>displayName(t)+' — node docs/v1.mts '+t.id),
    g.capability?.id==='donate' ? 'Open the donor guide before sharing any work.' : 'Read one brief. A group grants no installation or implementation approval.'
  ].filter(Boolean).join('\n')
}

export function groupGuide(){
  const count=(choice:Card['choice'])=>catalog.filter(g=>g.choice===choice).length
  const sections=plan.epics.map(e=>{
    const entries=catalog.filter(g=>g.category===e.key).map(g=>{
      const c=g.capability
      const links=c
        ? '[Specification](../../../../'+c.spec.slice('docs/'.length)+') / ['+(c.id==='donate'?'Helper':'Proposal')+' #'+c.ticket+'](https://github.com/aiur-team/aiur/issues/'+c.ticket+')'
        : members(g).map(t=>'['+displayName(t)+'](../components/'+t.id+'.md)').join(' / ')
      return '### '+g.name+'\n\n**'+label(g)+'** — '+links+(c?' · ':'\n\n')+g.boundary+'\n\n- '+scopeLines(g).join('\n- ')
    })
    return '## '+e.title+'\n\n'+entries.join('\n\n')
  })
  return [
    '# The '+catalog.length+' Aiur groups',
    'The [catalog](groups.json) lists '+catalog.length+' product components. '+(catalog.length-count('composition'))+' groups organize '+owner.size+' active tools. [Aiur](#aiur) assembles the factory. [Verify](#verify) explains formal checks. [Donate](#donate) has a standalone local helper. [Updates](#updates) is a planned workflow. A listing grants no permissions and adds no build prerequisite.',
    '**'+count('keep')+' separate** groups have one member. **'+count('list')+' browsing groups** collect related operations. **'+count('preset')+' optional setups** suggest tools for a job. **'+count('share')+' shared code candidates** have a specific reuse test. See the [packaging rules](../requirements.md#component-packages) and [independent jobs](INDEPENDENT.md).',
    'Read [Factory or product?](SCOPE.md) for context boundaries, caller requirements and differences within each group.',
    'Use `node docs/v1.mts groups voice` for a short handoff. Keep the original ID, scope, underlying guide links and provider restrictions. The two deferred device apps stay outside the active list.',
    plan.epics.map(e=>'['+e.title+'](#'+e.title.toLowerCase()+')').join(' / '),
    ...sections
  ].join('\n\n')
}
