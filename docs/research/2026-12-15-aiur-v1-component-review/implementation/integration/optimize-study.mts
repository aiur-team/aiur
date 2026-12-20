// Offline recount of October's GitHub snapshot. No Aiur services or recommendation engine.
import assert from 'node:assert/strict'
import trace from '../../../merge-policy/evidence.json' with {type:'json'}
import entries from './interfaces.json' with {type:'json'}

const {before_start:start, cutoff, switch:change}=trace.metadata
const jobs=trace.started_assigned_jobs
assert.equal(new Set(jobs.map(j=>j.id)).size,jobs.length)
assert.equal(new Set(trace.runs.map(r=>r.id)).size,trace.runs.length)
assert(jobs.every(j=>j.runner_id && j.started_at<cutoff && trace.runs.some(r=>r.id===j.run_id)))
const invalid=jobs.filter(j=>j.started_at<j.created_at)
assert.equal(invalid.length,13)
assert(invalid.every(j=>j.run_id===38155658609 && j.created_at>=cutoff))

// Reproduce Q4 using its original quantile convention. Then exclude impossible waits.
function summary(seconds:number[]){
  const a=seconds.toSorted((x,y)=>x-y)
  const i=(a.length-1)/2
  const median=(a[Math.floor(i)]+a[Math.ceil(i)])/2
  return [a.length, +(median/60).toFixed(2), +(a[Math.floor(.9*(a.length-1))]/60).toFixed(2)]
}
function windowCounts(from:string,to:string){
  const runs=trace.runs.filter(r=>r.created_at>=from && r.created_at<to)
  const landings=trace.landed_prs.filter(p=>p.merged_at>=from && p.merged_at<to)
  const waits=jobs.filter(j=>runs.some(r=>r.id===j.run_id))
    .map(j=>(Date.parse(j.started_at)-Date.parse(j.created_at))/1000)
  assert(waits.every(Number.isFinite))
  return {runs:runs.length,unfinishedAtCutoff:runs.filter(r=>!r.conclusion).length,
    landings:landings.length,legacy:summary(waits.map(s=>Math.max(0,s))),
    valid:summary(waits.filter(s=>s>=0)),unknown:waits.filter(s=>s<0).length}
}
const before=windowCounts(start,change),after=windowCounts(change,cutoff)
assert.deepEqual(before,{runs:22,unfinishedAtCutoff:0,landings:13,
  legacy:[334,4.19,15.72],valid:[321,4.57,15.93],unknown:13})
assert.deepEqual(after,{runs:2,unfinishedAtCutoff:2,landings:3,
  legacy:[24,7.41,16.3],valid:[24,7.41,16.3],unknown:0})
for(const p of trace.landed_prs.filter(p=>p.merged_at>=change && p.merged_at<cutoff)){
  const matches=trace.runs.filter(r=>r.head_sha===p.merge_commit_sha)
  assert.equal(matches.length,1)
  assert(matches[0].created_at<change)
}
console.log({before,after})
console.log('Three later landings matched earlier builds. No completed new build at cutoff.')

// This study relies on the existing declarations keeping the advice path read-only.
for(const [id,owner,effect] of [
  ['daily-digest','BO-33','read'],['workflow-packs','BO-19','read'],
  ['ci-diagnosis','BO-34','read'],['workflow-audit','BO-42','preview'],
  ['configuration-optimizer','BO-62','preview'],['request-service','BO-15','change']
]){
  const row=entries.find(e=>e.capability===id)
  assert.equal(row?.owner,owner,id)
  assert.equal(row?.effect,effect,id)
}
console.log('Six declared boundaries checked. No live trial or effect tested.')
