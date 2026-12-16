import {trial} from './factory-trial.js';
import {invocation,skillAliases} from './home/trials.js';
import {stages,protocols,transitionCases,rolloutChecks} from './rollout.js';
// Stable ticket numbers. The rollout owns priority, independently of integration depth.
// ID, catalog home, lane, complexity, integration prerequisites, benefit, advisory order.
const rows = [
 [1,'group-runner','Execution',3,[],'Use one agent to start another in an isolated workspace. Recover the result after a disconnect. Try it on the next V1 ticket while OGM continues independently.'],
 [2,'github-access','Delivery',3,[],'Share cached reads and a request budget across tools. This cuts repeated GitHub calls before any more automation adds load.'],
 [3,'work-claims','Work',3,[],'Keep two machines from starting the same job. Race independent clients and verify a single owner before wiring up automatic launches.'],
 [4,'shared-contracts','Core',3,[],'Agree on the smallest exchange formats, a component manifest and fixtures for Rust and TypeScript. This lets teams build in parallel without importing the old application.'],
 [5,'group-experiments','Evidence',4,[],'Start with a saved baseline from the direct agent workflow. Then compare before and after a release, isolated builds or a canary. Link optional rollout evidence as it becomes available. Keep the first comparison independent.'],
 [6,'main-branch-health','Delivery',3,[2],'Prevent a stale green result from admitting more changes. Verify the exact target commit using fresh GitHub evidence even while the cache is warm.'],
 [7,'group-tracker','Work',3,[2],'Give ticket operations one path to GitHub with a shared read budget. A second tracker can implement the same contract independently.'],
 [8,'group-intake','Work',3,[7,3],'Find existing tickets, earlier answers and active owners before filing anything. Read earlier Commands from Request Service or a read-only fixture. Extend a matching request once.',[15]],
 [9,'group-tickets','Work',4,[1,3,7],'Replace repeated nudges with one replayable next action. Resume a run or reattach a pull request after interruption without creating another worker.',[8]],
 [10,'pr-evidence-check','Delivery',2,[2],'Catch missing proof or evidence for an old revision before a pull request consumes another review round.'],
 [11,'merge-queue','Delivery',4,[6,10,14],'Protect landing throughput. Admit only approved revisions, recheck the actual target and stop on a confirmed regression.'],
 [12,'group-code-health','Core',3,[],'Catch duplicate operations, new cycles and unexplained growth from the first changes. Use the checks in Aiur and in downstream projects.'],
 [13,'agent-sandbox','Execution',4,[],'Let any process run with enforceable resource and workspace limits. Reject unsupported isolation and prove the boundary before enabling unattended work.'],
 [14,'review-policy','Delivery',2,[],'Resolve routine review findings under a clear policy. Reserve human attention for findings that exceed the agreed threshold.'],
 [15,'request','Work',3,[4],'An agent opens a Request. The user or an authorized Executor replies with a Command for that revision. All interfaces share one receipt.'],
 [16,'event-journal','Automation',3,[4],'Publish each fact once, with replay for disconnected subscribers. This gives listeners a common input without coupling them to chat.'],
 [17,'repository-mirror','Automation',3,[2,16],'Combine webhook delivery and catch-up reads. Recover missed GitHub events without replaying every notification or polling from every client.'],
 [18,'group-triggers','Automation',3,[],'Let a matching event or timer start one permitted action. Remove the routine need for an executor to notice a change.',[16,17]],
 [78,'executor-fallback','Automation',3,[3,9,15],'Let one agent plan, delegate, monitor and steer work across projects. Check that the command center and listeners share claims and approvals, then close the session and let work continue.',[18]],
 [19,'group-workflow','Automation',4,[1,4],'Coordinate parallel work across providers. Ship /aiur-meta-improve separately as a skill and workflow. Try its instructions from the first change. Resume unfinished steps once.',[20]],
 [20,'capability-routing','Execution',2,[],'Prefer an equivalent native feature. Use a compatible bridge only when the requested model or account cannot do the job directly.'],
 [21,'configuration','Core',3,[4],'Combine settings published by just the selected components. Explain each override and let every component keep working with local defaults.'],
 [22,'group-usage','Evidence',3,[4],'Move the ticket read out of the web layer. Keep one repository-scoped ledger result for direct callers, budget tools and clients.'],
 [23,'group-quota','Evidence',3,[],'Expose quota windows as a standalone read. Move classifications and account deduplication out of web and CLI code. Keep scheduling downstream.'],
 [24,'group-providers','Execution',3,[23,25],'Use capacity that would expire to raise effort only when budgets allow it. Never go below the task’s configured effort. Explicit model selection stays available.'],
 [25,'spend-limits','Evidence',3,[22],'Check a run against the remaining budget before committing spend. Recheck reservations when two clients compete for the same allowance.'],
 [26,'workspace-manager','Execution',3,[],'Give concurrent agents isolated working copies at the intended revision. Let a worker keep using a workspace supplied by its caller.'],
 [27,'workspace-prewarming','Execution',3,[26],'Build the current main snapshot once. Compare cold and warm starts and reject stale caches before scaling up concurrent clones.'],
 [28,'host-capacity','Fleet',2,[],'Measure the room for another worker on this machine. Make saturation visible before launching expensive builds.'],
 [29,'group-queue','Work',3,[4],'Set machine time and weekly allowance independently for OGM and Aiur. Give every gateway the same revision of the targets, holds and queue order.'],
 [30,'group-scheduler','Fleet',4,[28,29,3],'Place eligible work using one view of priorities, available capacity and ownership. Avoid duplicate starts when several hosts see the same item.'],
 [31,'group-telemetry','Evidence',3,[1],'Import run records and collect live observations with matching IDs. Diagnose hangs from evidence that survives worker exit.'],
 [32,'run-snapshots','Evidence',2,[31],'Give every client the same current run state. Replaying the same events must produce the same snapshot.'],
 [33,'group-delivery','Evidence',4,[31,7],'Query selected metric definitions once across interfaces. Start with time to verified delivery and work that stopped progressing. Turn a scoped result into a reproducible study input.'],
 [34,'ci-diagnosis','Delivery',2,[2],'Attach the failing check and relevant evidence once so the next agent can repair the right revision.'],
 [35,'incident-alerts','Automation',2,[16],'Group repeated alerts into one incident with one recovery notice. Keep routine retries out of the human inbox.'],
 [36,'attention-inbox','Automation',3,[15,35],'Route unresolved cases to one handler. Prototype an optional Unread view over authorized source references. Keep case resolution separate from reading.'],
 [37,'project-runtime','Fleet',4,[1,13,26,28],'Run several repositories under one host budget. Prove an interrupted or overloaded project cannot take resources from its neighbors.'],
 [38,'group-gateway','Fleet',4,[37],'Expose the projects available on one machine, their health and permitted operations. Reconnect without duplicating a remote request.'],
 [39,'fleet-view','Fleet',3,[38,32],'Show one project across machines. Distinguish a disconnected gateway from an idle worker and reconcile on reconnect.'],
 [40,'group-build-order','Work',3,[4],'Turn an approved plan into parallel work with genuine blockers. Share one graph between a headless planner and a separately released renderer.',[8]],
 [41,'group-skills','Core',2,[4],'Install one skill and its scripts without pulling in the whole factory. Track exactly which version an agent used.'],
 [42,'group-discovery','Core',3,[4],'Let an agent start at aiur.team and find the smallest useful operation, including a native path when that is faster.',[41]],
 [43,'release-automation','Delivery',3,[4],'Publish just the components or skills changed that day. Test nightly and configurable major, minor and patch policies on an unrelated repository too.',[41]],
 [44,'aiur-sdk','Interfaces',3,[4],'Give TypeScript callers typed access to individual operations. Preserve the Rust interface and keep all business logic with its owner.'],
 [45,'cli','Interfaces',2,[4],'Generate help and commands for exactly the selected components. Keep the first script stable as more tools are added.',[44]],
 [46,'web-api-host','Interfaces',3,[4],'Serve a chosen set of operations and events. Let other dashboards and apps use the same backend without the Aiur site.'],
 [47,'ui-kit','Interfaces',2,[4],'Share accessible controls and theme tokens. Keep feature logic and view implementations in their own components.'],
 [48,'dashboard','Interfaces',3,[47],'Compose slots for pages, panels, widgets and actions. Prove that the dependency tree and Request Widget can mount independently and survive a missing or failed neighbor. Use fixtures until the packages ship.',[40,15]],
 [49,'group-chat','Interfaces',3,[],'Try Khala’s existing service and listener package across accounts first. Use its channel where native contact fails. Defer rebuilding the client while the current one works. Test one shared channel from two different hosts.'],
 [50,'message-delivery','Automation',3,[1,49,20],'Tell a quiet channel from a lost listener. Reconnect after a login change, reconcile unread messages and confirm the worker accepted the task before assuming it started.'],
 [51,'conversations','Interfaces',2,[31],'Trace a run back to its instructions, replies and live session ID without treating historical transcripts as shared channels.'],
 [52,'tui','Interfaces',3,[4],'Browse one saved graph in a terminal, then compose views and commands from any enabled set. Live worker tools can add panels later.',[32,51]],
 [53,'mcp-server','Interfaces',3,[4],'Serve selected component reads to an agent that cannot install a CLI. Try quota windows and ticket usage first. Keep the worker endpoint separate.',[22,23]],
 [54,'project-setup','Core',2,[21,41],'Initialize a repository with just its selected tools, settings and skills. A second setup must leave local choices intact.'],
 [55,'research-spike','Work',2,[],'Turn an open question into a reusable evidence trail. Search earlier findings before sending more agents to investigate.'],
 [56,'documentation-site','Core',3,[42,47],'Ship the single-page aiur.team homepage with Docs and the agent directory. Use one release catalog for search, icons, skill guidance and examples. Preserve existing links.',[43]],
 [57,'release-manager','Fleet',3,[38,43],'Install a published release on one machine, confirm it is healthy and recover the previous version when verification fails.'],
 [58,'build-activity-board','Interfaces',3,[40,32],'Keep list, board, timeline and tree views on the same evidence. Changing views must preserve the user’s selection and filters.'],
 [59,'ticket-details','Interfaces',2,[7],'Embed ticket history and evidence in any host using the tracker contract. Keep the user’s place when the panel closes.'],
 [60,'conversation-widget','Interfaces',2,[15],'Offer a reusable composer with embedded decisions. Keep sending a message separate from approving an action.'],
 [61,'experiment-statistics','Evidence',2,[],'Compare two saved samples with uncertainty estimates. Avoid treating a small or noisy change as a reliable win.'],
 [62,'configuration-optimizer','Evidence',3,[5,61,21],'Suggest a single reversible change with a comparison against baseline. Stop noisy or unverified recommendations from changing defaults.'],
 [63,'artifact-bridge','Interfaces',3,[20],'Reach an existing artifact through an authorized session only when the original caller lacks a native route.'],
 [64,'host-actions','Fleet',3,[38],'Return a receipt for one permitted machine action. A repeated request should recover that receipt rather than repeat the side effect.'],
 [65,'session-launcher','Execution',2,[],'Start and reattach a project shell without requiring an agent, worker service or the wider factory.'],
 [66,'notification-rules','Automation',2,[16],'Decide which facts deserve an interruption before routing them to phones, desktops or other devices.'],
 [67,'mcp-builder','Core',2,[],'Use existing SDKs to help any project expose and test one operation. Start with a skill and shared checks. The Aiur host is an optional integration target.',[53]],
 [68,'device-pairing','Devices',3,[38],'Let a device discover the intended project and reconnect to the right gateway after a network change.'],
 [69,'push-relay','Devices',3,[68,66],'Deliver approved device alerts once and stop routing updates to devices removed from the project.'],
 [70,'phone-app','Devices',4,[68],'Handle the most common remote check and decision from a phone without requiring an open desktop dashboard. Use fixtures to test a single operation first.',[69,15,32]],
 [71,'watch-app','Devices',3,[70],'Answer a short decision on a watch and show the same revision on the paired phone.'],
 [72,'speech-transcription','Interfaces',2,[],'Return a final transcript from a live stream without requiring the conversation UI or a particular voice provider.'],
 [73,'speech-synthesis','Interfaces',2,[],'Return playable audio from text and a voice selection. Let other tools reuse the output without opening chat.'],
 [74,'elevenlabs-adapter','Interfaces',2,[72,73],'Cover both directions through one provider integration and expose usage without embedding provider code in every client.'],
 [75,'voice-conversation','Interfaces',3,[72,73],'Coordinate turn taking and interruptions. Stop old playback when the user starts speaking again.'],
 [76,'stream-deck','Devices',2,[4],'Put a few frequent status checks and actions on physical keys. Confirm the same revision and receipt as other clients.',[32,15]],
 [77,'group-testing','Evidence',5,[],'Start the test harness with the first component. This final checkpoint closes the full library review with independent installs, two real machines, a themed OGM consumer and direct-agent comparisons. The suite spans all lanes, so partial evidence cannot establish a release verdict.']
];

export const ticketId = n => 'BO-' + String(n).padStart(2,'0');
const risks={
 Execution:'A partial launch or retry can leave an orphan process.',
 Work:'Two clients may act on different revisions of the same request.',
 Delivery:'A stale revision can appear ready to land or ship.',
 Evidence:'Missing observations can be mistaken for success or zero cost.',
 Fleet:'Disconnected machines can report stale ownership or capacity.',
 Interfaces:'A client may duplicate policy or show unconfirmed success.',
 Core:'A shared abstraction can become a mandatory installation.',
 Automation:'Replay can repeat a side effect or wake the wrong agent.',
 Devices:'A disconnected device may act on an outdated request.'
};
export function makePlan(catalog) {
 const homes=new Map(catalog.list.map(x=>[x.id,x]));
 const byNumber=new Map(rows.map(row=>[row[0],row]));
 const ranked=stages.flatMap(s=>s.ids.map(id=>byNumber.get(id)));
 const tickets=ranked.map(([n,component,lane,complexity,needs,why,hints=[]],i)=>{
   const stage=stages.find(s=>s.ids.includes(n));
   const x=homes.get(component);
   if(!x) throw Error('Missing component '+component);
   const units=x.shipSeparately?x.members.map(m=>m.id):[component];
   const root=component==='group-chat'?'aiur-team/khala/':'aiur-v1/';
   const owners=units.map(id=>root+'components/'+id+'/');
   const acceptance=[x.check,'Verify a clean install on each supported agent client, using only the requested operations. Compare verified completion against a direct agent using the same task and constraints. Record skipped checks as unverified.'];
   acceptance.push('Choose a distinct component icon. Check its name and outline against the directory, and verify its accessible name and rendering in the smallest supported view. Review the division of judgment and code against current native tools.');
   const policy=catalog.standalone,measurement=catalog.measurement;
   const measureLinks=Object.entries(measurement.routes).filter(([,owners])=>owners.includes(component)).map(([name])=>'#design/'+name);
   acceptance.push(measurement.common);
   if(measurement.checks[component])acceptance.push(measurement.checks[component]);
   const {review,designTicket}=catalog.dashboard;
   acceptance.unshift(policy.composition.inventory);
   acceptance.push('For changes visible in Dashboard, follow the canvas and visual review Request in the plan. Link the approved board, revision and comparison. Headless work can proceed separately.');
   if(n===15)acceptance.push(review.checks,'Show two designs in a Request. Respond with a Command to revise one. Only the dependent step waits. Verify that independent work continues, the note reaches the right agent and only approval of the current version releases the step.');
   if(n===18)acceptance.push('Use one Request per reviewable revision. Recover a missed event and apply the confirmed Command once. Do not require an Executor.');
   if(n===40)acceptance.push('Assign roles to parallel tracks from a project mapping. Show source, active step, a corrected suggestion and an unavailable tool. Keep the same dependency graph. Resolve any required skills at launch through Agent Roles.', 'Project one permitted graph by epic, feature and ticket. Reuse scoped graph data. Preserve external blockers and distinguish filters from dependency edges.');
   if(n===48)acceptance.push(review.rule,designTicket.deliver);
   if(n===58)acceptance.push('Filter the graph and list together. Preserve scope when switching views. Reuse the Build Order selection and existing renderer.');
   if(n===56)acceptance.push('Use the approved canvas and current shipped Build Order view for desktop and phone documentation.');
   if(n===5)acceptance.push(trial.acceptance);
   if(n===56)acceptance.push('Audit the comparison at release against versioned sources. Exclude unreleased features and keep documentation separate from measured results.');
   if(rolloutChecks[n])acceptance.unshift(rolloutChecks[n]);
   const feature=catalog.features[x.cat];
   const designLink=n===48||designTicket.partners.includes(ticketId(n));
   const audit=catalog.audit.get(component);
   if(audit){
    if(!acceptance.includes(audit.test))acceptance.push(audit.test);
    acceptance.push(audit.retirement);
   }
   if(policy.hosts.some(h=>h.component===component))acceptance.push(policy.composition.test);
   if([4,42,54,77].includes(n))acceptance.push(policy.distribution.dependencies,policy.distribution.supplement);
   if([1,43,44,77].includes(n))acceptance.push(policy.distribution.test);
   if(n===43)acceptance.push(policy.distribution.publishing);
   if(n===4)acceptance.push('Demonstrate the same operation metadata in two independent hosts. Omit every optional contribution and call the owner directly. No plugin daemon or second manifest.');
   for(const op of x.operations||[]){
    acceptance.push('Ship '+op.id+' from this standalone package. Keep CLI, HTTP, TUI, MCP and the embeddable view optional to install. Compare semantic results through '+[op.bindings.cli,op.bindings.http,op.bindings.mcp,op.bindings.tui,op.bindings.dashboard].filter(Boolean).join(', ')+' against direct Rust or typed Node use. Test the view inside OGM without installing Dashboard.',op.checks);
   }
   if(n===12)acceptance.push('Fail examples with two operation owners, a feature importing a host, a CLI calling a web controller or an unowned entry point. Permit a presentation-only action and a justified local-only operation.');
   if(n===4)acceptance.push('Derive the operation report from feature exports and contract tests. Resolve aliases to one owner. Record an intended caller and the reason for a deliberate omission.');
   if([44,45,46,48,52,53].includes(n))acceptance.push('Consume quota.windows and usage.ticket through their owner contributions. Test one at a time, both and one missing. Keep the host free of feature-specific imports or accounting rules. Start with recorded inputs.');
   if(n===77)acceptance.push('Install each read on its own, then compare the selected CLI, TUI, HTTP, MCP, SDK and embedded dashboard paths on a fixed clock. Check errors, access, freshness and comparable completion time. Close or explicitly retire each old entry point before removing it.');
   if(n===1)acceptance.push('Agent Roles. '+x.members.find(m=>m.id==='agent-roles').check);
   if(n===41)acceptance.push('Install two components that share one skill. Install either alone, add the other, remove either and run offline. Resolve every required guide and shared reference from its authoritative source. Check aliases and changing versions.');
   if(n===42)acceptance.push('Require every Aiur skill to start with /aiur-. Keep earlier names searchable. Resolve the exact component, action and context. Preview bare or ambiguous requests. Check the rendered directory and skill index against the owned guides. Disallow competing routes and missing references.');
   if(n===56)acceptance.push('Verify each public prompt in a Claude Artifact and Codex Site with a single component. Check that a meaningful interaction changes the result. Label simulation and show no fake live status.');
   if(n===10)acceptance.push('For a role that requires design parity, reject a missing or stale result. Accept only evidence tied to the required step, current attempt and revision. Keep unrelated changes free of design checks.');
   if(n===1)acceptance.push('Expose listener support as an optional provider interface. Register a read-only test provider without changing policy, CLI or UI. Report unknown session support explicitly.');
   if(n===36)acceptance.push('For the proposed Unread view, use a single source and then two fixtures. Preview without a consuming read, acknowledgement or wake. Remove access and confirm hidden content disappears.');
   if(n===49)acceptance.push('Use Khala’s versioned listener cases and existing adapter interface. Check channel scope, a locked mode, a quieter self-change and the backlog rule when restoring a mode.');
   if(n===50)acceptance.push('Run identical wake fixtures through native, bridged and pull-only providers. Inspect, preview and apply a change. Preserve mute, show requested and effective modes with reasons and reject stale edits. Reconnect without repeating a wake or claiming an unconfirmed read.');
   if(n===77)acceptance.push('If the Unread proposal is approved, combine a selected bus update, its authorized Khala copy and one open Request. Show the update once, preserve unknown gaps on reconnect and keep the decision open until answered.');
   if(n===49)acceptance.push('Test a supported client without a local CLI against Khala directly. Check channel approval, revocation and delivery. Record remote client support separately from background wake and local stdio.');
   if(n===53)acceptance.push('Use explicit component exports. Replay known and unavailable examples. Reject a name collision without replacing the working binding. Change access after discovery and confirm each call is rechecked. Compare cold and repeated reads to the strongest direct route.');
   if(n===1)acceptance.push('Accept an explicit sandbox and caps. Refuse unsupported isolation. Prove enforcement with Agent Sandbox before any unattended rollout.');
   if(n===8)acceptance.push('Use an existing Command receipt. Never create another decision store.');
   if(x.shipSeparately)acceptance.push('Release each half independently. Test the service or tool without a browser, the view without the local backend, and a supported combination. Verify that either package can update alone.');
   if(component==='dashboard')acceptance.push('Mount a page, panel, widget and action. Remove a contribution, then fail another. Check the rest still work and a themed host can embed one view directly.');
   if(component==='group-testing')acceptance.push('Check the library in a fresh environment, on two gateways and in OGM. Demonstrate the migrated consumer, a rollback and a clean reinstall without the legacy factory.');
   return {id:ticketId(n),component,epic:feature.epic,feature:feature.key,interface_review:'#design/interface-audit',visual_review:'#design/dashboard-review',
    ...(designLink?{design_brief:designTicket.link}:{}),...(n===5?{subtasks:[trial]}:n===48?{subtasks:[designTicket]}:n===19?{subtasks:[measurement.improve.ticket]}:{}),
    ...([1,5,22,33,61].includes(n)||trial.specimens.some(s=>s.ticket===ticketId(n))?{factory_trial:trial.link}:{}),
    measurement_review:measureLinks,metric_ids:(x.measures||[]).map(m=>m.id),...(x.operations?{operations:x.operations.map(op=>op.id)}:{}),title:x.proposedName||x.name,impact:i+1,priority:stage.title,milestone:stage.key,lane,complexity,
    status:'planned',tracker:null,depends_on:needs.map(ticketId),serializes_with:[],suggested_after:hints.map(ticketId),
    gates:['Scope review','Design handoff',...([3,38,39,77].includes(n)?['Two test machines']:[]),...(n===77?['OGM migration approval']:[])],
    why,...(audit?{proposed_settings:audit.settings,native_comparison:audit.retirement,audit:'#spectrum/audit-'+component,skill_responsibility:audit.agent,code_responsibility:audit.code}:{}),outcome:x.short,example:x.example,acceptance,skill:invocation(x),skill_search_aliases:skillAliases(x),owner_paths:owners,risk:risks[lane],
    capabilities:[lane,x.skill,...(x.shipSeparately?['Independent package releases']:[])],independent_releases:x.shipSeparately?units:[]};
 });
 const by=new Map(tickets.map(t=>[t.id,t]));
 const capstone=ticketId(77);
 const prerequisites=new Set(tickets.flatMap(t=>t.depends_on));
 // Only terminal outcomes feed the full-suite signoff. No synthetic implementation ticket.
 by.get(capstone).depends_on=tickets.filter(t=>t.id!==capstone&&!prerequisites.has(t.id)).map(t=>t.id);
 const paths=new Map(), visiting=new Set();
 function walk(id){
   if(paths.has(id))return paths.get(id);
   if(visiting.has(id)||!by.has(id))throw Error('Cycle or unknown dependency '+id);
   visiting.add(id);
   const t=by.get(id);
   const prev=t.depends_on.map(walk).sort((a,b)=>b.length-a.length||by.get(a.at(-1)).impact-by.get(b.at(-1)).impact)[0]||[];
   const chain=[...prev,id];
   t.wave=chain.length;paths.set(id,chain);visiting.delete(id);
   return chain;
 }
 tickets.forEach(t=>walk(t.id));
 function closure(ids){
   const want=new Set();
   function add(id){if(want.has(id))return;want.add(id);by.get(id).depends_on.forEach(add)}
   ids.map(ticketId).forEach(add);
   return tickets.filter(t=>want.has(t.id)).map(t=>t.id);
 }
 const rollout=stages.map(({ids,pilot,goalIds,...s})=>({...s,
   tickets:ids.map(ticketId),pilot:pilot.map(ticketId),pilot_with_dependencies:closure(pilot),
   proof:goalIds.map(ticketId),proof_with_dependencies:closure([...pilot,...goalIds])
 }));
 return {version:1,title:'Aiur V1 · Component build order',stage:'Component review pending. Planning only. No launch, approval or tracker changes.',capstone,rollout,protocols,transition_cases:transitionCases,
   rules:{impact:'Prioritize replacing manual coordination, then prove limits and multi-host operation. Try a useful slice as soon as its own checks pass. Milestones group priorities. Only dependency edges constrain integration.',
    edges:'Integration prerequisites for the proposed checks. Components can prototype against fixtures before integration. These edges do not prescribe runtime imports.',
    ownership:'One owner per ticket. Proposed paths only. Each component owns settings and any optional UI. Keep shared controls in UI Kit and the host in Dashboard. Use Rust and TypeScript for rewrites.',
    discovery:'Return review findings to their owner. New acceptance blockers need approval before filing. Defer other findings.',
    readiness:'Confirm scope and validate proposed paths, contracts and acceptance before assigning work.'},
   critical_path:paths.get(capstone),tickets,epics:catalog.epics,features:catalog.features,
   dashboard_review:catalog.dashboard.review,
   measurement_policy:{source:'components.json#/measurement_policy',check:catalog.measurement.common,checkpoint:catalog.measurement.improve.ticket.link},
   grouping:'The six catalog categories and fourteen areas are example epics and features for this planning view. Technical lanes remain independent. Grouping does not imply a dependency.',
   delivery_goals:[8,9,19,15,78].map(ticketId),
   contains:[{parent:'aiur-v1',children:catalog.epics.map(e=>e.key)},...catalog.epics.map(e=>({parent:e.key,children:e.features})),...catalog.features.map(f=>({parent:f.key,children:tickets.filter(t=>t.feature===f.key).map(t=>t.id)}))]};
}
