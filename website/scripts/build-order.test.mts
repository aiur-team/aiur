import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { api, chain, observation, prepare, project, workLinks } from '../public/build/model.js'
import { layout } from '../public/build/graph.js'
import { refresh } from '../public/build/sync.js'

const {plan,saved}=JSON.parse(readFileSync(new URL('../public/build/snapshot.json',import.meta.url),'utf8'))
const date='2030-01-01T00:00:00.000Z'
const now=Date.parse(date)
const issue={number:9064,updated_at:date,state:'open',state_reason:null,labels:[{name:'progress: 60%'}]}
const pr={number:10000,updated_at:date,head:{ref:'donate/9064'},base:{ref:'v1'},draft:true,state:'open',merged_at:null}
const payload=(data:unknown)=>new Response(JSON.stringify(data),{status:200})

test('A prerequisite must be in the plan, unique, already scheduled and one wave earlier than the join',()=>{
  const src={id:'V1-01-A',title:'Runner — Reserve',component:'BO-01',tracker:1,phase:1,depends_on:[],owner_paths:['a']}
  const dest={...src,id:'V1-01-B',tracker:2,phase:2,depends_on:[src.id]}
  const order=[{name:'Runner',benefit:'Recover',tickets:[src.id,dest.id]}]
  const render=(to:typeof dest)=>prepare({version:1,tickets:[src,to],product_features:[],critical_path:[src.id,dest.id]},order,plan.sha)
  assert.deepEqual(render(dest).tickets[1].need,[1])
  for (const depends_on of [[dest.id],['V1-01-C'],[src.id,src.id]]) assert.throws(()=>render({...dest,depends_on}))
  assert.throws(()=>render({...dest,phase:3}))
  assert.throws(()=>render({...dest,tracker:1}))
})

test('The full graph places every edge in order and exposes both paths to Runner verification',()=>{
  const {data,by,edges}=project(plan,saved)
  const ancestors=chain(by,9064)
  for(const id of [9061,9062,9063])assert(ancestors.has(id))
  for(const width of [215,1080]){
    const graph=layout(data,width,430,0)
    assert.equal(graph.edges.length,edges)
    assert.equal(graph.items.length,by.size)
    const at=new Map<number,number>()
    for(const {x,y,t} of graph.items){
      assert(x>0&&x<graph.w&&y>0&&y<graph.h)
      for(const dep of t.need)assert(at.get(dep)!<y)
      at.set(t.n,y)
    }
    const zoom=layout(data,width,430,90)
    for(const point of zoom.items)assert(point.w>=54,'Every ID is visible at ID zoom')
  }
})

test('Work links stay on the V1 plan and ignore ambiguous references and incidental mentions',()=>{
  const link=(body:string)=>workLinks(plan,[{...pr,head:{ref:'other'},body}])
  assert.equal(link('Refs #9064')[0].n,9064)
  assert.equal(link('Closes #9062\nImplements #9063').length,2)
  assert.equal(link('Refs #9062\nRefs #9063').length,0)
  assert.equal(link('See #9064').length,0)
  assert.equal(workLinks(plan,[{...pr,base:{ref:'main'}}]).length,0)
  assert.equal(workLinks(plan,[{...pr,state:'closed'}]).length,0)
  assert.equal(link('Refs #1').length,0)
  for(const branch of ['docs/guide','research/design','spec/telemetry']){
    const crossLink={...pr,body:'Refs #9064',head:{ref:branch}}
    assert.deepEqual(workLinks(plan,[crossLink]),[])
  }
})

test('Only reported progress is shown. Reopen and closed-as-declined cannot count as complete',()=>{
  const view=(patch:object)=>{
    const fact=observation({...issue,...patch})
    return project(plan,{issues:[fact],prs:[]}).by.get(9064)
  }
  assert.equal(view({labels:[]}).percent,null)
  assert.equal(view({labels:['progress:15%','progress:20%']}).percent,null)
  assert.equal(view({}).percent,60)
  assert.equal(view({state:'closed',state_reason:'completed'}).state,'done')
  assert.equal(view({state:'closed',state_reason:'not_planned'}).state,'closed')
  assert.notEqual(view({state_reason:'reopened'}).state,'done')
})

test('One PR can open, leave draft, merge, then pass a separate issue gate',async()=>{
  let snapshot=saved
  const read=async (changed:object,update:object)=>{
    snapshot=await refresh(plan,snapshot,async(url:string,init:RequestInit)=>{
      assert(url.startsWith(api+'/'))
      assert.equal(init.credentials,'omit')
      assert.equal(init.referrerPolicy,'no-referrer')
      assert.equal(new Headers(init.headers).has('Authorization'),false)
      return payload([url.includes('/issues?')?{...issue,...changed}:{...pr,...update}])
    },now)
    return project(plan,snapshot).by.get(9064)
  }
  assert.equal((await read({},{})).state,'draft')
  assert.equal((await read({},{draft:false})).state,'review')
  const merged={draft:false,state:'closed',merged_at:date}
  const t=await read({labels:['agent:blocked']},merged)
  assert.equal(t.state,'blocked')
  assert(t.landed.some((x:{number:number})=>x.number===pr.number))
  assert.equal((await read({state:'closed',state_reason:'completed'},merged)).state,'done')
  assert.equal(snapshot.prs.filter((p:{number:number})=>p.number===pr.number).length,1)
})

test('Overlapping pages, a rate limit and one malformed update preserve all previous records',async()=>{
  const old=JSON.stringify(saved)
  const full=Array.from({length:100},(_,n)=>({...issue,number:12000+n}))
  for (const response of [()=>payload(full),()=>new Response('',{status:429}),()=>payload([{number:9064}])]){
    await assert.rejects(refresh(plan,saved,async(url:string)=>url.includes('/issues?')?response():payload([pr]),now))
    assert.equal(JSON.stringify(saved),old)
  }
})

test('A second page can contain the change. Older metadata cannot reverse a newer observation',async()=>{
  const page=Array.from({length:100},(_,n)=>({...issue,number:12000+n}))
  let requests=0
  const next=await refresh(plan,saved,async(url:string)=>{
    requests++
    if(url.includes('/pulls?'))return payload([])
    if(url.endsWith('page=1'))return payload(page)
    return payload([issue,{...issue,number:9061,updated_at:'1970-01-01T00:00:00Z'}])
  },now)
  assert.equal(requests,3)
  assert.equal(project(plan,next).by.get(9064).percent,60)
  assert.equal(project(plan,next).by.get(9061).time,project(plan,saved).by.get(9061).time)
})
