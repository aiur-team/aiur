import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { activeTickets, api, chain, filterTasks, observation, prepare, productMap, productProgress, project, workLinks } from '../src/build-order/model.ts'
import { layout, table } from '../src/build-order/graph.ts'
import { ticketRelations } from '../src/build-order/ui.ts'
import { dashboardSnapshot } from '../dashboard/snapshot.ts'
import { refresh, resume } from '../src/build-order/sync.ts'

const {plan,saved}=JSON.parse(readFileSync(new URL('../public/build/snapshot.json',import.meta.url),'utf8'))
const now=Date.parse(saved.checked)+300000
const date=new Date(now).toISOString()
const issue={number:9064,updated_at:date,state:'open',state_reason:null,labels:[{name:'progress: 60%'}]}
const pr={number:10000,updated_at:date,head:{ref:'donate/9064'},base:{ref:'v1'},draft:true,state:'open',merged_at:null}
const payload=(data:unknown)=>new Response(JSON.stringify(data),{status:200})

test('Dashboard uses the actual close time, independent of a later comment or a reopened ticket', () => {
  const closed_at = '2026-12-20T12:30:00Z', created_at = '2026-12-13T01:23:00Z'
  const value = observation({...issue, state:'closed', state_reason:'completed', closed_at, created_at})
  const input = {...saved, issues:saved.issues.map((t:{n:number})=>t.n===issue.number?value:t)}
  const item = project(plan,input).by.get(issue.number)!
  assert.equal(item.closedAt,closed_at)
  assert.equal(item.createdAt,created_at)
  assert.equal(item.time,date)
  assert.deepEqual(resume(plan,{...saved,checked:created_at},JSON.stringify({sha:plan.sha,saved:input}),now),input)
  assert.equal(observation({...issue,closed_at}).closedAt,undefined)
  assert.equal(observation({...issue,state:'closed'}).closedAt,undefined)
  for (const bad of ['public prose','2026-02-29T15:13:42Z','2026-04-31T00:00:00Z','2026-03-29T24:00:00Z']) {
    assert.throws(()=>observation({...issue,state:'closed',closed_at:bad}),bad)
    assert.throws(()=>observation({...issue,created_at:bad}),bad)
  }
  const leap='2024-02-29T15:13:42.001Z'
  assert.equal(observation({...issue,state:'closed',closed_at:leap}).closedAt,leap)
  assert.throws(()=>observation({...issue,state:'closed',closed_at,created_at:date}))
})

test('Publish the last complete read, including a closure observed during a refresh',async()=>{
  const closed_at=new Date(now+1000).toISOString()
  const row={...issue,state:'closed',state_reason:'completed',updated_at:closed_at,closed_at}
  const samples=[now,now+2000]
  const next=await refresh(plan,saved,async url=>payload(String(url).includes('/issues?')?[row]:[]),
    ()=>samples.shift()!)
  assert.equal(next.checked,new Date(now+2000).toISOString())
  assert.ok(dashboardSnapshot(plan,next).by.get(issue.number)?.closedAt===closed_at)
  for(const value of [undefined,new Date(now+3000).toISOString()]){
    const issues=next.issues.map(entry=>entry.n===issue.number?{...entry,closedAt:value}:entry)
    assert.throws(()=>dashboardSnapshot(plan,{...next,issues}))
  }
  assert.throws(()=>dashboardSnapshot(plan,{...next,checked:'2026-02-31T12:00:00Z'}))
})

test('Active totals exclude deferred devices and their final report without hiding the full graph',()=>{
  const {data}=project(plan,saved)
  const active=activeTickets(data,plan.capstone)
  const ids=new Set(active.map(t=>t.n))
  assert.equal(active.length,278)
  assert.deepEqual(data.filter(t=>!ids.has(t.n)).map(t=>t.n),[9318,9319,9320,9321,9322,9323,9343])
  assert.ok(active.every(t=>t.need.every(n=>ids.has(n))))
  assert.equal(active.at(-1)?.n,9261)
  assert.equal(data.find(t=>t.id===plan.capstone)?.n,9343)
})

test('Finishing the active queue still leaves Tests waiting for the final device report',()=>{
  const {data}=project(plan,saved)
  const finished=activeTickets(data,plan.capstone).map(t=>({...t,state:'done' as const}))
  const pending={...data.find(t=>t.id===plan.capstone)!,state:'waiting' as const}
  const products=plan.products.filter((p:{name:string})=>p.name==='Tests')
  assert.equal(finished.length,278)
  assert.equal(pending.n,9343)
  const waiting=productProgress(products,[...finished,pending])
  assert.deepEqual([waiting.complete,waiting.partial,waiting.tools],[0,1,1])
  const reported=productProgress(products,[...finished,{...pending,state:'done'}])
  assert.deepEqual([reported.complete,reported.partial,reported.tools],[1,0,2])
})

test('Product progress reads every original ticket and keeps separate components outside the count',()=>{
  const {data}=project(plan,saved)
  const mapped=plan.products?.flatMap((p:{owners:string[]})=>p.owners)
  assert.ok(mapped,'The offline plan needs its reviewed product map')
  assert.equal(mapped.length,76)
  assert.deepEqual(new Set(mapped),new Set(data.map(t=>t.owner).filter(id=>!['BO-70','BO-71'].includes(id))))
  assert.deepEqual(plan.products.filter((p:{owners:string[]})=>!p.owners.length).map((p:{name:string})=>p.name).sort(),
    ['Aiur','Donate','Updates','Verify'])
})

test('One unfinished ticket keeps the whole grouped component partial, including after reopening',()=>{
  const products=[{name:'Pair',owners:['BO-01','BO-02']},{name:'Single',owners:['BO-03']},{name:'Extra',owners:[]}]
  const tickets=['BO-01','BO-02','BO-02','BO-03','BO-70','BO-71'].map((owner,i)=>({
    ...plan.tickets[0],owner,n:i+1,need:[],
  }))
  const inspect=(reason:string|null)=>{
    const facts=tickets.map(({n})=>{
      const outcome=n===3?reason:n>4?null:'completed'
      return observation({...issue,number:n,state:outcome?'closed':'open',state_reason:outcome})
    })
    const {data}=project({...plan,tickets},{checked:date,issues:facts,prs:[{n:3,number:9,merged:true,draft:false}]})
    return productProgress(products,data)
  }
  const partial={complete:1,total:3,partial:1,outside:1,tools:2,active:3,deferred:2}
  assert.deepEqual(inspect('not_planned'),partial)
  assert.deepEqual(inspect('completed'),{...partial,complete:2,partial:0,tools:3})
  assert.deepEqual(inspect(null),partial)
  const unknown=tickets.map(({owner})=>({owner,state:'unknown' as const}))
  assert.deepEqual(productProgress(products,unknown),{...partial,complete:0,partial:0,tools:0})
})

test('The reviewed inventory assigns each active owner once, regardless of ticket path',()=>{
  const tickets=[{owner:'BO-01'},{owner:'BO-70'}]
  const inventory=[{id:'BO-01',component:'runner'},{id:'BO-70',component:'phone'}]
  const group={name:'Runner',members:['runner']}
  assert.deepEqual(productMap(tickets,inventory,[group]),[{name:'Runner',owners:['BO-01']}])
  for(const members of [[],['missing'],['runner','runner'],['runner','phone']]){
    assert.throws(()=>productMap(tickets,inventory,[{...group,members}]))
  }
  assert.throws(()=>productMap(tickets,inventory,[]))
  assert.throws(()=>productMap(tickets,[...inventory,{id:'BO-01',component:'alias'}],[group]))
})

test('A prerequisite must be in the plan, unique, already scheduled and one wave earlier than the join',()=>{
  const src={id:'V1-01-A',title:'Runner — Reserve',kind:'contract',component:'BO-01',tracker:1,phase:1,depends_on:[],owner_paths:['a']}
  const dest={...src,id:'V1-01-B',kind:'consumer',tracker:2,phase:2,depends_on:[src.id]}
  const order=[{name:'Runner',benefit:'Recover',tickets:[src.id,dest.id]}]
  const render=(to:typeof dest)=>prepare({version:1,tickets:[src,to],product_features:[],critical_path:[src.id,dest.id]},order,plan.sha)
  assert.deepEqual(render(dest).tickets[1].need,[1])
  assert.deepEqual(render(dest).tickets.map(t=>t.kind),['contract','consumer'])
  for(const kind of ['other','toString','']) assert.throws(()=>render({...dest,kind}))
  for (const depends_on of [[dest.id],['V1-01-C'],[src.id,src.id]]) assert.throws(()=>render({...dest,depends_on}))
  assert.throws(()=>render({...dest,phase:3}))
  assert.throws(()=>render({...dest,tracker:1}))
})

test('Each type of work has its own denominator and filters the same ticket graph',()=>{
  const {data}=project(plan,saved)
  const all={group:-1,query:'',state:'',scope:null}
  const tasks=['contract','operation','consumer'].flatMap(kind=>{
    const tickets=filterTasks(data,{...all,kind})
    assert.ok(tickets.length>0)
    assert.deepEqual(tickets,data.filter(t=>t.kind===kind))
    return tickets
  })
  assert.equal(tasks.length,data.length)
  assert.equal(new Set(tasks).size,data.length)
  const runner=filterTasks(data,{...all,kind:'consumer',scope:new Set([9061,9064]),query:'Runner'})
  assert.deepEqual(runner.map(t=>t.n),[9064])
  assert.deepEqual(filterTasks(data,{...all,kind:'operation',query:'#9064'}),[])
  const done=filterTasks(data,{...all,kind:'consumer',state:'done'})
  assert.deepEqual(done,data.filter(t=>t.kind==='consumer'&&t.state==='done'))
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

test('Recheck completed handoffs through unfinished prerequisites without changing GitHub progress',()=>{
  const order=[
    {n:1,need:[]}, {n:2,need:[1]}, {n:3,need:[1]}, {n:4,need:[2,3]}, {n:5,need:[]}, {n:6,need:[2]},
  ]
  const example={...plan,tickets:order.map(t=>({...plan.tickets[0],...t}))}
  const select=(open:number[],absent:number[]=[])=>{
    const issues=order.filter(t=>!absent.includes(t.n)).map(t=>
      observation({...issue,number:t.n,...(open.includes(t.n)?{}:{state:'closed',state_reason:'completed'})}))
    const {data}=project(example,{checked:date,issues,prs:[]})
    const shown=filterTasks(data,{group:-1,query:'',state:'recheck',scope:null})
    return {data,shown}
  }
  const {data,shown}=select([1,6])
  const by=new Map(data.map(t=>[t.n,t]))
  assert.match(table([data[3]],by,true),/Recheck after.*data-pick="1"/s)
  assert.doesNotMatch(table([data[3]],by),/data-pick="1"/)
  assert.deepEqual(data.filter(t=>t.state==='done').map(t=>t.n),[2,3,4,5])
  assert.deepEqual(shown.map(t=>[t.n,t.unfinished]),[[2,[1]],[3,[1]],[4,[1]]])
  assert.deepEqual(filterTasks(data,{group:-1,query:'',state:'recheck',scope:new Set([3])}).map(t=>t.n),[3])
  assert.deepEqual(select([6],[1]).shown.map(t=>t.n),[2,3,4])
  assert.deepEqual(select([6]).shown,[])
  assert.deepEqual(select([1,3,6]).shown.at(-1)?.unfinished,[1,3])
})

test('Ticket details separate the last open prerequisite from all other dependencies',()=>{
  const need=[[],[],[1,2],[1],[1],[1],[1],[1],[3]]
  const tickets=need.map((links,i)=>({...plan.tickets[0],n:i+1,need:links,owner:i===6?'BO-70':'BO-01'}))
  const details=(done:number[],id:number)=>{
    const issues=tickets.map(({n})=>observation({...issue,number:n,
      labels:n===5?['agent:blocked']:['human:todo'],
      ...(done.includes(n)?{state:'closed',state_reason:'completed'}:{})}))
    const {by}=project({...plan,tickets},{checked:date,issues,prs:[{n:8,number:10000,draft:true,merged:false}]})
    return ticketRelations(by.get(id)!,by)
  }
  const both=details([6],1)
  assert.match(both,/Waiting only on #1 <small>1<\/small>.*data-pick="4"/s)
  assert.match(both,/Other direct dependents <small>5<\/small>/)
  assert.deepEqual([...both.matchAll(/data-pick="(\d+)"/g)].map(m=>Number(m[1])),[4,3,5,6,7,8])
  assert.match(details([2,6],1),/Waiting only on #1 <small>2<\/small>/)
  assert.match(details([2,6],3),/Unfinished prerequisites .*data-pick="1".*Other direct inputs .*data-pick="2"/s)
  assert.doesNotMatch(details([1,6],1),/Waiting only/)
  assert.match(details([1,6],2),/Waiting only on #2/)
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

test('Each ticket directly resolved by a grouped implementation keeps the PR link',()=>{
  const linked=(ref:string,body:string)=>workLinks(plan,[{...pr,head:{ref},body}]).map(p=>p.n).sort()
  assert.deepEqual(linked('build/9063-build','Resolves #9061, #9062 and #9063. After #9064.'),[9061,9062,9063])
  assert.deepEqual(linked('build/9063-a','Also resolves #9761. Resolves #9061 and #9063.'),[9061,9063])
  assert.deepEqual(linked('components/9062-policy','Refs #9062, #9063. See #9064.'),[9062,9063])
  assert.deepEqual(linked('build/9062-action','Refs #9062, refs #9063. Refs #9064.'),[9062,9063])
  assert.deepEqual(linked('components/9061','Refs #9061. Context in #9062.'),[9061])
  assert.deepEqual(linked('build/9061-one','Resolves #9061 after #9062 and #9063.'),[9061])
  assert.deepEqual(linked('build/9061-one','Refs #9062, #9063'),[9061])
  assert.deepEqual(linked('donate/9061','Resolves #9061 and #9062.'),[9061])
  assert.deepEqual(linked('build/9999-check','Refs #9999, #9061'),[])
  assert.deepEqual(linked('research/prior','Refs #9062, #9063.'),[])
  assert.deepEqual(linked('other','It resolves #9062 and #9063'),[])
})

test('An incomplete prerequisite stays visible before release from triage',()=>{
  const [first,second]=plan.tickets
  assert(second.need.includes(first.n))
  const projectWith=(completed:boolean)=>{
    const base=observation({...issue,number:first.n,state:completed?'closed':'open',state_reason:completed?'completed':null})
    const next=observation({...issue,number:second.n,labels:['needs-triage','human:todo','donate:open']})
    return project(plan,{issues:[base,next],prs:[]}).by.get(second.n)
  }
  assert.equal(projectWith(false).state,'waiting')
  assert.equal(projectWith(true).state,'planned')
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

test('Completed work, review and holds take precedence over a stale invitation',()=>{
  const t=(names:string[],merged=false)=>{
    const fact=observation({...issue,labels:['donate:open',...names]})
    const prs=merged ? [{number:10001,n:issue.number,merged:true,draft:false}] : []
    return project(plan,{issues:[fact],prs}).by.get(issue.number).state
  }
  for(const [name,status] of Object.entries({paused:'paused','human-review':'feedback',review:'feedback',rework:'rework',merging:'merging'})){
    assert.equal(t(['agent:'+name]),status)
  }
  assert.equal(t([],true),'landed')
  assert.equal(t(['agent:paused'],true),'paused')
})

test('A retargeted pull loses its V1 link without deleting other links',async()=>{
  const update=(from:typeof saved,ref:string)=>refresh(plan,from,async(url:string)=>
    url.includes('/issues?')?payload([]):payload([{...pr,base:{ref}}]),now)
  const next=await update(saved,'v1')
  assert(next.prs.some(p=>p.number===pr.number))
  const later=await update(next,'main')
  assert.deepEqual(later.prs,saved.prs)
})

test('V1 controls survive a reload and clear independently of old offers and drafts', async()=>{
  const read=async(labels:string[],previous=saved)=>{
    const response=(url:string)=>payload(url.includes('/issues?')?[{...issue,labels}]:[pr])
    const next=await refresh(plan,previous,async url=>response(String(url)),now)
    const cached=resume(plan,saved,JSON.stringify({sha:plan.sha,saved:next}),now)
    assert.deepEqual(cached,next)
    return {value:project(plan,cached).by.get(issue.number)!,cached}
  }
  for(const block of ['agent:blocked','aiur:blocked']){
    for(const pause of ['agent:paused','aiur:paused']){
      const both=await read(['donate:open',pause,block])
      assert.equal(both.value.state,'blocked')
      assert.equal(both.value.alsoPaused,true)
      assert.equal(both.value.prs[0].number,pr.number)
      const blocked=await read([block],both.cached)
      assert.equal(blocked.value.state,'blocked')
      assert.equal(blocked.value.alsoPaused,false)
      const paused=await read([pause],both.cached)
      assert.equal(paused.value.state,'paused')
      assert.equal(paused.value.alsoPaused,false)
      assert.equal((await read([],both.cached)).value.state,'draft')
    }
  }
})

test('Overlapping holds appear once in each matching filter and once in the total',()=>{
  const tags = [['aiur:blocked','aiur:paused'],['agent:blocked'],['agent:paused']]
  const issues = saved.issues.map((row:{n:number})=>({
    ...row,closed:false,complete:false,tags:tags[row.n-9061]??[]
  }))
  const {data,by}=project(plan,{...saved,issues,prs:[]})
  const ids=(state:string)=>filterTasks(data,{group:-1,query:'',state,scope:null}).map(t=>t.n).sort()
  assert.deepEqual(ids('blocked'),[9061,9062])
  assert.deepEqual(ids('paused'),[9061,9063])
  assert.deepEqual(ids('held'),[9061,9062,9063])
  assert.match(ticketRelations(by.get(9062)!,by),/Blocked and paused/)
})

test('A manual hold beats an invitation without overriding closure or a deferred interface',()=>{
  function state(labels:string[],number=9061,closed=false) {
    const replacement=observation({...issue,number,labels,state:closed?'closed':'open',state_reason:closed?'completed':null})
    const issues=saved.issues.map((item:{n:number})=>item.n===number?replacement:item)
    return project(plan,{...saved,issues,prs:[]}).by.get(number)!.state
  }
  assert.equal(state(['donate:open','aiur:blocked']),'blocked')
  assert.equal(state(['agent:todo','aiur:paused']),'paused')
  assert.equal(state(['donate:open','Aiur:Blocked']),'blocked')
  assert.equal(state(['aiur:blocked','aiur:paused'],9061,true),'done')
  assert.equal(state(['aiur:blocked'],9318),'deferred')
  assert.equal(state(['agent:todo','aiur:paused-later','aiur:blocked?','aiur:paused\n']),'available')
})

test('The last full read survives a reload on this plan. Ignore malformed, partial and foreign state.',async()=>{
  const newer=await refresh(plan,saved,async(url:string)=>payload(url.includes('/issues?')?[issue]:[pr]),now)
  const from=(value:string)=>resume(plan,saved,value,now)
  assert.deepEqual(from(JSON.stringify({sha:plan.sha,saved:newer})),newer)
  assert.equal(from('incomplete'),saved)
  assert.equal(from(JSON.stringify({sha:'old',saved:newer})),saved)
  for(const patch of [{checked:new Date(now+1).toISOString()}, {issues:newer.issues.slice(1)},
    {prs:[{n:9064,number:'<a>',draft:false,merged:false}]}, {raw:'unexpected'},
    {issues:newer.issues.map(i=>i.n===9064?{...i,percent:'<a>'}:i)}]) {
    assert.equal(from(JSON.stringify({sha:plan.sha,saved:{...newer,...patch}})),saved)
  }
})

test('An old snapshot reads all filed tickets despite page shifts, with no replay of unrelated activity',async()=>{
  const time=now+365*86400000
  const rows=plan.tickets.map(({n}:{n:number})=>({...issue,number:n,labels:[]}))
    .sort((a:{number:number},b:{number:number})=>a.number-b.number)
  const ids=new Map(rows.map((r:typeof issue)=>[r.number,r]))
  const run=async(missing:boolean)=>{
    let count=0
    const result=await refresh(plan,saved,async (url:string)=>{
      ++count
      assert(!url.includes('&since='))
      if(url.includes('/pulls?')){assert(url.includes('base=v1'));return payload([pr])}
      const page=Number(new URL(url).searchParams.get('page'))
      // 120 removed GitHub issues shifted the ticket range by more than a page.
      const items=Array.from({length:100},(_,i)=>120+(page-1)*100+i+1).map(n=>ids.get(n)??{...issue,number:n})
      return payload(items.filter(i=>!(missing&&i.number===9064)))
    },time)
    assert(count<=7)
    return result
  }
  const good=await run(false)
  assert.equal(good.issues.length,plan.tickets.length)
  assert.equal(good.prs.length,1)
  await assert.rejects(run(true),/incomplete/)
})
