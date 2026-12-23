import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {boundaries, fits, options, providerProbe, replay} from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/gateway-replay.mts'

const plan='docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const read=file=>readFileSync(plan+file,'utf8')

// Offline research checks. These supplied facts cannot certify any live provider.
test('Both selectors expose the lost and double-counted slots in competing gateway definitions',()=>{
  for(const mode of ['offers','peers']){
    const {runtime,destination,pools}=boundaries(mode)
    assert.deepEqual(runtime.sort(),['R','W','W'])
    assert.deepEqual(destination.sort(),['A','A','B','R','W','W'])
    assert.equal(pools.length,8)
    assert.equal(pools.filter(t=>t==='W').length,4)
  }
})

test('One option needs the full profile and every shared limit',()=>{
  const readonly={id:'read',target:'W',evidence:['gpu','read'],limits:['W']}
  const writer={id:'edit',target:'W',evidence:['write'],limits:['W','account']}
  const free={W:2,account:1,R:1}
  assert(![readonly,writer].some(o=>fits(o,['gpu','write'],free)))
  assert(fits(writer,['write'],free))
  assert(!fits(writer,['write','sandbox'],free))
  const other={...writer,target:'R',limits:['R','account']}
  assert(fits(other,['write'],free))
  free.account--
  assert(!fits(writer,['write'],free))
  assert(!fits(other,['write'],free))
  assert(!fits(writer,['write'],{W:2}))
  assert(!fits({...writer,limits:['W','W']},['write'],free))
  assert(!fits({...writer,limits:['W']},['write'],{W:Infinity}))
})

test('Unknown inventory permits only an explicitly bounded recoverable request',()=>{
  const input={grant:true,fresh:true,retrievable:true,bound:true,draining:false,cap:1,held:0,retryAfter:5,now:5}
  assert(providerProbe(input))
  for(const lack of [{grant:false},{fresh:false},{retrievable:false},{bound:false},{draining:true},
                     {cap:0},{cap:Infinity},{held:1},{held:-1},{held:NaN},{now:4}]){
    assert(!providerProbe({...input,...lack}))
  }
})

// Small counterexample traces only. No calls to a receiver or claim service.
test('A lost receipt, an expired lease and a drain cannot restart a queued job',()=>{
  function inspect(log) {
    let permit=false, state='ready', draining=false, starts=0, stale=0
    for (const e of log){
      if (e==='drain'){draining=true;continue}
      if (e==='offer'){
        if(!draining&&!permit&&state==='ready'){permit=true;starts++;state='unknown'}
        continue
      }
      if (e==='unrelated receipt'){stale++;continue}
      if (!permit)continue
      if(e==='confirmed refusal'&&state==='unknown'){permit=false;state='ready'}
      if(e==='queued'&&state==='unknown')state='queued'
      if(e==='bound start')state='started'
      if(e==='verified exit'){state='done';permit=false}
    }
    return {permit,state,starts,stale}
  }
  const lost=['offer','timeout','empty lookup','lease expiry','offer']
  assert.deepEqual(inspect(lost),{permit:true,state:'unknown',starts:1,stale:0})
  assert.deepEqual(inspect([...lost,'confirmed refusal','offer']),{permit:true,state:'unknown',starts:2,stale:0})
  const late=[...lost,'drain','queued','unrelated receipt','offer']
  assert.deepEqual(inspect(late),{permit:true,state:'queued',starts:1,stale:1})
  assert.deepEqual(inspect([...late,'bound start','queued','verified exit','offer']),
    {permit:false,state:'done',starts:1,stale:1})
})

test('A shared file link cannot supply missing evidence or transfer approval to a pasted copy',()=>{
  const approved={ok:true,source:'asset',revision:'7',kind:'text/html',complete:true,digest:'approved bytes'}
  const confirmed=reply=>Object.entries(approved).every(([k,v])=>reply[k]===v)
  assert(confirmed(approved))
  for (const change of [{ok:false},{revision:'8'},{source:'user-supplied text'},
    {digest:'application shell'},{kind:'text/plain'},{complete:false}]){
    assert(!confirmed({...approved,...change}))
  }
})

test('A 100-ticket snapshot has a repeatable first wave. Unresolved attempts keep their slots',()=>{
  const r=replay('offers')
  assert.deepEqual(r.attempts.slice(0,6),['0 T01@W','0 T02@R','0 T03@A','0 T04@A','0 T06@B','0 T08@W'])
  for(let i=0;i<options.length;i++){
    const routes=options.slice(i).concat(options.slice(0,i)).reverse()
    assert.deepEqual(replay('offers',{routes}),r)
  }
  assert.equal(r.attempts[6],'2 T04@W')
  assert.equal(r.starts.filter(a=>a.ticket===2).length,1)
  assert.equal(r.starts.find(a=>a.ticket===2).verified,10)
  assert(!r.starts.some(a=>a.target==='R'&&a.at>0&&a.at<10))
  assert(!r.starts.some(a=>a.target==='A'&&a.at>0&&a.at<6))
  assert(r.starts.some(a=>a.target==='B'&&a.at===5))
  assert(r.starts.every(a=>a.ticket<=10||a.at>=11))
  const keep=replay('offers',{savedMinutes:5})
  assert.equal(keep.attempts[6],'2 T09@W')
  assert.equal(keep.attempts[8],'6 T04@A')
  assert.equal(replay('offers',{savedMinutes:4}).attempts[6],'2 T04@W')
})

test('Ordering can affect peer winners without changing how many may start',()=>{
  const normal=replay('peers'), reversed=replay('peers',{reversePeer:true})
  assert.deepEqual(normal.attempts.slice(0,6).sort(),replay('offers').attempts.slice(0,6).sort())
  for(const r of [normal,reversed]){
    assert.equal(r.collisions,47)
    assert.equal(r.starts.find(a=>a.ticket===4).target,'W')
  }
  assert.notEqual(normal.starts.find(a=>a.ticket===9).target,reversed.starts.find(a=>a.ticket===9).target)
})

test('Published synthetic costs include the failed call, lost claims and eligible idle time',()=>{
  for(const [mode,params,first,end,idle] of [
    ['fifo',{},12,57,0],['offers',{},11,56,0],['offers',{savedMinutes:5},11,56,0],
    ['peers',{},11,56,0],['peers',{reversePeer:true},11,56,0],['offers',{delay:1},12,57,10]
  ]){
    const r=replay(mode,params)
    assert.deepEqual([r.firstWave,r.elapsed,r.eligibleIdle,r.waitP90],[first,end,idle,39])
    assert.equal(r.attempts.length,101)
    assert.equal(new Set(r.starts.map(s=>s.ticket)).size,100)
    assert.equal(r.verified,100)
  }
  for(const mode of ['fifo','offers','peers']){
    const r=replay(mode,{routes:[options[0]],caps:{W:1},count:1,faults:false})
    assert.deepEqual([r.elapsed,r.attempts.length,r.verified,r.collisions],[8,1,1,0])
  }
})

test('The gateway checks change only the twenty scoped examples and keep the filing intact',async()=>{
  const {destinationChecks,routeFixture,routeFixtures}=await import('../'+plan+'launch/route-checks.mts')
  const {beforeDestinations,linked}=await import('../'+plan+'tools/receipt.mts')
  const {tickets}=JSON.parse(read('graph.json'))
  const changed=[]
  for(const [i,row] of linked.entries()){
    const prior=beforeDestinations[i], {id,component}=tickets[i]
    const f=routeFixture(id,destinationChecks)
    if(!f){assert.deepEqual(row,prior);continue}
    changed.push(row.number)
    assert.deepEqual({...row,body:prior.body},prior)
    assert(prior.labels.includes('human:todo')&&!prior.labels.includes('donate:open'))
    const url='https://github.com/aiur-team/aiur/blob/v1/'+plan+f.href
    const allowed=[prior.body+'\n- [ ] ['+f.label+']('+url+') '+f.check]
    if(f.short)allowed.push(prior.body+'\n\n['+f.short+']('+url+')')
    else allowed.push(prior.body.replace('Simulate peers.','[Simulate peers]('+url+').'))
    assert(allowed.includes(row.body)&&row.body.includes(url),id)
    assert(read(f.file).split('\n').some(l=>/^##+ /.test(l)&&l.replace(/^##+ /,'').toLowerCase().replace(/[?]/g,'').replaceAll(' ','-')===f.anchor),id)
    assert(read('components/'+component+'.md').split('### '+id+'\n')[1].split('\n### ')[0].includes(f.check),id)
    assert(routeFixtures(id).some(e=>e.href===f.href&&e.check===f.check))
  }
  assert.deepEqual(changed,[9063,9069,9095,9109,9135,9153,9166,9168,9172,9174,9175,9201,9203,9204,9205,9207,9247,9254,9296,9344])
})
