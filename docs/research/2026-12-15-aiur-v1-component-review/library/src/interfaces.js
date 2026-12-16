export function interfaceSections(d,plan,esc){
 const s=d.standalone,c=s.composition,p=s.distribution;
 const rev='https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/';
 const homes=new Map();
 for(const x of plan.list){const entry=x.skill.split(' ')[0];homes.set(entry,(homes.get(entry)||0)+1)}
 const shared=[...homes.values()].filter(n=>n>1);
 const list=items=>'<dl class="ifRows">'+items.map(([a,b])=>'<div><dt>'+esc(a)+'</dt><dd>'+esc(b)+'</dd></div>').join('')+'</dl>';
 const more=(title,body)=>'<details class="ifMore"><summary>'+esc(title)+'</summary>'+body+'</details>';
 const paragraphs=items=>items.map(item=>'<p>'+esc(item)+'</p>').join('');
 const references=items=>items.map(([label,id])=>[label,'#'+id]);
 const modes=[
  ['One','Open a saved build order',[
    ['CLI','Read a graph file and return the blocked tickets as JSON. Load only the graph reader.'],
    ['TUI','Browse upstream and downstream tickets with the keyboard. Restore the selected ticket on reopen.'],
    ['Dashboard','Render the same graph in a page or panel. Keep it available offline.'],
    ['Check','No network, ticket service, worker, planner or daemon. Compare the same graph revision in all three clients.']
  ]],
  ['Several','Add one decision',[
    ['CLI','Read one pending Request beside the saved graph. Confirm the target and revision.'],
    ['TUI','Submit a Command, then disconnect before receiving its receipt. Keep delivery unconfirmed.'],
    ['Dashboard','Look up the original Request by ID. Show its receipt or an unresolved state.'],
    ['Check','Exactly one Command. Remove Request and reopen the graph without changing the selected ticket.']
  ]],
  ['All','Connect the full factory',[
    ['CLI','Discover the full enabled set. Running the original graph command must still work offline with unchanged output.'],
    ['TUI','Add worker and session panels when available. Keep the graph responsive if a gateway disconnects.'],
    ['Dashboard','Mount panels on demand. Disable an incompatible view and retain the other operations and layout.'],
    ['Check','Measure startup and completion against the one-tool case. Verify a new external operation appears without changing the host.']
  ]]
 ];
 const choices=[
  ['When should we retire custom automation?','Require the native route to pass the same behavior tests, then prefer it when it is at least as fast.','Run the comparison again when model capabilities change. Remove only the path that lost its purpose. Keep working fallbacks for other accounts, providers and environments.'],
  ['Which preferences can an agent change?','Let agents propose a change or use permitted temporary overrides. Require explicit policy for permanent edits.','Separate prompts, team preferences, enforced limits and observed state. Preview the actual change and the effective scope. A run cannot relax an enforced limit.'],
  ['What counts as support on a small screen?','Guarantee the same result and authority. Offer a safe handoff when a host cannot show essential evidence.','A watch can acknowledge an alert. A review that depends on reading a diff opens on the phone with the same project and revision. A handoff is still pending.'],
  ['What does a fresh checkout turn on?','Start with the tools a project selects. Offer the full factory as an explicit preset.','Reading a repository can show available tools. Running repository code, waking agents, spending money or enabling remote writes needs a trusted project choice. Keep manual use available.'],
  ['How open should extensions be?','Prove an external component can plug in before committing to a plugin marketplace.','Use Shared Chat from its own repository as the publisher and OGM as the independently themed consumer. Test both through public interfaces, with no shared source imports or private exceptions. OGM changes still require sign-off.'],
  ['Which target owns a change?','Bind writes to a project, authority, actor, operation, request ID and revision. Never silently switch the target.','If a gateway disappears after submission, reconcile with the original authority. A new path is safe only when it can verify the same outcome. Existing permissions and human approvals still apply.'],
  ['Which environments must ship together?','Treat the native implementation and Node entry point as one tested capability. Report each distribution separately.','Choose the launch OS, CPU and runtime matrix before promising support. For a Rust tool, test a crate and a typed npm package on the same fixtures. A pure TypeScript tool needs only its npm distribution.'],
  ['What can update automatically?','Publish nightlies independently. Keep adoption opt-in and pin a tested set for the factory.','Decide who can promote major, minor and patch releases and how long older interface versions remain supported. A failed binding must leave the most recent working combination available.'],
  ['What earns a V1 release?','Ship useful standalone tools first. Require a verified request-to-merge path for the factory milestone.','Measure elapsed time, stalls, duplicate work and result quality against direct agent work. Agree on the benchmark tasks and acceptable measurement noise before development. Keep the full-library review separate.']
 ];
 const questions=choices.map(([q,a,b])=>more(q,'<p><strong>Proposed default</strong></p>'+paragraphs([a,b]))).join('');
 const tabs=modes.map(([name],i)=>`<button type="button" data-size="${i}" aria-pressed="${i===0}">${esc(name)}</button>`).join('');
 const panels=modes.map(([,title,items],i)=>`<div data-demo="${i}" ${i?'hidden':''}><h3>${esc(title)}</h3>${list(items)}</div>`).join('');
 const hosts=s.hosts.map(x=>[x.label,x.hint]);
 const example=[
  ['Installed by the package manager','Read the actual package and lockfile for its required libraries, supported versions and optional features.'],
  ['Needed for this operation','A saved run needs a readable record. Starting a run needs one reachable backend. Name the selected backend and any missing requirement.'],
  ['Optional integrations','A ticket, gateway, dashboard or second model provider can extend the workflow. A missing integration does not prevent reading the result.'],
  ['Verified support','Report the tested artifact, platform, client, example and date. Until a clean install passes, mark the combination unverified.']
 ];
 return [
  ['interfaces','Interface design','layout','One tool, several or the whole factory',
    [s.rule,c.declaration,c.binding],references([['Draft a request','guide/standalone'],['Automation spectrum','spectrum'],['Package support','design/distribution'],['Open decisions','design/decisions']]),['cli','tui','dashboard','shared-contracts'],
    `<div class="ifDemo"><div class="mini">Acceptance scenario · proposed</div><div class="ifSwitch" role="group" aria-label="Number of enabled components">${tabs}</div><div aria-live="polite">${panels}</div></div>`+
    more('Who owns each part?',paragraphs([c.boundary,c.targeting,`${shared.reduce((a,b)=>a+b,0)} of ${plan.list.length} entries share ${shared.length} skill routes. For example, /aiur-usage can lead to Provider Selection, Usage Ledger, Quota Monitor or Spend Limits. Keep the skill for discovery. A script calls one stable operation. Reject ambiguous shortcuts.`]))+
    more('How each interface adapts',list(hosts))+more('What to test',paragraphs([c.test,c.release]))],
  configCases(d,more,list,paragraphs,esc),
  ['distribution','Package support','cube','Native packages and first-class Node access',
    [p.native,p.node,p.portable],
    [...references([['Release checks','guide/release'],['Release ticket','build-order/BO-43']]),['CLI registry',rev+'components/control-cli.json'],['TUI registry',rev+'components/tui.json'],['CLI platform packages',rev+'packaging/npm/aiur-cli/package.json'],['Renderer package',rev+'packages/aiur-build-order/package.json'],['Nightly targets',rev+'.github/nightly-release.json']],
    ['release-automation','project-setup','aiur-sdk','group-testing'],
    '<h3>Where dependencies belong</h3>'+paragraphs([p.dependencies,p.supplement,p.generated])+
    more('Example · Agent Runner support summary',list(example))+
    more('How nightlies and clean installs work',paragraphs([p.publishing,p.test]))+
    more('What the current registry tells us',paragraphs(['In the reviewed revision the control CLI lists 22 required and 27 optional entries. It puts executor-attention in both lists. The TUI lists seven required entries. These are architecture records, not verified install requirements.','The npm CLI package already selects platform artifacts through optional dependencies. The Build Order renderer marks its theme as an optional peer. Reuse package metadata and verify real behavior from an empty consumer.']))],
  ['decisions','Open decisions','plan','Decisions before the component designs',
   ['These are recommendations for review. The highest-leverage choices are how much each interface must do, what gets activated and which environments a release supports.'],
   references([['Review the boundaries','consolidation/owners'],['First delivery path','build-order'],['Benchmark method','guide/benchmark']]),[],
   questions+'<h3>Decisions that can wait</h3>'+paragraphs(['The plugin marketplace, a hosted database vendor, specialized bindings beyond demonstrated needs and bespoke views for every component can wait for a real consumer. Decide the ownership rules and test cases now.'])]
 ];
}

function configCases(d,more,list,paragraphs,esc){
 const c=d.configurationPolicy;
 const git='https://github.com/aiur-team/aiur/';
 const pin=git+'blob/76b23839e5a67f146054f27333208da62c83e291/';
 const og='https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/';
 const brief=og+'aiur-research-brief-v2.md';
 const lessons=og+'nuc-findings/operational-lessons.md';
 const examples=[
  ['Missing policy · workspace cleanup','OGM lost about 49 ignored files after a workspace was removed, costing about two hours of renders. Operators described hooks for shared paths and a copy-and-purge routine. The merged retention change later provided bounded trash, warnings and persistent paths.','Keep the recovery policy with Workspace Manager. A user can choose a retention budget. The tool owns safe cleanup and warnings.',[['#7481 · Lost outputs',git+'issues/7481'],['#8346 · Retention',git+'pull/8346'],['Workspace settings',pin+'src/lib/aiur/config/schema/workspace.ex#L32-L57']]],
  ['Missing access setting · assets','The NUC notes describe workers building substitutes because a sandbox could not reach shared assets. The reviewed revision now supports declared paths for the OpenAI-compatible command runner.','Check the installed backend and its actual access before work starts. Report unavailable assets. A worker cannot choose to expand its own access.',[['NUC report',lessons+'#L79'],['Backend settings',pin+'src/lib/aiur/config/schema/command_sandbox.ex#L9-L15'],['Command runner',pin+'src/lib/aiur/open_ai_compat/command_runner.ex#L121-L142']]],
  ['Repeated workaround · CPU priority','The NUC brief counted eight copies of a priority workaround. The reviewed code declares agent.nice and agent.build_nice. This does not establish that the older deployment had them.','Discover and verify the live setting before writing a script. Process priority and an enforced resource ceiling are different controls.',[['NUC scripts',brief+'#L203-L207'],['#8713 · Dispatch stall',git+'issues/8713'],['Priority settings',pin+'src/lib/aiur/config/schema/agent.ex#L62-L66']]],
  ['Existing setting · timeout','The operator survey counted 74 scripts setting an existing RPC timeout and 45 using a retry wrapper. The counts can overlap.','Measure call latency and fix slow or unreliable operations. More timeout flags would leave the underlying wait in place.',[['NUC brief',brief+'#L206']]],
  ['Propagation failure · resumed threads','Three Codex workers resumed with old model and effort values after a change. A merged fix passed the selected routing into continued work.','Save the requested change once, then verify actual application on each target. Treat an unconfirmed worker as pending.',[['#7947 · Resumed workers',git+'issues/7947'],['#8379 · Routing fix',git+'pull/8379']]],
  ['Missing operation · cross-repository work','An Executor hand-shipped a 61-file Khala patch and manually completed two reviews because the checkout, branch and review paths assumed one repository.','Carry the chosen target through the entire operation. A target_repo setting alone cannot fix branching, handoff and event matching.',[['#6645 · Cross-repository handoff',git+'issues/6645']]],
  ['Team policy · draining work','The NUC brief describes an operator holding about 20 build queues by hand and using a drain script. The desired rule depended on main health, open PRs and conflicts.','Let the team choose thresholds in a small workflow recipe. Reuse existing observations, queue holds and ordered release. Avoid embedding OGM’s numbers as global defaults.',[['Operator report',brief+'#L222-L224']]],
  ['Misleading name · time limits','One turn setting named “cap” sends a reminder. The worker schema separately defines real timeouts. The existing CLI can already explain a setting’s source.','Show advisory guidance separately from enforced limits. Reuse config explain and extend it with the observed effect and responsible operation.',[['Turn reminder',pin+'src/lib/aiur/config/schema.ex#L102-L105'],['Worker timeouts',pin+'src/lib/aiur/config/schema/agent.ex#L212-L224'],['Config explain',pin+'website/docs-app/reference/cli-operations.md#L76-L78']]],
  ['Documentation drift · capacity','The reference says dispatch does not yet read the reserve policy. The reviewed capacity gate reads the effective policy and passes it into a reservation claim. This is evidence for that path only.','Generate examples from behavior tests. Report which operation and revision enforced the setting instead of inferring coverage from the docs.',[['Reference',pin+'website/docs-app/reference/configuration.md#L174-L177'],['Effective policy',pin+'src/lib/aiur/coding_agent/capacity_gate.ex#L263-L280'],['Claim path',pin+'src/lib/aiur/coding_agent/capacity_gate.ex#L114-L126']]]
 ];
 const cases=examples.map(([title,fact,lesson,sources])=>more(title,paragraphs([fact,lesson])+'<div class="wrap">'+sources.map(([label,url])=>`<a class="source" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`).join('')+'</div>')).join('');
 return ['config-audit','Config audit','sliders','Which choices need a setting?',
  [c.intent,c.choice],
  [['Automation spectrum · Configuration','#spectrum/audit-configuration'],['Config cascade','#design/config-cascade'],['Reference tables',pin+'website/docs-app/reference/configuration.md#L5-L13'],['Existing precedence',pin+'src/lib/aiur/config/provenance.ex#L3-L10']],
  ['configuration','configuration-optimizer','project-setup'],
  list([['Agent judgment','Suggest a profile, interpret a slowdown, choose one experiment and explain the tradeoff. Keep prompt wording in a skill.'],['Team policy','Save stable choices like a review threshold or a retention window with the component that uses them. Let a temporary override expire.'],['Enforced rules','Code validates input, computes precedence, protects scope, budgets and minimum effort, and records what happened. A prompt cannot waive a hard limit.'],['Runtime facts','Read quota, available capacity, job status and receipts from their owners. Keep observations out of configuration.']])+
  '<h3>What operators had to work around</h3>'+paragraphs(['I counted 443 distinct documented names in the first column of 41 generated configuration tables, including section names and templated paths. This measures the size of the reference. It does not mean users set 443 values. The incidents below describe historical deployments. Later fixes are identified separately.'])+
  cases+'<h3>Before adding a setting</h3>'+paragraphs(['Inspect the installed version and ask for the effective value. Check its scope, precedence and live owner. Verify that the operation can do the job. If it can, preview the smallest change. If it cannot, distinguish a missing operation from a defect before adding any control.',c.apply,c.migration,c.test])];
}
