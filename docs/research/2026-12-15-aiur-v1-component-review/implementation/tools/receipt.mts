// Read-only comparison with the filing snapshot and its acceptance supplement. Later operator edits are expected drift.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {throughFreshness as clarify, senderReview, runtimeReview, reviewed, revision} from '../integration/acceptance.mts'
import {routeChecks, placementChecks, sessionChecks, walkthroughChecks, updateChecks, landingChecks, providerChecks, destinationChecks, routeFixture} from '../launch/route-checks.mts'
import {deferredNotice} from '../launch/order.mts'
import {harnessChecks, loadExamples} from '../launch/examples.mts'
import {allowedPaths, byId, graph, read, root, sources, visualGate, nativeFirst, filedReuse} from './graph.mts'

import {donationNotice} from './briefs.mts'

const receipt=read('tracker.json')
const repo='aiur-team/aiur'
assert.equal(receipt.repository,repo)
assert.match(receipt.source_commit,/^[a-f0-9]{40}$/)
const base=`https://github.com/${repo}/blob/${receipt.source_commit}/docs/research/2026-12-15-aiur-v1-component-review/implementation/`
const expected=graph.tickets.map(t=>{
  const path='tickets/'+t.id+'.md'
  const body=readFileSync(join(root,path),'utf8').trim()
    .replace(/\]\(([^)]+)\)/g,(_,url)=>']('+new URL(url,base+path).href+')')
  assert(Number.isSafeInteger(t.tracker) && t.tracker>0,t.id)
  return {number:t.tracker,title:t.title,body,state:'OPEN',assignees:0,
    labels:['human:todo','needs-triage','lane:'+t.lane.toLowerCase(),'feature:'+t.feature,
      'complexity:'+t.complexity,'priority:'+t.priority].sort(),
    blockers:t.depends_on.map(d=>receipt.issues[d]).sort((a,b)=>a-b)}
})
// Reconstruct the original filing for the 50 visual packets. Verify its
// unchanged digest independently of the current rendered tickets below.
const filed=expected.map(t=>({...t,body:t.body.replace(visualGate,
  'Visual changes need a revision-bound design Command.')}))
assert.equal(filed.filter((t,i)=>t.body!==expected[i].body).length,50)
const digest=createHash('sha256').update(JSON.stringify(filed)).digest('hex')
const total=expected.reduce((sum,t)=>sum+t.blockers.length,0)
assert.equal(receipt.verified_edges,total)
assert.equal(digest,receipt.sha256,'Published scope changed. Compare with the immutable filing commit.')
const current=expected.map((t,i)=>({...t,body:reviewed(graph.tickets[i].id,t.body)}))
const revised=current.filter((t,i)=>t.body!==filed[i].body)
const reviewHash=createHash('sha256').update(JSON.stringify(current)).digest('hex')
const supplement=read('integration/publication.json')
assert.equal(revision,supplement.review)
assert.equal(revised.length,supplement.updated)
assert.equal(reviewHash,supplement.sha256,'Review scope changed. Compare with the published supplement.')
console.log('Acceptance supplement',revision,revised.length,'updated bodies, SHA-256',reviewHash)

// Keep historical citations pinned. Only the active handoff follows the reviewed V1 branch.
const branch='https://github.com/'+repo+'/blob/v1/'
function checkLength(number:number, body:string){
  const compact=body.replace(/\]\(https:\/\/[^)]+\)/g,']()')
  assert(compact.split(/\s+/).length<=350 && compact.length<=3000,'#'+number+' brief too long')
}
const originalLinks=current.map((t,i)=>{
  const {id,component}=graph.tickets[i]
  const file='components/'+component+'.md'
  const plan=base.replace(receipt.source_commit,'v1')+file
  const context=t.body.split('## Context and evidence\n\n')[1]?.split('\n\n## Scope')[0]
  assert(context && context.split(base+file+'#').length===4,id+' unexpected historical links')
  const handoff='## Branch `v1`\n\n[Current spec]('+plan+'#'+id.toLowerCase()+') · [Evidence]('+plan+
    '#existing-work) · [Contract]('+plan+'#interfaces) · [Guide]('+branch+'V1.md)\n\n`node docs/v1.mts '+t.number+'`'
  const body=nativeFirst(t.body.replace('## Context and evidence\n\n'+context,handoff))
  checkLength(t.number,body)
  const spec=readFileSync(join(root,file),'utf8')
  const section=spec.split('### '+id+'\n')[1]?.split('\n### ')[0]
  assert(spec.includes('## Existing work\n') && spec.includes('## Interfaces\n'),component)
  assert(section?.includes('/issues/'+t.number+')') && section.includes('node docs/v1.mts '+t.number+'`'),id+' spec link')
  return {...t,body}
})
const links=read('integration/issue-links.json')
assert.equal(links.beforeReview,createHash('sha256').update(JSON.stringify(originalLinks)).digest('hex'))
const prior=originalLinks.map((row,i)=>({...row,body:clarify(graph.tickets[i].id,row.body,false)}))
assert.equal(links.beforeFreshness,createHash('sha256').update(JSON.stringify(prior)).digest('hex'))
assert.equal(prior.filter((row,i)=>row.body!==originalLinks[i].body).length,
  Object.keys(read('integration/clarifications.json')).length,'unused clarification')
export const beforeNative=originalLinks.map((row,i)=>{
  const body=clarify(graph.tickets[i].id,row.body)
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(beforeNative.filter((row,i)=>row.body!==prior[i].body).length,
  Object.keys(read('integration/freshness-clarifications.json')).length,'unused freshness check')
assert.equal(links.beforeNative,createHash('sha256').update(JSON.stringify(beforeNative)).digest('hex'))

// Amend only the generic reuse paragraph. Preserve owner-specific references and every other field.
const previousLine=nativeFirst(filedReuse)
const replacement='Native evidence can settle research. Verify package delivery with an independent consumer.'
export const beforeHarness=beforeNative.map(row=>{
  if(!row.body.includes(previousLine))return row
  assert.equal(row.body.split(previousLine).length,2,'#'+row.number+' ambiguous reuse instruction')
  assert(row.body.includes('## Existing owner and reuse target\n\n'+previousLine+'\n\n## Contract and invariants'),
    '#'+row.number+' unexpected reuse section')
  const body=row.body.replace(previousLine,replacement)
  checkLength(row.number,body)
  return {...row,body}
})
const amended=beforeHarness.filter((row,i)=>row.body!==beforeNative[i].body)
assert.equal(amended.length,166,'unexpected native reuse amendments')
assert.equal(links.beforeHarness,createHash('sha256').update(JSON.stringify(beforeHarness)).digest('hex'))

// Apply one scoped negative case after verifying the archived handoff above.
export const beforeVoice=beforeHarness.map((row,i)=>{
  const check=harnessChecks[graph.tickets[i].id]
  if(!check)return row
  const marker='## Acceptance and verification\n\n'
  assert.equal(row.body.split(marker).length,2,'#'+row.number+' acceptance section')
  const body=row.body.replace(marker,marker+'- [ ] '+check+'\n')
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(beforeVoice.filter((row,i)=>row!==beforeHarness[i]).length,Object.keys(harnessChecks).length)
// Reconstruct the published handoff before the role, effort and review wake examples.
export const beforeRouting=beforeVoice.map((row,i)=>[9093,9148,9211].includes(row.number)?beforeHarness[i]:row)
assert.equal(beforeRouting.filter((row,i)=>row!==beforeVoice[i]).length,3)
assert.equal(links.beforeRouting,createHash('sha256').update(JSON.stringify(beforeRouting)).digest('hex'))
assert.equal(links.beforeVoice,createHash('sha256').update(JSON.stringify(beforeVoice)).digest('hex'))

// The four Voice Adapters examples keep the filed paths, titles, symbols and dependencies.
const voice=byId(sources,'BO-74')
const fixtures=byId(loadExamples(root).examples,voice.id).cases
const guide=branch+'docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/VOICE.md'
export const beforeDevices=beforeVoice.map((row,i)=>{
  const ticket=graph.tickets[i]
  if(ticket.component!==voice.id)return row
  assert.equal(row.body.split(voice.owner).length,2,ticket.id+' original owner')
  const check=fixtures[ticket.id].join(' ')
  const body=row.body.replace(voice.owner,voice.boundary)+'\n- [ ] [Voice Adapters fixture]('+guide+'). '+check
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(beforeDevices.filter((row,i)=>row!==beforeVoice[i]).length,4)
assert.equal(links.beforeDevices,createHash('sha256').update(JSON.stringify(beforeDevices)).digest('hex'))

// Preserve issue IDs, links, original scope paths and all dependencies.
export const beforeCloud=beforeDevices.map((row,i)=>{
  const {id,component}=graph.tickets[i]
  const hold=deferredNotice(component)
  const body=hold ? row.body.replace('> Parked for research.', '> **'+hold+'** Parked for research.')
    : senderReview(id,row.body)
  if(body===row.body)return row
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(beforeCloud.filter((row,i)=>row!==beforeDevices[i]).length,9)
assert.equal(links.beforeCloud,createHash('sha256').update(JSON.stringify(beforeCloud)).digest('hex'))

// Link the same fixture used by the offline reader and the formal spec.
// No changes to assignments, priority labels, implementation paths or blockers.
const planRoot=branch+'docs/research/2026-12-15-aiur-v1-component-review/implementation/'
function withFixture(body:string, fixture: NonNullable<ReturnType<typeof routeFixture>>){
  return body+'\n- [ ] ['+fixture.label+']('+planRoot+fixture.href+') '+fixture.check
}
export const beforeDonate=beforeCloud.map((row,i)=>{
  const {id,component}=graph.tickets[i]
  const fixture=Object.hasOwn(routeChecks,id) ? routeFixture(id) : undefined
  if(!fixture && component!=='BO-52')return row
  const body=fixture
    ? withFixture(row.body,fixture)
    : row.body+'\n\n[TUI comes last]('+planRoot+'launch/PRIORITIES.md#tui-comes-last) among eligible components. Ordinary V1 activation rules apply.'
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(beforeDonate.filter((row,i)=>row!==beforeCloud[i]).length,Object.keys(routeChecks).length+3)
assert.equal(links.beforeDonate,createHash('sha256').update(JSON.stringify(beforeDonate)).digest('hex'))

// The owner opened one scoped contribution. Keep the parked filing reproducible.
export const firstDonate=beforeDonate.map(row=>{
  if(row.number!==9061)return row
  const body=row.body.replace("> Parked for research. Requires V1 activation and a named caller.",
    "> [Donate](https://github.com/aiur-team/aiur/tree/v1/components/donate) only. Comment to volunteer. One assigned donor for the local Node retry caller. Require reviewed PR to `v1`. No launches.")
  assert.notEqual(body,row.body)
  checkLength(row.number,body)
  const labels=row.labels.filter(l=>!['human:todo','needs-triage'].includes(l)).concat('donate:open').sort()
  return {...row,body,labels}
})
assert.equal(links.firstDonate,createHash('sha256').update(JSON.stringify(firstDonate)).digest('hex'))

// The original six form a historical receipt, independent of later owner offers.
const initialOffers=new Set([9065,9140,9156,9176,9219,9324])
export const beforePlacement=beforeDonate.map(row=>{
  if(!initialOffers.has(row.number))return row
  const body=row.body.replace("> Parked for research. Requires V1 activation and a named caller.",
    "> [Donate](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md) only. GitHub account required. Announce model before editing. Draft fork PR to `v1`. Agents review only. Human owner decides on this exact head.")
  assert.notEqual(body,row.body)
  checkLength(row.number,body)
  const labels=row.labels.filter(l=>!['human:todo','needs-triage'].includes(l)).concat('donate:open').sort()
  return {...row,body,labels}
})
assert.equal(links.beforePlacement,createHash('sha256').update(JSON.stringify(beforePlacement)).digest('hex'))

// Append to parked briefs only. Never open work by adding a research example.
function appendExamples(prior:typeof beforePlacement, cases:typeof routeChecks){
  const next=prior.map((row,i)=>{
    const fixture=routeFixture(graph.tickets[i].id,cases)
    if(!fixture)return row
    assert(row.body.includes('Parked for research'),'#'+row.number+' active or held outside research')
    const body=withFixture(row.body,fixture)
    checkLength(row.number,body)
    return {...row,body}
  })
  assert.equal(next.filter((row,i)=>row!==prior[i]).length,Object.keys(cases).length)
  return next
}
export const beforeSessions=appendExamples(beforePlacement,placementChecks)
assert.equal(links.beforeSessions,createHash('sha256').update(JSON.stringify(beforeSessions)).digest('hex'))
export const beforeWalkthrough=appendExamples(beforeSessions,sessionChecks)
assert.equal(links.beforeWalkthrough,createHash('sha256').update(JSON.stringify(beforeWalkthrough)).digest('hex'))
// Keep the original scope verbatim. The full counterexample always lives in the
// component and offline guide. On a crowded ticket, link the exact section.
export const beforeStartNotes=beforeWalkthrough.map((row,i)=>{
  const fixtures=walkthroughChecks.map(c=>routeFixture(graph.tickets[i].id,c)).filter(f=>f!==undefined)
  if(!fixtures.length)return row
  assert(row.body.includes('Parked for research'),'#'+row.number+' active or held outside research')
  const full=fixtures.reduce(withFixture,row.body)
  const compact=full.replace(/\]\(https:\/\/[^)]+\)/g,']()')
  const body=compact.split(/\s+/).length<=350 && compact.length<=3000 ? full :
    row.body+'\n\n'+fixtures.map(f=>'['+(f.short??f.label)+']('+planRoot+f.href+')').join(' / ')
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(links.beforeStartNotes,createHash('sha256').update(JSON.stringify(beforeStartNotes)).digest('hex'))

// Keep every previous handoff reproducible. Only the public note preference changes.
export const beforeUpdates=beforeStartNotes.map(row=>{
  if(!initialOffers.has(row.number))return row
  const body=row.body.replace('Announce model before editing.',donationNotice)
  assert.notEqual(body,row.body)
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(links.beforeUpdates,createHash('sha256').update(JSON.stringify(beforeUpdates)).digest('hex'))

// Preserve all prior decisions and active offers. Append acceptance examples
// only to the parked issues that own the relevant behavior.
export const beforeLanding=beforeUpdates.map((row,i)=>{
  const fixture=routeFixture(graph.tickets[i].id,updateChecks)
  if(!fixture)return row
  assert(row.body.includes('Parked for research'),'#'+row.number+' outside research')
  const full=withFixture(row.body,fixture)
  const compact=full.replace(/\]\(https:\/\/[^)]+\)/g,']()')
  const body=compact.split(/\s+/).length<=350 && compact.length<=3000 ? full :
    row.body+'\n\n['+(fixture.short??fixture.label)+']('+planRoot+fixture.href+')'
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(beforeLanding.filter((row,i)=>row!==beforeUpdates[i]).length,Object.keys(updateChecks).length)
assert.equal(links.beforeLanding,createHash('sha256').update(JSON.stringify(beforeLanding)).digest('hex'))

// A full brief already at 350 words keeps its original wording. Link the
// existing simulation instruction to the counterexample instead of clipping it.
function addChecks(prior: typeof beforeLanding, cases: typeof routeChecks){
  const amended=prior.map((row,i)=>{
    const fixture=routeFixture(graph.tickets[i].id,cases)
    if(!fixture)return row
    assert(row.body.includes('Parked for research') && !initialOffers.has(row.number))
    let body=withFixture(row.body,fixture)
    const compact=body.replace(/\]\(https:\/\/[^)]+\)/g,']()')
    if(compact.split(/\s+/).length>350 || compact.length>3000){
      if(fixture.short){
        body=row.body+'\n\n['+fixture.short+']('+planRoot+fixture.href+')'
      }else{
        const marker='Simulate peers.'
        assert.equal(row.body.split(marker).length,2,'#'+row.number+' simulation cue')
        body=row.body.replace(marker,'[Simulate peers]('+planRoot+fixture.href+').')
      }
    }
    checkLength(row.number,body)
    return {...row,body}
  })
  assert.equal(amended.filter((row,i)=>row!==prior[i]).length,Object.keys(cases).length)
  return amended
}
export const beforeProviders=addChecks(beforeLanding,landingChecks)
assert.equal(links.beforeProviders,createHash('sha256').update(JSON.stringify(beforeProviders)).digest('hex'))

export const beforeDestinations=addChecks(beforeProviders,providerChecks)
assert.equal(links.beforeDestinations,createHash('sha256').update(JSON.stringify(beforeDestinations)).digest('hex'))
export const beforeQuarter=addChecks(beforeDestinations,destinationChecks)
assert.equal(links.beforeQuarter,createHash('sha256').update(JSON.stringify(beforeQuarter)).digest('hex'))

// Preserve the whole prior receipt. Only the contribution gate and its labels change.
const scopes=new Set<number>(read('launch/donate-scopes.json').map((x:{issue:number})=>x.issue))
export const beforeSingleFile=beforeQuarter.map(row=>{
  if(!scopes.has(row.number) || initialOffers.has(row.number))return row
  const body=row.body.replace("> Parked for research. Requires V1 activation and a named caller.",
    "> [Donate](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md) only. Check prerequisites. Draft fork PR. Human owner decides.")
  assert.notEqual(body,row.body)
  checkLength(row.number,body)
  const labels=row.labels.filter(l=>!['human:todo','needs-triage'].includes(l)).concat('donate:open').sort()
  return {...row,body,labels}
})
assert.equal(links.beforeSingleFile,createHash('sha256').update(JSON.stringify(beforeSingleFile)).digest('hex'))

// The filing template mentions a companion test even for single-file tasks.
// Match the launch graph and donor helper without changing the actual checks.
export const beforeLanguages=beforeSingleFile.map((row,i)=>{
  if(!scopes.has(row.number) || allowedPaths(graph.tickets[i]).size!==1)return row
  const body=row.body.replace(' and its colocated test.', '. No additional files.')
  assert.notEqual(body,row.body)
  checkLength(row.number,body)
  return {...row,body}
})
assert.equal(links.beforeLanguages,createHash('sha256').update(JSON.stringify(beforeLanguages)).digest('hex'))

// Leave completed GitHub Access filings as delivered. Only open outcomes change.
export const linked=beforeLanguages.map((row,i)=>{
  const {id}=graph.tickets[i]
  if(id!=='V1-02-D' && !id.startsWith('V1-61-'))return row
  const body=runtimeReview(id,row.body)
  checkLength(row.number,body)
  return {...row,body}
})
const linkHash=createHash('sha256').update(JSON.stringify(linked)).digest('hex')
assert.equal(links.previous,reviewHash)
assert.equal(links.branch,'v1')
assert.equal(links.issues,linked.length)
assert.equal(links.sha256,linkHash,'V1 handoff drift. Compare the reviewed scope before changing the receipt.')
console.log('V1 handoff',linked.length,'issue links, SHA-256',linkHash)
if(process.argv.includes('--live')){
  for(let start=0;start<expected.length;start+=30){
    const group=linked.slice(start,start+30)
    const fields=group.map(t=>`i${t.number}:issue(number:${t.number}){number title body state
      assignees(first:1){totalCount} labels(first:20){totalCount nodes{name}}
      blockedBy(first:50){totalCount nodes{number repository{nameWithOwner}}}}`)
    const query='{repository(owner:"aiur-team",name:"aiur"){'+fields.join('\n')+'}}'
    const result=JSON.parse(execFileSync('gh',['api','graphql','-f','query='+query],{encoding:'utf8'}))
    assert(!result.errors)
    for(const t of group){
      const item=result.data.repository['i'+t.number]
      assert(item && item.labels.nodes.length===item.labels.totalCount && item.blockedBy.nodes.length===item.blockedBy.totalCount)
      const actual={number:item.number,title:item.title,body:item.body.replaceAll('\r\n','\n').trim(),
        state:item.state,assignees:item.assignees.totalCount,labels:item.labels.nodes.map(l=>l.name).sort(),
        blockers:item.blockedBy.nodes.map(n=>{assert.equal(n.repository.nameWithOwner,repo);return n.number}).sort((a,b)=>a-b)}
      // Avoid printing potentially private changes when reporting a mismatch.
      for(const key of Object.keys(t)){
        if(scopes.has(t.number)){
          if(key==='assignees')continue
          if(key==='state' || key==='labels'){
            // Project owners can pause, retire and re-rank an offer in GitHub alone.
            const fixed=(labels:string[])=>labels.filter(l=>!/^priority:[1-9]\d?$/.test(l) &&
              !['donate:open','human:todo','needs-triage','hold','blocked','paused'].includes(l))
            assert.deepEqual(fixed(actual.labels),fixed(t.labels),'Scope drift on #'+t.number)
            continue
          }
        }
        assert(JSON.stringify(actual[key])===JSON.stringify(t[key]),'Drift on #'+t.number+' '+key)
      }
    }
  }
  console.log('GitHub matches the V1 handoff including all historical acceptance checks and prerequisites.')
}
console.log('Filing snapshot',expected.length,'issues,',total,'prerequisites, SHA-256',digest)
