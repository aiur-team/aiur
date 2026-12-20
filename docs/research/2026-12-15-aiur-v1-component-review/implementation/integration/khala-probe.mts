// Research only. Run on the trusted Khala revision in KHALA.md. No transport or client is started.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root=resolve(import.meta.dirname,'../../../../..')
const khala=process.argv[2]
if(!khala) throw Error('Pass the extracted Khala source directory from KHALA.md')
const packages=resolve(khala,'packages')
const read=(file:string)=>readFileSync(file,'utf8')
const json=(file:string)=>JSON.parse(read(file))
const digest=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex')
const pin=join(root,'src/priv/listener_spec/v1')
const candidate=join(packages,'listener/spec/v1')

function inspect(path:string) {
  const manifest=join(path,'MANIFEST.json')
  const {files,spec_version}=json(manifest)
  for(const item of files) assert.equal(digest(join(path,item.path)),item.sha256,item.path)
  return {version:spec_version,manifestSha256:digest(manifest),files:files.length}
}

// Bundle only pure modules and their local decoders. No Khala install, runtime or real data.
const src=execFileSync(join(root,'website/node_modules/.bin/esbuild'),[
  '--bundle','--platform=node','--format=esm','--log-level=error',
  '--alias:@khala/contracts=./contracts/src','--alias:@khala/listener=./listener/src/modes.ts'
],{cwd:packages,input:[
  "export * from './listener/src/modes.ts'",
  "export * from './listener/src/decision.ts'",
  "export * from './contracts/src/m1/from-aiur.ts'",
  "export * from './agent/src/events/receive.ts'"
].join('\n')})
const ref=await import('data:text/javascript;base64,'+src.toString('base64'))

function compareWake(){
  const rows=json(join(pin,'wake.v1.json'))
  assert.deepEqual(rows,json(join(candidate,'wake.v1.json')))
  assert.equal(rows.length,16)
  for(const r of rows)assert.equal(ref.wakesOn(r.mode,r.addressed,r.from_agent),r.wakes)
  return rows.length
}

const schedule=(path:string)=>json(join(path,'scheduler.v1.json')) as Record<string,unknown>[]
function compareHooks(){
  const old=schedule(pin), next=schedule(candidate)
  const key=(r:Record<string,unknown>)=>JSON.stringify([r.harness,r.event,r.mode,r.busy,
    r.busy_age_ms,r.continuation,r.interrupted_since_busy])
  const remaining=new Map(old.map(r=>[key(r),r]))
  assert.equal(remaining.size,old.length)
  assert.equal(new Set(next.map(key)).size,next.length)
  const added:Record<string,number>={}
  for(const row of next){
    const decision=ref.decideDelivery({harness:row.harness,event:row.event,continuation:row.continuation,
      busy:row.busy,busyAgeMs:row.busy_age_ms,interruptedSinceBusy:row.interrupted_since_busy})
    assert.equal(row.delivers,decision.deliverModes.includes(row.mode))
    assert.equal(row.mark_idle_only,decision.markIdleOnly)
    const prior=remaining.get(key(row))
    if(prior)assert.deepEqual(prior,row)
    else added[String(row.harness)]=(added[String(row.harness)]??0)+1
    remaining.delete(key(row))
  }
  assert.equal(remaining.size,0)
  return {identical:old.length,current:next.length,added}
}

function fixtureReplay(){
  const dir=join(packages,'contracts/fixtures/aiur-events')
  const results:Record<string,string>={}
  for(const name of readdirSync(dir).sort().filter(x=>x.endsWith('.json'))){
    const content=ref.mapAiurEvent(json(join(dir,name)))
    results[name]=content?.kind??'skipped'
    if(!content)continue
    const {entry}=ref.toEventInboxEntry({senderKind:'agent'},content,'tester')
    for(const mode of ref.LISTENING_MODES)assert.equal(ref.wakesAgent(entry,mode,'tester'),false)
  }
  return results
}

function counterexamples(){
  const input={topic:'ticket.42.ci.failed',head_sha:'a123456',id:7,repo:'test/one'}
  const a=ref.mapAiurEvent(input)
  const b=ref.mapAiurEvent({...input,repo:'test/two'})
  assert.notEqual(a.subject.repo,b.subject.repo)
  assert.equal(a.key,b.key)
  const visible=ref.createEventKeyFilter()
  const seen=[visible(a.key),visible(b.key)]
  const afterRestart=ref.createEventKeyFilter()(a.key)
  assert.deepEqual(seen,[true,false])
  assert(afterRestart)
  const unusual=ref.mapAiurEvent({...input,checks:[{name:'MARKER'}],message:'OMIT',failure_excerpt:'OMIT'})
  assert(!JSON.stringify(unusual).includes('OMIT'))
  const checkNameRetained=unusual.summary.includes('MARKER')
  const agentMessageRetained=ref.mapAiurEvent({topic:'agent.blocked',message:'MARKER'}).summary==='MARKER'
  assert(checkNameRetained && agentMessageRetained)
  return {sameKey:a.key,visibleWithOneFilter:seen.filter(Boolean).length,visibleWithFreshFilter:Number(afterRestart),
    checkNameRetained,agentMessageRetained}
}

function attention(){
  const msg=(senderKind:string,body:string)=>({kind:'message',senderKind,body})
  const content={v:1,kind:'handoff',summary:'test',body:'',
    data:{ticket:'T1',from:'source',to:'@tester',reason:'review',state:'open'}}
  const handoff=ref.toEventInboxEntry({senderKind:'agent'},content,'tester').entry
  const eligible=(entry:unknown)=>ref.LISTENING_MODES.filter((m:string)=>ref.wakesAgent(entry,m,'tester'))
  const direct=eligible(msg('agent','@tester review'))
  assert.deepEqual(eligible(handoff),direct)
  assert.deepEqual(direct,['steer','sync','async'])
  return {humanGroup:eligible(msg('human','@agents')),agentGroup:eligible(msg('agent','@agents')),
    unknownGroup:eligible(msg('unknown','@agents')),directAndAddressedHandoff:direct}
}

console.log(JSON.stringify({aiur:inspect(pin),khala:inspect(candidate),wake:compareWake(),
  hooks:compareHooks(),fixtures:fixtureReplay(),examples:counterexamples(),eligible:attention()},null,2))
