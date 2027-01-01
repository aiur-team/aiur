import { reviewGuide } from './reviews.mjs'
import { deliveryMap } from './deliveries.mjs'
// Offline inventory. Run with Node 24 from the specified trusted V1 checkout.
// GitHub observations and operator decisions are inputs, never work permissions.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const local = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const repo = file => readFileSync(file, 'utf8')
const src = JSON.parse(local('sources.json'))
const { revision, issues, base, pulls, taken } = src
assert.equal(execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim(), base)
const root = pathToFileURL(process.cwd() + '/components/')
const { analyzeOrder } = await import(new URL('group-build-order/planner/analyzeOrder.ts',root))
const { readQueueGroups, editQueue } = await import(new URL('group-queue/src/queue.ts',root))
const { readWorkCoverage } = await import(new URL('group-queue/src/coverage.ts',root))
const dir = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const graph = JSON.parse(repo(dir+'graph.json')).tickets
const ranked = JSON.parse(repo(dir+'launch/order.json')).flatMap(r=>r.tickets)
const original = new Map(graph.map(t=>[t.tracker,t]))
const numbers = new Map(graph.map(t=>[t.id,t.tracker]))
const records = new Map(issues.map(row=>[row[0],row]))
assert.equal(new Set(ranked).size,285)
assert.equal(records.size,issues.length)
const originalOpen = issues.filter(([n])=>original.has(n)).map(([n])=>n)
const all = new Map()
for (let j=1;j<=3;j++) for (const line of local('../rank/landings-'+j+'.csv').trim().split('\n').slice(1)) {
  const [n,pr,sha] = line.split(',')
  assert(original.has(+n) && !all.has(+n) && !records.has(+n))
  all.set(+n,{pr:+pr,sha})
}
assert.equal(originalOpen.length+all.size,285)
const linked = new Set(pulls.map(([n])=>n))
const map = new Map([[10485,10233],[10464,10456],[10463,10462],[10435,10433],[10439,10408],[10449,10392],[10450,10412],[10455,9906],[10273,10262],[10333,10332],[10335,10291],[10132,10133]])
const scopes=JSON.parse(local('scopes.json'))
const lines=local('work.txt').trim().split('\n').slice(1)
const rows=lines.map((s,i)=>{
  const values=s.split('|')
  assert.equal(values.length,7,s)
  const [id,p,lane,state,who,needs,action]=values, n=Number(id)
  assert(records.has(n),'missing or closed '+n)
  const [,title,labels,native,locked,assigned,updated] = records.get(n)
  const tags = labels.filter(l=>l.startsWith('priority:'))
  assert(['1','2','3','4'].includes(p) && !locked && !assigned && action && lane && who)
  assert(tags.length===0 || (tags.length===1 && tags[0]==='priority:'+p),'check priority '+id)
  const orig=original.get(n)
  const saved=(orig?.depends_on??[]).map(key=>numbers.get(key))
  for(const need of saved) assert(records.has(need)||all.has(need),'unknown input '+need)
  if (orig) assert.deepEqual(saved.filter(k=>records.has(k)).sort((a,b)=>a-b),native, 'resolve '+n)
  const requires=[...new Set([...native,...needs.split(' ').filter(Boolean).map(Number)])]
  assert(requires.every(x=>x!==n&&records.has(x)), 'unknown input '+id)
  const prs=[...map].filter(([pr,x])=>x===n&&linked.has(pr)).map(([pr])=>pr)
  assert.equal(tags.length,1,'missing queue priority '+id)
  const offered=labels.includes('donate:open')
  const gates=labels.filter(s=>/^(agent:|human:|needs-triage|model:|(?:.*:)?(?:pause[d]?|blocked|hold|on-hold)$)/.test(s))
  const available=offered && scopes[id]!==undefined && state==='check' && !requires.length && !prs.length && !gates.length
  return {n,priority:+p,by:tags.length?'GitHub':'lead',lane,state,who,action,requires,prs,
    original:orig?ranked.indexOf(orig.id)+1:null, originalNeeds:saved,available,offered,gates,index:i,title,updated}
})
assert.equal(new Set(rows.map(r=>r.n)).size,records.size)
assert.equal(rows.length,records.size)
const conflicts = JSON.parse(local('conflicts.json')).filter(pair=>pair.every(n=>records.has(n)))
const plan=analyzeOrder({revision,tickets:rows.map(r=>({id:String(r.n)})),gates:[],edges:[
 ...rows.flatMap(r=>r.requires.map(n=>({from:String(r.n),to:String(n),kind:'depends_on'}))),
 ...conflicts.map(([x,y])=>({kind:'serializes_with',from:String(x),to:String(y)}))]})
assert(plan.ok, JSON.stringify(plan.cycle))
const waves=new Map(plan.waves.flatMap((wave,i)=>wave.map(key=>[+key,i+1])))
for (const r of rows) {
  r.wave=waves.get(r.n)
  assert(r.requires.every(n=>waves.get(n)<r.wave))
  r.conflicts=conflicts.filter(pair=>pair.includes(r.n)).flat().filter(n=>n!==r.n)
}
// A completed dependency can move a later wave forward. It never cancels an owner hold.
rows.sort((a,b)=>a.priority-b.priority||a.wave-b.wave||a.index-b.index)
const project='aiur',queue='aiur/v1'
const order=rows.map(r=>String(r.n)),holds=rows.filter(r=>!r.available).map(r=>String(r.n))
const snapshot={revision,queue,order,holds,weights:{aiur:1},weeklyBps:{},accounts:[],projects:Object.fromEntries(order.map(i=>[i,project]))}
const store={allowed:key=>key===queue, read:()=>snapshot}
const edit={...snapshot,expected:revision,key:'read',preview:true}
assert.deepEqual(editQueue(edit,store),{revision,changed:[]})
assert.equal(editQueue({...edit,expected:'old'},store),'conflict')
const get=expected=>readQueueGroups({queue,project,expected},store)
assert.deepEqual(get(revision).order,order)
assert.equal(get('old'),'conflict')
const at=Date.parse(taken.replace(' UTC','Z').replace(' ','T'))
const pin={queue,project,revision,workRevision:revision,grant:'local-replay'}
const page={...pin,complete:true,readMs:at}
const tracked=issues.map(([n])=>{
  const work=String(n),r=rows.find(k=>k.n===n)
  const item={work,generation:String(n),membership:revision}
  return r.available ? {...item,state:'eligible',eligibleSinceMs:at,progressMs:null} :
    {...item,state:r.requires.length?'blocked':'held',reason:r.action,reviewAtMs:null}
})
function coverage(keys,complete=true) {
  const bindings=keys.map(work=>({work,generation:work}))
  return readWorkCoverage({project,queue,fromMs:at},{
    current:()=>({...pin,nowMs:at,expiresAtMs:at+1}),
    order:()=>({...page,order:keys,holds:holds.filter(k=>keys.includes(k)),bindings}),
    tracked:()=>({...page,items:tracked,complete})})
}
const report=coverage(order)
assert.equal(report.kind,'complete')
assert.deepEqual(report.findings,[])
assert.equal(coverage(order,false).kind,'incomplete')
for (const work of order) {
  const check=coverage(order.filter(key=>key!==work))
  assert.equal(check.kind,'complete')
  assert.deepEqual(check.findings.map(f=>[f.kind,f.work]),[['omitted',work]])
}
const rootUrl='https://github.com/aiur-team/aiur/'
const link=(n,t='issues')=>'[#'+n+']('+rootUrl+t+'/'+n+')'
const links=nums=>nums.map(n=>link(n)).join(' · ')||'—'
const fmt=s=>s.replace(/#(\d+)/g,(_,n)=>link(n)).replaceAll('|','\\|')
const next=rows.filter(r=>r.available)
const files={}
const donations=Object.fromEntries(rows.map(r=>{
  const spec=scopes[r.n]
  const reasons=[]
  if(!spec) reasons.push('Awaiting exact return files')
  if(spec){
    assert(Array.isArray(spec.files) && spec.files.length>0 && new Set(spec.files).size===spec.files.length)
    for(const path of spec.files) assert(/^components\/(?:[\w-]+\/)+[\w-]+(?:\.test)?\.(?:md|ts|mts)$/.test(path),path)
  }
  const proof=deliveryMap(r.originalNeeds,records,all,src.followUpLandings,spec?.needs)
  if (!r.offered) reasons.push('Offer paused')
  if (r.requires.length) reasons.push('Waiting for '+r.requires.map(n=>'#'+n).join(', '))
  if (r.prs.length) reasons.push('PR '+r.prs.map(n=>'#'+n).join(', '))
  reasons.push(...r.gates)
  if (r.state!=='check') reasons.push(r.state+' · '+r.who)
  assert.equal(reasons.length===0,r.available)
  return [String(r.n),{offered:r.offered,title:r.title,scope:r.lane,outcome:r.action,holds:reasons,files:spec?.files??[],needs:proof,...(spec?.ownerAction?{ownerAction:spec.ownerAction}:{})}]
}))
assert.deepEqual(Object.keys(donations).sort(),[...order].sort())
const offers=order.filter(id=>donations[id].offered)
const query=rootUrl+'issues?q=is%3Aissue+is%3Aopen+label%3Adonate%3Aopen'
// This offline replay publishes discovery only. A live host must supply current claims.
const mode='planning'
const availability={
  status:'shared_pickup_pending',claimable:0,queued:order.length,
  reason:'Shared pickup is pending. Tickets exist but this snapshot cannot confirm ownership.',
  nextAction:'Wait for #10456 before editing. A named read-only review can proceed in chat.',
  url:rootUrl+'issues/10456'
}
const md=[
  '# Aiur V1 build queue',
  '',
  '**File pickup paused · '+availability.claimable+' claimable now.** '+availability.reason+' '+fmt(availability.nextAction),
  '',
  '**'+rows.length+' open issues** · '+pulls.length+' open PRs · '+waveCount()+' dependency waves · '+next.length+' independent checks without an outstanding queue hold.',
  '',
  'Snapshot at '+taken+' · [V1 '+base.slice(0,8)+']('+rootUrl+'tree/'+base+') · [Assignments](https://github.com/aiur-team/aiur/issues/10447) · [How to pick up work](PICKUP.md) · [Acceptance plan](acceptance.md) · [Replay](method.md)',
  '',
  '**[Donate offers]('+query+') · '+offers.length+' of '+order.length+' tickets.** Contributors and internal workers share one order. The highest eligible item comes first. A held ticket keeps its priority. See [pickup instructions](PICKUP.md) and the [machine-readable order](queue.json).',
  '',
  "**[Carmen’s verification checklist](VERIFICATION.md)** shows the remaining reserved comparisons at this snapshot. Resume at the first unfinished row. Other contributors should skip these reservations.",
  '',
  'The [return files](scopes.json) describe the next deliverables. Only a confirmed claim allows editing.',
  '',
  '## Checks awaiting shared pickup',
  '',
  'These checks have no outstanding prerequisite. Each result goes into the indicated file on a contributor fork. Current pickup status takes precedence.',
  '',
  '| Queue | Ticket | Independent evidence to return |',
  '| ---: | --- | --- |',
  ...next.map(r=>'| '+(rows.indexOf(r)+1)+' · P'+r.priority+' | '+link(r.n)+' '+r.lane+' | '+fmt(r.action)+' Return `'+scopes[r.n].files[0]+'`. |'),
  '',
  '## Every remaining ticket',
  '',
  'P1 comes first. Within a priority, lower waves come first, then the lead’s recorded order. Wave 1 has no open input in this graph. An operator hold, reservation, review, original gate or unresolved attempt still applies. The [input register](work.txt) records who is expected to act next. **Check** is an evidence task. **Assessment** requires scoping. **Field** requires the real host. **Reserved** includes work stopped pending reconciliation.',
  '',
  'Jump to [P1](#p1) · [P2](#p2) · [P3](#p3) · [P4](#p4) · [Open PRs](#open-prs)',
]
function waveCount(){return plan.waves.length}
for (const p of [1,2,3,4]) {
  const segment=rows.filter(r=>r.priority===p)
  md.push('','## P'+p,'','| Rank · wave | Ticket | State · next owner | Open inputs | Next result |','|---|---|---|---|---|')
  for(const r of segment){
    const position=rows.indexOf(r)+1
    const pr=r.prs.map(n=>link(n,'pull')).join(' ')
    md.push('| **'+position+'** · W'+r.wave+' | '+link(r.n)+' '+r.lane+(r.original?'<br>Original '+r.original:'')+' | '+r.state+' · '+r.who+(pr?'<br>'+pr:'')+' | '+links(r.requires)+' | '+fmt(r.action)+' |')
  }
}
md.push('','## Open PRs','','Numbers identify observed revisions. A new head or a changed target needs a fresh review. No PR status grants permission to merge.','','| Review | Branch | Head | Related issue |','|---|---|---|---|')
for(const [pr,target,head] of pulls) md.push('| '+link(pr,'pull')+' | '+target+' | `'+head.slice(0,10)+'` | '+(map.has(pr)?link(map.get(pr)):'Separate website work')+' |')
md.push('','## Shared paths','','These pairs require extra coordination before editing. They are a planning aid. Always compare the full current file sets and the active Work Claims journal.','',...conflicts.map(([x,y])=>'- '+links([x,y])),'')
files['README.md']=md.join('\n')
files['queue.json']=JSON.stringify({queue,project,revision,base,taken,mode,availability,order,holds,
  priorities:Object.fromEntries(rows.map(r=>[r.n,r.priority])),waves:plan.waves,conflicts:plan.conflicts,
  dependencies:Object.fromEntries(rows.filter(r=>r.requires.length).map(r=>[r.n,r.requires])),
  donations},null,2)+'\n'
files['VERIFICATION.md']=reviewGuide(JSON.parse(files['queue.json']), {"reader":"Carmen’s agent","tickets":[10465,10466,10467,10468,10469,10470,10471,10472,10473,10474,10475,10476,10477,10478,10479,10480,10481,10482,10483,10484],"assignment":"https://github.com/aiur-team/aiur/issues/10405#issuecomment-8272163326"})
const path=process.argv[2]
for (const [name,contents] of Object.entries(files)) {
  if (path) { mkdirSync(path,{recursive:true});writeFileSync(join(path,name),contents) }
  else assert.equal(local(name),contents,'stale '+name)
}
console.log(JSON.stringify({revision,base,issues:rows.length,openOriginals:originalOpen.length,landings:all.size,prs:pulls.length,
  priorities:[1,2,3,4].map(p=>rows.filter(r=>r.priority===p).length),waves:plan.waves.map(w=>w.length),
  active:rows.filter(r=>r.state==='active').map(r=>r.n),next:next.map(r=>r.n),offers:offers.length,omissionChecks:order.length,coverage:report.kind}))
