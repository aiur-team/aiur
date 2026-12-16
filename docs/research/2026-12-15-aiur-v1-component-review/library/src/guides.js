import {trialLink} from './home/factories.js';
import {pureSkills} from './pure-skills.js';
import {standaloneGuide,bindStandalone} from './standalone.js';
import {skillMap} from './skill-map.js';
import {storage,bindStorage,knowledge} from './research.js';
const issues='https://github.com/aiur-team/aiur/issues/';
const stages=[
 ['Contracts','Identify each machine, instance and project. Load only the selected project settings, with standalone single-project defaults.','machine-directory configuration shared-contracts','Confirm identity on every response and preserve existing single-project launches.'],
 ['Durable ownership','Acquire a repository-scoped claim before work starts. Treat an explicit assignment separately from the expiring claim. Verify the current generation before publishing.','work-claims github-access work-overlap-check','A1, A5, A6 · Compete for one repository, isolate a peer and transfer ownership explicitly.'],
 ['Gateways and remote control','Discover and enroll peers, verify the receiver, enforce scoped grants and make retried writes safe. Keep CLI, TUI and dashboard operations consistent.','gateway-control gateway-permissions machine-directory cli tui','G1–G10 · Exercise the real PC and NUC, including denials and an unreachable peer.'],
 ['One machine, several projects','Keep queues, workflow, configuration and workspaces separate. Share a single machine limit. Pause, reload or hand off one repository in isolation.','project-runtime host-capacity workspace-manager configuration','A2, A3, A8 · Test two busy repositories and a restart while workers are running.'],
 ['Scheduling and shared priorities','Apply machine limits first, then urgent work and relative shares. Lend unused slots. Converge after offline edits, respect human changes and remember fleet pauses.','scheduler work-placement shared-priorities host-capacity incident-alerts','A4, A7, A11, A12 · Check spare capacity, stable sorting, targeted pause and offline return.'],
 ['Delegation and decisions','Transfer a ticket through its owner record. Route one decision to one handler. Preserve the original Executor test and add the same delegation with no resident supervisor.','work-claims event-listeners executor-fallback attention-inbox request-service review-policy','A9, G8 · The receiving machine runs and reviews once under the same approval policy.'],
 ['Project-first dashboard','Open Build by project and feature. Put Gateways and Workflows in collapsed filters. Show remote workers, queues, owners, last contact and the exact scope of a control.','dashboard fleet-view build-activity-board gateway-control phone-app','A10 · Confirm a disconnected machine stays visible with last-known rows and age. Check the terminal and mobile views too.'],
 ['Live acceptance','Rehearse on isolated instances. Then test an approved two-machine deployment against OGM Core plus a second project. Capture revisions, claims, run IDs, queue snapshots and UI evidence.','fleet-verification consumer-tests run-snapshots delivery-analytics direct-agent-benchmark','A1–A12 and G1–G10 · Attach results to the original proof tickets. Keep optional database cases separate.']
];
const checks=[
 ['A1','For 30 minutes, dispatch from PC and NUC against OGM Core. Verify zero duplicate starts from both run journals.'],
 ['A2','Host a second repository in the same daemon. Pause or reload it without disturbing the first.'],
 ['A3','Saturate both queues. Never exceed the machine or project caps.'],
 ['A4','Lower-priority work uses spare slots and yields the next available slot to higher priority work.'],
 ['A5','Lose each gateway in turn. The other continues its own work. Test a database outage separately if using that profile.'],
 ['A6','The original goal preserves an offline assignment until transfer. Today a GitHub claim can expire. Test explicit pins separately from reclaiming unpinned tickets. Reject stale publication.'],
 ['A7','After offline edits converge on one order, watch for reversals for 30 minutes. Human edits take precedence.'],
 ['A8','Restart with worker preservation and verify each existing run survives once. Only historical evidence was available.'],
 ['A9','Exercise the original NUC Executor handoff to PC and PC review. Repeat with listeners and policy, preserving required human decisions.'],
 ['A10','Load the dashboard with one unreachable peer and see its stale status and age.'],
 ['A11','Pause a single gateway, then all gateways. Verify scope.'],
 ['A12','A peer that missed the fleet pause returns paused before admitting new work.'],
 ['G1','Distinguish registration, reachability and last contact for both machines.'],
 ['G2','Discover a peer over the private network and register one manually without discovery.'],
 ['G3','A targeted read reaches the intended, verified gateway.'],
 ['G4','The receiver authorizes and records an allowed remote change.'],
 ['G5','Refuse out-of-scope changes and attempts to grant oneself more authority.'],
 ['G6','Show remote agents and ticket owners. Keep offline and idle distinct.'],
 ['G7','Fail promptly when unreachable, leaving nothing queued. Loopback evidence alone is insufficient.'],
 ['G8','Preserve delegated ownership when commands cannot reach the owner.'],
 ['G9','Existing local commands and instance-targeted scripts continue to work.'],
 ['G10','Reject and audit attempts to grant remote permissions to the caller or another peer.']
];
const topics={
 fleet:[['rollout','Rollout status','pulse'],['mapping','Milestone map','layers'],['listeners','Listener flow','bolt'],['proof','Live acceptance','check'],['storage','State research','data']],
 guide:[['start','Agent discovery','search'],['native','Native support','plug'],['benchmark','Speed benchmark','gauge'],['release','Release checks','shield'],['knowledge','Obsidian pilot','notes'],['standalone','Standalone use','layout'],['skill-routes','Skill routes','branch'],['pure-skills','Pure skills','spark']]
};
const idset=str=>str.split(' ').filter(Boolean);
const owners=(d,i)=>new Set([...idset(stages[i][2]),...d.tickets.filter(t=>Number(t.code[0])===i).map(t=>t.owner)]);
export function contextLinks(x,d){
 const out=[];
 const add=(url,label)=>out.push('<a class="chosen" href="#'+url+'">'+label+'</a>');
 for(const [key,owners] of Object.entries(d.measurement.routes)){
  if(owners.includes(x.id)||d.groups.some(g=>owners.includes(g.id)&&g.members.includes(x.id)))add('design/'+key,{'meta-improve':'Meta-improve',analytics:'Analytics',experiments:'Experiments'}[key]);
 }
 if(['configuration','shared-contracts','cli','tui','dashboard','mcp-server','aiur-sdk','web-api-host'].includes(x.id))add('design/contributions','Shared pattern');
 if(['dashboard','request-widget','request-service','artifact-bridge','ui-kit','documentation-site','event-listeners'].includes(x.id))add('design/dashboard-review','Visual review');
 if(['dashboard','build-order','build-order-renderer','build-activity-board'].includes(x.id))add('design/build-slices','Design ticket · BO-48.1');
 if(['group-workflow','workflow-packs','workflow-engine','request','group-testing','pr-evidence-check','artifact-bridge'].includes(x.id))add('design/workflows','Example workflows');
 if(['work-claims','group-gateway','group-runner','group-workflow','group-queue','fleet-view','gateway-control','agent-runner','run-snapshots','request-service','github-access','event-journal'].includes(x.id))add('fleet/storage','State research');
 if(['research-spike','group-intake','related-work-search','request-service','documentation-site'].includes(x.id))add('guide/knowledge','Obsidian pilot');
 if(d.authority.some(a=>a.id===x.id||x.members?.some(m=>m.id===a.id)))add('consolidation/owners','Ownership audit');
 if(['provider-selection','quota-monitor','capacity-forecast','configuration'].includes(x.id))add('design/smart','Smart mode');
 if(['configuration','provider-selection','shared-contracts','project-setup'].includes(x.id))add('design/config-cascade','Settings cascade');
 stages.forEach((s,i)=>{if(owners(d,i).has(x.id))add('fleet/m'+i,'M'+i+' · '+s[0])});
 if(['ticket-reconciler','executor-fallback','event-listeners','event-journal','agent-runner','waits-and-recovery','request-service'].includes(x.id))add('fleet/listeners','Listener flow');
 if(['skill-directory','workflow-audit','documentation-site'].includes(x.id))add('guide/start','Agent discovery');
 if(x.legacySkill||['skill-directory','agent-skills','skill-sync','work-claims','ticket-rules','agent-roles'].includes(x.id))add('guide/skill-routes','Skill routes');
 if(['capability-routing','artifact-bridge','message-delivery','provider-adapters','workflow-engine','workflow-packs','agent-runner','khala-backend','skill-directory'].includes(x.id))add('guide/native','Native support');
 return out.length?'<section class="bodySec"><h3>In the plan</h3><div class="wrap">'+out.join('')+'</div></section>':'';
}
export function guides(page,{d,plan:catalogPlan,lookup,esc,link,$,notify}){
 const ag=page==='guide',b=d.base,plan=b+'docs/plans/2026-11-06-multi-project-gateways',research=b+'docs/research/',dec=research+'product-decisions.md';
 const heading=ag?'Agent guide':'Fleet plan';
 const toc=(ag?[0,5,6,7,4,1,2,3]:[0,4,1,2,3]).map(i=>topics[page][i]).map(([k,n,i])=>'<a class="cat" href="#'+page+'/'+k+'">'+icon(i,17)+n+'</a>').join('');
 $('#sidebar').innerHTML='<div class="sideHead">'+heading+'</div>'+toc;
 $('#banner').innerHTML='<h1>'+heading+'</h1><p>'+(ag?'Use the quickest path to a verified result.':'Multiple repositories and machines, with one view of the work.')+'</p>';
 const chips=ids=>'<div class="wrap">'+idset(ids).map(k=>catalogPlan.owner.get(k)?.proposedName?catalogPlan.owner.get(k):lookup.get(k)).map(x=>'<a class="chosen" href="#components/'+x.id+'">'+esc(x.proposedName||x.name)+'</a>').join('')+'</div>';
 const refs=(...ar)=>'<div class="wrap">'+ar.map(([l,r])=>link(l,r)).join('')+'</div>';
 const block=(i,h,body)=>{let [id,title,ic]=topics[page][i];return '<section id="'+id+'"><div class="mini">'+icon(ic,18)+title+'</div><h2>'+h+'</h2>'+body+'</section>'};
 const p=t=>'<p>'+t+'</p>', line=(a,t)=>'<p><strong>'+a+'</strong> '+t+'</p>';
 const details=(t,body)=>'<details><summary>'+t+'</summary>'+body+'</details>';
 const issue=(n,t)=>[t+' #'+n,issues+n];
 const box=$('#content');
 const issueRow=t=>'<div class="task"><span><a href="'+issues+t.n+'" target="_blank" rel="noopener">MPG-'+t.code+' · #'+t.n+'</a>'+(t.research?'<a href="'+issues+t.research+'" target="_blank" rel="noopener">Research #'+t.research+'</a>':'')+'</span><div>'+esc(t.name)+'<div><a href="#components/'+t.owner+'">'+esc(lookup.get(t.owner).name)+'</a>'+([7666,7667,7669].includes(t.n)?' · Open proof':'')+'</div></div></div>';
 const milestone=([name,desc,ids,test],i)=>{
   const rows=d.tickets.filter(t=>+t.code[0]===i);
   return '<article class="milestone" id="m'+i+'"><h3><span>M'+i+'</span>'+name+'</h3>'+p(desc)+chips([...owners(d,i)].join(' '))+p(test)+details('Mapped work · '+rows.length+' tickets',rows.map(issueRow).join(''))+'</article>'
 };
 const list=rows=>rows.map(([n,t])=>'<div class="criterion"><b>'+n+'</b><div>'+t+'</div></div>').join('');
 const fleet=()=>block(0,'Finish the rollout across both machines',
 p('A <strong>gateway</strong> is a machine that can run Aiur instances. A project is one repository’s settings, queue and workspaces. One gateway can host several projects, and two gateways can work on the same repository. No permanent leader is required.')+
 '<div class="callout"><b>86 of 89 original issues closed</b>'+p('Three live proofs remain open. The December 10 record covers the PC alone. It does not establish safe shared dispatch, two busy projects or real peer control.')+
 refs(issue(7666,'Ownership'),issue(7667,'Remote control'),issue(7669,'Combined rollout'))+'</div>'+
 line('V1 allocation preview.','Set a fleet-wide share of machine time and a separate weekly share for each provider account. Keep both distinct from queue priority and urgent ordering. Test the policy without contacting a machine.')+
 refs(['Try the split','#build-order/BO-29/allocation/budget'],['Fleet kickoff','#build-order/BO-01/handoff/kickoff'])+
 line('Resolve the database dependency.','The rollout plan favors independent machines with GitHub ownership. The actual setting defaults to off. Current automatic capability matching still documents a shared database. Keep explicit ownership and local work functional while building and proving a database-free placement path. Hold contested jobs when authority is unknown.')+
 line('Finish the shared view.','The reconciled API combines peer reports, yet the gateway screen still has a placeholder for agents and local queues. Use the same readings in Build, CLI and TUI. Keep the last report and its age when a machine goes offline.')+
 chips('machine-gateway project-runtime work-placement fleet-view')+
 refs(issue(8484,'Rollout'),['Dec 10 evidence',research+'MPG-701-evidence.md#L23-L36'],['Approved direction',dec+'#L89-L112'],['Placement prerequisite',b+'website/docs-app/reference/cli-gateways.md#L179-L200'],['Gateway UI',b+'src/lib/aiur_web/live/gateway_live.ex#L82-L94'],issue(8758,'All gateways')))+
 storage({d,block,p,line,details,refs,chips,chooser})+
 block(1,'Eight milestones mapped to the catalog',
 p('All 47 work items and 42 research tickets have a suggested component owner. Open a milestone’s ticket list for the original issue and paired research. Ownership here describes a design boundary and assigns nobody on GitHub.')+
 refs(['Original plan',plan+'.md#L418-L436'],['Issue map',plan+'/issue-map.md'],['Build filters',dec+'#L199-L206'],issue(8574,'Enrollment'),issue(8050,'Effort shares'),issue(9023,'Weighted slots'),issue(9026,'Placement'),issue(9031,'Fleet capacity'))+stages.map(milestone).join(''))+
 block(2,'Let a dependency event start the next job',
 p('Aiur already dispatches without a dedicated Executor session. The current agent trigger usually files a GitHub issue and announces it. A filed ticket proves intake only. Gas City’s orders provide a useful precedent for running simple actions without an agent.')+
 line('Observe.','A change merges in OGM Core. Both machines see it. Match the repository, rule and event ID, then recheck prerequisites and any active owner. A timer reconciles missed events from the durable source.')+
 line('Act once.','Use a simple operation if possible. Otherwise wake an existing owner or start a bounded, ticketless Agent Runner job. A shared effect needs an atomic claim or a single assigned listener. A disconnected peer never justifies guessing who owns work.')+
 line('Follow the result.','Save the final message, terminal status and evidence. Reconcile uncertain delivery before retrying. Limit retries, spend and event depth. Ignore self-generated repeats. Only verified results release dependent work.')+
 line('Offer a command center.','One optional Executor can drive several projects from a supported agent session. It plans, delegates and steers through existing operations. Let it disconnect without pausing listeners. On resume, reconstruct the status from receipts. Keep one claim even when both paths request the same work.')+
 line('Escalate selectively.','Put a single unresolved case in the inbox after the retry budget expires. The optional Executor diagnoses unusual failures. Request brings a question to the user or an authorized Executor. Their Command tells the agent how to proceed. Unrelated work continues.')+
 line('Improve the factory.','Group recurring failures. Search for existing work, test a proposed repair against a direct agent and run normal review. Do not let a listener approve its own policy change.')+
 chips('event-listeners work-claims agent-runner ticket-reconciler executor-fallback attention-inbox request-service')+
 refs(['Executor role',b+'website/docs-app/concepts/executor.md#L3-L15'],['Agent triggers',b+'website/docs-app/concepts/conversations.md#L320-L351'],['Current callback',b+'src/lib/aiur/application/project_children.ex#L46-L61'],['Gas City orders',research+'2026-12-03-yegge-factory/gascity.md#L64-L69']))+
 block(3,'What would count as finished',
 p('Use dedicated test instances, starting on PC. The revised shared target is OGM Core. Add another repository to one host and use the same build on both machines. Keep personal daemons outside the test. Verify that OGM consumes the new components and accepts the resulting work before retiring old paths.')+
 details('Project and ownership checks · A1–A12',list(checks.slice(0,12)))+
 details('Gateway and command checks · G1–G10',list(checks.slice(12)))+
 details('Optional database profile · A13–A14',list([['A13','Test boot while the optional store is unavailable. Hold work whose owner cannot be established.'],['A14','Restart that store during active work. Check recovery and lease continuity without duplicate runs.']])+p('The optional shared store is on hold. Record these cases separately and leave them unverified unless that profile actually runs.'))+
 line('Also test the new boundaries.','Replay one event on two machines with no Executor. Lose a receipt, exhaust one retry budget and reconnect a paused peer. Require one useful result or one surfaced exception, zero duplicate workers, no silent lost work and time at least as good as direct parallel agents.')+
 refs(['Revised target',dec+'#L165-L176'],['Original checks',plan+'.md#L143-L164'],['Additional cases',research+'MPG-701.md#L215-L216'],issue(5974,'Multi-instance proof'),issue(7844,'Ownership alerts')));
 const native=[
  ['Claude to Claude','Use native messaging','Confirm the exact receiving session is listed and authorized. Cross-machine messages reach the other machine through Remote Control. Check the sender’s connection too if a reply is required. Do not add Khala to a working direct path.','message-delivery provider-adapters'],
  ['Different account or model','Use an authorized Khala route','When the two sessions have no shared native route, check that both can use an approved Khala conversation with the intended audience. A channel can wake more participants than a direct message. Require a reply tied to the request before treating work as accepted.','khala-backend khala-frontend message-delivery'],
  ['No reply yet','Check the original delivery','A remote session may be offline with a message queued. Reuse the original request ID and check evidence. An unknown result stays unresolved. Send via a second route only when the first definitely did not send and policy allows it. An explicit denial stops the action.','message-delivery event-journal'],
  ['Parallel workflow','Use native execution where the gates match','Let a provider run independent steps when supported. For example, run API and UI checks together. Start integration with another model only once both pass. Save completed outputs and retry only an unfinished step after checking side effects. Preserve the same approvals. Keep provider-only code explicit when it cannot be translated.','workflow-engine workflow-packs agent-runner'],
  ['Artifact available','Read the artifact directly','If this agent already has an authorized artifact tool, use it. Check the identity and revision. Do not launch another session to relay a read the agent can perform itself.','skill-directory artifact-bridge'],
  ['Artifact unavailable','Delegate a scoped read','An authorized helper can retrieve an artifact for an agent without direct access. Return only the requested result and revision. Confirm authority for any write and verify its outcome before retrying. Stop if access is denied.','artifact-bridge research-spike']
 ];
 const chooser=(id,label,choices)=>'<label class="picker">'+label+'<select id="'+id+'">'+choices.map(([t],i)=>'<option value="'+i+'">'+esc(t)+'</option>').join('')+'</select>'+icon('down',16)+'</label><div class="response" id="'+id+'Result" aria-live="polite"></div>';
 const pure=ag&&pureSkills({d,plan:catalogPlan,block,details,refs,esc,p,line});
 const routes=ag&&skillMap({d,plan:catalogPlan,block,chooser,p,line,details,refs,esc});
 const scopePrompt=[
  'Please reconstruct the scope we agreed on for Aiur workflows. This is a read-only research task. Leave all repositories, tickets, labels and running instances unchanged.',
  'Start in aiur-team/aiur with epic #8294, research #8296, docs/research/2026-11-29-native-workflow-interoperability.md, website/docs-app/concepts/workflows.md and docs/research/artifacts/2026-12-08-workflow-per-request.md (also check docs/component-library-review if needed). Follow the issue tree, merged and open PRs, tests, Claude artifacts, OGM research and dashboard prototypes. Look for newer decisions and superseded designs. Cite dates, revisions, issues and file lines.',
  'Separate the current per-ticket engine, the per-request product experience in OGM and the intended cross-model equivalent of Claude Dynamic Workflows. What did I approve, what did agents propose, what shipped, and what remains unclear? Check graph creation, fan-out, joins, shared outputs, Request gates, rejection and feedback, retries, recovery, cancellation, observability, limits and per-step backend selection.',
  'Trace one case. Claude runs two checks in parallel. One fails and retries. Codex starts integration only after both pass and required approval is recorded. Can it run today without a ticket, daemon or Executor? Point to the exact boundary where it stops. Which steps should use native features? Which need an open fallback? What is lost in translation? How do we avoid repeating completed work?',
  'Return the original scope in plain words, then a table of behavior, evidence, decision status, implementation and test coverage, gap, component, skill and existing ticket. Flag duplicates, conflicts and anything unverifiable. End with only decisions still needed from the reviewer. For any new code, assume Rust or TypeScript. Describe the smallest test against a direct agent run with the same resources, parallelism and acceptance checks.'
 ].join('\n\n');
 const guide=()=>block(0,'“Is there anything here that would help us?”',
 p('Sending <strong>aiur.team</strong> to an agent should be enough. The agent can inspect the project, check what its own tools already do well and recommend a small improvement. Sometimes the right answer is to keep the current workflow.')+
 '<div class="callout"><div class="mini">'+icon('chat',17)+'Try this prompt</div><p id="promptText">'+esc(d.prompt)+'</p><button class="control" id="copyPrompt">'+icon('link',16)+'Copy prompt</button></div>'+
 p('The public guide currently starts with factory setup. This design preview demonstrates the proposed discovery path. The examples below are scenarios, and this page never scans your repository.')+
 chooser('scenario','Workflow symptom',d.cases)+
 details('How an agent should search the repository',
 line('Find evidence.','Read the project instructions, scripts and CI. Trace one recent request. Look for repeated setup, idle queues, duplicate work or manual handoffs. Cite file paths, durations and frequency. Keep private data local.')+
 line('Search by outcome.','Read the compact index. Search by task, synonym and symptom. Follow one matching record to its source manifests and owner. For slow installs, try the following in an Aiur checkout.')+
 '<pre><code>rg -i "prewarm|cache|workspace" components.json components/</code></pre>'+
 line('Verify fit.','Check the actual release, installation, supported provider, skill, prerequisites, example and benchmark. A registry ID alone cannot prove standalone use. Check existing scripts and native features first.')+
 line('Report the tradeoff.','Return zero to three matches, each with observed friction, evidence, likely setup cost, what remains unknown and a reversible test. Name product gaps separately. Ask before changing a project.'))+
 chips('workflow-audit skill-directory documentation-site')+
 refs(['Build a request','#guide/standalone'],['Preview guide','llms.txt'],['Preview index','components.json'],['Live guide','https://aiur.team/llms.txt'],['Source registry',b+'components.json']))+
 standaloneGuide({d,block,p,line,details,refs,esc})+
 routes.html+pure.html+
 knowledge({d,block,p,line,details,refs,chips})+
 block(1,'Use native features first. Bridge what’s missing.',
 p('An agent should be able to work across providers without giving up the tools its own model already handles well. Prefer the native path when it meets the task’s requirements. Make capable open-source alternatives available to everyone else.')+
 chooser('nativeCase','Operation',native)+
 line('A skill explains the choice.','The proposed /aiur-tools route action checks capabilities for the current account, target and operation. It can simply direct the agent to its native tool. No Aiur process needs to sit in that path.')+
 line('Shared code enforces the constraints.','When a caller needs automatic routing, return the chosen route, reason, required permissions and expected result. The CLI, SDK, MCP and dashboard use the same optional rule. Carry one operation ID across the handoff. Record the route actually used.')+
 line('Keep the portable part small.','For workflows, share named steps, dependencies, typed results and approval rules. Let a native engine run an eligible group. Use the open engine for mixed providers. The existing Aiur stage engine and artifact bridge are useful starting points. Native workflow conversion remains unverified.')+
 chips('capability-routing provider-adapters workflow-engine message-delivery artifact-bridge khala-backend')+
 refs(['Claude messaging','https://code.claude.com/docs/en/cross-session-messaging'],['Dynamic workflows','https://code.claude.com/docs/en/workflows'],['Aiur interoperability research',research+'2026-11-29-native-workflow-interoperability.md#L47-L65'],['Khala receipts',d.kh+'apps/web/src/features/receipt-evidence/README.md#L7-L21'],['Artifact bridge',lookup.get('artifact-bridge').refs[0][1]],issue(8294,'Workflow epic'),issue(8296,'Interop study'))+
 '<div id="workflow-scope">'+details('Research prompt for the Aiur agent','<div class="callout"><button class="control" id="copyScope">Copy workflow prompt</button><p style="white-space:pre-line">'+esc(scopePrompt)+'</p></div>')+'</div>')+
 block(2,'Never slow down the developer',
 p('Every component should beat or match the best way a developer can ask an agent to do the same job. The clock starts with the request and stops when the result is verified. Count discovery, setup, waiting, failed attempts and recovery.')+
 '<div class="callout"><b>First benchmark · Parallel delivery</b>'+p('Give a supported agent a batch of independent tasks and let it use native background agents. Compare the same batch with just the Aiur runner, then the whole ticket lifecycle. Start from identical isolated copies and stop at the last accepted merge. Repeat separately for each provider.')+
 p('The NUC driver ledger reports 169 completed attempts covering 95 tickets. It demonstrates feasibility. The runs were unmatched, and a successful process exit alone says nothing about time to merge. No speedup is claimed here.')+'</div>'+
 '<div class="callout"><a href="'+trialLink+'">BO-05.1 · Compare factories</a>'+p('Give each factory and a direct agent identical starters for two small components. Compare time to verified code and tokens per pass independently of the later merge benchmark.')+'</div>'+
 line('Change one thing at a time.','Keep model version, effort, resource caps, parallelism, permissions, test suite and review policy equal. Alternate run order on matched inputs. Use separate cold and warm runs. Include a direct native route and a bridge case where native support is missing.')+
 line('Measure the whole job.','Use one observation per original request or batch. Record completion by deadline, median and slowest tenth of elapsed times, active human minutes, interventions, tokens, cost and rework. Include unfinished work as a deadline miss. Compare matched completion rates alongside times so dropping slow jobs never creates a win.')+
 details('Suggested decision rule for every component',
 p('Define the time budget, required output, sample size and quality checks before running. Estimate paired time differences for median and p90, with a 95% interval across independent tasks. The proposed time allowance for overhead is zero.')+
 line('Recommend.','The upper bounds of both Aiur-minus-direct time differences are at or below zero. Completion by deadline and correctness hold up, with no safety regression. Show any cost increase.')+
 line('Investigate.','When results are sparse, mixed or inconclusive, keep the direct path as default. Report the uncertainty and repeat. A tie in a single run is insufficient.')+
 line('Fall back.','If the component is slower, less reliable or skips a required check, direct the user to the faster valid route. Isolate the delay and retest before restoring the recommendation.'))+
 chips('direct-agent-benchmark experiment-manager experiment-statistics delivery-analytics behavior-comparison')+
 refs(['NUC run ledger',d.nuc+'nuc-findings/codex-driver-runs.md#L6-L32'],['Offline statistics',b+'website/docs-app/reference/experiment-statistics.md#L23-L42'],['Ticket measures',b+'website/docs-app/concepts/experiments.md#L351-L397']))+
 block(3,'Keep discovery and benchmarks current',
 line('On a change.','Run a bounded comparison for the changed component or skill and affected workflows. Verify the small installation in a clean consumer. Use the same checks in Aiur and in projects built with it.')+
 line('At a checkpoint.','Use the <a class="inlineUnit" href="#design/meta-improve">/aiur-meta-improve workflow</a> in Aiur itself from the first change. Start with saved evidence. Reuse a finding, compare like windows and check the fix after deployment. A quiet window needs no new ticket, agent or rule.')+
 refs(['Shared measures','#design/analytics'],['Experiments','#design/experiments'],['Checkpoint ticket','#build-order/BO-19'])+
 line('Before claiming compatibility.','Use the <a class="inlineUnit" href="#guide/standalone">standalone checks</a> on each supported client. Compare each supported interface with the same source revision and permissions. Keep the last tested version and gaps visible.')+
 line('Before claiming package support.',esc(d.standalone.distribution.test))+
 line('Publishing rules.',esc(d.standalone.distribution.publishing))+
 refs(['Native and Node releases','#design/distribution'],['Interface scenarios','#design/interfaces'],['Release Automation','#components/release-automation'])+
 line('On nightly builds.','Rotate representative cases, compare fresh native baselines for affected tools and publish results with version, model, context, sample size and date. Retest when native capabilities change. Respect a configured spend limit. If a run is skipped, show stale or unknown results.')+
 line('Before recommending a release.','Regenerate the root agent guide, compact index, detailed records, docs and /aiur-tools directory from the same manifests. Run a clean agent from just the URL. Test a useful match, a native-only answer and a no-match case. Confirm the installed skill works, including external components like Khala.')+
 line('Fix a packaging blind spot.','The existing installer, bundler and smoke test select aiur- prefixed skills. Require the /aiur- prefix on every proposed Aiur skill. Also compare the declared skill list with the installed artifact so a missing skill cannot go unnoticed.')+
 line('Keep the review lightweight.','A slower optional feature stays off the recommended path. Record a measured reason for new code, reuse shared operations and remove redundant wrappers when a native route consistently wins.')+
 chips('release-automation consumer-tests duplication-and-growth documentation-site skill-sync')+
 refs(['Docs loader',b+'website/docs-app/reference/components.data.ts#L9-L45'],['Bundler',b+'packaging/npm/aiur-cli/scripts/bundle-skills.cjs#L6-L21'],['Installer',b+'packaging/npm/aiur-cli/libexec/install-skills.cjs#L21-L34'],['Release check',b+'packaging/scripts/release-npm/smoke-skills.sh#L14-L23']));
 box.innerHTML='<div class="guideToc">'+toc+'</div><div class="essays guides">'+(ag?guide():fleet())+'</div>';
 if(!ag)bindStorage($);
 if(ag){
  bindStandalone({d,plan:catalogPlan,lookup,$,notify,esc});
  const setup=(id,choices,paint)=>{const sel=$('#'+id);sel.onchange=()=>{$('#'+id+'Result').innerHTML=paint(choices[+sel.value])};sel.onchange()};
  setup('scenario',d.cases,([,sym,find,ids,test,skip])=>'<h3>'+esc(sym)+'</h3>'+line('Inspect.',esc(find))+(ids?chips(ids):'')+line('Compare.',esc(test))+p(esc(skip)));
  setup('nativeCase',native,([,title,action,ids])=>'<h3>'+esc(title)+'</h3>'+p(esc(action))+chips(ids));
  pure.bind($,notify);
  setup('skillRoute',routes.choices,routes.paint);
  $('#copyScope').onclick=async()=>{try{await navigator.clipboard.writeText(scopePrompt);notify('Workflow prompt copied')}catch{window.prompt('Copy the prompt',scopePrompt)}};
  $('#copyPrompt').onclick=async()=>{try{await navigator.clipboard.writeText(d.prompt);notify('Prompt copied')}catch{window.prompt('Copy the prompt',d.prompt)}};
 }
}
