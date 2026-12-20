// Recount the pinned public input without making requests or retaining raw logs.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const path=process.argv[2]
assert(path,'Supply the pinned public report path. See OGM.md.')
const raw=readFileSync(path)
const oid=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')
assert.equal(oid,'add5391f3aae13dacaedf36f51745bafe8e33326','Expected the published Git blob at 3702e340')
const lines=raw.toString().split('\n')
const cells=(s:string)=>s.split('|').slice(1,-1).map(v=>v.trim())
const daily=lines.slice(28,36).map(s=>cells(s).slice(1).map(Number))
for(const [offset,initial,expected] of [[0,8,[516,448,62,14]],[4,22,[243,250,12,3]]] as const){
  const totals=[0,0,0,initial]
  for(const day of daily){
    const [opened,merged,closed,end]=day.slice(offset,offset+4)
    assert.equal(totals[3]+opened-merged-closed,end)
    totals[0]+=opened;totals[1]+=merged;totals[2]+=closed;totals[3]=end
  }
  assert.deepEqual(totals,expected)
  console.log(offset?'Games':'Core','opened, merged, closed without merge, remaining',totals)
}
const ids=new Set<string>()
const runs=lines.slice(157,584).map(line=>{
  const [stamp,event,link,jobs,cause]=cells(line)
  const id=link.match(/^\[(\d+)\]\(https:\/\/github.com\/its-everdred\/open-game-maker\/actions\/runs\/\1\)$/)?.[1]
  assert(id && !ids.has(id) && stamp && cause && jobs && ['PR','main'].includes(event))
  ids.add(id)
  return {event,jobs:jobs.split(', '),cause}
})
assert.equal(ids.size,427)
const pr=runs.filter(r=>r.event==='PR')
assert.equal(pr.length,323)
const causes=Object.fromEntries(Object.entries(Object.groupBy(pr,r=>r.cause)).map(([k,v])=>[k,v!.length]))
assert.deepEqual(causes,{
  'Cause unassigned':167,'Matching main signature':143,'Matching main signature, Explicit timeout':5,
  'Explicit timeout':1,'PR body-check failure':5,'Documented tile-cache race':1,'Matched main browser logs':1
})
console.log('Failed PR runs by exclusive attribution label',causes)
const jobs=['browser (web 1/2)','browser (web 2/2)','workspace','browser (gm-cli)']
const counts=jobs.map(job=>pr.filter(r=>r.jobs.includes(job)).length)
assert.deepEqual(counts,[243,199,196,174])
console.log('Overlapping job counts',counts)
const web=pr.filter(r=>r.jobs.includes(jobs[0])&&r.jobs.includes(jobs[1])).length
const all=pr.filter(r=>jobs.every(j=>r.jobs.includes(j))).length
assert.deepEqual([web,all],[194,115])
console.log('Both web shards',web,'All four',all)
console.log('Main and PR failures',runs.length-pr.length,pr.length)

// Deterministic sensitivity only. This is not a throughput simulation.
const arrival=516/(7*1440)
for(const width of [1,4,8,12]){
  const capacity=width*(1440/24)*0.9
  console.log({width,capacity,minutesFromFirstToFillAtMeanRate:Math.round((width-1)/arrival)})
}
assert.equal(12*(1440/24)*0.9,648)
