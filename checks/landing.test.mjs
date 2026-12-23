import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'

const plan = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const read = path => readFileSync(plan + path, 'utf8')
const study = () => import('../' + plan + 'integration/landing-study.mts')
const healthy = {landingsPerDay:96, poolMinutesPerHour:1200, allocatedMinutesPerHour:600,
  costPerLanding:240, horizonHours:6}
const sample = {at:0, used:2, conflicts:0, oldestReady:0, arrivals:2, landed:2,
  baseRed:false, complete:true, progress:false}

test('The allocated CI share can bind before landings or idle workers', async () => {
  const {places, count} = await study()
  assert.equal(places(healthy),15)
  assert.equal(places({...healthy, allocatedMinutesPerHour:300}),7)
  assert.equal(places({...healthy, landingsPerDay:52}),13)
  assert.equal(places({...healthy, allocatedMinutesPerHour:0}),0)
  for (const change of [{costPerLanding:null},{costPerLanding:0},{landingsPerDay:NaN},
    {allocatedMinutesPerHour:1201},{horizonHours:-1}]) assert.equal(places({...healthy,...change}),null)
  assert.equal(count(['draft','open'],['reserved','open','reserved']),3)
})

test('Localized pressure survives a data gap and recovers through finish first', async () => {
  const {step} = await study()
  let a, b
  const slow = {...sample, used:36, conflicts:15, arrivals:4, landed:2}
  for(let at=0;at<=165;at+=15) {
    a=step(a,{...slow,at},13)
    b=step(b,{...sample,at},13)
    assert.equal(a.mode,'finish')
    assert.equal(b.mode,'normal')
  }
  a=step(a,{...slow,at:180},13)
  assert.equal(a.mode,'stop')
  a=step(a,{...slow,at:195,complete:false},13)
  assert.equal(a.mode,'stop')
  assert.equal(step(a,{...sample,at:210},13).mode,'finish')
  a=step(a,{...sample,at:210,progress:true},13)
  assert.equal(a.mode,'finish')
  assert.deepEqual(step(a,{...sample,at:210},13),a)
  assert.equal(step(a,{...sample,at:225},13).mode,'normal')
  const first=step(undefined,{...sample,used:7,arrivals:3},13)
  assert.equal(first.mode,'normal')
  assert.equal(step(first,{...sample,used:7,arrivals:3,at:15},13).mode,'finish')
  assert.equal(step(undefined,{...sample,oldestReady:361},13).mode,'finish')
  assert.equal(step(undefined,{...sample,baseRed:true},13).mode,'finish')
})

test('A decline above the initial severe count restarts the stall clock', async () => {
  const {step} = await study()
  for (const field of ['used','conflicts']) {
    let state
    for (let at=0;at<=345;at+=15) {
      let row={...sample,at,used:36,conflicts:15}
      if (at>0) row[field]+=at<180 ? 4 : 3
      state=step(state,row,13)
      assert.equal(state.mode,'finish',field+' at '+at)
    }
    state=step(state,{...sample,at:360,used:39,conflicts:18},13)
    assert.equal(state.mode,'stop')
  }
})

test('A burst is metered without starving an independent start or bypassing a stop', async () => {
  const {pace, next, step} = await study()
  const work={w:13, near:19, restricted:false, credits:0, urgentDue:false, independentDue:false}
  assert.equal(pace('finish',work),'free')
  assert.equal(pace('finish',{...work,near:20}),'wait')
  assert.equal(pace('finish',{...work,near:13,restricted:true}),'wait')
  assert.equal(pace('finish',{...work,near:20,credits:1}),'credit')
  assert.equal(pace('finish',{...work,near:20,urgentDue:true}),'urgent')
  assert.equal(pace('finish',{...work,near:20,independentDue:true}),'independent')
  assert.equal(pace('stop',{...work,credits:1,urgentDue:true,independentDue:true}),'wait')
  assert.equal(pace('normal',{...work,w:0}),'wait')
  assert.equal(next([],'stop',true),null)
  assert.equal(next([],'finish',true),'fresh')
  let old
  for(let at=0;at<=180;at+=15)old=step(old,{...sample,at,used:36,diagnosisUntil:195},13)
  assert.equal(old.mode,'finish')
  old=step(old,{...sample,at:195,used:36,diagnosisUntil:195},13)
  assert.equal(old.mode,'stop')
  for(const change of [{used:-1},{landed:NaN},{conflicts:3},{oldestReady:Infinity},{complete:false}]) {
    const gap=step(old,{...sample,at:210,...change},13)
    assert.equal(gap.mode,'stop')
    assert.equal(gap.gap,true)
  }
})

test('Repairs precede fresh work and the last place survives retry and revocation', async () => {
  const {next, reserve, mayPublish:checkPublication, mayRecover} = await study()
  const mayPublish=(state,attempt)=>checkPublication(state,attempt,15)
  const work=[{id:'hold',age:40,actionable:false},{id:'review',age:10,actionable:true},
    {id:'orphan',age:27,actionable:true},{id:'conflict',age:2,actionable:true}]
  assert.equal(next(work.toReversed(),'normal'),'orphan')
  assert.equal(next(work,'stop'),'orphan')
  const remaining=[...work]
  for (const winner of ['orphan','review','conflict','fresh']) {
    assert.equal(next(remaining,'normal'),winner)
    if (winner!=='fresh') remaining.splice(remaining.findIndex(r=>r.id===winner),1)
  }
  const main={id:'main',age:1,actionable:true,class:'main'}
  const urgent={id:'urgent',age:2,actionable:true,class:'unblock'}
  assert.equal(next([...work,urgent,main],'stop'),'main')
  assert.equal(next([...work,urgent],'finish'),'urgent')
  assert.equal(next([work[0]],'normal'),'fresh')
  assert.equal(next([work[0]],'stop'),null)
  let snapshot={revision:1,mode:'normal',open:Array.from({length:14},(_,i)=>'p'+i),leases:[]}
  const workers=Array.from({length:25},(_,i)=>({key:'k'+i,host:i%4,revision:1}))
  for(const w of workers) snapshot=reserve(snapshot,w,15)
  assert.equal(snapshot.leases.length,1)
  assert.deepEqual(reserve(snapshot,workers[0],15),snapshot)
  assert.equal(mayPublish(snapshot,workers[0]),true)
  assert.equal(mayPublish(snapshot,workers[1]),false)
  assert.equal(mayPublish(snapshot,{...workers[0],host:2}),false)
  for(const w of workers) {
    assert.equal(mayPublish({...snapshot,mode:'stop'},w),false)
    assert.equal(mayPublish({...snapshot,revision:2},w),false)
    assert.equal(mayPublish({...snapshot,mode:'unknown'},w),false)
  }
  const burst={...snapshot,open:[...snapshot.open,'external']}
  assert.deepEqual(reserve(burst,{key:'k25',host:1,revision:1},15),burst)
  assert.equal(mayPublish(burst,workers[0]),false)
  assert.equal(checkPublication(snapshot,workers[0],14),false)
  assert.equal(checkPublication(snapshot,workers[0],null),false)
  const cleared={...burst,open:burst.open.slice(1)}
  assert.equal(mayPublish(cleared,workers[0]),true)
  assert.equal(mayPublish({...cleared,open:[...cleared.open,workers[0].key]},workers[0]),false)

  // A dedicated recovery allocation must still fit the overall publication limit.
  const stopped={...snapshot,mode:'stop'}
  const grant={key:'recover',host:3,revision:1,kind:'repair',subject:'base-incident',
    approved:true,current:true,capacity:true}
  assert.equal(mayPublish(stopped,workers[0]),false)
  assert.equal(mayRecover(stopped,grant,grant,16),true)
  const batch={...grant,kind:'batch',subject:'reviewed-A-and-B'}
  assert.equal(mayRecover(stopped,batch,batch,16),true)
  assert.equal(mayRecover(stopped,grant,grant,15),false)
  assert.equal(mayRecover(stopped,grant,null,16),false)
  for(const patch of [{kind:'fresh'},{kind:'batch'},{revision:2},{subject:'other'},{key:'different'},{host:2}])
    assert.equal(mayRecover(stopped,{...grant,...patch},grant,16),false)
  for(const patch of [{current:false},{approved:false},{capacity:false}])
    assert.equal(mayRecover(stopped,grant,{...grant,...patch},16),false)
})

test('Queued and green work stays undisturbed and cancellation has an accountable successor', async () => {
  const {ciAdvice} = await study()
  const run={state:'queued',head:'H',current:'H',complete:true,eligible:true,conflict:false,fixReady:true}
  for(const state of ['queued','running','green','unknown']) assert.equal(ciAdvice({...run,state}),'wait')
  assert.equal(ciAdvice({...run,state:'red'}),'one push')
  assert.equal(ciAdvice({...run,state:'red',complete:false}),'wait')
  assert.equal(ciAdvice({...run,state:'red',eligible:false}),'wait')
  assert.equal(ciAdvice({...run,state:'red',fixReady:false}),'wait')
  assert.equal(ciAdvice({...run,state:'green',conflict:true}),'one push')
  const cancelled={...run,state:'cancelled',restart:{key:'a',actor:'scheduler',reason:'runner loss',
      head:'H',approved:true,spent:false}}
  assert.equal(ciAdvice(cancelled),'recover a')
  for(const patch of [{spent:true},{approved:false},{head:'J'},{actor:''},{reason:''}])
    assert.equal(ciAdvice({...cancelled,restart:{...cancelled.restart,...patch}}),'wait')
  assert.equal(ciAdvice({...cancelled,current:'J'}),'wait')
  assert.equal(ciAdvice({...cancelled,stopped:true}),'wait')
})

test('Landing amendments preserve every filed scope, grant and prerequisite', async () => {
  const {landingChecks, routeFixture, routeFixtures} = await import('../'+plan+'launch/route-checks.mts')
  const {beforeLanding, beforeProviders:linked} = await import('../'+plan+'tools/receipt.mts')
  const {tickets} = JSON.parse(read('graph.json'))
  const touched = []
  for (const [i,row] of linked.entries()) {
    const prior=beforeLanding[i], {id,component}=tickets[i]
    const f=routeFixture(id,landingChecks)
    if(!f) {assert.deepEqual(row,prior);continue}
    touched.push(id)
    assert.deepEqual({...row,body:prior.body},prior)
    const url='https://github.com/aiur-team/aiur/blob/v1/'+plan+f.href
    const allowed=[prior.body+'\n- [ ] ['+f.label+']('+url+') '+f.check]
    if (f.short) allowed.push(prior.body+'\n\n['+f.short+']('+url+')')
    if (prior.body.split(/\s+/).length===350)
      allowed.push(prior.body.replace('Simulate peers.','[Simulate peers]('+url+').'))
    assert.ok(row.body!==prior.body && allowed.includes(row.body),id)
    assert.match(prior.body,/Parked for research/)
    assert.ok(!row.labels.includes('donate:open'))
    assert.ok(read(f.file).split('\n').some(l=>l.startsWith('## ') && l.slice(3).toLowerCase().replaceAll(' ','-')===f.anchor),f.href)
    assert.ok(routeFixtures(id).some(g=>g.href===f.href && g.check===f.check))
    assert.equal(read('components/'+component+'.md').split(f.check).length,2,id)
  }
  assert.equal(touched.length,33)
  assert.deepEqual(touched.sort(), Object.keys(landingChecks).sort())
  for(const id of ['V1-33-A','V1-09-A','V1-30-B','V1-30-D','V1-09-B','V1-19-B','V1-11-B'])
    assert.ok(touched.includes(id))
})
