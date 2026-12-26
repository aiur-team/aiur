import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {join} from 'node:path'
import {graph, plan, read, root} from '../tools/graph.mts'

export const groups=['01-13','14-26','27-39','40-52','53-65','66-78']
export const evidence='661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276'
export const repo='https://github.com/aiur-team/aiur'
export const modelLink=(id:string)=>' · [Reference model]('+repo+'/blob/v1/docs/formal/'+id+'.mts)'
export const dir=join(root,'integration')
const set=(items:any[])=>new Set(items)
export const tickets=new Map(graph.tickets.map(t=>[t.id,t] as const))
const owners=set(plan.tickets.map(t=>t.id))
assert.equal(owners.size,78)
assert.equal(tickets.size,285)
function files(path:string){
  return readdirSync(join(dir,path)).filter(x=>x.endsWith('.json')).sort().map(x=>x.slice(0,-5))
}
assert.deepEqual(files('reviews'),groups)
export const histories=files('history')
export const cases=histories.flatMap(file=>read('integration/history/'+file+'.json').map(c=>({...c,file})))
assert.equal(set(cases.map(c=>c.key)).size,cases.length)
const spans:{source:string,path:string,start:number,end:number}[]=[]
for(const c of cases){
  assert.match(c.key,/^[A-Z]+-[0-9]{2}$/)
  const ids=[c.direct,...c.indirect]
  assert(ids.length>=2 && ids.length<=5 && ids.every(id=>tickets.has(id)),c.key)
  assert.equal(set(ids.map(id=>tickets.get(id).component)).size,ids.length,c.key)
  for(const value of [c.failure,c.proof])assert(value.trim() && !value.match(/[\r\n]/),c.key)
  if(/^#\d+$/.test(c.source)){
    assert([2265,8534,8108,8722,8645,8650,6440,1492,1543,442,4835,8721,5507,5789,8993].includes(+c.source.slice(1)))
  }else{
    const m=c.source.match(/^([\w./-]+\.(?:md|json))#L(\d+)(?:-L(\d+))?$/)
    assert(m && !m[1].includes('..') && !m[1].startsWith('/'),c.key)
    const start=+m[2],end=+(m[3]??m[2])
    assert(start>0 && start<=end && Number.isSafeInteger(end),c.source)
    spans.push({source:c.source,path:m[1],start,end})
  }
}

// Only the full research audit needs the archived files behind these citations.
export function checkHistoricalSources(){
  for(const {source,path,start,end} of spans){
    const lines=readFileSync(join(root,'../..',path),'utf8').trimEnd().split('\n')
    assert(end<=lines.length && lines.slice(start-1,end).join('').trim(),source)
  }
}

export const rows=groups.flatMap(group=>read('integration/reviews/'+group+'.json').map(r=>{
  const ticket=tickets.get(r.id)
  assert(ticket && owners.has(r.peer) && r.peer!==ticket.component,r.id)
  assert.equal(groups[Math.floor((+r.id.slice(3,5)-1)/13)],group,r.id)
  assert.equal(typeof r.change,'boolean')
  for(const value of [r.finding,r.check])assert(value.trim() && !value.match(/[\r\n]/),r.id)
  const direct=cases.filter(c=>c.direct===r.id)
  const indirect=cases.filter(c=>c.indirect.includes(r.id))
  return {...r,ticket,group,direct,indirect,path:'reviews/'+group+'.md#'+r.id.toLowerCase(),
    affected:r.change || direct.length>0 || indirect.length>0}
}))
export const byTicket=new Map(rows.map(r=>[r.id,r] as const))
assert.deepEqual(rows.map(r=>r.id),[...tickets.keys()])
for(const id of ['01-A','01-D','02-C','02-D','03-A','03-D','07-A','07-B','09-A','09-B','09-D','45-A','45-B','45-C','45-D','48-D','58-D','59-B','77-C','77-D']){
  assert(byTicket.get('V1-'+id).change,id)
}
export const affected=rows.filter(r=>r.affected)
export const changed=rows.filter(r=>r.change)
export const historical=rows.filter(r=>r.direct.length || r.indirect.length)
export const peers=cases.reduce((n,c)=>n+c.indirect.length,0)
export const count=(items:any[])=>set(items.map(r=>r.ticket.component)).size
