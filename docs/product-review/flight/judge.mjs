// Replay Tickets against a separate, explicitly versioned local proposal.
// Nothing can write to the source tracker, launch work or change its earlier closure.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual as same } from 'node:util'
import { acceptance } from '@aiur/group-tickets/acceptance'
import { inspect, withCorrection, titleOpen } from './proof.mjs'
import { read, sha, save, bytes } from './shared.mjs'

const out=process.argv[2]
const { when,set,config,host,modules,commit,ticket }=read(join(out,'agreement.json'))
const data = read(join(out,'observations.json'))
const state=withCorrection()
const before=inspect(state,'healthy')
assert(before.decision.accepted)
assert.equal(acceptance(ticket,set,before.evidence).accepted,null)
assert.equal(data.length,36)
assert.equal(host,sha(JSON.stringify(['flight.html','input.mjs'].map(name=>sha(bytes(name))))))
const line = ['source,adapter,route,input,width,height,once,sustained,released,passed']
const clean = r=>same([r.before,r.down,r.moves,r.trace,r.lost],
  [config.ready,config.down,config.moves,config.duplicate,config.lost])
for (const row of data) {
  assert(Number.isSafeInteger(row.observedMs) && row.observedMs>=when)
  assert.equal(row.passed,clean(row))
  if (row.tag==='new') {
    assert.equal(row.source,commit)
    assert.equal(row.digest,modules)
  } else {
    assert.notEqual(row.source,commit)
    assert.notEqual(row.digest,modules)
  }
  const {tag,mode,path,input,width,height,once,sustained,released,passed}=row
  line.push([tag,mode,path,input,width,height,once,sustained,released,passed].join(','))
}
writeFileSync(join(out,'reads.csv'),line.join('\n')+'\n',{flag:'wx'})

function measure(path,sample,serial) {
  const promise=set.agreements.find(a=>a.end.target===path)
  const {end,agreedMs,...step}=promise
  const {branch,check,target,cohort}=end
  const observations=sample.filter(r=>r.path===path)
  const inputs=observations.map(r=>[r.input,r.width,r.height])
  const {source,digest,mode}=observations[0]
  const uniform=observations.every(r=>r.source===source && r.digest===digest && r.mode===mode)
  if(!uniform || !same(inputs,config.inputs)) return null
  const at=serial
  const build='sha512:'+sha(JSON.stringify([host,mode,digest]))
  const observedMs=Math.min(...observations.map(r=>r.observedMs))
  const receipt=sha(JSON.stringify({target,at,build,observations}))
  assert(observedMs>=agreedMs)
  return {...step,observedMs,facts:{
    kind:'live',
    landing:{branch,landed:true,changes:[commit]},
    serving:{target,build,changes:source===commit && digest===modules?[commit]:[],at},
    exposure:{target,at,cohort,enabled:true},
    use:{at,build,cohort,target,receipt,independent:true,check,passed:observations.every(clean)}
  }}
}
const run=(tag,mode)=>data.filter(r=>r.tag===tag && r.mode===mode)
const current=run('new','events')
const mix=(a,b)=>[...a.filter(r=>r.path==='/play'),...b.filter(r=>r.path==='/practice')]
const checks=[
  ['current',current,true],
  ['previous candidate',run('prior','events'),null],
  ['first change',run('old','events'),false],
  ['combined operation every frame',run('new','combined'),false],
  ['forget previous frame',run('new','forget'),false],
  ['omit focus loss',run('new','skip-blur'),false],
  ['practice stops on move',mix(current,run('new','combined')),false],
  ['missing portrait on practice',current.filter(r=>r.path!=='/practice'||r.width!==390),null],
  ['two versions on practice',current.map(r=>r.path==='/practice'&&r.width===390?
    run('prior','events').find(a=>a.path===r.path&&a.width===390):r),null]
]
const results=[]
for (const [index,[name,sample,expected]] of checks.entries()) {
  const readings=config.paths.map(path=>measure(path,sample,100+index)).filter(Boolean)
  const facts=[before.evidence.find(x=>x.facts.kind==='landing'),...readings]
  const answer=acceptance(ticket,set,facts)
  assert.equal(answer.accepted,expected,name)
  assert.deepEqual(acceptance(ticket,set,[...facts,...facts].reverse()),answer)
  assert.equal(answer.steps.length,3)
  if(expected===true){
    assert.equal(answer.steps.filter(row=>row.earned).length,2)
    assert.equal(acceptance(ticket,before.set,facts).accepted,null)
  }
  results.push({name,accepted:answer.accepted,results:answer.steps.map(r=>r.met?'met':r.reason)})
}
assert.deepEqual(inspect(state,'healthy'),before)
titleOpen(state)
save(join(out,'decisions.json'),results)
console.log(JSON.stringify({measurements:data.length,previousEvidenceForNewAgreement:'unknown',
  decisions:results.length,accepted:results.filter(r=>r.accepted).length,trackerWrites:0}))
