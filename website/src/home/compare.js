import {checked,factories,source} from './factories.js';

const read='README.md#L',crew='docs/captain-without-capy.md#L',skills='docs/skills.md#L';
const elixir='elixir/README.md#L',orchestrator='elixir/lib/symphony_elixir/orchestrator.ex#L';
const aiur='website/docs-app/concepts/';
/** @type {Array<[string, Array<[string, ...Array<[string, string]>]>]>} */
export const groups=[
 ['Planning & execution',[
  ['Work intake',['GitHub or Linear issues',read+'36-L45'],['Task prompt or crew manifest',crew+'38-L79'],['GitHub, Linear, Jira Cloud, Asana or GitLab',elixir+'14-L27'],['Beads issues and convoys',read+'72-L80']],
  ['Workflow definition',['Build queue with dependencies',aiur+'build-orders.md#L1-L20'],['Skills for planning, review and QA',skills+'20-L32'],['Repository workflow file with hooks',elixir+'121-L146'],['TOML formulas with tracked steps',read+'82-L85']],
  ['Coding agents',['Multiple registered backends','src/lib/aiur/coding_agent/registry.ex#L1-L16'],['Two local worker CLIs',crew+'1-L12'],['Codex app server',elixir+'14-L22'],['Multiple runtimes, selectable per task',read+'494-L508']],
  ['Parallel work',['Dependency-aware batches',read+'36-L47'],['Rejects overlapping file assignments',crew+'95-L99'],['Configurable agent limit',elixir+'128-L141'],['Optional worker concurrency cap',read+'663-L677']],
  ['Working copies',['Workspace per issue','src/lib/aiur/workspace.ex#L1-L22'],['Git worktree per worker',crew+'38-L51'],['Workspace per issue',elixir+'14-L22'],['Persistent Git worktrees',read+'64-L72']],
  ['Across machines',['Two-gateway trial still unverified','docs/research/MPG-701-evidence.md#L1-L8'],['Local crew runs on one host',crew+'149-L153'],['SSH workers with host capacity checks',orchestrator+'1281-L1318'],['Federated work exchange via DoltHub',read+'688-L700']]
 ]],
 ['Supervision & delivery',[
  ['Progress view',['Build timeline and analytics','website/docs-app/guide/gui.md#L25-L37'],['CLI worker status and spend',crew+'134-L141'],['Web dashboard and JSON API',elixir+'296-L311'],['Terminal feed and web dashboard',read+'565-L612']],
  ['Human decisions',['Persistent inbox for users and Executors',aiur+'commands.md#L1-L38'],['Interactive plan approval prompts',skills+'78'],['Shows blocked issues in memory',elixir+'30-L36'],['Severity-based escalations',read+'98-L101']],
  ['Quality checks',['Configurable CI and review gates','website/docs-app/reference/merge-policy.md#L1-L29'],['Browser QA and regression checks',skills+'61-L64'],['Validation steps in sample workflow','elixir/WORKFLOW.md#L105-L128'],['Verifies a batch before merging',read+'651-L661']],
  ['Merging',['Watches approved PRs in the queue','src/lib/aiur/landing_watch.ex#L1-L23'],['Ship queue pins the commit',crew+'30-L33'],['Landing skill after human approval','elixir/WORKFLOW.md#L101-L116'],['Bisects failing merge batches',read+'651-L661']]
 ]],
 ['Usage & measurement',[
  ['Usage reporting',['Model tokens and run cost',read+'44-L48'],['Worker spend, estimated for some runs',crew+'149-L153'],['Token deltas and rate limits',orchestrator+'170-L186'],['Claude Code cost by role and project','internal/cmd/costs.go#L45-L66']],
  ['Capacity controls',['Picks accounts by remaining quota',aiur+'headroom-dispatch.md#L1-L30'],['Worker spend and time limits',crew+'25-L29'],['Limits jobs per worker host',orchestrator+'1281-L1339'],['Claude Code account rotation','internal/cmd/quota.go#L35-L60']],
  ['Evaluating changes',['Before/after and A/B cohorts',aiur+'experiments.md#L1-L11'],['Evaluation plans and model comparisons',skills+'94-L96'],['End-to-end integration tests',elixir+'319-L343'],['Exports operational metrics via OTLP',read+'702-L715']]
 ]]
];

export function compare(root,esc){
 const header=(project,i)=>`<th scope="col" data-col="${i}"><b>${project.name}</b><small>${project.edition}</small></th>`;
 const cell=([label,path],i)=>`<td data-col="${i}"><a href="${source(factories[i],path)}" target="_blank" rel="noopener" aria-label="${factories[i].name} · ${esc(label)}. View source on GitHub" title="View source on GitHub">${esc(label)}</a></td>`;
 const rows=groups.map(([group,features])=>`<tbody><tr><th class="compareGroup" scope="rowgroup" colspan="5">${esc(group)}</th></tr>
  ${features.map(([label,...cells])=>`<tr><th scope="row">${esc(label)}</th>${cells.map(cell).join('')}</tr>`).join('')}</tbody>`).join('');
 const date=new Date(checked+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
 root.innerHTML=`<div class="wrap">
  <div class="intro"><h2 id="compareTitle">Compare factories</h2>
    <p>See how four open-source projects handle the same jobs. The Aiur column covers the engineering preview as of the review date.</p></div>
  <div class="comparePicker" role="group" aria-label="Compare Aiur with">${factories.slice(1).map((f,i)=>`<button data-peer="${i+1}" aria-pressed="${i===0}">${f.name}</button>`).join('')}</div>
  <div class="compareMeta"><span>Open any entry to see its source.</span><time datetime="${checked}">${date}</time></div>
  <div class="compareBox" data-peer="1"><table><caption class="sr">Documented features by software factory</caption>
   <thead><tr><th scope="col">Feature</th>${factories.map(header).join('')}</tr></thead>${rows}
  </table></div>
  <div class="compareNote"><p>Each entry links to a specific revision of the project. The comparison excludes V1 proposals. We haven’t benchmarked the projects for speed, token use or reliability.</p></div>
  </div>`;
 const box=root.querySelector('.compareBox');
 const narrow=matchMedia('(max-width: 840px)');
 const resize=()=>{for(const h of root.querySelectorAll('.compareGroup'))h.colSpan=narrow.matches?3:5};
 narrow.addEventListener('change',resize);resize();
 const picks=root.querySelectorAll('button[data-peer]');
 for(const b of picks)b.onclick=()=>{
  box.dataset.peer=b.dataset.peer;
  for(const p of picks)p.setAttribute('aria-pressed',String(p===b));
 };
}
