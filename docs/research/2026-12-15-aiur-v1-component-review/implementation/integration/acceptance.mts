// Render the dated addition to a filed issue. No tracker writes.
import assert from 'node:assert/strict'
import {byTicket,repo} from './model.mts'
import {byId, sources, visualGate, read} from '../tools/graph.mts'
import {gaps} from './learning/coverage.mts'
const first='0d6af619227bd8b5ed8d431a585abd48656e7936'
// Reconcile the filed sentence in the three active views. Older digests still verify verbatim.
const clarifications: Record<string,[string,string]> = read('integration/clarifications.json')
const freshness: Record<string,[string,string]> = read('integration/freshness-clarifications.json')
export const githubCases: Record<string,string> = read('integration/github-cases.json')
for(const id of Object.keys(freshness))assert(githubCases[id],id+' needs a GitHub example')
for(const [id,fixture] of Object.entries(githubCases)){
  assert(byTicket.has(id) && fixture.length>40 && fixture.length<=240 && !fixture.includes('\n'),id)
}
export function throughFreshness(id:string, text:string, includeFreshness=true){
  const pair=includeFreshness ? freshness[id] ?? clarifications[id] : clarifications[id]
  if(!pair)return text
  const [filed,review]=pair
  assert(filed && review && filed!==review && text.split(filed).length===2,id+' changed since the review')
  return text.replace(filed,()=>review)
}
// Apply the same sender decision to the current spec, local brief and issue.
// Historical receipts still replay the exact wording before this review.
const notices=byId(sources,'BO-66')
export function senderReview(id:string, text:string){
  if(!id.startsWith('V1-66-'))return text
  const {outcomes,checks,scope}=notices.senderReview
  const [, , , outcome, check]=notices.slices['ABC'.indexOf(id.slice(-1))]
  function replace(original:string, replacement:string){
    assert.equal(text.split(original).length,2,id+' sender scope drift')
    text=text.replace(original,()=>replacement)
  }
  if(outcomes[id])replace(outcome,outcomes[id])
  if(checks[id])replace(check,checks[id])
  // The rendered spec supplies only the outcome and test. Briefs include the filed scope.
  if(text.includes('## Scope')){
    replace(notices.language+'.',scope)
    replace(notices.owner,notices.boundary)
  }
  return text
}

// Keep the filed packets byte-for-byte. Use the same amendment for the current
// design, scoped pickup brief and open tracker entries.
export function runtimeReview(id:string, text:string){
  const [,component,part]=id.split('-')
  const source=byId(sources,'BO-'+component)
  const changes=source.runtimeReview
  if(!changes)return text
  const [, , , outcome, check]=source.slices['ABCD'.indexOf(part)]
  function replace(before:string,after?:string){
    if(!after)return
    assert.equal(text.split(before).length,2,id+' runtime scope drift')
    text=text.replace(before,()=>after)
  }
  replace(outcome,changes.outcomes[part])
  replace(check,changes.checks?.[part])
  if(text.includes('## Scope'))replace(source.language+'.',changes.scope)
  return text
}

// #10800 tells an answer to one revision from its replacement. Only the active views change.
// The filing and the receipts keep the earlier sentence.
const replacement=[
  'R leaves the open list only after its owner confirms the matching Command.',
  'A revision of R leaves the open list only after its owner confirms the matching Command or a newer current revision of R. A replacement creates no decision. An answered revision keeps its Command, which never removes a newer one. A missing row alone proves no replacement. Missing coverage, conflicting copies or a silent owner leaves a gap.'
]
function replacementReview(id:string, text:string){
  if(id!=='V1-36-D')return text
  const [filed,review]=replacement
  assert.equal(text.split(filed).length,2,id+' replacement wording drift')
  return text.replace(filed,()=>review)
}

export function current(id:string, text:string, includeFreshness=true){
  return replacementReview(id,runtimeReview(id,senderReview(id,throughFreshness(id,text,includeFreshness))))
}
const batch='637080fbe2af28cf8e1e4cfc10710d01adc0b2ae'
const queueReview='331aa653b30c5ddbd6d601dabc0ebba734ce2745'
const throughputReview='ba4455b285a5479983b82e66cce4d859f8be1c87'
const comparisonReview='2bfdd74d311d40299f71fb1a7c5dd6efb0125a1d'
const improvementReview='fea2bf6db8d76b8768d83d91099162bf88da384e'
const sharingReview='12da5ca0eefa7fd95f22eb4cc17cf6f67ddaa808'
const hierarchyReview='8f559419fb8753ba79b6d0b5d38099119b33e909'
const hierarchy=new Set(['01-B','41-A','42-A','42-B'].map(s=>'V1-'+s))
const improvement=new Set(['19-C','33-D','42-C','62-A','62-C'].map(s=>'V1-'+s))
const queueUpdate=new Set(['03-C','06-A','10-C','11-A','11-B','11-D','34-B'].map(s=>'V1-'+s))

function beforeLearning(id:string,original:string){
  const row=byTicket.get(id)
  if(!row.affected)return original
  const history=row.direct.length+row.indirect.length
  const proof=history?'Check only this slice of the linked cases. Simulate peers.':'Keep peer checks local.'
  const ogm=[...row.direct,...row.indirect].filter(c=>c.file==='ogm')
  const throughput=ogm.some(c=>c.source.includes('/OGM-THROUGHPUT.md#'))
  const compare=id==='V1-11-D'
  const previous=throughput?throughputReview:ogm.length?queueReview:queueUpdate.has(id)?batch:first
  const design=id==='V1-42-B'||id==='V1-62-A'
  const shared=design||id==='V1-41-A'||id==='V1-19-C'
  const priorReview=improvement.has(id)?improvementReview:compare?comparisonReview:previous
  const pinned=hierarchy.has(id)?hierarchyReview:shared?sharingReview:priorReview
  const base=repo+'/blob/'+pinned+'/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/'
  const focus=ogm.length?' · '+ogm.map(c=>c.key).join(', '):''
  const anchor='[Boundary check'+(history?' and '+history+' case'+(history===1?'':'s'):'')+focus+']('+base+row.path+')'
  const comparison=compare?' Compare [GitHub alone, GitHub with Aiur advice and combined builds]('+base+'QUEUE.md) in fixtures only. Keep per-PR evidence and one landing authority.':''
  const example=hierarchy.has(id)?' Check the [skill hierarchy]('+base+'SKILLS.md#verify-this-design).':shared?' Apply the [guidance removal test]('+base+'INTERFACES.md#sharing-guidance).':
    improvement.has(id)?' Use the [shared improvement example]('+base+'OPTIMIZE.md#ticket-checks).':''
  const updated=original
    .replace('No sibling features, speculative abstractions, incidental dependencies, services or extra states. Stop after the example passes.',
      'No sibling features, extra dependencies, services or states. Stop after verification.')
    .replace('Reuse any passing behavior. Limit this ticket to the V1 example.','Reuse passing behavior.')
    .replace('Refresh owner and callers on pickup. Use a fixture for unavailable peers. Stop on conflicting ownership. Follow the [scope and performance rule]',
      'Recheck callers. Stop on ownership conflict. Follow the [scope rule]')
    .replace('Show the smallest direct alternative and one failure or recovery case. Run affected checks. Distinguish simulated and live evidence.',
      (row.change?row.check+'\n- [ ] ':'')+anchor+'. '+proof+comparison+example+' Compare the direct path. Mark simulations.')
    .replace('Report surface and cost changes. Keep optimizations only with repeatable measured gains, equivalent results and intact recovery. Provide a reason if timing cannot apply.',
      'Report cost and surface changes. Require repeatable gains, equal results and intact recovery for optimization. Explain missing timing.')
    .replace('Two hosts claiming one task → one worker.', 'Two hosts contesting one scope → one grant.')
  const compact=updated.replace(/\]\(https:\/\/[^)]+\)/g,']()')
  assert(updated.includes(anchor) && updated.includes('Parked for research.'),id)
  assert(compact.split(/\s+/).length<=350 && compact.length<=3000,id+' length '+compact.length)
  return updated
}

const learningReview='eda187bc7a491fbc6e4dc42ede46a21e1ee28b81'
const featureReview='0aa6be7c626ba2f6291f3dc507b854374527cc17'
export const features=new Map([
  ['V1-08-A',['intake','Propose a new local filter without a launch ID. Distinguish a related write action from a duplicate filter.']],
  ['V1-12-D',['code-health','Allow three paths and similar helpers with different semantics. Only the forbidden import introduces a violation.']],
  ['V1-14-B',['review-policy','Repeat a nonbinding suggestion. Require no dismissal or approval for it. Keep an independent blocking finding effective.']],
  ['V1-19-C',['improvement-checkpoint','Two needless delays and one mirror yield one rule review. No new wait or policy edit.']]
])
const link=(sha:string)=>repo+'/blob/'+sha+'/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/learning/'

const decisionReview='f1fa5daaa8493ca2b5e5dc1344c48a6aa0e1a023'
const decisionGuide=repo+'/blob/'+decisionReview+'/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/REQUEST.md'
export const feedback=new Map([
  ['V1-08-D','Replay a changed Command after merge from two hosts. Reuse one linked correction and keep Done.'],
  ['V1-09-B','Reconstruct only the required hold on another machine. An optional Request never blocks.'],
  ['V1-15-A','Skip a trivial choice. Persist an optional default or the required effect, reason and responder.'],
  ['V1-15-B','A provisional choice is no Command. Accept one authorized late answer for the current revision.'],
  ['V1-15-C','Distinguish provisional from approved. Show exactly what waits or ships.'],
  ['V1-15-D','Same answer after delivery creates nothing. Replay a changed answer through intake once.'],
  ['V1-19-B','Continue independent steps. Refuse a required effect even if the caller marked the question optional.'],
  ['V1-21-A','Apply a confirmed preference only for its user, project and area within policy. Demonstrate reset.'],
  ['V1-21-C','Recover the current preference and its source after reconnect. Retain required reviews.'],
  ['V1-33-D','Count bulk approval once. Separate saved waits from rework.'],
  ['V1-62-A','Repeated approvals suggest fewer interruptions. Corrections suggest earlier scoped previews. Never infer authorization.'],
  ['V1-62-C','Accept, narrow and reset one preference. Preserve other areas and mandatory review.'],
  ['V1-78-B','Without an Executor, ship safe authorized defaults. Keep a human-only decision reserved.']
])
export const hasFeedback=(id:string)=>feedback.has(id)||byTicket.get(id)?.ticket.gates.includes(visualGate)

const hostReview='1874b92167736753919f2ee59cd5448d792f4101'
const map=repo+'/blob/'+hostReview+'/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/steering/README.md#'
export const hostExamples=new Map([
  ['V1-01-B','Distinguish a suggested guide from one actually supplied on resume. Continue without optional advice.'],
  ['V1-05-A','Freeze the host rubric before comparing clips. Preserve abstentions and unrated work.'],
  ['V1-15-C','Expose the revision and wait status in accessible text. A change to a data attribute alone fails.'],
  ['V1-19-D','Resume after a visitor comment. Keep it separate from project instructions and approval.'],
  ['V1-21-A','Change a product style note. Keep both projects’ enforced bounds unchanged.'],
  ['V1-41-D','Upgrade and roll back without rewriting a local product guide.'],
  ['V1-42-B','Reject cross-game guide matches.'],
  ['V1-58-D','Partial views stay partial. Two products can reuse a ticket number without sharing selection.'],
  ['V1-60-A','Preserve drafts on false or unknown send outcomes.'],
  ['V1-77-C','Compare a game and a newsroom using one artifact. Allow different wording. Refuse an extra write.']
])

export const revision='8615702ef6990535376655d2cb16dca3589f6565'
const retentionStudy=repo+'/blob/'+revision+'/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/RETENTION.md#build-order-and-disproof'
export const retentionChecks=new Map([
  ['V1-18-C','Race scheduled and pressure triggers. Reserve one retention pass per due host.'],
  ['V1-21-A','Show the effective retention policy and its source. Switching to report must stop the next move or purge.'],
  ['V1-26-C','Use the same plan for report and apply, including size pressure. Recheck closure, ownership and saved outputs before each change.'],
  ['V1-26-D','Recover once after a lost staging reply. Restore to an unused path. Measure freed bytes separately from moves.'],
  ['V1-28-B','Report disk pressure per volume. A stale sample cannot confirm reclaimed space. Pressure grants no cleanup permission.']
])

export function reviewed(id:string,original:string){
  let body=beforeLearning(id,original)
  const r=gaps.get(id)
  if(r)body+='\n- [ ] '+r.check+' [Replay]('+link(learningReview)+'AUDIT.md#'+r.id.toLowerCase()+')'
  const change=features.get(id)
  if(change)body+='\n- [ ] '+change[1]+' [Example]('+link(featureReview)+'FEATURES.md#'+change[0]+')'
  const check=feedback.get(id)
  if(check)body+='\n- [ ] '+check+' [Decision]('+decisionGuide+')'
  if(body.includes(visualGate))body=body.replace(visualGate,visualGate.replace('safe defaults','[safe defaults]('+decisionGuide+')'))
  const host=hostExamples.get(id)
  if(host)body+='\n- [ ] '+host+' [Boundary]('+map+byTicket.get(id).ticket.component.toLowerCase()+')'
  const maintenance=retentionChecks.get(id)
  if(maintenance)body+='\n- [ ] '+maintenance+' [Retention]('+retentionStudy+')'
  if(!r && !change && !hasFeedback(id) && !host && !maintenance)return body
  const compact=body.replace(/\]\(https:\/\/[^)]+\)/g,']()')
  assert(compact.split(/\s+/).length<=350 && compact.length<=3000,id+' length '+compact.length)
  return body
}
