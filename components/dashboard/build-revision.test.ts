import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { mountBuild, type BuildHost, type BuildStamp } from './src/build.ts'
import { buildRevision, type RevisionSample } from './src/build-revision.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

async function display(t:TestContext) {
  const root=simulatedDOM(t), life=new AbortController()
  const first=await snapshot({planningInput,projectPlanning})
  let grant:BuildStamp|null=first.stamp
  const host:BuildHost={
    binding:first.binding,path:'/build',signal:life.signal,now:()=>first.now,
    current:()=>grant,read:()=>first.answers[0],
  }
  const mounted=mountBuild(root as unknown as HTMLElement,host)
  if (mounted==='invalidRoute') throw Error('Unexpected route failure')
  t.after(mounted.dispose)
  const text=()=>root.all().map(item=>item.textContent).join(' ')
  return { host,stamp:first.stamp,text,refresh:mounted.refresh,revoke(){grant=null} }
}

test('a mounted Build shows one optional revision and retires it with its authorization',async t=>{
  const {host,text,refresh,revoke}=await display(t)
  assert.doesNotMatch(text(),/loaded revision/)
  host.panels={revision:({root})=>{
    const line=document.createElement('p')
    line.textContent='loaded revision'
    root.append(line)
  }}
  assert(refresh())
  assert.equal(text().match(/loaded revision/g)?.length,1)
  revoke()
  assert.equal(refresh(),false)
  assert.doesNotMatch(text(),/loaded revision/)
})

async function running(t:TestContext) {
  const {host,stamp,text,refresh,revoke}=await display(t)
  const target={host:'secret-host',project:stamp.project,instance:'runtime',generation:'boot-1'}
  const value={target,revision:'a'.repeat(40),branch:'main',tip:'b'.repeat(40),ageMs:90_000,
    status:'behind' as const,ahead:0,behind:18}
  const sample={stamp,expiresAtMs:stamp.expiresAtMs,value}
  function show(input:RevisionSample|null) {
    host.panels={revision:buildRevision(target,input)}
    assert(refresh())
    assert.match(text(),/Snapshot/)
    assert.doesNotMatch(text(),/secret-host|boot-1|aaaaaaaaa|bbbbbbbb/)
    return text()
  }
  return {show,target,sample,value,stamp,text,refresh,revoke}
}

test('show the loaded commit and the reported relation, never a deployment verdict',async t=>{
  const {show,sample,value}=await running(t)
  assert.match(show(sample),/Aiur aaaaaaaa.*1m old.*18 behind main/)
  assert.match(show({...sample,value:{...value,status:'current',tip:value.revision,behind:0}}),/Matches main/)
  assert.match(show({...sample,value:{...value,status:'ahead',branch:'release',ahead:3,behind:0}}),/3 ahead of release/)
  assert.match(show({...sample,value:{...value,status:'diverged',ahead:2}}),/Diverged from main.*2 ahead.*18 behind/)
})

test('a stale branch cannot discredit a known build or become current',async t=>{
  const {show,sample,value}=await running(t)
  const stale={...value,status:'unknown' as const,tip:null,ahead:null,behind:null}
  assert.match(show({...sample,value:stale}),/Aiur aaaaaaaa.*1m old.*Comparison unknown/)
  assert.match(show({...sample,value:{...stale,revision:null,ageMs:null}}),/Revision unknown/)
  assert.match(show({...sample,value:{...value,ageMs:null}}),/Age unknown.*18 behind main/)
  assert.match(show({...sample,value:{...value,revision:'0'.repeat(40)}}),/Revision unknown/)
  for(const invalid of [{status:'current' as const},{behind:-1},{tip:null},{branch:null},{tip:value.revision},
    {tip:'0'.repeat(40)},{tip:'b'.repeat(64)}])
    assert.match(show({...sample,value:{...value,...invalid}}),/Comparison unknown/)
})

test('wrong instance, generation, viewer, project or expiry hides just the revision',async t=>{
  const {show,sample,value,target,stamp,text,refresh,revoke}=await running(t)
  for (const key of ['host','project','instance','generation']) {
    const other={...value,target:{...target,[key]:'other'}}
    assert.doesNotMatch(show({...sample,value:other}),/aaaaaaaa|behind main/)
  }
  for(const key of ['actor','instance','project','repository','grantRevision','epoch'])
    assert.doesNotMatch(show({...sample,stamp:{...stamp,[key]:'other'}}),/aaaaaaaa|behind main/)
  for(const absent of [null,{...sample,value:null},{...sample,expiresAtMs:stamp.expiresAtMs-1}])
    assert.doesNotMatch(show(absent),/aaaaaaaa|behind main|Revision unknown/)
  assert.match(show(sample),/18 behind main/)
  revoke()
  assert.equal(refresh(),false)
  assert.doesNotMatch(text(),/aaaaaaaa|behind main/)
})
