import assert from 'node:assert/strict'
import './skills.mts'
import './learning/review.mts'
import './steering/review.mts'
import {gaps} from './learning/coverage.mts'
import {features,feedback,hasFeedback,hostExamples,retentionChecks} from './acceptance.mts'
import {join} from 'node:path'
import {readFileSync, writeFileSync} from 'node:fs'
import {groups,histories,cases,rows,byTicket,affected,historical,changed,peers,count,repo,evidence,dir,checkHistoricalSources} from './model.mts'

// The publication checkout also has the original V0 evidence files.
if(!process.argv.includes('--plan'))checkHistoricalSources()

const save=(path:string,lines:string[])=>{
  const text=lines.join('\n').trim()+'\n'
  assert(text.split('\n').length<=500 && !/ +$/m.test(text),path)
  if(process.argv.includes('--write'))writeFileSync(join(dir,path),text)
  else assert(readFileSync(join(dir,path),'utf8')===text,'Regenerate '+path+' with check.mts --write')
}
const ticket=(id:string)=>'['+id+']('+byTicket.get(id).path+')'
const casesFor=(cs:any[])=>cs.map(c=>'['+c.key+'](../history/'+c.file+'.md#'+c.key.toLowerCase()+')').join(' ')
const caseName={
  lifecycle:'Ticket lifecycle, approvals and holds',
  budget:'GitHub budget and dashboard availability',
  landing:'Review, queue and landing',
  ogm:'Open Game Maker integration and delivery',
  stability:'Reliability, restart and fleet operation',
  structure:'Size, shared surfaces and configuration',
  operator:'Manual work, automation and evidence',
  integration:'Cross-product integration and delivery'
}
assert.deepEqual(histories,Object.keys(caseName).sort())
for(const group of groups){
  const unit=rows.filter(r=>r.group===group)
  const text=['# Ticket review · components '+group,'',
    '[Review index](../README.md) · [Coordination](../COORDINATION.md) · [API budget](../BUDGET.md) · [Interface map](../INTERFACES.md) · [Batch diagnosis](../BISECT.md)','',
    'Use the check only within the named packet. For owner cases show the relevant guarantee. For consumer cases inject the upstream result and show the safe reaction. A single example can prove multiple cases. Peers are fixtures, never implicit dependencies. The issue carries current scope. Original packets preserve the filing baseline.','']
  for(const r of unit){
    const {id,ticket:t}=r
    text.push('### '+id,'[#'+t.tracker+' · '+t.title+']('+repo+'/issues/'+t.tracker+') · [Packet](../../tickets/'+id+'.md) · [Peer '+r.peer+'](../../components/'+r.peer+'.md)','',
      r.finding,'','**'+(r.change?'Added check':'Retained boundary')+'** — '+r.check,'')
    if(r.direct.length || r.indirect.length)text.push([r.direct.length?'Own '+casesFor(r.direct):'',r.indirect.length?'Consume '+casesFor(r.indirect):''].filter(Boolean).join(' · '),'')
  }
  save('reviews/'+group+'.md',text)
}
for(const file of histories){
  const text=['# '+caseName[file],'','[Review index](../README.md) · [Coordination](../COORDINATION.md) · [Viewer budget](../BUDGET.md)','',
    'Each entry translates historical evidence into a proposed test. The owner proves its part once. Consumers inject the documented condition at their own boundary. These are overlapping cases, including proposals and preservation tests. Counts cannot establish incident frequency or successful remediation.','']
  for(const c of cases.filter(c=>c.file===file)){
    const snapshot=c.source.includes('/OGM-THROUGHPUT.md#')?'74f515af8855056f825913fcbbf8620170935d5c':
      file==='ogm'?'03f587bb093a104f14cf1f46ca3bc4070962b426':evidence
    const source=c.source.startsWith('#')?repo+(c.source==='#8650'?'/pull/':'/issues/')+c.source.slice(1):repo+'/blob/'+snapshot+'/docs/research/'+c.source
    const link=(id:string)=>ticket(id).replace('](','](../')
    text.push('### '+c.key,'','[Evidence '+(c.source.startsWith('#')?c.source:c.source.split('#').at(-1))+']('+source+') · Owner '+link(c.direct)+' · Affected '+c.indirect.map(link).join(' '),'',c.failure,'','**Replay** — '+c.proof,'')
  }
  save('history/'+file+'.md',text)
}

const ogm=cases.filter(c=>c.file==='ogm')
const ogmTickets=new Set(ogm.flatMap(c=>[c.direct,...c.indirect]))
const extra=rows.filter(r=>!r.affected && gaps.has(r.id)).length
for (const id of [...feedback.keys(),...hostExamples.keys(),...retentionChecks.keys()]) assert(byTicket.has(id),id)
const supplemented=rows.filter(r=>r.affected || gaps.has(r.id) || features.has(r.id) || hasFeedback(r.id) || hostExamples.has(r.id) || retentionChecks.has(r.id)).length
// Check published anchors and issue links without prescribing paragraph order.
const examples=readFileSync(join(dir,'learning/FEATURES.md'),'utf8').split(/^### /m)
for (const [id,[anchor]] of features){
  const section=examples.find(s=>s.split('\n')[0].trim().toLowerCase().replaceAll(' ','-')===anchor)
  assert(section?.includes(repo+'/issues/'+byTicket.get(id).ticket.tracker+')'),id+' example link')
}
save('README.md',[
  '# Ticket and incident review','',
  '**16 December 2026** · [Implementation index](../README.md) · [Small change rule](../LEAN.md) · [Architecture](../decisions.md)','',
  '[V0 comparison and operator checks](OPERATOR-OUTCOMES.md) · [What does one component need?](INDEPENDENT.md) Distinguish the inputs for a single useful task from the dependencies of its full integration test.','',
  '[Local and hosted gateways](DESTINATIONS.md) · [100 tickets with and without an executor](GATEWAY-STUDY.md) · [Provider evidence](GATEWAY-STUDY.md#provider-evidence)','',
  'Start with the assigned issue. Use one test in its own scope and fake the missing peers. This review changes the acceptance criteria for coordinated work. It adds no services, tickets, dispatch gates, build prerequisites or runtime code. Native behavior that passes still wins.','',
  '[Khala and Aiur](KHALA.md) · [Recorded listener and mapper comparison](khala-results.json) · [Reproduce](KHALA.md#reproduce-the-review)','',
  '[Finish open changes](LANDING.md) covers capacity, PR ownership, queue pressure and safe landing with or without a native queue. The [overlap cases](OGM-FLOW.md) still apply.','',
  '## Decisions that change the first build','',
  '1. [Direct delegation](../decisions.md#the-smallest-useful-run) remains independent of the tracker. Follow the [current pilot order](../launch/PILOT.md). Before coordinated use, check '+['V1-01-A','V1-03-A','V1-07-A','V1-09-A'].map(ticket).join(', ')+' with one shared test story. Distinguish ticket incarnation, current holder generation, separately authorized child attempts, durable starts and actual liveness. A reservation alone proves no start.',
  '2. [Coordination](COORDINATION.md) keeps Open, Active and Done. Give Paused and Blocked separate visible filters and independent, simultaneous causes. '+ticket('V1-09-B')+' reconciles explicit controls. '+ticket('V1-07-B')+' refuses unsafe tracker edits. Unknown authority prevents new affected work. Reproduce the [offline counterexamples](REPLAY.md) before attempting the first coordinated run.',
  '3. [Viewer cost](BUDGET.md) has two independent tests. Navigation causes no upstream work, even indirectly. Background work stays within a shared quota through restart and failover. '+ticket('V1-02-C')+' covers budgets, '+ticket('V1-17-B')+' covers freshness and takeover, '+ticket('V1-77-C')+' compares live-poller simulations. [Synthetic controls](METER.md) test the measurement method only.',
  '4. [Interface map](INTERFACES.md) covers all 113 capabilities. '+ticket('V1-04-A')+' declares opt-in bindings. '+ticket('V1-45-A')+' checks composition. Cross-check the [96 archived uses and ten stories](USES.md). An entry in this map is never a requirement to ship an unused wrapper.',
  '5. Try a supervised, unticketed handoff once '+ticket('V1-01-D')+' passes. Before coordinated self-build repeat '+ticket('V1-09-D')+' with a lost host. '+ticket('V1-77-D')+' records wider fleet evidence. No live two-host proof, cost reduction or provider guarantee is claimed.','',
  '6. [Select one queue or protected PR](QUEUE-PROVIDERS.md) per target. Keep [GitHub support](QUEUE.md). [Compare services and speculative windows](QUEUE-RESEARCH.md) before adding a dependency. '+ticket('V1-11-D')+' keeps the comparison in the observer fixture. Run `node queue-comparison.mts` and `node queue-window.mts` for the offline timing and cost models.','',
  '7. [Bisect a failing batch](BISECT.md) only with exact membership, a healthy base and a reproducible failure. Leave writes to the selected protected path. Recheck the remaining changes together. Run `node batch-check.mts` for the synthetic controls.','',
  '8. [Review a factory change](OPTIMIZE.md#start-with-a-factory-request) once with `aiur-improve`. For measured delays Analytics supplies a frozen digest. The checkpoint and Optimize consult the same component skill. Compare a setting or a missing capability before asking the user. Run `node optimize-study.mts` to reproduce a case where no Request is warranted.','',
  '9. [Choose one skill branch](SKILLS.md) for the current request. Follow a link only when its question remains open. Run `node skills.mts` to check the hierarchy.', '',
  '10. [Revisit a decision](learning/README.md) when its evidence changes. The [second pass](learning/AUDIT.md) identifies which future regressions need a new example. Keep checks at the owning component.', '',
  '11. [Ask without waiting](REQUEST.md) when a safe provisional result can ship. Only the affected decision can hold work. Reuse one correction after merge and tune preferences within a single project area.','',
  '12. [Let the project guide judgment](STEERING.md). The [component review](steering/README.md) shows which operations can use advice and which remain fixed. Compare [two embedding hosts](EMBEDDED.md) before adding shared abstractions.','',
  '13. [Retire old workspaces](RETENTION.md). Compare the [V0 report and sweep](RETENTION.md#report-versus-actual-selection) before building the [V1 settings](RETENTION.md#proposed-settings) and recovery tests.','',
  '14. [Keep agents working while builds queue](HOST-CAPACITY.md). Check the [original requests and V0 broker](GATEWAYS.md). [Choose which build to slow](IMPACT.md) and test whether a light operation still fits. Check the real execution environment before advertising limits.','',
  '15. [Choose a check](ASSURANCE.md) against an independent requirement and use a [bounded repair](LOOPS.md) only where feedback helps. [Replay the tool dependencies](../../../2026-12-17-reuse-options/probes/GRAPHS.md) before adopting a second loop or a new recovery store.','',
  '## Follow-up on decisions that can change','',
  'The [follow-up](learning/AUDIT.md) adds one example each to '+gaps.size+' parked issues. Of these, '+(gaps.size-extra)+' already had a supplement and '+extra+' received their first. Across both passes **'+(affected.length+extra)+'** of '+rows.length+' issues have additional acceptance criteria. No prerequisites changed.','',
  'The [future feature examples](learning/FEATURES.md#four-acceptance-examples) cover '+features.size+' existing issues. They test legitimate alternatives alongside real violations. Across all passes **'+supplemented+'** issues have supplements. The original launch scope stays fixed.','',
  '## Original peer review','',
  'All '+rows.length+' packets across '+count(rows)+' components received a peer review. **'+changed.length+'** need an additional assertion. **'+historical.length+'** have a direct or indirect historical case. The groups overlap. Their union is **'+affected.length+'** issues across '+count(affected)+' components. The other '+(rows.length-affected.length)+' had no change in that pass and have a documented boundary check. No empty case list is proof that a component is risk-free.','',
  '| Review | Tickets | Added checks | With historical cases | Either |',
  '| --- | ---: | ---: | ---: | ---: |',
  ...groups.map(g=>{
    const group=rows.filter(r=>r.group===g)
    return '| [BO-'+g+'](reviews/'+g+'.md) | '+group.length+' | '+group.filter(r=>r.change).length+' | '+group.filter(r=>r.direct.length+r.indirect.length).length+' | '+group.filter(r=>r.affected).length+' |'
  }),'',
  '## Historical evidence','',
  'The [December 16 Open Game Maker audit](OGM-THROUGHPUT.md) checks the branch backlog and all 49 red periods. The [earlier report](OGM.md) recounts 427 failed workflows in a different window. Their ['+ogm.length+' regression cases](history/ogm.md) cover '+ogmTickets.size+' tickets. Bound starts, preserve repair capacity and verify the exact candidate before diagnosing a failed batch.','',
  'The '+cases.length+' cases below link one accountable owner each and '+peers+' indirect consumer relationships. They include observed defects, earlier repairs, interrupted plans, measurements and unverified design risks. Related observations can share an incident. Each test has one local responsibility per affected issue. Related tests can share one fixture. Preserve the original incident context when interpreting counts.','',
  '| Evidence and proposed tests | Cases | Owners | Other affected tickets |',
  '| --- | ---: | ---: | ---: |',
  ...histories.map(f=>{
    const cs=cases.filter(c=>c.file===f),direct=new Set(cs.map(c=>c.direct))
    return '| ['+caseName[f]+'](history/'+f+'.md) | '+cs.length+' | '+direct.size+' | '+new Set(cs.flatMap(c=>c.indirect).filter(id=>!direct.has(id))).size+' |'
  }),'',
  '## Evidence and maintenance','',
  'Six parallel reviews each covered thirteen components. The historical pass covered the eleven retrospective themes, follow-up investigations, committed integration studies and selected primary issues. The OGM cases point to the [pinned follow-up](OGM.md). Earlier spans point to the [audited revision]('+repo+'/tree/'+evidence+'/docs/research) or an explicit issue or PR. An indirect link names a contract under test. It grants no permission to implement the peer, add a dependency or expand a write set.','',
  'On 16 December 2026 a guarded description update linked the affected issues to their exact review sections. The [supplement receipt](publication.json) records the normalized SHA-256 over all 285 entries after a complete GitHub readback. Titles, six labels per issue, open state, zero assignments and 383 native dependencies matched the original snapshot. No work was activated.','',
  'Keep the original [filing receipt](../tracker.json) intact. The review and history JSON files own this dated assessment. Later operator changes in GitHub take precedence. Do not replay a checklist over newer work.','',
  'Use the [current V1 handoff](issue-links.json) for the active spec links. The [branch guide](../../../../../V1.md) distinguishes the clean planning checkout from the publication checkout. Use `node check.mts --plan` for the standalone checks. The full audit on `main` also opens the archived evidence behind the citations.','',
  'From this directory on Node 24 run `node check.mts --plan`, `node surfaces.mts` and `node uses.mts`. Append `--write` to regenerate the Markdown from its source. Only the separate publication checkout runs `node check.mts` without `--plan`. Run `node meter.mts` and `node replay.mts` for the synthetic cost controls and isolated Git experiment. The latter needs Git and child processes. `node ../tools/receipt.mts --live` reads the authorized GitHub tracker to detect drift.','',
  'Still unresolved are the cost and permissions of real conditional storage, provider lookup after an ambiguous acceptance, the atomic boundary of external effects, full egress coverage, and acceptable observation age under measured load. Fail the affected guarantee closed until independently verified.'
])
console.log(rows.length,'reviews,',changed.length,'changes,',cases.length,'cases,',peers,'indirect links,',affected.length,'initially affected,',supplemented,'including follow-ups')
