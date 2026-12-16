// Offline sensitivity check only. Input is the timing of additions, never live PRs.
import assert from 'node:assert/strict'
import trace from '../../../merge-policy/evidence.json' with {type:'json'}

const {before_start:start, cutoff, switch:change}=trace.metadata
const after=trace.landed_prs.filter(p=>p.merged_at>=change && p.merged_at<cutoff)
assert.equal(after.length,3)
assert(after.every(p=>trace.runs.some(r=>r.head_sha===p.merge_commit_sha && r.created_at<change)))
const newer=trace.runs.filter(r=>r.created_at>=change && r.created_at<cutoff)
assert.equal(newer.length,2)
assert(newer.every(r=>r.conclusion===null))
const arrivals=trace.queue_timelines.flatMap(pr=>pr.timelineItems.nodes
  .filter(e=>e.__typename==='AddedToMergeQueueEvent' && e.createdAt>=start && e.createdAt<cutoff)
  .map(e=>(Date.parse(e.createdAt)-Date.parse(start))/1000)).sort((a,b)=>a-b)
assert.equal(arrivals.length,21)

// Treat every event as a distinct compatible input. Equal build times, no failures.
// A slot represents a whole validation, including all its jobs. No writes or API calls.
function estimate(times:number[],slots:number,width:number,wait:number,seconds:number,extra=0){
  const free=Array<number>(slots).fill(0)
  const latency:number[]=[]
  let builds=0, ready=0
  while(latency.length<times.length){
    const i=latency.length
    const full=times[i+width-1]??Infinity
    const begin=Math.max(free[0],Math.min(times[i]+wait,full))
    const batch=times.slice(i,i+width).filter(t=>t<=begin)
    assert(batch.length>0)
    const finish=begin+seconds+extra*(batch.length-1)
    ready=Math.max(ready,finish) // Later candidates wait for preceding results.
    for(const t of batch)latency.push(ready-t)
    free[0]=finish
    free.sort((a,b)=>a-b)
    builds++
  }
  latency.sort((a,b)=>a-b)
  const minutes=(q:number)=>+(latency[Math.ceil(q*latency.length)-1]/60).toFixed(1)
  return [builds,minutes(.5),minutes(.9)]
}
const burst=[0,0,0,0]
assert.deepEqual(estimate(burst,4,1,0,1800),[4,30,30])
assert.deepEqual(estimate(burst,4,4,120,1800),[1,30,30])
assert.deepEqual(estimate([0],4,4,120,1800),[1,32,32])
assert.deepEqual(estimate(burst,1,1,0,1800),[4,60,120])
console.log('Synthetic minutes using observed spacings. Each cell gives builds / median / p90.')
for(const duration of [10,30,60]){
  for(const slots of [1,2,5]){
    const cases=[[1,0],[4,0],[4,120]].map(([width,wait])=>
      estimate(arrivals,slots,width,wait,duration*60).join('/'))
    console.log(duration,'minutes',slots,'slots',...cases)
  }
}
for(const extra of [5,15,30]){
  console.log('Two slots, 30 minutes plus',extra,'per additional member',
    estimate(arrivals,2,4,0,1800,extra*60).join('/'))
}

// Separate synthetic control. Both arms retain every required successful build.
// Only a failed attempt actually avoided counts. A warning alone saves nothing.
function extraMinutes(avoided:number, failedMinutes:number){
  const candidates=20, failures=2, earlyMinutes=2, successMinutes=30
  assert(Number.isInteger(avoided) && avoided>=0 && avoided<=failures)
  const required=candidates*successMinutes
  const native=required+failures*failedMinutes
  const assisted=required+candidates*earlyMinutes+(failures-avoided)*failedMinutes
  return assisted-native
}
const deltas=[0,1,2].map(n=>extraMinutes(n,30))
assert.deepEqual(deltas,[40,10,-20])
assert.equal(extraMinutes(2,20),0)
assert.equal(extraMinutes(2,5),30)
console.log('Extra runner-minutes with early checks for 0/1/2 avoided failures:',deltas)
console.log('Two avoided five-minute failures:',extraMinutes(2,5))
