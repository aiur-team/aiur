// Publication order for this research snapshot. No tracker queries or runtime admission.
import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { graph, read, root } from '../tools/graph.mts'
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

// Follow-ups under #10231 have their own integration sequence, outside the filed graph.
type FollowUp = [issue:number, owner:string, result:string, inputs:number[], reuse:number[]]
const requests:FollowUp[] = [
  [10232,'BO-08','Link every requested outcome',[],[9088,9089,9090,9091,9932]],
  [10233,'BO-09','Resume on the exact end of a hold',[],[9092,9093,9128,9169]],
  [10234,'BO-09','Check delivery and detect regressions',[10232],[9094,9276,9278]],
  [10235,'BO-29','Explain priority and surface idle work',[10232,10233],[9168,9169,9211,9212]],
  [10236,'BO-08','Separate reminders from repeat defects',[10232,10234,10235],[9088,9090,9094]],
  [10237,'BO-15','Recheck decisions after a grant changes',[10232],[9116,9117,9195,9196,9254,9133]],
  [10238,'BO-09','Recover promises after a worker stops',[10232],[9063,9071,9093,9095,9346]],
  [10239,'BO-18','Detect missing work and missed checks',[10232,10235,10234,10237,10238],[9127,9128,9129,9191,9193,9346]],
  [10240,'BO-35','Group alarms by incident',[],[9191,9192,9193,9195,9931]]
]
const requestScope='Planning only. Runner first. Check integration after the listed inputs. Reuse adds no prerequisites. Keep the original 285 positions, holds and permissions.'
function requestRows(markdown=false) {
  const refs=(ids:number[])=>ids.map(n=>'#'+n).join(', ')||'none'
  return requests.map(([id,owner,result,inputs,reuse],i)=>{
    const rank=(i+1)+'. ', goal=owner+' '+result
    return markdown
      ? '| '+rank+'[#'+id+'](https://github.com/aiur-team/aiur/issues/'+id+') | '+goal+' | '+refs(inputs)+' | '+refs(reuse)+' |'
      : rank+'#'+id+' '+goal+' | Inputs '+refs(inputs)+' | Reuse '+refs(reuse)
  })
}

export function readOrder(key?:string) {
  if(!key)return [budget,'Start with the role guide · node docs/v1.mts role lead',
    recommended.length+' recommended tickets',...stages.map(phase),'node docs/v1.mts order 9061 · one ticket and its hard prerequisites',
    'node docs/v1.mts order requests · creator outcomes outside the original order',
    'node docs/v1.mts order all · full list with GitHub issue IDs and specification links'].join('\n')
  if(key==='requests')return ['Creator outcomes #10231',requestScope,...requestRows(),
    'Agreement and checks in '+relative(process.cwd(),root+'/integration/CREATOR-REQUESTS.md')].join('\n')
  if(key==='all')return renderOrder().trim()
  const matches=ranked.filter(({t})=>t.component===key||t.id===key||String(t.tracker)===key.replace(/^#/,''))
  assert(matches.length,'Expected all, requests, BO-01, V1-01-A or 9061')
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
    '[Creator outcomes outside the baseline](#creator-outcomes)','',
    'For reference · [Phone App and Watch App are deferred indefinitely](#defer-phone-and-watch). The [full coverage report](#'+positions.get(graph.capstone)!.anchor+') requires both apps.','',
    ...blocks.flatMap(b=>[
      '## '+b.name,'',b.benefit+' '+b.when,'',
      '| Rank | Spec | Issue | Outcome | Needs |',
      '| ---: | --- | --- | --- | --- |',
      ...ranked.filter(row=>row.block===b).map(({rank,t})=>
        '| '+rank+' | '+spec(t)+' | '+issue(t)+' | '+t.title.replaceAll('|','\\|')+' | '+requires(t)+' |'),''
    ]),
    '## Creator outcomes','',requestScope,'',
    '[Agreement and checks](../integration/CREATOR-REQUESTS.md) for [#10231](https://github.com/aiur-team/aiur/issues/10231). See `node docs/v1.mts order requests`.','',
    '| Order | Owner and result | Integrate after | Reuse or exercise |',
    '| --- | --- | --- | --- |',
    ...requestRows(true),''
  ].join('\n')
}
