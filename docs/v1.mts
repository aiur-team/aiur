// Read-only planning aid. No checkout changes, tracker calls, execution or admission. Only assign runs a local model check.
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {allowedPaths, graph, history, inventory, read, root, sources, reuseGuidance} from './research/2026-12-15-aiur-v1-component-review/implementation/tools/graph.mts'
import {displayName} from './research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'
import {donationNotice, guideText} from './research/2026-12-15-aiur-v1-component-review/implementation/tools/briefs.mts'
import {accountSkills, loginProfiles, loginProfilesSpec, readLoginProfiles} from './research/2026-12-15-aiur-v1-component-review/implementation/tools/additions.mjs'
import {current,reviewed,githubCases} from './research/2026-12-15-aiur-v1-component-review/implementation/integration/acceptance.mts'
import {byTicket, repo} from './research/2026-12-15-aiur-v1-component-review/implementation/integration/model.mts'
import {capacityChecks, harnessChecks, impactNotes, intakeSections, loadExamples, ranges, validate} from './research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'
import {loadOptions, location, range, describeLanguage, modes, shapes} from './research/2026-12-17-reuse-options/reuse.mts'
import {routeFixtures} from './research/2026-12-15-aiur-v1-component-review/implementation/launch/route-checks.mts'
import {providerNotes, providerTerms, khalaSections} from './research/2026-12-15-aiur-v1-component-review/implementation/launch/provider-owners.mts'
import {role} from './research/2026-12-15-aiur-v1-component-review/implementation/launch/roles.mts'
import {deferredNotice, pilot, placeOf, readOrder} from './research/2026-12-15-aiur-v1-component-review/implementation/launch/order.mts'
import {checkMethods, rows as verificationRules, note as verificationNote, verificationCue, probes, workflowNote, workflows, handoffNote, handoffs} from './research/2026-12-15-aiur-v1-component-review/implementation/integration/methods.mts'

import { groupContext, groupLookup } from './research/2026-12-15-aiur-v1-component-review/implementation/tools/groups.mts'

const dir='docs/research/2026-12-15-aiur-v1-component-review/implementation'
const {examples}=loadExamples(root)
const options=loadOptions(resolve(import.meta.dirname,'..'))
const all=graph.tickets
type Ticket = typeof all[number]
const index = new Map(all.map(t=>[t.id,t]))
const ticketFor=(key:string)=>index.get(key) ?? all.find(t=>String(t.tracker)===key.replace(/^#/,''))
const unitSpec=(t:Ticket, page=t.component)=>dir+'/components/'+page+'.md#'+t.id.toLowerCase()
const registry=(id:string)=>location+'/REGISTRY.md#'+id.toLowerCase()
const surfaces=(id:string)=>['BO-01','BO-15'].includes(id)?'Operation owners · '+dir+'/launch/SURFACES.md':''
const ref=(id:string)=>id+' #'+index.get(id)!.tracker
const ruleByComponent=new Map(verificationRules.map(row=>[index.get(row.ticket)!.component,row]))
function verificationContext(t:Ticket) {
  const row=ruleByComponent.get(t.component)!
  if(row.ticket===t.id)return ''
  return 'Component rule (context only) · '+row.rule+'\n'+ref(row.ticket)+' owns the check · '+unitSpec(index.get(row.ticket)!)
}
const componentName=(id:string)=>displayName(inventory.find(item=>item.id===id))
const modelRegistry=loginProfiles.owner
const registryLabel=modelRegistry+' · '+componentName(modelRegistry)
const modelGuide=dir+'/launch/MODEL-REGISTRY.md'
const registryOwner=inventory.find(t=>t.id===modelRegistry)
const registryAliases=['model-registry',registryOwner.component,...registryOwner.members]
function canonical(key:string) {
  const slug=key.toLowerCase().replaceAll(' ','-')
  if(slug===loginProfiles.component)return slug
  return registryAliases.includes(slug)?modelRegistry:key
}
const registryContext=(id:string)=>id===modelRegistry
  ? 'Filed as '+registryOwner.name+' · '+modelGuide+'\nBO-79 covers optional account workflows outside the original issues.'
  : ''
const registryActions=[
  'Register approved routes with registerRoute. Keep provider, model, transport, account and billing references together.',
  'Planned preview · provider.choose (aiur provider choose). classifyRoute supplies health exclusions to chooseProvider.',
  'Ordered allocation follows route_priority. Smart prefers spare allowance expiring sooner among eligible, interchangeable routes with fresh evidence of projected surplus. Without it, use the configured order only for independently admitted routes. Hold when eligibility is unknown.',
  'Effort boosts are separate and off by default. Honor a manual chat choice or pin, or wait. Ranking never moves a conversation between logins.',
  'Account skills · node docs/v1.mts login-profiles · '+accountSkills.join(' · '),
  'Artifact Bridge (BO-63) owns artifact access and transfer.'
].join('\n')
const needs=(t:Ticket)=>t.depends_on.map(ref).join(', ') || 'no graph prerequisite'
const donate=new Map<number,string>(read('launch/donate-scopes.json').map((x:{issue:number,caller:string})=>[x.issue,x.caller]))
const intro='Planning only · branch v1 · one primary component · about 20% of the weekly allocation including prerequisites. Use the current spec. Check live scope, authority and ownership. No activation.'
const support='If blocked, supply only the required operation through its own authorized package, verify it, then return to the primary caller.'
const decision='Open for operator review. Both options preserve the Aiur package and product interfaces. No dependency approved. Use existing evidence for the direct comparison. Build only the approved path. Experiments require separate owner sign-off.'
const checkpoint='be8676b3be01919d599e82492bc8e64ec71921fc'
const archive='refs/tags/archive/v0-be8676b3'
const reuseGuide=dir+'/launch/V0-REUSE.md'
const ticketLine=(t:Ticket)=>ref(t.id)+' · '+t.title+'\n  After · '+needs(t)
const readTicket=(t:Ticket)=>readFileSync(join(root,'tickets',t.id+'.md'),'utf8').trim()
const plain=(s:string)=>s.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replaceAll('`','')
const route=(component:string)=>{
  const i=+component.slice(-2)-1
  const row=examples[i], option=options[i], source=sources[i], audit=history[i]
  for(const entry of [row,option,source,audit]) assert.equal(entry.id,component)
  const link=location+'/guide/'+ranges[Math.floor(i/13)]+'.md#'+component.toLowerCase()
  return {row,option,source,audit,link}
}

function componentId(key:string) {
  const id=ticketFor(key)?.component ?? key
  assert(examples.some(row=>row.id===id),'Expected BO-48, a V1 ticket ID or an issue number')
  return id
}

// The short review and working brief must use the same amendments and allowed files.
function packet(t:Ticket) {
  const body=current(t.id,reviewed(t.id,readTicket(t)))
  const section=(name:string)=> {
    const value=body.split('\n## '+name+'\n')[1]?.split('\n## ')[0].trim()
    assert(value,t.id+' '+name)
    return plain(value)
  }
  const [,testPath]=allowedPaths(t)
  const test=testPath?'Optional test · '+testPath:'No extra file. Exercise the owned artifact or use a disposable harness.'
  return {body,section,test}
}

function review(key:string) {
  const id=componentId(key)
  const {option,source,audit,link}=route(id)
  const r=option.review
  const title=id+' · '+componentName(id)+' · '+(deferredNotice(id)||'Proposed · no approval or activation')
  const choices='Alternatives · node docs/v1.mts '+id+' · '+link+'\nPackage evidence · '+registry(id)
  const t=ticketFor(key)
  if(t){
    const {section,test}=packet(t)
    const example=section('Acceptance and verification').split('\n')[0].replace(/^- \[ \] (Reproduce )?/,'')
    return [title,ref(t.id)+' · '+t.title,
      'Spec · '+unitSpec(t)+'\nPlanned scope · '+t.owner_paths[0]+' → '+t.symbol+'\n'+test,
      section('Outcome')+'\nFirst check · '+example,
      verificationCue(t.id) || verificationContext(t),
      'Brief · node docs/v1.mts '+t.tracker+' · compare with '+repo+'/issues/'+t.tracker,
      surfaces(id),registryContext(id),groupContext(id,true),choices,
      'Confirm changes to the agreed scope, design or dependency with the owner. See V1.md#review-one-component.'
    ].filter(Boolean).join('\n\n')
  }
  return [
    title,
    groupContext(id,true),
    'V0 '+audit.current+' · V1 standalone '+audit.ready,
    'Example · '+r.scenario,
    verificationCue(id),
    modes[r.mode]+' · '+r.start,
    shapes[r.shape]+' · '+r.division.replace(r.peer,componentName(r.peer)+' ('+r.peer+')'),
    source.level+'/5 · '+describeLanguage(option.language)+' · '+option.language.why,
    'Revisit · '+r.change,
    (id===modelRegistry?'Route ranking estimate':'First use estimate')+' · '+range(option.direct)+' days in-house · '+range(option.reuse)+' days with '+
      option.tools[0].name+' · '+option.confidence+' confidence.',
    registryContext(id),
    'Current spec · '+dir+'/components/'+id+'.md#design\n'+choices
  ].filter(Boolean).join('\n\n')
}

// Print evidence only. The reader never fetches, installs, copies or executes V0.
function reuse(key:string) {
  const id=componentId(key)
  const {audit}=route(id)
  const paths=[...new Set<string>(audit.evidence.map((p:string)=>p.split('#')[0]))]
  for(const path of paths)assert(/^[\w./-]+$/.test(path) && !path.includes('..') && !path.startsWith('/'),path)
  return [
    (id===modelRegistry?registryLabel:id)+' · V0 reference · '+audit.current+' · V1 standalone · '+audit.ready,
    deferredNotice(id),registryContext(id),
    'Keep or compare · '+audit.reuse,
    'Missing · '+audit.gap,
    'Check the smallest relevant example. Skip unrelated files. Keep source notices and test the retained behavior in V1.',
    'Open without a clone · '+repo+'/blob/'+checkpoint+'/'+paths[0],
    'Optional local lookup from v1 · fetch once if the commit is missing. The working tree stays on v1.',
    'git fetch --no-tags --depth 1 origin '+archive+':'+archive+'\n' +
      'git show '+checkpoint+':'+paths[0],
    'Other source, tests and evidence at this checkpoint · substitute the path after the colon\n'+paths.slice(1).join('\n'),
    'Reuse guide and dashboard map · '+reuseGuide,
    'Original audit revision and line links · '+dir+'/components/'+id+'.md#existing-work'
  ].filter(Boolean).join('\n\n')
}

function order(key?:string) {
  const result=readOrder(key)
  const note=key && registryContext(ticketFor(key)?.component ?? key)
  return note?registryLabel+'\n'+note+'\n\n'+result:result
}

function impactGuide(id:string) {
  return impactNotes[id] ? 'Ticket impact proposal · '+impactNotes[id]+' See '+dir+'/integration/IMPACT.md#one-stateless-calculation' : ''
}

function providerGuide(id:string) {
  const note=providerNotes[id]
  const section=khalaSections[id]
  return [note && 'Provider boundary · '+note+' See '+dir+'/launch/PROVIDERS.md',
    section && 'Khala consumer check · '+dir+'/integration/KHALA.md#'+section].filter(Boolean).join('\n')
}

function compare(component:string) {
  const {option,link}=route(component)
  const [candidate,...others]=option.tools
  const lang=option.language
  return [decision,providerGuide(component),describeLanguage(lang)+' · '+lang.why, 'Dependencies · '+lang.deps,
    ...(lang.test?['Shell check · '+lang.test]:[]),
    'Direct · '+range(option.direct)+' days · '+option.inHouse,
    'Reuse · '+range(option.reuse)+' days · '+candidate.name+' · '+candidate.fit,
    ...others.map(other=>'Other candidate · '+other.name+' · '+other.fit),
    (component===modelRegistry?'Route ranking only':'First-use estimates')+' · '+option.confidence+' confidence. '+option.basis,
    'Same contract · '+option.retain,
    'Decision test · '+option.exit,
    'Comparison and terms · '+link,'Package evidence · '+registry(component),surfaces(component)].filter(Boolean).join('\n')
}

function supplements(body:string) {
  const links=new Set<string>()
  for(const [,url] of body.matchAll(/\]\((https:\/\/[^)]+)\)/g)) {
    const marker='/implementation/integration/'
    const offset=url.indexOf(marker)
    if(offset<0) continue
    const path='integration/'+url.slice(offset+marker.length)
    assert(existsSync(join(root,path.split('#')[0])),path)
    links.add(path)
  }
  return [...links]
}

function rehearsal(t:Ticket) {
  if(t.component==='BO-74')return 'Voice Adapters · '+dir+'/integration/VOICE.md · use recorded fixtures only. Keep the ElevenLabs export and simulate the optional conversation port.'
  if(t.id==='V1-01-D')return 'Before live proof, name the packed entry and independent lookup. Never implement a missing adapter in the example. See '+dir+'/launch/PROVIDER.md and PILOT.md.'
  if(t.id==='V1-01-A')return 'Reservation launches nothing. Race two callers for one simulated admission. Count zero provider launches even when one caller wins. No package build. See '+dir+'/launch/PILOT.md'
  if(['V1-05-A','V1-77-A'].includes(t.id))return 'Reference fixture only for the pilot. Defer separate implementation.'
  if(pilot.includes(t.id))return 'Pilot · '+dir+'/launch/PILOT.md#first-product-test'
  if(t.id==='V1-26-C')return 'Recorded control · '+dir+'/integration/RETENTION.md#report-versus-actual-selection\nAt one day with a 4096-byte cap, V0 reports 0 but selects 1. Reconcile report and apply with an in-memory fixture. No V0 checkout or real workspace needed.'
  if(['V1-59-B','V1-60-A'].includes(t.id))return 'Control · '+dir+'/launch/UI-REPLAY.md'
  if(t.id==='V1-77-B')return 'Control · '+location+'/probes/66-78.md'
  return ''
}

function brief(t:Ticket) {
  const {id,component}=t
  const {row,option,source,audit}=route(component)
  const [input,expected]=row.cases[id]
  const review=byTicket.get(id)!
  const {body,section,test}=packet(t)
  const trial=!row.trial?'Deferred. No current ticket owns the outside trial.'
    :row.trial===id?'Comparison owner if separately approved.'
    :'Comparison owner · '+ref(row.trial)+'. Reuse the owner’s result or simulate the boundary.'
  const local=review.direct.map(c=>c.key)
  const peer=review.indirect.map(c=>c.key)
  const receipt=(label:string,ids:string[])=>ids.length ? label+' · '+ids.join(', ') : ''
  const links=supplements(body).filter(l=>l!=='integration/'+review.path)
  const lang=option.language
  const scope=section('Scope').replace(' and its colocated test.','.')
  const next=all.filter(u=>u.component===component && u.depends_on.includes(id))
  const ids=next.map(t=>ref(t.id))
  return [
    '# '+ref(id)+' · '+t.title+'\n'+repo+'/issues/'+t.tracker+'\nSpec · '+unitSpec(t),
    (donate.has(t.tracker) ? 'Maintainer · Require separate owner direction and current scope. This brief grants no authority.\nDonor · Donate only with a current offer on branch v1. No activation here. See components/donate/SKILL.md.\n'+donate.get(t.tracker) : intro)+'\n'+placeOf(t.id).summary+' · node docs/v1.mts order '+t.tracker+
      '\n'+(donate.has(t.tracker) ? 'Donor · Require the live donate:open label and GitHub account. '+donationNotice+' Draft fork PR only. Agents review. Human owner decides.'+t.gates.slice(1).map(g=>' '+g).join('') : t.gates.join(' '))+'\nAfter · '+needs(t),
    section('Outcome')+'\n'+scope+'\n'+(donate.has(t.tracker) ? test.replace('Optional test','Required Donate test') : test),
    'Before writing · node docs/v1.mts reuse '+t.tracker+' · inspect the closest V0 source or test. Preserve useful behavior without importing the old runtime.\nName the rule, inputs and assumptions first · CONTRIBUTING.md#before-coding · use CONTRIBUTORS.md for local skills · reviewers use node docs/v1.mts role review',
    rehearsal(t),
    harnessChecks[id] ? 'Trust boundary · '+harnessChecks[id]+' See node docs/v1.mts harness' : '',
    ...routeFixtures(id).map(f=>f.label+' · '+f.check+' See '+dir+'/'+f.href),
    githubCases[id] ? 'GitHub fixture · '+githubCases[id]+' See node docs/v1.mts github' : '',
    capacityChecks[id] ? 'Capacity fixture · '+capacityChecks[id]+' See '+dir+'/integration/HOST-CAPACITY.md#ticket-checks' : '',
    impactGuide(component),
    '## Component guidance only · '+component+' · '+componentName(component)+' · '+source.level+'/5 · '+describeLanguage(lang),
    verificationContext(t),
    groupContext(component),surfaces(component),registryContext(component),providerGuide(component),
    lang.why+' '+lang.deps,
    lang.test?'Shell check · '+lang.test+' Keep filed paths until a scope change is approved.':'',
    'Package delivery only · TESTING.md#check-a-package · Check installed files, types, emitted assets and runtime effects separately.',
    reuseGuidance(section('Existing owner and reuse target'))+'\n'+(lang.boundary ?? source.boundary ?? section('Contract and invariants')),
    'Proposed first step · '+option.review.start,
    'Dependency option · '+option.route+' · '+trial+'\n'+row.decision,
    decision+' Review both paths with node docs/v1.mts '+component+'.\n'+support,
    '## Reviewed acceptance',
    section('Acceptance and verification'),
    verificationNote(id,'brief'),
    workflowNote(id),
    handoffNote(id) ? handoffNote(id)+' See node docs/v1.mts handoffs' : '',
    ...(probes[id]??[]).map(path=>'Prior experiment · '+location+'/probes/'+path),
    !review.change?'Boundary · '+plain(review.check):'',
    '## Misreading to test · fold into the existing check',
    'Given · '+input+'\nExpect · '+expected,
    intakeSections[id] ? 'Prompt guide · '+dir+'/integration/INTAKE.md#'+intakeSections[id].toLowerCase()+' · node docs/v1.mts intake' : '',
    [receipt('Owner cases',local),receipt('Consumer fixtures',peer),
      'Review · '+dir+'/integration/'+review.path].filter(Boolean).join('\n'),
    ...links.map(l=>'Amendment · '+dir+'/'+l),
    'Keep the change inside the listed path and allowed test. Simulate peers in incident replays. For integration, missing required counterpart or live evidence stays unverified. A research result alone cannot prove package delivery.',
    'Report control, failure and recovery, verification commands, cost, new surface, rollback and unresolved facts. No auto-dispatch.',
    ids.length?'Local successors · '+ids.join(', ')+' (check their other inputs first)':'',
    'Prior evidence · '+repo+'/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/'+audit.evidence[0]+' (historical)\nOwner decisions · V1.md#review-one-component'
  ].filter(Boolean).join('\n\n')
}

function describe(key:string) {
  const guide=guideText(key,root,intro)
  if(guide!==undefined)return guide
  if(key==='pilot'){
    return ['Creator pilot · '+intro, support, decision,
      'First · node docs/v1.mts role lead · check the selected role and target before delegation.',
      'Full order · node docs/v1.mts order · the pilot skips reusable planner and skill packages while the checked files suffice.',
      'Keep the direct control and verifier inside Runner. Each After line shows hard prerequisites.',
      ...pilot.map(id=>ticketLine(index.get(id)!)),
      'Deferred product test · five visible creator revisions. Requires separate owner approval.',
      'Read '+dir+'/launch/PILOT.md\nOpen one brief with node docs/v1.mts 9061'].join('\n\n')
  }
  const component=examples.find(r=>r.id===key)
  if(component){
    const {row,source,option}=route(key)
    return [key+' · '+componentName(key),deferredNotice(key),intro,groupContext(key),registryContext(key),key===modelRegistry?registryActions:'',
      option.review.start,option.review.division,option.language.boundary ?? source.boundary ?? source.owner,'V0 source and tests · node docs/v1.mts reuse '+key,impactGuide(key),verificationNote(key),workflowNote(key),handoffNote(key),compare(key),
      'Dependency option · '+option.route+' · '+row.decision,
      (row.trial?'Comparison owner if separately approved · '+ref(row.trial):'Outside current tickets'),support,
      ...all.filter(t=>t.component===key).map(ticketLine),
      'Use node docs/v1.mts followed by one issue number.'].filter(Boolean).join('\n\n')
  }
  const t=ticketFor(key)
  if(t)return brief(t)
  throw new Error('Expected pilot, groups, overview, planning, progress, cycle, routing, scope, study, harness, intake, abcd, loops, handoffs, verification, formal, cloud, sessions, providers, model-registry, login-profiles, aiur-claude, khala, gateways, impact, capacity, github, BO-01, V1-01-A, an issue number such as 9061, or --check.')
}

function check() {
  assert.deepEqual(read('graph.json'),graph,'Refresh graph before handoff')
  assert.equal(new Set(all.map(t=>t.tracker)).size,285)
  assert.equal(readFileSync(join(root,'components',loginProfiles.id+'.md'),'utf8'),loginProfilesSpec(),
    'Refresh the account workflow annex with tools/pack.mts --write')
  assert.equal(componentName(modelRegistry),'Model Registry')
  assert(existsSync(join(root,'launch/MODEL-REGISTRY.md')),modelGuide)
  const registryBrief=describe(modelRegistry)
  const actions=read('integration/interfaces.json').filter(p=>p.owner===modelRegistry)
    .flatMap(p=>p.cli?[p.entry,p.cli]:[p.entry])
  for(const term of ['registerRoute','chooseProvider','route_priority','Smart',loginProfiles.component,modelGuide,...actions,...accountSkills])
    assert(registryBrief.includes(term),'Model Registry lookup missing '+term)
  assert.equal(readLoginProfiles(loginProfiles.id),readLoginProfiles(loginProfiles.component))
  for(const t of loginProfiles.tickets) {
    const text=readLoginProfiles(t.id)!
    for(const detail of [unitSpec(t,loginProfiles.id),...t.owner_paths,t.symbol,t.acceptance,t.failure,...t.depends_on])
      assert(text.includes(detail),t.id+' missing '+detail)
    if(t.tracker!==null)assert.equal(text,readLoginProfiles('#'+t.tracker))
  }
  assert.deepEqual(pilot.map(id=>index.get(id)!.tracker),[9061,9062,9063,9064,9116,9117,9251,9253])
  for(const [i,id] of pilot.entries())
    for(const dep of index.get(id)!.depends_on)assert(pilot.slice(0,i).includes(dep),id+' before '+dep)
  for(const path of ['launch/PILOT.md','../../../../V1.md','../ROADMAP.md']){
    const order=readFileSync(join(root,path),'utf8')
    let last=-1
    for(const id of pilot){
      const at=order.indexOf('#'+index.get(id)!.tracker)
      assert(at>last,path+' pilot order '+id)
      last=at
    }
  }
  checkMethods()
  for(const [id,paths] of Object.entries(probes)){
    assert(index.has(id),id)
    for(const p of paths){
      const [file,anchor]=p.split('#')
      const body=readFileSync(resolve(import.meta.dirname,'..',location,'probes',file),'utf8')
      if(anchor)assert([...body.matchAll(/^##+ (.+)$/gm)].some(m=>m[1].toLowerCase().replaceAll(' ','-')===anchor),p)
      assert(describe(id).includes(location+'/probes/'+p),id)
    }
  }
  for (const [id,check] of Object.entries(harnessChecks)) {
    const ticket=index.get(id)
    assert(ticket && check.length<=230 && describe('harness').includes('/issues/'+ticket.tracker+')'),id+' trust boundary')
    assert(describe(id).includes(check),id+' scoped trust check')
  }
  assert.match(describe('verification'),/METHODS.md/)
  assert.match(describe('formal'),/One procedure for any repository/)
  const intake=describe('intake')
  for(const phase of ['Receive','Understand','Act','Verify','Ship'])assert(intake.includes('\n## '+phase+'\n'),phase)
  for(const [id,phase] of Object.entries(intakeSections)){
    const t=index.get(id)
    assert(t && intake.includes('## '+phase+'\n'),id+' prompt example')
    const link='integration/INTAKE.md#'+phase.toLowerCase()
    const spec=readFileSync(join(root,'components',t.component+'.md'),'utf8')
    const unit=spec.split('### '+id+'\n')[1]?.split('\n### ')[0]
    assert(unit?.includes(link) && describe(id).includes(link),id+' prompt guide')
    for(const text of route(t.component).row.cases[id])assert(unit.includes(text),id+' prompt example')
  }
  assert.match(describe('loops'),/probes\/GRAPHS.md/)
  assert(describe('loops').includes('['+workflows.length+' focused examples](workflow-choices.json)'))
  const handoff=describe('handoffs')
  assert.match(handoff,/wait-orders.mjs/)
  assert(handoff.includes('['+handoffs.length+' ticket examples](handoffs.json)'))
  assert(handoff.includes('across '+new Set(handoffs.map(t=>index.get(t.ticket)!.component)).size+' proposals'))
  const gateways=describe('gateways')
  assert.match(gateways,/gateway-probe\.exs/)
  assert.match(gateways,/## Original decisions/)
  const impact=describe('impact')
  assert.match(impact,/impact-probe\.exs/)
  assert.match(impact,/## Apply the preference at the bottleneck/)
  assert.match(impact,/## One stateless calculation/)
  for(const [id,note] of Object.entries(impactNotes)){
    assert(describe(id).includes(note),id+' ticket impact')
    for(const t of all.filter(t=>t.component===id))assert(describe(t.id).includes(impactGuide(id)),t.id+' ticket impact')
  }
  const capacity=describe('capacity')
  assert.match(capacity,/## Ticket checks/)
  for(const [id,fixture] of Object.entries(capacityChecks)){
    const t=index.get(id)
    assert(t && capacity.includes(repo+'/issues/'+t.tracker+')'),id+' missing from capacity study')
    assert(describe(id).includes(fixture) && describe(id).includes('HOST-CAPACITY.md#ticket-checks'),id+' capacity check')
  }
  const guide=describe('khala')
  const anchors=Array.from(guide.matchAll(/^##+ (.+)$/gm),m=>m[1].toLowerCase().replace(/[^a-z0-9 ]/g,'').replaceAll(' ','-'))
  for(const [id,section] of Object.entries(khalaSections)){
    assert(anchors.includes(section) && describe(id).includes('KHALA.md#'+section),id+' Khala section')
  }
  for(const id of Object.keys(providerTerms))assert(providerNotes[id] || khalaSections[id],id+' search cue')
  for(const id of Object.keys(providerNotes)){
    assert(providerNotes[id] && examples.some(row=>row.id===id),id+' provider owner')
    assert(describe(id).includes(providerNotes[id]))
  }
  assert.match(describe('providers'),/openrouter:google\/gemini-4-neon/)
  assert.match(describe('aiur-claude'),/packages\/aiur-claude/)
  let longest=0, longestReview=0
  for (const t of all) {
    const text=describe(t.id)
    const short=review(t.id)
    if(t.component===modelRegistry)for(const view of [text,short,reuse(t.id),order(t.id)])
      assert(view.includes(modelGuide),t.id+' missing Model Registry guide')
    assert(short.includes(unitSpec(t)) && short.includes(t.symbol) && [...allowedPaths(t)].every(path=>short.includes(path)),t.id+' review scope')
    const firstCheck=short.split('\nFirst check · ')[1]?.split('\n')[0]
    assert(firstCheck && text.includes(firstCheck),t.id+' matching review and brief')
    longestReview=Math.max(longestReview,short.split(/\s+/).length)
    assert.equal(text,describe(String(t.tracker)))
    assert(text.includes('node docs/v1.mts reuse '+t.tracker),t.id+' reuse lookup')
    assert.equal(reuse(t.id),reuse(String(t.tracker)))
    assert(text.includes('branch v1') && text.includes('/components/'+t.component+'.md#'+t.id.toLowerCase()),t.id+' source')
    assert.doesNotMatch(text,/Try the existing path first|If it passes, record proof and stop/,t.id+' old reuse advice')
    assert.equal(text.includes('Suggested check · '),!!verificationNote(t.id),t.id+' check scope')
    assert.equal(short.includes('Rule #'),!!verificationCue(t.id),t.id+' review check scope')
    assert(short.includes(verificationCue(t.id)),t.id+' review rule')
    assert(text.includes(verificationNote(t.id,'brief')),t.id+' current verification decision')
    const rule=ruleByComponent.get(t.component)!
    for(const view of [text,short]){
      assert(view.includes(rule.rule),t.id+' missing component rule')
      assert.equal(view.includes('Component rule (context only)'),rule.ticket!==t.id,t.id+' verification ownership')
      assert(view.includes(unitSpec(index.get(rule.ticket)!)),t.id+' verification owner link')
    }
    assert.equal(text.includes('See node docs/v1.mts harness'),!!harnessChecks[t.id],t.id+' trust scope')
    const fixtures=routeFixtures(t.id)
    assert.equal(text.includes('Cloud fixture · '),fixtures.some(f=>f.label==='Cloud fixture'),t.id+' cloud scope')
    for(const f of fixtures)assert(text.includes(f.check) && text.includes(f.href),t.id+' guide fixture')
    assert.equal(text.includes('GitHub fixture · '),!!githubCases[t.id],t.id+' GitHub scope')
    if(githubCases[t.id])assert(text.includes(githubCases[t.id]),t.id+' GitHub fixture')
    assert.equal(text.includes('Workflow example · '),!!workflowNote(t.id),t.id+' workflow scope')
    assert(text.includes(workflowNote(t.id)),t.id)
    assert.equal(text.includes('See node docs/v1.mts handoffs'),!!handoffNote(t.id),t.id)
    assert(text.includes(handoffNote(t.id)),t.id)
    if(khalaSections[t.component])assert(text.includes('KHALA.md#'+khalaSections[t.component]),t.id+' Khala guide')
    if(providerNotes[t.component])assert(text.includes(providerNotes[t.component]), t.id+' provider boundary')
    const {language:lang,review:direction}=route(t.component).option
    assert(text.includes(direction.start),t.id+' starting point')
    assert(text.includes('TESTING.md#check-a-package'),t.id+' missing consumer checks')
    for(const line of [lang.deps,lang.why,lang.test ?? decision])assert(text.includes(line),t.id+' language')
    assert(text.includes(decision) && text.includes('node docs/v1.mts '+t.component) && text.includes(support))
    const [input,result]=examples[+t.component.slice(3)-1].cases[t.id]
    const amended=current(t.id,reviewed(t.id,readTicket(t)))
    for(const value of [...allowedPaths(t),t.symbol,input,result,...t.depends_on,...(donate.has(t.tracker)?['Donate only','donate:open']:t.gates),
        ...supplements(amended),plain(byTicket.get(t.id)!.check)])
      assert(text.includes(value),t.id+' missing '+value)
    assert(!text.includes('undefined'),t.id)
    longest=Math.max(longest,text.split(/\s+/).length)
  }
  for(const row of examples){
    const text=describe(row.id)
    const summary=review(row.id)
    assert(summary.includes(verificationCue(row.id)),row.id+' review rule')
    assert(summary.includes(registry(row.id)) && text.includes(registry(row.id)),row.id+' package evidence')
    assert(summary.includes(route(row.id).option.review.change) && summary.split(/\s+/).length<=220,row.id+' summary')
    assert(text.includes(verificationNote(row.id)) && text.includes(workflowNote(row.id)) && text.includes(handoffNote(row.id)))
    const {option}=route(row.id)
    for(const value of [decision,row.decision,option.inHouse,option.exit,option.language.deps,...option.tools.map(t=>t.name)])
      assert(text.includes(value),row.id+' missing comparison')
  }
  assert.match(describe('9158'),/RETENTION.md#report-versus-actual-selection/)
  assert.doesNotMatch(describe('9158'),/retention-probe/)
  assert.match(reuse('BO-48'),/dashboard_shell.ex/)
  assert.equal(reuse('BO-48'),reuse('V1-48-A'))
  assert.throws(()=>reuse('../src'),/Expected BO-48/)
  assert.match(describe('9137'),/RETENTION.md#build-order-and-disproof/)
  assert.match(describe('9137'),/steering\/README.md#bo-21/)
  assert.match(describe('9137'),/REQUEST.md/)
  assert.throws(()=>describe('V1-01-Z'),/Expected pilot/)
  for(const error of ['trial','missing','empty','duplicate']){
    const copy=structuredClone(examples)
    const sample=copy[0]
    if(error==='trial')sample.trial='V1-02-A'
    if(error==='missing')delete sample.cases['V1-01-B']
    if(error==='empty')sample.cases['V1-01-A'][1]=''
    if(error==='duplicate')sample.cases['V1-01-C']=sample.cases['V1-01-A']
    assert.throws(()=>validate(copy,all),error)
  }
  console.log(all.length,'briefs,',examples.length,'components,',examples.filter(x=>!x.trial).length,
    'deferred comparisons. Longest ticket review',longestReview,'words. Longest brief',longest,'words. Four altered records rejected.')
  console.log(modelRegistry,componentName(modelRegistry),'·',loginProfiles.tickets.length,'optional account drafts under',loginProfiles.id)
}

const [command='pilot',...extra]=process.argv.slice(2)
const lookup=['reuse','review','order'].includes(command)
if(extra.length>Number(lookup || command==='role' || command==='assign' || command==='groups'))throw new Error('Choose one component or one ticket.')
const key=canonical(command)
if(lookup && extra.length)extra[0]=canonical(extra[0])
const requested=lookup ? extra[0] : key
const addition=lookup?readLoginProfiles(extra[0],key):readLoginProfiles(key)
if(addition)console.log(addition)
else if(/^#?\d+$/.test(requested ?? '') && !ticketFor(requested)){
  console.error('No V1 packet for this number. Use the original implementation ticket or packet ID. Find it with node docs/v1.mts order.')
  process.exitCode=2
}
else if(key==='--check')check()
else if(key==='assign'){
  const {assign}=await import('../components/group-runner/examples/assignment.mts')
  assign(extra[0],{card:name=>role(name,dir+'/launch'),known:id=>!!(ticketFor(id) ?? readLoginProfiles(id)),original:id=>{const t=ticketFor(id);return t && {title:ref(t.id)+' · '+t.title,paths:[...allowedPaths(t)],gates:[deferredNotice(t.component),...t.gates].filter(Boolean),order:order(t.id),reuse:reuse(t.id),direct:!donate.has(t.tracker) && !pilot.includes(t.id) && !deferredNotice(t.component) && t.id!==graph.capstone}}})
}
else if(key==='groups')console.log(groupLookup(extra[0]))
else if(key==='order')console.log(order(extra[0]))
else if(key==='role')console.log(role(extra[0],dir+'/launch'))
else if(key==='review')console.log(extra.length?review(extra[0]):readFileSync(join(root,'REVIEW.md'),'utf8').trim())
else if(key==='reuse')console.log(extra.length?reuse(extra[0]):readFileSync(join(root,'launch/V0-REUSE.md'),'utf8').trim())
else console.log(describe(key))
