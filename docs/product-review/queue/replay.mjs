import { reviewFacts, checkProjection, workState, describeBatch, observeCapacity, projectPairs } from './start.mjs'
import { localFacts, planCapture } from './capture.mjs'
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
assert.equal(planCapture(src,localFacts(local)).observation,src.observation,'refresh the saved planning evidence')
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
const reviewPaths=reviewFacts(src)
const linked = new Map(reviewPaths.map(({number,tickets}) => [number,tickets]))
// These older website PRs target main. They never contribute V1 file holds.
const website = new Map([[10132,10133],[10333,10332]])
const references = (pr,target) => target==='v1' ? linked.get(pr) : website.has(pr) ? [website.get(pr)] : []
const scopes=JSON.parse(local('scopes.json'))
const {conflicts,waiting} = projectPairs(JSON.parse(local('conflicts.json')), records)
const inReview = new Map()
for(const {number:n,files:paths} of reviewPaths) {
  for(const path of paths) inReview.set(path,[...new Set([...(inReview.get(path)??[]),n])])
}
const lines=local('work.txt').trim().split('\n').slice(1)
const rows=lines.map((s,i)=>{
  const values=s.split('|')
  assert(values.length===7 || values.length===8,s)
  const [id,p,lane,state,who,needs,action,question]=values, n=Number(id)
  const received=src.reports?.[id] ?? []
  assert(Array.isArray(received) && new Set(received).size===received.length)
  assert(received.every(x=>Number.isSafeInteger(x) && x>0),id)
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
  const related=pulls.filter(([pr,target])=>references(pr,target).includes(n)).map(([pr])=>pr)
  const overlap=(scopes[n]?.files??[]).flatMap(path=>inReview.get(path)??[])
  const prs=[...new Set([...related,...overlap])]
  assert.equal(tags.length,1,'missing queue priority '+id)
  const offered=labels.includes('donate:open')
  const gates=labels.filter(s=>/^(agent:|human:|needs-triage|model:|(?:.*:)?(?:pause[d]?|blocked|hold|on-hold)$)/.test(s))
  for(const other of waiting.get(n)??[]) gates.push('Check #'+other+' handback')
  const ready=['check','code'].includes(state)
  const available=offered && scopes[id]!==undefined && ready && !requires.length && !prs.length && !gates.length
  return {n,priority:+p,by:tags.length?'GitHub':'lead',lane,state,who,action,question,received,ready,requires,prs,
    original:orig?ranked.indexOf(orig.id)+1:null, originalNeeds:saved,available,offered,gates,index:i,title,updated}
})
assert.equal(new Set(rows.map(r=>r.n)).size,records.size)
assert.equal(rows.length,records.size)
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
// The CI plan describes a maintained workflow. Its path list never opens contributor pickup.
const ciFiles = [
  ".github/workflows/v1.yml",
  "TESTING.md",
  "checks/ci-groups.test.mjs",
  "checks/outside-work.test.mjs",
  "scripts/ci/groups.mts",
  "scripts/ci/run.mts"
]
if (scopes[10153]) {
  assert.deepEqual(scopes[10153].files.slice().sort(), ciFiles, 'review the selected six paths together')
  assert.match(scopes[10153].ownerAction, /^CI maintainer only\./)

}
const donations=Object.fromEntries(rows.map(r=>{
  const spec=scopes[r.n]
  const reasons=[]
  if(!spec) reasons.push('Awaiting exact return files')
  if(spec){
    assert(Array.isArray(spec.files) && spec.files.length>0 && new Set(spec.files).size===spec.files.length)
    for(const path of spec.files) assert((spec.ownerAction && r.n===10800 && ["docs/formal/BO-36.mts","docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/acceptance.mts","docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-36.md"].includes(path)) || (spec.ownerAction && r.n===10790 && path==='scripts/ci/plan.test.mts') || (spec.ownerAction && r.n===10786 && ["TESTING.md"].includes(path)) || (spec.ownerAction && r.n===10779 && ["scripts/ci/inputs.mts","scripts/ci/plan.test.mts"].includes(path)) || (spec.ownerAction && r.n===10755 && ["docs/formal/BO-19/run.mts","docs/formal/BO-19/run.test.mts"].includes(path)) || (spec.ownerAction && r.n===10722 && ["docs/formal/BO-09/next-action.mts","docs/formal/BO-09/next-action.test.mts"].includes(path)) || (spec.ownerAction && r.n===10374 && path==='components/group-runner/package.json') || (spec.ownerAction && r.n===10710 && ["docs/formal/BO-30.mts","docs/formal/BO-30/hosts.mts"].includes(path)) || (spec.ownerAction && r.n===10696 && ["scripts/packages/cases/evidence.test.mjs"].includes(path)) || (spec.ownerAction && r.n===10412 && path==='docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md') || (spec.ownerAction && r.n===10689 && ["components/merge-queue/package.json"].includes(path)) || (spec.ownerAction && r.n===10470 && path==='scripts/ci/plan.test.mts') || (spec.ownerAction && r.n===10415 && ["docs/research/2026-12-31-worker-verification/README.md","docs/research/2026-12-31-worker-verification/TESTS.md","docs/research/2026-12-31-worker-verification/TestsDeliveries.lean","docs/research/2026-12-31-worker-verification/tests-deliveries.mts","docs/research/2026-12-31-worker-verification/tests-deliveries.sh","docs/research/2026-12-31-worker-verification/CLAIMS.md","docs/research/2026-12-31-worker-verification/claims-fence.lean","docs/research/2026-12-31-worker-verification/claims-explore.lean","docs/research/2026-12-31-worker-verification/claims-replay.mjs","docs/research/2026-12-31-worker-verification/claims-mutate.mjs","docs/research/2026-12-31-worker-verification/claims-run.sh"].includes(path)) || (spec.ownerAction && r.n===10654 && ["docs/formal/BO-10/verify.mts"].includes(path)) || (spec.ownerAction && r.n===10640 && ["docs/formal/BO-02.mts"].includes(path)) || (spec.ownerAction && r.n===10598 && ["docs/formal/BO-10.mts","docs/formal/BO-10/verify.mts"].includes(path)) || (spec.ownerAction && r.n===10576 && ["docs/formal/BO-23.mts","docs/formal/BO-23/pools.mts"].includes(path)) || (spec.ownerAction && r.n===10574 && ["components/group-triggers/package.json"].includes(path)) || (spec.ownerAction && r.n===10567 && path==='scripts/packages/cases/setup.test.mjs') || (spec.ownerAction && r.n===10562 && ['docs/formal/BO-25.mts','docs/formal/BO-25/ledger.mts'].includes(path)) || (spec.ownerAction && r.n===10544 && path==='docs/api.json') || (spec.ownerAction && r.n===10526 && path==='scripts/ci/plan.test.mts') || (spec.ownerAction && r.n===10153 && ciFiles.includes(path)) || (spec.ownerAction && ['docs/spec/volunteer-agents.md','docs/formal/BO-22.mts','docs/formal/BO-40.mts','docs/formal/Donate.mts'].includes(path)) || (spec.ownerAction && /^scripts\/packages\/cases\/[\w-]+\.handoff\.test\.mjs$/.test(path)) || /^components\/(?:[\w-]+\/)+[\w-]+(?:\.(?:test|spec))?\.(?:md|ts|mts|mjs)$/.test(path),path)
  }
  const proof=deliveryMap(r.originalNeeds,records,all,src.followUpLandings,spec?.needs)
  if (!r.offered) reasons.push('Offer paused')
  if (r.requires.length) reasons.push('Waiting for '+r.requires.map(n=>'#'+n).join(', '))
  if (r.prs.length) reasons.push('PR '+r.prs.map(n=>'#'+n).join(', '))
  reasons.push(...r.gates)
  if (!r.ready) reasons.push(r.state+' · '+r.who)
  assert.equal(reasons.length===0,r.available)
  const reports=r.received.map(id=>rootUrl+'issues/'+r.n+'#issuecomment-'+id)
  return [String(r.n),{...(reports.length?{reports}:{}),...(r.question?{question:r.question}:{}),offered:r.offered,title:r.title,scope:r.lane,outcome:r.action,holds:reasons,files:spec?.files??[],needs:proof,...(spec?.ownerAction?{ownerAction:spec.ownerAction}:{})}]
}))
assert.deepEqual(Object.keys(donations).sort(),[...order].sort())
const offers=order.filter(id=>donations[id].offered)
const query=rootUrl+'issues?q=is%3Aissue+is%3Aopen+label%3Adonate%3Aopen'
// This offline replay publishes discovery only. A live host must supply current claims.
const mode='planning'
const availability={
  status:'shared_pickup_pending',claimable:0,queued:order.length,
  reason:'Shared pickup is pending. Tickets exist but this snapshot cannot confirm ownership.',
  nextAction:'Check every row in rank order for an independent action already in scope. Shared file pickup waits for #10456.',
  url:rootUrl+'issues/10456'
}
const publicPage={queue,project,revision,base,taken,mode,availability,order,holds,
  priorities:Object.fromEntries(rows.map(r=>[r.n,r.priority])),waves:plan.waves,conflicts:plan.conflicts,
  dependencies:Object.fromEntries(rows.filter(r=>r.requires.length).map(r=>[r.n,r.requires])),
  donations}

// The planning snapshot carries a read-only observation. The journal stays with the lead.
if (src.claimsDigest !== undefined) {
  const { pickupQueue } = await import(new URL('donate/queue.ts',root))
  const records = process.argv[3] ? JSON.parse(readFileSync(process.argv[3],'utf8')) : JSON.parse(local('queue.json')).claims
  publicPage.claims = checkProjection(publicPage,records,src.claimsDigest,pickupQueue)
}
if (scopes[10153]) {
  const {pickupQueue} = await import(new URL('donate/queue.ts',root))
  const ci = pickupQueue(publicPage).find(10153)
  assert(!ci.task && ci.waits.includes('A file needs the owner'), 'the contributor route must leave the CI workflow with its owner')
}
const capacity=await observeCapacity(root,publicPage,scopes,reviewPaths)
// Reverse only direct dependency links, in the same order as the rows. A link never makes work available.
const dependents=new Map(rows.map(r=>[r.n,{last:[],others:[]}]))
for (const {n,requires} of rows) for (const input of requires) {
  const group=dependents.get(input)
  if(requires.length===1) group.last.push(n)
  else group.others.push(n)
}
function connections(row) {
  const {last,others}=dependents.get(row.n)
  return links(row.requires)
    +(last.length?'<br>Last open input for · '+links(last):'')
    +(others.length?'<br>Other inputs remain for · '+links(others):'')
}
const titleText=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('|','\\|')
// Show the captured issue labels in place. They grant no role, claim or change of priority.
function ticketLabels(n) {
  const labels = records.get(n)[2]
  const tags = labels.filter(label => /^(?:role|complexity|lane|feature):[a-z0-9-]+$/.test(label))
  return tags.length ? '<br>' + tags.map(label => '`' + label + '`').join(' ') : ''
}
const md=[
  '# Aiur V1 build order and queue',
  '',
  '**'+rows.length+' open issues** · '+pulls.length+' open PRs · '+waveCount()+' dependency waves · '+offers.length+' [offered tickets]('+query+')',
  '',
  '**New here?** This is a planning snapshot. No new ticket may be claimed through it. A worker role, an old invitation or an expired reservation cannot start work. See [Can I start?](PICKUP.md#can-i-start) and ask on the relevant issue if the owner is unfamiliar.',
  '',
  'Everyone uses the [same order](queue.json). Start at rank 1 below. Read the issue, current claims and [handoffs]('+rootUrl+'issues/10447) first. Check the next unfinished action against your tools and agreement. [How to continue](PICKUP.md) · [Acceptance](acceptance.md) · [Replay](method.md)',
  '',
  '**Shared file pickup paused · '+availability.claimable+' claimable through this page.** '+fmt(availability.nextAction)+' Only a confirmed claim can authorize edits.',
  '',
  '**Parallel work** · In a [local rehearsal](method.md#parallel-capacity) the Scheduler selected **'+capacity.count+'** independent '+(capacity.count===1?'ticket':'tickets')+'. Applying contributor file rules to the same queue gave **'+capacity.readable+'**. These counts overlap. **Waiting** rows include the Scheduler’s reason. The counts exclude open PR paths and assume one available worker per unheld scope.',
  '',
  describeBatch(capacity.selected,rows),
  '',
  'Find **Parallel** in the state column for tickets the Scheduler could run together at this snapshot. **Contributor files** means those paths also fit the contributor rules. **Maintainer files** need a project maintainer. Confirm the current claim before editing.',
  ...(publicPage.claims ? ['', '**Work Claims** · '+publicPage.claims.length+' unresolved reservations in this [snapshot](queue.json). Expired work stays held until the desk records a return or reconciliation. This view cannot grant an assignment.'] : []),
  '',
  '**Already working?** A file hold protects the writer. It can coexist with an independent check that needs no held step. Skip covered questions unless changed inputs affect the answer. Save the result privately and start the next eligible action in the same turn. A report cannot release files or change rank.',
  '',
  'Snapshot '+revision+' · '+taken+' · [V1 '+base.slice(0,8)+']('+rootUrl+'tree/'+base+') · '+originalOpen.length+' of '+ranked.length+' original tickets remain open, plus '+(rows.length-originalOpen.length)+' follow-ups and other work.',
  '',
  '## Every remaining ticket',
  '',
  'Build Order groups work by dependency wave. Build Queue sorts by priority, wave and the lead’s [recorded order](work.txt). Each row appears once. A check may inform a held action. Honor its dependencies, active reviews, operator decisions and reservations. [Past comparisons](VERIFICATION.md) are evidence only.',
  '',
  'Each row lists its open inputs first. **Last open input for** shows where resolving this ticket would clear the final listed dependency. **Other inputs remain for** points to work with several dependencies. Check file holds, PRs and owner decisions separately.',
  '',
  'Jump to [P1](#p1) · [P2](#p2) · [P3](#p3) · [P4](#p4) · [Open PRs](#open-prs)',
]
function waveCount(){return plan.waves.length}
for (const p of [1,2,3,4]) {
  const segment=rows.filter(r=>r.priority===p)
  md.push('','## P'+p,'','| Rank · wave | Ticket | State · next owner | Open inputs and dependents | Next result |','|---|---|---|---|---|')
  for(const r of segment){
    const position=rows.indexOf(r)+1
    const pr=r.prs.map(n=>link(n,'pull')).join(' ')
    const item=donations[r.n]
    const paths=item.files.length ? '<br>Files · '+item.files.map(path=>'`'+path+'`').join(', ') : ''
    const proof=item.reports?.length ? '<br>Reported · '+item.reports.map((url,i)=>'[evidence '+(i+1)+']('+url+')').join(' · ') : ''
    const question=item.question ? '<br>**Independent check** · '+fmt(item.question) : ''
    const note=item.ownerAction ? '<br>Owner · '+fmt(item.ownerAction) : ''
    md.push('| **'+position+'** · W'+r.wave+' | '+link(r.n)+' '+r.lane+(r.original?'<br>Original '+r.original:'')+'<br>'+titleText(item.title)+' | '+workState(capacity,r,fmt)+(pr?'<br>'+pr:'')+ticketLabels(r.n)+' | '+connections(r)+' | '+fmt(r.action)+proof+question+paths+note+' |')
  }
}
md.push('','## Open PRs','','Numbers identify observed revisions. A new head or a changed target needs a fresh review. No PR status grants permission to merge.','','| Review | Branch | Head | Related issue |','|---|---|---|---|')
for(const [pr,target,head] of pulls) md.push('| '+link(pr,'pull')+' | '+target+' | `'+head.slice(0,10)+'` | '+links(references(pr,target))+' |')
md.push('','## Shared paths','','These pairs require extra coordination before editing. They are a planning aid. Always compare the full current file sets and the active Work Claims journal.','',...conflicts.map(([x,y])=>'- '+links([x,y])),'')
files['README.md']=md.join('\n')
files['queue.json']=JSON.stringify(publicPage,null,2)+'\n'

const path=process.argv[2]
if (path) {
  // A trial has one publisher. Check before writing even the human-readable files.
  const planning = prior => {
    assert(prior.mode === 'planning','pause planning updates while pickup is active or the mode is unknown')
    if (prior.claims !== undefined) assert(Array.isArray(publicPage.claims),'refresh the public claim projection')
  }
  planning(JSON.parse(local('queue.json')))
  try { planning(JSON.parse(readFileSync(join(path,'queue.json'),'utf8'))) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
}
for (const [name,contents] of Object.entries(files)) {
  if (path) { mkdirSync(path,{recursive:true});writeFileSync(join(path,name),contents) }
  else assert.equal(local(name),contents,'stale '+name)
}
console.log(JSON.stringify({revision,base,issues:rows.length,openOriginals:originalOpen.length,landings:all.size,prs:pulls.length,
  priorities:[1,2,3,4].map(p=>rows.filter(r=>r.priority===p).length),waves:plan.waves.map(w=>w.length),
  capacity,active:rows.filter(r=>r.state==='active').map(r=>r.n),next:next.map(r=>r.n),offers:offers.length,omissionChecks:order.length,coverage:report.kind}))
