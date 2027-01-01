import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { graph, root, read, sources, byId, history, inventory, plan, schedule, filedReuse, reuseGuidance } from './graph.mts'
import {groups,loadOptions,describeLanguage,modes,shapes} from '../../../2026-12-17-reuse-options/reuse.mts'
import {byTicket,modelLink} from '../integration/model.mts'
import {current,githubCases} from '../integration/acceptance.mts'
import {skillTree} from '../integration/skill-tree.mts'
import {note as verificationNote, verificationCue, probes, workflowNote, handoffNote} from '../integration/methods.mts'
import {capacityChecks,harnessChecks,impactNotes,intakeSections,loadExamples} from '../launch/examples.mts'
import {routeFixtures} from '../launch/route-checks.mts'
import {providerNotes,khalaSections} from '../launch/provider-owners.mts'
import {deferredNotice,renderOrder,placeOf} from '../launch/order.mts'
import {displayName, presentation} from './presentation.mjs'
import {guideMarkdown,readGuides} from './guide.mjs'
import {loginProfiles,loginProfilesSpec} from './additions.mjs'
import {catalog,groupGuide,groupLink} from './groups.mts'
const guides=readGuides(root)
const options=loadOptions(join(root,'../../../..'))
const write=process.argv.includes('--write')
const upstream=process.env.V1_SNAPSHOTS
const pins=read('../studies/shell/pins.json')
const anchor='https://github.com/aiur-team/aiur'
const auditRev='9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd'
const levels=['','Skill only','Skill-led','Shared','Code-led','Code']
const oldOwners=read('prior-work.json')
const settings=read('../library/src/catalog.json').audit
const interfaces=read('integration/interfaces.json')
const skills=new Map(skillTree(join(root,'..')).leaves.map(l=>[l.id,l.name]))
const save=(file:string,text:string)=>{
  const path=join(root,file), content=text.replace(/[ \t]+$/gm,'').trimEnd()+'\n'
  assert(content.split('\n').length<=501,file)
  if(existsSync(path) && readFileSync(path,'utf8')===content)return
  assert(write,'regenerate '+file)
  writeFileSync(path,content)
}
const code=(s:string)=>'`'+s.replaceAll('`','')+'`'
const recordRows = (list:any[])=>list.map(t=>JSON.stringify(t)).join(',\n')
const link=(id:string,dir='')=>`[${id}](${dir}${id}.md)`
const issue=(num:number)=>`[#${num}](${anchor}/issues/${num})`
const component=(id:string)=>link(id,'components/')
const order=graph.tickets
const {examples}=loadExamples(root,order)
save('launch/ORDER.md',renderOrder())
save('integration/GROUPS.md',groupGuide())
const counts=(key:string)=>Object.entries(Object.groupBy(sources,s=>s[key]))
  .map(([k,v])=>`${k} × ${v!.length}`).join(' · ')
const refs=new Set<string>()
function citation([name,path,action,lesson]:string[]){
  const repo=Object.keys(pins).find(k=>k.endsWith('/'+name))
  assert(repo && ['Adapt','Reference','Use','Reject'].includes(action) && lesson.trim())
  const match=path.match(/^([^#]+)#L(\d+)(?:-L(\d+))?$/)
  assert(match,path)
  const [,file,start,end=start]=match
  assert(+start>0 && +end>=+start)
  if(upstream){
    const source=execFileSync('git',['-C',join(upstream,name),'show',pins[repo]+':'+file],
      {encoding:'utf8',maxBuffer:10_000_000})
    assert(+end<=source.split(/\n/).length-Number(source.endsWith('\n')),path)
  }
  refs.add(repo+'/'+file)
  return `- **${action}** [${repo} · ${path.replace('#',' ')}](https://github.com/${repo}/blob/${pins[repo]}/${path}) — ${lesson}`
}
if(write)for(const dir of ['components','tickets']) {
  const path=join(root,dir)
  if(!existsSync(path))mkdirSync(path,{recursive:true})
}
const rows:string[]=[]
const renamed=new Map<string,string>()
let maxWords=0
for(const s of sources){
  const id=s.id, a=byId(history,id), t=byId(plan.tickets,id), inv=byId(inventory,id)
  const view=presentation(t,s,settings.find(row=>row.component===t.component).settings)
  const {language, review, alternative}=byId(options,id)
  const bindings=interfaces.filter(row=>row.owner===id)
  assert.deepEqual(bindings.map(row=>row.capability).sort(),[...t.members].sort(),id+' entry points')
  const declarations=bindings.map(row=>{
    const entries=[row,...(row.more??[])].map(port=>code(port.entry)+' · '+port.effect+
      (port.cli?' · '+code(port.cli):''))
    return '- **'+code(row.capability)+'** · '+entries.join(' / ')+'. '+row.reason
  }).join('\n')
  const group=order.filter(r=>r.component===id)
  const upstreams=t.depends_on.map(dep=>byId(sources,dep))
  const existing=oldOwners[id]?.join(', ')
  const context=existing ? `Check [prior work](../OVERLAP.md) (${existing}) first. Reuse any passing behavior. Limit this ticket to the V1 example.` : filedReuse
  const heading=`${id} · ${view.name}`
  const hold=deferredNotice(id)
  const model=hold?'':modelLink(id)
  const original=view.name===t.title?'':'Filed as '+t.title
  if(original)renamed.set(id,heading)
  rows.push(`| [${heading}](components/${id}.md)${original?' · '+original:''}${hold?' · Deferred indefinitely':''} | ${s.level} · ${describeLanguage(language)} | ${a.current} / ${a.ready} | ${group.map(r=>r.tracker?issue(r.tracker):link(r.id,'tickets/')).join(' ')} |`)
  const units=group.map((r,i)=>{
    const [title,file,symbol,design,example]=s.slices[i]
    const deps=r.depends_on.length>8?'[Full coverage list](../components/BO-77.md#v1-77-d)':r.depends_on.map(id=>link(id)).join(', ') || 'None'
    const test=code(example)
    const proof=`[scope and performance rule](../LEAN.md)`
    const ticket=`# ${r.id} — ${r.title}

**Complexity** ${r.complexity} · **Phase hint** ${r.phase} · **Depends on** ${deps}

> ${r.gates.join(' ')}

## Outcome

${design}

## Context and evidence

[${id} · ${t.title}](../components/${id}.md#${r.id.toLowerCase()}) · [Research and existing code](../components/${id}.md#existing-work) · [Contract](../components/${id}.md#interfaces)

## Scope

Only ${code(r.owner_paths[0])} → ${code(symbol)} and its colocated test. ${s.language}.

## Non-goals

No sibling features, speculative abstractions, incidental dependencies, services or extra states. Stop after the example passes.

## Existing owner and reuse target

${context}

## Contract and invariants

${s.owner}

## Refreshable implementation notes

Refresh owner and callers on pickup. Use a fixture for unavailable peers. Stop on conflicting ownership. Follow the ${proof}.

## Acceptance and verification

- [ ] Reproduce ${test}
- [ ] Show the smallest direct alternative and one failure or recovery case. Run affected checks. Distinguish simulated and live evidence.
- [ ] Report surface and cost changes. Keep optimizations only with repeatable measured gains, equivalent results and intact recovery. Provide a reason if timing cannot apply.`
    const words=ticket.split(/\s+/).length
    maxWords=Math.max(maxWords,words)
    assert(words<=350 && ticket.length<=3000 && !ticket.includes('undefined'),r.id)
    // A regenerated specification may never silently rewrite the original filing.
    assert.equal(readFileSync(join(root,'tickets',r.id+'.md'),'utf8').trimEnd(),ticket.trimEnd(),r.id+' filing changed. Use a reviewed amendment.')
    const [outcome,accept]=current(r.id,design+'\n'+example)
      .replace('Two hosts claiming one task → one worker.', 'Two hosts contesting one scope → one grant.')
      .split('\n')
    const boundary=byTicket.get(r.id)!
    const peer='[Review with '+boundary.peer+'](../integration/'+boundary.path+')'
    const verification=verificationNote(r.id).replace('/aiur-verify',
      '[/aiur-verify](../integration/VERIFICATION.md#one-procedure-for-any-repository)')
    const studies=probes[r.id]?.map(path=>'['+path.split('.')[0]+'](../../../2026-12-17-reuse-options/probes/'+path+')')
    const evidence=studies?'Prior experiments · '+studies.join(' · ')+'\n\n':''
    const workflow=workflowNote(r.id)
    const handoff=handoffNote(r.id)
    const harness=harnessChecks[r.id] ? '\n\n[Trust boundary](../integration/HARNESS.md) · '+harnessChecks[r.id] : ''
    const phase=intakeSections[r.id]
    const registry=id==='BO-24' ? '\n\n[Registry check](../launch/MODEL-REGISTRY.md#implementation-scope) · '+byId(examples,id).cases[r.id].join(' ') : ''
    const voice=id==='BO-74' ? '\n\n[Voice Adapters fixture](../integration/VOICE.md) · '+byId(examples,id).cases[r.id].join(' ') : ''
    const prompt=phase ? '\n\n[Prompt example · '+phase+'](../integration/INTAKE.md#'+phase.toLowerCase()+') · '+byId(examples,id).cases[r.id].join(' ') : ''
    const exampleNote=routeFixtures(r.id).map(f=>'\n\n['+f.label+'](../'+f.href+') '+f.check).join('')
    const position=placeOf(r.id)
    return `### ${r.id}

**${title}** · ${r.kind} · ${code(r.owner_paths[0])} → ${code(symbol)}

${r.tracker?issue(r.tracker)+' · '+code('node docs/v1.mts '+r.tracker)+' · ':''}[Decision](#design) · [Interface](#interfaces) · ${peer} · [Original filing](../tickets/${r.id}.md)${model}

[${position.summary}](../launch/ORDER.md#${position.anchor})${hold?'':' · [Select the active role](../launch/ROLES.md)'}

${outcome}${prompt}${harness}${voice}${registry}

**Check** ${code(accept)}${exampleNote}${boundary.change?'\n\n**Boundary check** · '+boundary.check:''}${capacityChecks[r.id]?'\n\n[Capacity check](../integration/HOST-CAPACITY.md#ticket-checks) · '+capacityChecks[r.id]:''}${githubCases[r.id]?'\n\n[GitHub freshness](../integration/FRESHNESS.md) · '+githubCases[r.id]:''}

${verification?'**[Verification choice](../integration/ASSURANCE.md)** · '+verification+'\n\n':''}${evidence}${workflow?'**[Loops and graphs](../integration/LOOPS.md)** · '+workflow+'\n\n':''}${handoff?'**[Handoff](../integration/HANDOFFS.md)** · '+handoff+'\n\n':''}${r.depends_on.length?'Needs '+r.depends_on.map(k=>'['+k+']('+byId(order,k).component+'.md#'+k.toLowerCase()+')').join(' · '):'Independent first example.'}`
  })
  const ownership=upstreams.length ? upstreams.map(dep=>'- ['+dep.id+' · '+displayName(byId(plan.tickets,dep.id))+']('+dep.id+'.md#interfaces)').join('\n') : 'No prerequisite component. Keep the first example local.'
  const integrations=id==='BO-77' ? 'The final report collects consumer proofs from '+upstreams.map(u=>link(u.id)).join(', ')+'. Narrow pilots take only their declared cases.' : ownership
  const publicView = id==='BO-29' || id==='BO-40'
    ? '\n\n[Public contributor view]('+anchor+'/blob/v1/docs/spec/public-build-queue.md) · '+(id==='BO-29'
      ? 'Publish the ranked tickets and hold reasons for outside contributors. Keep machine allocation and account data private.'
      : 'Show the dependency waves, open prerequisites and conflicts behind each public ticket. Keep blocked work visible.')
    : ''
  save('components/'+id+'.md',`# ${heading}

${groupLink(id)}${original?original+' · ':''}[All components](../README.md) · [Original brief](../../${inv.proposal}) · [Earlier research](../../${inv.study}) · [Scope rule](../LEAN.md)${model}

${hold?'**'+hold+'** Research only. Proposed':'**Proposed V1 design.** Read one linked ticket. Ship through the'} [Aiur package wrapper](../requirements.md#component-packages) for ${code(t.component)}. [Consumer checks](${anchor}/blob/v1/docs/research/2026-12-26-component-packaging/README.md#what-a-clean-consumer-must-establish). Both [implementation options](../../../2026-12-17-reuse-options/guide/${groups[Math.floor((Number(id.slice(3))-1)/13)]}.md#${id.toLowerCase()}) await operator review.

## Outcome

${view.summary} ${view.example}${view.providers?'\n\n**Planned providers**\n\n'+view.providers.map(p=>'- **'+p.name+'** — '+p.use).join('\n'):''}${publicView}

**Proposed skill** · ${code(skills.get(id)!)} · [Skill directory](../integration/SKILLS.md)

${guideMarkdown(guides.get(id))}

[Decision](#design) · [Interfaces](#interfaces) · [Implementation units](#implementation-units) · [Test scenarios](#test-scenarios) · [Owner review](../REVIEW.md)

## Design

${verificationCue(id,'design')}

**${modes[review.mode]}** · ${review.start}

**${shapes[review.shape]}** · ${review.division.replace(review.peer,link(review.peer))}

**When to reconsider** · ${review.change}

**${s.level}/5 · ${levels[s.level]} · ${describeLanguage(language)}.** ${language.why}

**Dependency impact.** ${language.deps}${language.test?'\n\n**Shell check.** '+language.test+' [Measured limits and scope](../../studies/shell/selection.md).':''}

**Invariant** · ${view.operation}${language.bash==='Primary'||language.bash==='Operation'?' The Bash proposal needs reviewed scope for executable files before implementation.':''}

${s.choice}${id==='BO-24'?'\n\n[Registration, priority and Smart allocation](../launch/MODEL-REGISTRY.md) · [Account setup and handoff](BO-79.md) · [Five account skills](../additions/login-profiles/SKILLS.md)':''}${id==='BO-15'?' See [when to ask, what waits and how to tune preferences](../integration/REQUEST.md).':''}

**Boundary.** ${language.boundary ?? s.boundary ?? s.owner}${id==='BO-26'?'\n\n[Workspace retention](../integration/RETENTION.md) · [Settings](../integration/RETENTION.md#proposed-settings) · [Tests for #9158 and #9159](../integration/RETENTION.md#build-order-and-disproof). Use one plan for closing and missed work.':''}

${providerNotes[id] ? '**Provider boundary** · '+providerNotes[id]+' [Routes and evidence](../launch/PROVIDERS.md) · [Claude App Server](../launch/AIUR-CLAUDE.md)\n\n' : ''}${khalaSections[id] ? '[Khala consumer check](../integration/KHALA.md#'+khalaSections[id]+') · [Upgrade sequence](../integration/KHALA.md#upgrade-sequence)\n\n' : ''}## Existing work
${/\bpython\d*\b|\.py\b|analytics\/experiment-stats/i.test([a.works,a.usage,a.gap,a.reuse,a.verification,s.migration,...a.evidence].join(' ')) ? '\n**V0 evidence only.** Preserve behavior and fixtures. V1 uses TypeScript for this logic. Legacy executables and their prerequisites stay outside V1.\n' : ''}
**[V0 reuse guide](../launch/V0-REUSE.md${['BO-15','BO-47','BO-48','BO-58','BO-59','BO-60'].includes(id)?'#dashboard':''})** · ${code('node docs/v1.mts reuse '+id)}. Inspect a relevant example before rebuilding. The source commands and migration notes below describe the [audited V0 checkout](${anchor}/tree/${auditRev}). Keep V0 outside the V1 worktree.

| Integrated implementation | Standalone readiness | Earlier recommendation | Remaining / full | Confidence |
| --- | --- | --- | --- | --- |
| ${a.current} | ${a.ready} | ${a.approach} | ${a.effort} / ${a.full} | ${a.confidence} |

${a.works}${id==='BO-74'?'\n\n[Voice provider audit](../integration/VOICE.md) · This rating covers the original ElevenLabs path. V0 also had separate two-way voice adapters. The proposed OpenAI Realtime comparison uses recorded fixtures only.':''}

${s.runtimeReview ? 'The original command, gaps and migration notes are archived in the [V0 assessment](../../audit/'+(id==='BO-61'?'60-78':'01-19')+'.json). Reuse the saved examples under the current design above.' : `**Existing example.** ${a.usage}

**Gap.** ${a.gap}

**Reuse.** ${a.reuse} ${reuseGuidance(context)} ${oldOwners[id]?.map(issue).join(' · ')??''}

**Earlier transition idea.** ${s.migration}`}

**Audit limits.** ${a.verification}

${a.evidence.map(path=>`- [${code(path)}](${anchor}/blob/${auditRev}/${path})`).join('\n')}

## Prior art

**Additional option** · [${alternative.candidate}](${alternative.source}) · ${code(alternative.channel)}. ${alternative.advice}

**Adoption risk** · ${alternative.risk} [Distribution evidence and gaps](../../../2026-12-17-reuse-options/REGISTRY.md#${id.toLowerCase()}).

${s.references.map(citation).join('\n')}

[License and import rules](../LICENSES.md) · No third-party source copy proposed.

## Interfaces

${['BO-01','BO-15'].includes(id)?'[Assigned symbols and examples](../launch/SURFACES.md#'+(id==='BO-01'?'agent-runner':'request')+') · Check the ticket before treating a proposed interface as an assigned export.\n\n':''}${declarations}${id==='BO-24'?'\n- **'+code('login-profiles')+'** · '+code('/aiur-login')+' · [optional local actions](BO-79.md#interfaces). Verify the effective account for a new chat. A handoff never moves an active run.':''}${id==='BO-63'?'\n\n**Optional login skills** · [Model Registry](BO-24.md#interfaces) [account skills](BO-79.md#interfaces) can select an account for '+code('/artifact-bridge')+' or two for '+code('/artifact-sync')+'. This component owns each approved read or write. [Copy as new and lost replies](../additions/login-profiles/CONTRACT.md#artifact-actions) require separate provider support. A caller can supply an authorized account directly.':''}

Use the [declaration rules](../integration/INTERFACES.md#discovery-and-composition) for selected bindings. ${id==='BO-24'?'Supply approved routes directly. No global CLI, hosted registry or running factory is required.':'A direct consumer needs no global CLI, service or registry.'}

Proposed operation sketch. Keep only the fields needed by the selected case. Treat authority checks as mandatory for effects.

\`\`\`text
${s.contract.replaceAll('. ','.\n')}
\`\`\`

${['BO-10','BO-77'].includes(id)?'[Match an approved check](../integration/VERIFICATION.md#match-the-approved-check) · [Project example](../integration/VERIFICATION.md#a-downstream-example)\n\n':''}${['BO-01','BO-07','BO-08','BO-09','BO-16','BO-17','BO-19','BO-32','BO-37','BO-39'].includes(id)?'[Evidence fields and second-machine example](../integration/COORDINATION.md#reading-the-operation-sketches) · Supply only the relevant facts. A preview never grants permission to launch.\n\n':''}${impactNotes[id]?'**[Ticket impact proposal](../integration/IMPACT.md#one-stateless-calculation)** · '+impactNotes[id]+'\n\n':''}**Inputs for the complete consumer proof** · The dependency links describe evidence required for this plan. They do not require installing every peer. Earlier units use reviewed fixtures.

${integrations}

## Implementation units

Read the assigned unit and its current brief. Keep changes within the ticket's approved scope. A component design, example or prerequisite never commissions another implementation.${['BO-05','BO-33','BO-61','BO-62','BO-77'].includes(id)?' The [A/B/C/D test](../../benchmark/ABCD.md) is a separate, unapproved study. Ordinary verification never starts it.':''}

${units.join('\n\n')}

## Test scenarios

**Small example** · ${review.scenario}

**What to measure** · ${review.measure}

${a.test}

## Data and assets

Use the identifiers, version and examples above with isolated synthetic records. [Earlier acceptance cases](../../${inv.proposal}) are regression candidates. A missing device, consumer or permission leaves that case unverified.

## Evidence to produce

Record the exact input and revision, output or refusal, a replay after failure, elapsed time and any new surface. Apply [the evidence rule](../LEAN.md). Do not infer delivery from exit status.

## Risks

${s.failure}

${s.runtimeReview?.risk ?? '**Original risk.** '+a.risk}

## Open questions

${s.probe}

**Estimate sensitivity.** ${s.runtimeReview?.estimate ?? a.estimate}${id==='BO-24'?' See the [combined registry estimate](../launch/MODEL-REGISTRY.md#effort) before budgeting registration or account workflows.':''} [Estimation method](../../ROADMAP.md#estimates). The original estimate covers the audited scope. A narrower proof can end earlier.`)
}
import {renderView} from './view.mts'
// Keep additions discoverable without changing the dated graph, order or filing receipt.
const accountGuide='['+loginProfiles.title+'](components/'+loginProfiles.id+'.md)'
const registry='[BO-24 · Model Registry](components/BO-24.md#design)'
save('components/'+loginProfiles.id+'.md',loginProfilesSpec())
const reviewList=['# Review one component', '',
  'Start with [Agent Runner](components/BO-01.md#design), [Request](components/BO-15.md#design) or [Message Delivery](components/BO-50.md#design). Use '+code('node docs/v1.mts review BO-01')+' for the short version. Substitute a component or issue number. No install or network is needed.', '',
  'Follow the caller, the proposed boundary and what would reverse the decision. Record the selected operation, owner, acceptable dependency or in-house choice, evidence and revisit condition in its spec. Review only the prerequisite operation actually needed. Leave the other options open.', '',
  'A review grants no implementation or experiment approval. Build an approved change once. The [four-way demo](../benchmark/ABCD.md) stays on hold until separately requested and signed off. Each example in the spec is a possible local check, never a scheduled comparison.', '',
  '[How to judge the choices](REVIEW-NOTES.md) · [All tickets](README.md#directory) · [Alternative packages and effort](../../2026-12-17-reuse-options/REPORT.md) · [Build order](launch/ORDER.md) · [Dependency waves](validation.md)', '',
  '## Who supplies the behavior', '',
  ...Object.entries(modes).map(([key,meaning])=>'- **'+key+' · '+options.filter(o=>o.review.mode===key).length+'** · '+meaning+'.'), '',
  'These are defaults for one useful operation after approval. An Aiur-owned rule may be an existing function or a skill. Every delivered component keeps its own small package. A nearby owner marks a boundary to review and adds no prerequisite.', '']
for(const [shape,title] of Object.entries(shapes)){
  const selected=options.filter(o=>o.review.shape===shape)
  reviewList.push('## '+title+' · '+selected.length,'',
    '| Component and design | First approach | Overlap | Proposed starting point |',
    '| --- | --- | --- | --- |')
  for(const {id,review} of selected){
    const other=review.peer
    const label=(key:string)=>'['+key+' · '+displayName(byId(inventory,key))+'](components/'+key+'.md#design)'
    reviewList.push('| '+label(id)+' | '+review.mode+' | '+label(other)+' | '+(deferredNotice(id)||review.start)+' |')
  }
  reviewList.push('')
}
reviewList.push('## Optional account workflows','',registry+' includes '+accountGuide+'. '+
  'Use '+code('node docs/v1.mts review '+loginProfiles.id)+' for the four parked briefs. They share one package and add no pilot dependency.')
save('REVIEW.md',reviewList.join('\n'))
const {tickets,...meta}=graph
save('graph.json',JSON.stringify(meta).slice(0,-1)+',\n"tickets":[\n'+recordRows(order)+'\n]}\n')
save('review.html',renderView(graph,renamed))
const waves=Array.from({length:graph.critical_path.length},(_,i)=>order.filter(r=>r.phase===i+1))
const mapped=order.filter(t=>t.tracker).length
const edges=order.flatMap(t=>t.depends_on).length
const references=sources.flatMap(s=>s.references).length
const asRange=(rows:any[])=>rows.map(t=>link(t.id,'tickets/')).join(' ')
save('validation.md',`# Planning checks

[Review offline](review.html) · [Graph](graph.json) · [Method and gates](decisions.md) · [Back to the directory](README.md)

**Frozen planning snapshot.** ${order.length} distinct outcomes, ${edges} prerequisite edges, ${graph.product_features.length} product features and ${graph.workstreams.length} lanes. ${mapped} tracker mappings in this snapshot. Refer to GitHub for current facts. No execution approval or queue rank.

## Structural waves

| Wave | Width | Tickets |
| --- | ---: | --- |
${waves.map((rows,i)=>`| ${i+1} | ${rows.length} | ${asRange(rows)} |`).join('\n')}

One longest chain by edge count is ${graph.critical_path.map(id=>link(id,'tickets/')).join(' → ')}. It ends in the **full coverage report**. An optional watch, a phone or another late consumer never blocks a narrower pilot. Every terminal proof reports the scope actually verified.

The graph, receipt and offline review keep one row per ticket to simplify diffs. Each generator keeps the corresponding template together. These planning files are never installed by a component.

## Capacity sensitivity

| Workers | Illustrative completion units |
| ---: | ---: |
${[1,4,8,16,order.length].map(n=>`| ${n} | ${schedule(n)} |`).join('\n')}

A deterministic list schedule starts the lowest priority number, wave and ID among eligible items. Complexity 1, 2 and 3 weigh 1, 2 and 4 nominal units. These are scheduling sensitivities, **never engineering estimates**. Unlimited eligible workers isolate dependency waits. Smaller pools add capacity waits. Real slots, external service access, review, rejected scope, failures, holds and verified progress are unknown. No automatic dispatch follows from a wave.

## Checks

- 78 stable IDs, 113 unique capabilities, one research row and one audit per component. ${references} references to ${refs.size} distinct upstream paths. Pinned line checks use the optional snapshot directory.
- Every path is scoped and unique, one feature per ticket, no cycles, no dangling or unreachable tickets. All ${order.length} outcomes lead to ${graph.capstone}. Sibling operations consume the reviewed example and write disjoint files. A changed common surface forces replanning.
- Each packet is limited to 350 words and 3,000 characters. Longest packet here is ${maxWords} words. The fixture, owner, proposed scope, adverse case and performance rule travel with the issue. The [evidence checker](tools/proof.mts) has independent negative controls.
- Review caught an attempt identity arriving after workspace preparation, missing unticketed usage settlement, paired trials reaching independent inference and a gateway envelope restricted to one operation. Revised BO-01, 05, 22, 25, 37, 38, 61, 62 and 64. BO-15 now has a scoped read and fake client ports.
- [Overlap analysis](OVERLAP.md) qualifies reuse. [Historical findings](../audit/README.md) own availability and effort. Planned acceptance scenarios have not run against a V1 implementation.
`)
save('README.md',`# Aiur V1 implementation research

**[Review one decision](REVIEW.md)** or open the current component spec on [the V1 branch](https://github.com/aiur-team/aiur/tree/v1). It defines intent. A live issue bounds the authorized work. Use the [reviewed brief](../../../../V1.md) and try a native capability first. The filed packets are historical. The plan grants no implementation, experiment or dispatch approval.

[From a prompt to a result](integration/INTAKE.md) · [Trust and review](integration/HARNESS.md) · [Ticket and incident review](integration/README.md) · [Parallel work and recovery](integration/HANDOFFS.md) · [Build order](launch/ORDER.md) · [Sequencing rationale](decisions.md) · [Requirements](requirements.md) · [Review rule](LEAN.md) · [Ticket states](STATE.md) · [Storage](STORAGE.md) · [Overlap](OVERLAP.md) · [Licenses](LICENSES.md) · [Validation](validation.md) · [Offline review](review.html)

## Directory

[Browse ${catalog.length} groups](integration/GROUPS.md) to find a tool. Open its specification for the scope of one job. Each group has a common overview. Keep its tools independently selectable.

**${sources.length} research components, 114 current capabilities.** ${registry} includes ${accountGuide}. Its [${loginProfiles.tickets.length} account briefs](components/${loginProfiles.id}.md#implementation-units) sit outside the filed tickets. The older BO-79 link opens that section of the plan. Use ${code('node docs/v1.mts model-registry')} to start.

[Khala and Aiur](integration/KHALA.md) · [Provider routes](launch/PROVIDERS.md) · [Standalone Claude App Server](launch/AIUR-CLAUDE.md) · [Neon via OpenRouter #9354](https://github.com/aiur-team/aiur/issues/9354). The companion package and parked follow-up leave the original filing counts unchanged.

### Original launch plan

[Language choices and dependency comparisons](../../2026-12-17-reuse-options/REPORT.md) · [Bash experiment](../studies/shell/selection.md)

${order.length} bounded outcomes · ${mapped} issue mappings · 78 proposals · 113 capabilities · ${references} prior-art references. **Classification describes the preferred first path.** Reuse and mixed designs may retain existing Rust. A native or skill trial can end with evidence alone. Delivery requires the [Aiur package wrapper](requirements.md#component-packages) for each component.

Original filing · ${counts('mode')}

Determinism runs from 1 (skill only) through 2 (skill-led), 3 (shared), 4 (code-led) to 5 (code). A code-owned invariant can be enforced by a native operation. The number does not prescribe a package, complexity or amount of code.

| Component and evidence | Level and proposed implementation | Existing / standalone | Tickets |
| --- | --- | --- | --- |
${rows.join('\n')}

## Filing and verification

The [GitHub filing snapshot](tracker.json) binds the [reviewed packets](https://github.com/aiur-team/aiur/tree/8896816273ef8c9b016bc11a3ba8d80a8e1c9640/docs/research/2026-12-15-aiur-v1-component-review/implementation/tickets) to real issue numbers. Relative links were expanded to that revision. On 16 December 2026 a read-only comparison matched 285 open, unassigned, parked issues with six labels each and all 383 native prerequisites. This preserves research-only scope. There was no daemon receipt, live Aiur collection registration or queue change. See [intake limitations](decisions.md#intake-and-exceptions).

The [V1 handoff](integration/issue-links.json) binds each issue to the matching specification heading on ${code('v1')} and a local lookup. The original packet remains a filing record. Use [V1.md](../../../../V1.md) to start a clean checkout and keep the site aligned.

Run ${code('node tools/receipt.mts')} to check the original filing, [acceptance supplement](integration/README.md) and current handoff locally. Add ${code('--live')} for a read-only comparison of GitHub titles, bodies, labels, assignments, state and blocker sets. Investigate drift. A legitimate operator edit can postdate the snapshot. Never overwrite it.

[The paired checkout trial](CHECKOUT-TRIAL.md) shows how to evaluate a proposed optimization. The optional [browser test](tools/test-view.mjs) belongs in the separate publication checkout on ${code('main')}. Run ${code('node tools/test-view.mjs ../../../..')} from this directory there with website Playwright and Chromium installed.

## Reproduce the pack

The [account workflow record](additions/login-profiles/component.json) extends BO-24. Keep its parked briefs and BO-79 links outside the dated graph.

Run with Node 24 in this directory. No installation needed. Use `+code('node tools/proof.mts --test')+` for the optimization review controls and `+code('node tools/pack.mts')+` to check the generated files. Set `+code('V1_SNAPSHOTS')+` to a directory of Git repositories named by the final segment of each [upstream pin](../studies/shell/pins.json) for offline path and line verification. Run `+code('node tools/pack.mts --write')+` to refresh views from the [sources](sources/), [audit](../audit/), [baseline](../plan.json) and optional tracker receipt. Preserve filed packets by revision. The [typed graph](graph.json) is derived. Open review.html in a local checkout to use search and the critical path.
`)
for(const [path,entries] of [['tickets',order],['components',[...sources,loginProfiles]]] as const)
  assert.deepEqual(readdirSync(join(root,path)).filter(file=>file.endsWith('.md')).sort(),
    entries.map(row=>row.id+'.md').sort(),path+' directory mismatch')
console.log({components:sources.length,annexes:[loginProfiles.id],packets:order.length,edges,waves:waves.map(w=>w.length),maxWords,references,mapped})
