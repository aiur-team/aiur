import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { commandManifest } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/cli-manifest.mts'
import { commandChecks,pickupChecks,routeFixture } from '../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/route-checks.mts'

const base = new URL('../docs/research/2026-12-15-aiur-v1-component-review/implementation/',import.meta.url)
const read = path => readFileSync(new URL(path,base),'utf8')
const json = path => JSON.parse(read(path))
const groups = json('integration/groups.json')
const surfaces = json('integration/interfaces.json')
const {tickets}=json('graph.json')
const all = commandManifest(surfaces,groups,true)
const planned = commandManifest(surfaces,groups)
const extension = {owner:'BO-18',capability:'local-preview',kind:'library',entry:'test.later',cli:'aiur example later <key>',help:'Read one planned job.',effect:'read'}

test('help discovers only declared commands and does not register a standalone script',()=>{
  assert.equal(planned.length,52)
  assert.equal(planned.find(row=>row.command==='aiur verify show')?.owner, 'verify')
  assert.equal(all.filter(x=>x.proposed).length,11)
  assert(planned.every(row=>!row.proposed && !row.viewProposal && row.command.startsWith('aiur ')))
  const strip=({viewProposal,...row})=>row
  assert.deepEqual(all.filter(row=>!row.proposed).map(strip),planned)
  const extended=commandManifest([...surfaces,extension],groups)
  assert.equal(extended.length,planned.length+1)
  assert.equal(extended.find(c=>c.command===extension.cli)?.entry,extension.entry)
  assert.deepEqual(extended.filter(c=>c.entry!==extension.entry),planned)
  assert.equal(planned.filter(row=>row.command==='aiur --help').length,1)
  assert.equal(all.find(row=>row.command==='aiur fleet show').viewProposal.flags.length,7)
  for(const surface of surfaces)for(const port of surface.cliProposals??[]){
    const action=all.find(x=>x.owner===surface.owner && x.entry===port.entry)
    assert(action?.proposed && Object.hasOwn(commandChecks,port.packet))
    assert(tickets.some(t=>t.id===port.packet&&t.component===surface.owner))
  }
})

test('ambiguous paths, flags and mismatched candidate owners are rejected',()=>{
  for(const alt of [
    {cli:'aiur example later NEW',entry:'other'},
    {cli:'aiur example later --fast',entry:'other'},
    {cli:'aiur example bad <id> unexpected',entry:'other'},
    {cli:'aiur example ok',entry:'other',flags:['--x','--x']},
    {cli:'aiur example ok',entry:'other',flags:['--help']},
    {cli:'aiur example ok',entry:'other',flags:['--x'],viewProposal:{flags:['--x'],help:'Test.'}},
    {cli:'aiur example ok',entry:'other',effect:'missing'},
    {cli:'aiur example different'},
  ]) assert.throws(()=>commandManifest([extension,{...extension,...alt}],[]))
  const invalid={...extension,cliProposals:[{...extension,entry:'other',cli:'aiur example new',packet:'V1-19-A'}]}
  assert.throws(()=>commandManifest([invalid],[],true), /Mismatched owner/)
  assert.equal(commandManifest([invalid],[]).length,1)
})

test('walkthrough and CLI checks attach to an existing owner and exact design section',()=>{
  for(const cases of [pickupChecks,commandChecks])for(const id of Object.keys(cases)){
    const owner = tickets.find(t=>t.id===id)
    assert(owner,id)
    const {anchor,file,href,check}=routeFixture(id,cases)
    assert(read(file).split('\n').some(x=>x.startsWith('## ')&&x.slice(3).toLowerCase().replaceAll(' ','-')===anchor),href)
    const section=read('components/'+owner.component+'.md').split('### '+id+'\n')[1].split('\n### ')[0]
    assert(section.includes(href)&&section.includes(check),id)
  }
})

test('setup defaults, role guidance and fleet snapshots use consistent inputs',()=>{
  const guides=['01-13','14-26','27-39','40-52'].flatMap(k=>json('guides/'+k+'.json'))
  const settings=new Map()
  for(const {config} of guides)if(config)for(const [field,v] of config.entries)settings.set(config.section+'.'+field,v)
  for(const key of ['runner.pre_prompt.shared','runner.role_profiles','runner.preload_max_bytes','tickets.dispatch','tickets.ready_label','scheduler.placement.studio.prefer_work']) assert(settings.has(key),key)
  assert.equal(settings.get('tickets.ready_label'),'to-do')
  const {steps}=json('launch/journeys.json')[0]
  for(const [,key] of steps[0].artifacts[0].rows)assert(settings.has(key),key)
  const [capacity,brief,workers]=steps[4].artifacts
  const ticket=steps[2].artifacts[0].rows.find(row=>row[0]==='Controls')
  assert.equal(brief.rows.find(r=>r[0]==='Limits')[1],ticket[3])
  assert.equal(brief.rows.find(r=>r[0]==='Role')[1],ticket[1])
  for(const [gateway,,slots] of capacity.rows) {
    const starts=workers.rows.filter(r=>r[2]===gateway).length
    if(slots==='Unknown')assert.equal(starts,0,'Unknown headroom cannot supply an observed slot')
    else assert(starts<=Number(slots))
  }
  assert(capacity.rows.some(r=>r[0]==='Cloud'&&r[2]==='Unknown'))
})
