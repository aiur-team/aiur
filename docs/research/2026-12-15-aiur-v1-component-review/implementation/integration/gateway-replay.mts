// Offline counterexamples for the gateway brief. Synthetic minutes, no provider,
// storage, accounts or agents. A successful fixture says nothing about live access.
import assert from 'node:assert/strict'

type Target = 'W' | 'R' | 'A' | 'B'
type Mode = 'fifo' | 'offers' | 'peers'
type Option = {id:string, target:Target, limits:string[], evidence:string[]}
type Limits = Record<string, number>
type Ticket = {id:number, minutes:number, needs:string[], prefer?:Target, ready:number}
type Start = {ticket:number, option:string, target:Target, at:number, verified:number}
const ordered = (a:string,b:string) => a<b ? -1 : a>b ? 1 : 0
const tools = ['checkout','test','write','sandbox']
export const options:Option[] = [
  {id:'W/claude',target:'W',limits:['W'],evidence:[...tools,'gpu']},
  {id:'W/codex',target:'W',limits:['W'],evidence:tools},
  {id:'R/local',target:'R',limits:['R'],evidence:[...tools,'fixture']},
  {id:'A/hosted',target:'A',limits:['A'],evidence:tools},
  {id:'B/warm',target:'B',limits:['B'],evidence:tools}
]
const capacity = {W:2,R:1,A:2,B:1}
export function fits(route:Option, needs:string[], free:Limits){
  return needs.every(need=>route.evidence.includes(need)) && route.limits.length>0 &&
    new Set(route.limits).size===route.limits.length && route.limits.every(k=>Number.isSafeInteger(free[k])&&free[k]>0)
}

// A configured provider admission cap is distinct from an observed slot count.
export function providerProbe(input:{grant:boolean, fresh:boolean, retrievable:boolean,
  bound:boolean, draining:boolean, cap:number, held:number, retryAfter:number, now:number}) {
  const {grant,fresh,retrievable,bound,draining,cap,held,retryAfter,now}=input
  return grant && fresh && retrievable && bound && !draining && Number.isSafeInteger(cap) &&
    Number.isSafeInteger(held) && held>=0 && held<cap && now>=retryAfter
}

const durations=[8,6,7,5,3,5,6,2,4,3]
function workload():Ticket[]{
  return Array.from({length:100},(_,i)=>{
    const id=i+1
    const extra=id===1?['gpu']:id===2?['fixture']:[]
    const prefer:Target|undefined=id>=3&&id<=5?'A':id>=6&&id<=7?'B':undefined
    // An illustrative barrier gives the other 90 an explicit predecessor set.
    return {id,minutes:durations[i]??3,needs:[...tools,...extra],prefer,ready:id<=10?0:Infinity}
  })
}

const single = {count:1, routes:[options[0]], caps:{W:1}, faults:false} as const
type Scenario = {
    faults?:boolean,savedMinutes?:number,routes?:readonly Option[],caps?:Limits,count?:1|100,
    reversePeer?:boolean,delay?:number}
export function replay(mode:Mode, {faults=true, savedMinutes=0, routes=options,
    caps=capacity, count=100, reversePeer=false, delay=0}:Scenario={}) {
  // A single project with admission, equal urgency, no open repairs and ample allowance.
  const free:Limits={...caps}, pending=workload().slice(0,count), verified=new Set<number>()
  const active=new Map<number,Start>(), starts:Start[]=[], attempts:string[]=[], readyWait:number[]=[]
  const byId=new Map(routes.map(r=>[r.id,r]))
  assert.equal(byId.size,routes.length)
  let retryAt=0, lostR=false, eligibleIdle=0, firstWave=0, collisions=0
  const rejected=new Set<number>()
  let decisionAt:number|undefined
  for(let now=0;now<1000;now++){
    if(faults && now===3)lostR=true
    if(now===10)lostR=false
    // CLI work can begin independently. All three outputs require the decision.
    // T03 asks from minute 4, once T04 has started. A scoped reply takes one tick.
    if(decisionAt===undefined && now>=4 && active.has(3)&&active.has(4))decisionAt=now+1
    for(const [id,start] of active){
      if(id>=3&&id<=5 && (decisionAt===undefined||now<decisionAt))continue
      if(start.verified>now || (start.target==='R'&&lostR))continue
      start.verified=now
      assert(!verified.has(id))
      verified.add(id)
      active.delete(id)
      for(const key of byId.get(start.option)!.limits)assert(++free[key]<=caps[key])
    }
    if(!firstWave&&verified.size===Math.min(count,10)){
      firstWave=now
      for(const t of pending)t.ready=now
    }
    if(verified.size===count){
      assert.equal(starts.length,count)
      const delays=readyWait.toSorted((a,b)=>a-b)
      return {firstWave,decisionAt,elapsed:now,eligibleIdle,waitP90:delays[Math.ceil(.9*count)-1],
        starts,attempts,collisions,verified:verified.size}
    }
    const canRun=(t:Ticket,r:Option)=>t.ready<=now&&fits(r,t.needs,free)&&
      !(r.target==='R'&&lostR)&&!(r.target==='A'&&now<retryAt)
    const ready=pending.filter(t=>t.ready<=now)
    const eligible=()=>pending.flatMap(t=>routes.filter(r=>canRun(t,r)).map(r=>({t,r})))
    if(now<delay){
      eligibleIdle+=new Set(eligible().map(x=>x.t.id)).size
      continue
    }
    // Compare only peers in the same service tier. Losing a preference cannot
    // strand work. A longer estimated handoff can justify serving a neutral item.
    function score(t:Ticket,r:Option){
      if(!t.prefer)return 1
      if(t.prefer===r.target)return 0
      if(t.prefer==='A'&&retryAt>now && savedMinutes<=retryAt-now)return 1
      return 2
    }
    const order=(a:{t:Ticket,r:Option},b:{t:Ticket,r:Option})=>{
      if(mode==='fifo')return a.t.id-b.t.id||routes.indexOf(a.r)-routes.indexOf(b.r)
      const hard=(t:Ticket)=>Number(t.id<=2) // Explicit higher priority in this fixture
      const room=(r:Option)=>Math.min(...r.limits.map(k=>free[k]))
      return hard(b.t)-hard(a.t)||score(a.t,a.r)-score(b.t,b.r)||a.t.id-b.t.id||
        room(b.r)-room(a.r)||ordered(a.r.id,b.r.id)
    }
    // Choose one six-slot wave before any provider responds. Offers are hints.
    const selected:{t:Ticket,r:Option}[]=[]
    const take=(t:Ticket,r:Option)=>{
      if(!pending.includes(t)){collisions++;return false}
      if(!canRun(t,r))return false
      pending.splice(pending.indexOf(t),1)
      for(const k of r.limits)assert(--free[k]>=0)
      selected.push({t,r})
      return true
    }
    if(mode==='peers'){
      // Independent pollers see the same initial view. Each pulls once per
      // free slot. CAS losers reread. Reverse order is a robustness check.
      const peers:Target[]=reversePeer?['W','R','B','A']:['A','B','R','W']
      const initial=eligible().sort(order)
      for(const target of peers){
        const proposed=initial.filter(x=>x.r.target===target)
        if(!proposed.length)continue
        const {t,r}=proposed[0]
        take(t,r)
        // A second local poller read the same head before the first claim.
        if(target==='W'&&now===0&&count>1)take(t,r)
        for(;;){
          const next=eligible().filter(x=>x.r.target===target).sort(order)[0]
          if(!next)break
          assert(take(next.t,next.r))
        }
      }
    }else{
      for(;;){
        const best=eligible().sort(order)[0]
        if(!best)break
        assert(take(best.t,best.r))
      }
    }
    for(const {t,r} of selected){
      attempts.push(now+' T'+String(t.id).padStart(2,'0')+'@'+r.target)
      if(faults&&t.id===4&&r.target==='A'&&!rejected.has(t.id)){
        rejected.add(t.id)
        retryAt=now+6
        pending.push(t)
        for(const k of r.limits)free[k]++
        continue
      }
      const record={ticket:t.id,option:r.id,target:r.target,at:now,verified:now+t.minutes}
      assert(!active.has(t.id)&&!verified.has(t.id))
      starts.push(record)
      active.set(t.id,record)
      readyWait.push(now-t.ready)
    }
    eligibleIdle+=new Set(eligible().map(x=>x.t.id)).size
    if(now===0&&count===100){
      assert.equal(ready.length,10)
      assert.equal(pending.filter(t=>t.ready===Infinity).length,90)
    }
  }
  throw Error('Stranded work in the supplied fixture')
}

// Show exactly what fails when a single identifier also determines capacity.
// Pool-only double counts W. Its extra starts are invalid and never a benchmark.
export function boundaries(mode:'peers'|'offers'){
  const runtime=options.filter(o=>o.target==='W'||o.target==='R')
  const pools=options.map(o=>o.target==='W'?{...o,limits:[o.id]}:o)
  const first=(s:Scenario)=>replay(mode,{...s,faults:false}).starts
    .filter(a=>a.at===0).map(a=>a.target)
  return {runtime:first({routes:runtime}),destination:first({}),
    pools:first({routes:pools,caps:{'W/claude':2,'W/codex':2,R:1,A:2,B:1}})}
}

if(import.meta.main){
  for(const mode of ['offers','peers'] as const)console.log(mode,JSON.stringify(boundaries(mode)))
  for(const [name,mode,params] of [
    ['single','fifo',single],['first fit','fifo',{}],
    ['two stage','offers',{}],['keep group','offers',{savedMinutes:5}],
    ['direct claims','peers',{}],['other order','peers',{reversePeer:true}],
    ['late wake','offers',{delay:1}]
  ] as const){
    const {starts,attempts,...metrics}=replay(mode,params)
    console.log(name,JSON.stringify({...metrics,launchCalls:attempts.length,
      first:attempts.slice(0,6),next:attempts.slice(6,8)}))
  }
}
