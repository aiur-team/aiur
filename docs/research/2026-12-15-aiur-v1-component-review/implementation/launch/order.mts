// Publication order for this research snapshot. No tracker queries or runtime admission.
import assert from 'node:assert/strict'
import { graph, read } from '../tools/graph.mts'
import { isDeferred } from '../tools/presentation.mjs'

export type Block = {name:string, benefit:string, when:string, pilot?:boolean, tickets:string[]}
type Ticket = typeof graph.tickets[number]
const byId = new Map(graph.tickets.map(t=>[t.id,t]))
const title = (s:string)=>s.toLowerCase().replaceAll(' ','-')
export const blocks:Block[] = read('launch/order.json')

export function place(groups:Block[]) {
  const seen = new Set<string>()
  const labels = new Set<string>()
  const rows=groups.flatMap(block=>{
    const label=title(block.name)
    assert(/^[a-z]+(-[a-z]+)*$/.test(label) && !labels.has(label),'ambiguous stage '+label)
    labels.add(label)
    assert(block.benefit.trim() && block.when.trim() && block.tickets.length,'empty stage '+label)
    return block.tickets.map(id=>{
      const t=byId.get(id)
      assert(t && !seen.has(id),'unknown or repeated '+id)
      for(const parent of t.depends_on)assert(seen.has(parent),id+' before '+parent)
      seen.add(id)
      return {rank:seen.size, t, block, anchor:label}
    })
  })
  assert.equal(rows.length,byId.size,'incomplete order')
  return rows
}
export const ranked=place(blocks)
const recommended=ranked.filter(({t})=>!isDeferred(t.component) && t.id!==graph.capstone)
const stages=[...new Set(recommended.map(row=>row.block))]
export const deferredNotice=(id:string)=>isDeferred(id)?'Deferred indefinitely until the user explicitly requests this app.':''
export const positions=new Map(ranked.map(row=>[row.t.id,row]))
export const pilot=ranked.filter(r=>r.block.pilot).map(r=>r.t.id)
const total=ranked.length
const budget='Planning only · one component at a time · skip unnecessary work. A lower number is a preference, never a blocker or permission.'
export function placeOf(id:string) {
  const {rank,block,anchor,t}=positions.get(id)!
  return {summary:deferredNotice(t.component)||'Suggested '+rank+'/'+total+' · '+block.name,anchor}
}

function phase(block:Block) {
  const rows=recommended.filter(row=>row.block===block)
  return rows[0].rank+'–'+rows.at(-1)!.rank+' · '+block.name
}

export function readOrder(key?:string) {
  if(!key)return [budget,'Start with the role guide · node docs/v1.mts role lead',
    recommended.length+' recommended tickets',...stages.map(phase),'node docs/v1.mts order 9061 · one ticket and its hard prerequisites',
    'node docs/v1.mts order all · full list with GitHub issue IDs and specification links'].join('\n')
  if(key==='all')return renderOrder().trim()
  const matches=ranked.filter(({t})=>t.component===key||t.id===key||String(t.tracker)===key.replace(/^#/,''))
  assert(matches.length,'Expected all, BO-01, V1-01-A or 9061')
  return [budget,...matches.map(({rank,t,block})=>[
    rank+'/'+total+' · '+t.id+' #'+t.tracker+' · '+t.title,
    block.name+' · '+block.benefit,block.when,
    'Hard prerequisites · '+(t.depends_on.map(id=>'#'+byId.get(id)!.tracker).join(', ')||'none in the graph'),
    'Brief · node docs/v1.mts '+t.tracker
  ].join('\n'))].join('\n\n')
}

const issue=(t:Ticket)=>'[#'+t.tracker+'](https://github.com/aiur-team/aiur/issues/'+t.tracker+')'
const spec=(t:Ticket)=>'['+t.id+'](../components/'+t.component+'.md#'+t.id.toLowerCase()+')'
const requires=(t:Ticket)=>t.depends_on.length>8 ? '[Full report](../components/'+t.component+'.md#'+t.id.toLowerCase()+')'
  : t.depends_on.map(id=>'#'+byId.get(id)!.tracker).join(', ')||'—'
export function renderOrder(){
  return [
    '# Recommended ticket order','',budget,'',
    'Before the first edit use the [role guide](ROLES.md) and the [priority rules](PRIORITIES.md). Review a block only if the relevant caller needs it. Keep the [creator pilot](PILOT.md) short. All positions assume a full build. A narrower release needs only the selected work and its hard prerequisites.','',
    'Each ticket ID opens the current specification. The issue tracks scope and state. Use `node docs/v1.mts order 9061` for the reason behind a position and `node docs/v1.mts 9061` for the work. A dash means no prerequisite in the saved graph. Check live holds, authority and ownership separately.','',
    '[Full graph and structural waves](../validation.md) · [Later requests and conditional gaps](PRIORITIES.md#outside-the-baseline) · [Change the order](PRIORITIES.md#change-the-order) · [Source](order.json)','',
    recommended.length+' recommended tickets · '+total+' tickets in the full plan','',
    ...stages.map(b=>'- ['+phase(b)+'](#'+title(b.name)+')'),'',
    'For reference · [Phone App and Watch App are deferred indefinitely](#defer-phone-and-watch). The [full coverage report](#'+positions.get(graph.capstone)!.anchor+') requires both apps.','',
    ...blocks.flatMap(b=>[
      '## '+b.name,'',b.benefit+' '+b.when,'',
      '| Rank | Spec | Issue | Outcome | Needs |',
      '| ---: | --- | --- | --- | --- |',
      ...ranked.filter(row=>row.block===b).map(({rank,t})=>
        '| '+rank+' | '+spec(t)+' | '+issue(t)+' | '+t.title.replaceAll('|','\\|')+' | '+requires(t)+' |'),''
    ])
  ].join('\n')
}
