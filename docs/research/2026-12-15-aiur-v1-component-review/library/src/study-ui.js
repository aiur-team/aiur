import {questions, methods, studies, bo, ids, keys} from './study-map.js';
import {sources, personal, personalRoot, activity, repoFor, url} from './study-sources.js';

const skillKinds=['Borrow first','Targeted skills','Evidence'];
const readme=name=>personalRoot+name+(name==='steam-deck-wow'?'/README.md':'/SKILL.md');
const source=k=>({name:sources[k][0],url:url(sources[k][1]),comparison:sources[k][3],related_source:sources[k][5]});
const ogm='https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/';
const checks='Research only. Confirm scope approval and the shared decision before detailed design. Compare omission, native support, reuse and a minimal Rust or TypeScript replacement. Verify current sources at a pinned revision. Distinguish observed facts from proposals. Return one owner, explicit exclusions, the narrowest interface, a failing example, a direct-agent baseline and a stop condition. Report conflicts to the shared owner. Do not implement, file issues or change repositories.';
export function briefs(tickets,audit){
 const names=new Map(tickets.map(t=>[t.id,t.title]));
 return tickets.map(t=>{
  const [m,g,q,peers,refs]=questions[Number(t.id.slice(3))],a=audit.find(a=>a.component===t.component);
  const [round,lead,title,scenario,result,comparisons]=studies[g];
  const related=personal.filter(([,how,targets])=>how!=='Local only'&&ids(targets).includes(t.id));
  return {...t,m,g,q,peers:ids(peers),evidence:a,refs:keys(refs),related,
   brief:{id:t.id,title:t.title,stage:'Proposed research',lead_method:methods[m[0]][0],checks:[...m].map(k=>methods[k][1]),
    open_question:q,existing_evidence:{basis:a.basis,observation:a.finding,source:a.url},shared_study:{round,lead:bo(lead),title,scenario,result,references:keys(comparisons).map(source)},
    build_requires:t.depends_on,research_peers:ids(peers),ticket_names:Object.fromEntries([...new Set([bo(lead),...t.depends_on,...ids(peers)])].map(id=>[id,names.get(id)])),
    proposed_paths:t.owner_paths,skill:t.skill,agent_judgment:t.skill_responsibility,code_guarantee:t.code_responsibility,failure_to_test:a.test,
    comparisons:keys(refs).map(source),
    skill_sources:related.flatMap(([names,,,note])=>keys(names).map(name=>({name,url:readme(name),note}))),
    goal:t.outcome,native:t.native_comparison,approach:checks}};
 });
}
export function studyPage({d,order,esc,icon,notify}){
 const root=document.getElementById('content');
 const all=briefs([...order.ticketFor.values()],d.audit), by=Object.fromEntries(all.map(t=>[t.id,t]));
 const [part,filter]=location.hash.split('/').slice(1);
 const ticket=Object.hasOwn(by,part)?by[part]:null;
 const tabs=[['','Overview'],['tickets','Ticket map'],['factories','Factories'],['skills','Skill libraries'],['personal','Shared skills']];
 const page=ticket?'tickets':tabs.find(([k])=>k===part)?.[0]||'';
 const link=(name,href)=>'<a target="_blank" rel="noopener" href="'+esc(href)+'">'+esc(name)+' ↗</a>';
 const src=k=>link(sources[k][0],url(sources[k][1]));
 const links=s=>'<div class="rsLinks">'+keys(s).map(src).join('')+'</div>';
 const chip=id=>'<a class="rsChip" href="#research/'+id+'"><small>'+id+'</small> '+esc(by[id].title)+'</a>';
 const chips=xs=>'<div class="rsLinks">'+xs.map(chip).join('')+'</div>';
 const badge=k=>'<span class="rsTag rs'+k+'">'+methods[k][0]+'</span>';
 const subtitle=s=>'<div class="rsLabel">'+s+'</div>';
 const heading=(s,p)=>'<div class="rsIntro"><h2>'+s+'</h2><p>'+p+'</p></div>';
 const group=(s,p,body)=>'<section>'+heading(s,p)+body+'</section>';
 const jump=(s,to)=>'<a class="rsJump" href="#research/'+to+'">'+s+' '+icon('next',15)+'</a>';
 function studiesIn(n){
  return '<div class="rsGrid">'+Object.entries(studies).filter(([,s])=>s[0]===n).map(([id,[,owner,title,scenario,result,refs]])=>{
   const cluster=all.filter(t=>t.g===id);
   return '<article>'+subtitle('Lead · '+esc(by[bo(owner)].title))+'<h3>'+title+'</h3><p>'+scenario+'</p><details><summary>What to bring back</summary><p>'+result+'</p>'+links(refs)+'</details>'+jump(cluster.length+' tickets','tickets/'+id)+'</article>';
  }).join('')+'</div>';
 }
 function overview(){
  const T=all.filter(t=>t.id!=='BO-77'),edges=T.reduce((s,t)=>s+t.depends_on.length,0);
  const ranked=T.map(t=>[t,T.filter(o=>o.depends_on.includes(t.id)).length]).sort((a,b)=>b[1]-a[1]);
  return '<div class="rsLead"><div>'+subtitle('Recommendation · before parallel research')+'<h2>Settle the shared questions once.</h2><p>Start with a standalone run, a two-machine race, a common operation and a fair speed test. Let each ticket inherit those answers. Start by asking which packages we can avoid building.</p></div><div class="rsScore"><div><b>6<small>/10</small></b>Research depth</div><div><b>4<small>/10</small></b>Ready to build</div></div></div>'+
   '<p class="rsNote">Review estimates for this draft. '+all.filter(t=>t.evidence.basis==='code').length+' tickets cite a code or test example. Evidence may describe a predecessor. All '+all.length+' still need scope review and a design handoff. These scores estimate how much a fresh agent would have to decide.</p>'+
   group('Where to start on each ticket','Each ticket has one lead method. Secondary checks overlap. Choose a method to see its questions.',
   '<div class="rsMethods">'+Object.keys(methods).map(k=>'<a href="#research/tickets/'+k+'"><b>'+all.filter(t=>t.m[0]===k).length+'</b>'+badge(k)+'<small>'+all.filter(t=>t.m.includes(k)).length+' including secondary</small></a>').join('')+'</div>')+
   '<div class="rsBox"><h3>Research dependencies extend beyond the build graph</h3><p>'+ranked[0][1]+' tickets directly depend on Shared Contracts. The draft has '+edges+' hard links before the final suite, plus '+by['BO-77'].depends_on.length+' links into Component Tests. A suite prerequisite says little about who owns a decision. No ticket yet names a file conflict. Verify actual edit paths before scheduling parallel writes.</p><p>For example, Provider Selection reads quota and spend limits. The placement decision must also respect the Build Queue’s project allocation and host capacity. Rehearse that scenario together without making every participant a required package.</p>'+chips(['BO-24','BO-29','BO-30'])+'</div>'+
   group('1 · Establish the baseline','Four proposed studies can run independently after scope review. Each lead owns one shared result. Research rounds do not change build priority.',studiesIn(1))+
   group('2 · Test the factory under stress','Use the same receipts and definitions in each comparison. Disagreeing consumers send a counterexample to the lead before either team designs a second contract.',studiesIn(2))+
   group('3 · Prove the host can change','Test an OGM view and a remote decision against the same examples. Require the dashboard design review before visual implementation.',studiesIn(3))+
   group('Before individual research','Use the evidence to focus the work and keep approval separate from planning.',
   '<div class="rsBox"><h3>Two historical cases worth replaying</h3><p>The '+link('NUC report',ogm+'2026-12-15-aiur-improvements/nuc-findings/codex-driver-runs.md#L9-L19')+' counts 169 completed runs on 95 tickets and 14 folders with no completed run. Include missing and abandoned work. In the '+link('OGM duplicate-work review',ogm+'2026-12-06-duplicate-work/README.md#L8-L19')+', 10 of 24 flagged cases lacked a prior answer lookup. Seven had multiple cards for one decision. Test search and decision identity separately.</p><h3>How fresh is the starting evidence?</h3><p>The review compared five cited passages with Aiur main on December 15. The excerpts for '+['BO-01','BO-02','BO-03','BO-04','BO-23'].map(id=>link(by[id].title,by[id].evidence.url)).join(', ')+' still matched. That checks the excerpts only. The other starting observations need a fresh check before design.</p><h3>How to select the smallest solution</h3><p>Prefer a native feature with equivalent evidence. Try instructions for judgment, an adapter for a missing interface and deterministic code for an invariant. Keep a legacy implementation only if the clean-consumer trial passes. Keep V0 optional throughout.</p><h3>Handoff threshold · proposed 8/10</h3><p>After component sign-off, pin the shared decisions. Give each researcher a scoped question and a named consumer. Ask for exact file ownership, types and errors, a runnable failure fixture, a native comparison and a rollback condition. An independent reader must be able to explain what happens on failure without inventing policy. An unresolved boundary goes back to the owner.</p><p>Run a first review on Agent Runner, GitHub Access and Work Claims before scaling up. Keep OGM on its current path until a side-by-side trial demonstrates the gain. No tickets here authorize implementation.</p>'+chips(['BO-01','BO-02','BO-03'])+'</div>');
 }
 function map(){
  return heading('One open question per ticket','Search by ticket, concern, project or reference. Open a brief for evidence, related tickets and the decision it should inform.')+
   '<div class="rsFilters"><input aria-label="Search research briefs" placeholder="Search tickets or references…" type="search"><select aria-label="Research method"><option value="">All methods</option>'+Object.entries(methods).map(([k,m])=>'<option value="'+k+'">'+m[0]+'</option>').join('')+'</select><select aria-label="Shared study"><option value="">All shared studies</option>'+Object.entries(studies).map(([k,s])=>'<option value="'+k+'">'+s[2]+'</option>').join('')+'</select></div><div class="rsRow"><label><input type="checkbox"> Include secondary methods</label><button data-clear-study>Clear filters</button></div><div id="rsResult" aria-live="polite"></div><div id="rsRows"></div>';
 }
 function bindMap(){
  const [search,method,study,secondary]=root.querySelectorAll('.rs input,.rs select');
  if(Object.hasOwn(methods,filter))method.value=filter;
  if(Object.hasOwn(studies,filter))study.value=filter;
  if(Object.hasOwn(sources,filter))search.value=sources[filter][0];
  function refresh(){
   const v=method.value,g=study.value;
   const matches=all.filter(t=>(!v||(secondary.checked?t.m.includes(v):t.m[0]===v))&&(!g||g===t.g)&&
    [t.id,t.title,t.q,t.skill,studies[t.g][2],...t.refs.map(k=>sources[k][0]),...t.related.map(x=>x[0])].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()));
   root.querySelector('#rsResult').textContent=matches.length+' of '+all.length+' tickets'+(v?' · '+methods[v][1]:'');
   root.querySelector('#rsRows').innerHTML=matches.map(t=>'<a class="rsItem" href="#research/'+t.id+'"><div><small>'+t.id+' · Impact '+t.impact+'</small><h3>'+esc(t.title)+'</h3></div><p>'+esc(t.q)+'</p>'+badge(t.m[0])+icon('next',16)+'</a>').join('')||'<p>No matching ticket. Try clearing a filter.</p>';
  }
  for(const el of [search,method,study,secondary])el.oninput=refresh;
  root.querySelector('[data-clear-study]').onclick=()=>{method.value=search.value=study.value='';secondary.checked=false;refresh()};
  refresh();
 }
 function detail(t){
  const a=t.evidence,[round,lead,title,scenario,result,refs]=studies[t.g];
  return '<div class="rsRow"><a href="#research/tickets">← Ticket map</a><a href="#build-order/'+t.id+'">Open Build Order →</a></div>'+
    '<div class="rsLead"><div>'+subtitle(t.id+' · '+esc(t.title))+'<h2>'+esc(t.q)+'</h2></div><div class="boTools"><button data-brief>Copy research brief</button></div></div><div class="rsGrid">'+
    '<article>'+subtitle('Lead method')+'<h3>'+badge(t.m[0])+'</h3><p>'+methods[t.m[0]][1]+'</p>'+[...t.m.slice(1)].map(k=>'<details><summary>Also · '+methods[k][0]+'</summary><p>'+methods[k][1]+'</p></details>').join('')+'</article>'+
    '<article>'+subtitle('Evidence · '+esc(a.basis))+'<h3>What we have</h3><p>'+esc(a.finding)+'</p><div class="rsLinks">'+link('Check source',a.url)+'<a href="'+esc(t.audit)+'">Boundary audit →</a></div></article>'+
    '<article>'+subtitle('Round '+round+' · '+esc(by[bo(lead)].title))+'<h3>'+title+'</h3><p>'+scenario+'</p><p><b>Shared result</b> · '+result+'</p>'+jump('See related tickets','tickets/'+t.g)+'</article>'+
    '<article>'+subtitle('Direct alternative')+'<h3>When to stop</h3><p>'+esc(t.native_comparison)+'</p><p>'+esc(a.test)+'</p></article></div>'+
    group('Comparisons to make','Start with the closest documented alternative. Verify it against the same example before adopting a pattern.',
    '<div class="rsGrid">'+t.refs.map(k=>'<article><h3>'+src(k)+'</h3><p>'+sources[k][3]+'</p></article>').join('')+t.related.map(([names,opt,,note])=>'<article><h3>'+keys(names).map(n=>link(n,readme(n))).join(' · ')+'</h3><p>'+note+'</p></article>').join('')+'</div>')+
    group('Related tickets','These ticket owners share a scenario. Only the build graph defines prerequisites.',chips(t.peers))+
    '<div class="rsBox"><h3>Required by the draft build</h3>'+(t.depends_on.length?chips(t.depends_on):'<p>Can start with fixtures after review. No component prerequisites.</p>')+'<p>'+esc(checks)+'</p></div>';
 }
 function landscape(skill){
  const groups=skill?skillKinds:['Compare first','Targeted comparisons','Infrastructure'];
  const about=skill?heading('Test the smallest useful instruction','Use popularity to choose candidates. A skill earns a default slot when it improves verified work or captures an essential procedure that an agent keeps missing.'):
   heading('What should set Aiur apart?','Prove that a single useful operation works without the rest of the factory. Add one coordinator across repositories, accounts and machines without changing the evidence, slowing delivery or requiring every component.');
  const notes=skill?'<div class="rsBox"><h3>Separate discovery from performance</h3><p>The '+link('skills.sh leaderboard','https://www.skills.sh/')+' showed about 1.7M installs for grill-me and 1.3M each for handoff and frontend-design. Its '+link('method','https://www.skills.sh/docs')+' measures CLI installations. The studies below tested different task populations.</p><p>Replay a duplicate request, a design review and a failed handoff with the same starting evidence. Alternate the order across providers. Compare direct work, a short project index, a routed skill and a skill plus enforcement. Score discovery, required instructions received, verified outcome, elapsed time, tokens and human corrections separately. Keep role-specific instructions only where they pay for their context.</p><p>Check the license for the exact skill, scripts and assets at a pinned revision before redistribution. Reference external packs where permission or portability is uncertain.</p></div>':
   '<div class="rsBox"><h3>Three comparisons that could remove infrastructure</h3><p><b>State</b> · Compare a branch claim, tracker reconciliation and a shared claim store after an interrupted handoff. Keep only the smallest authority that survives the race.</p><p><b>Portability</b> · Test Warp’s v0.2.0 format at the factory boundary. Use ordinary package dependencies within components. Compare one operation in an SDK, a native skill and a themed OGM view.</p><p><b>Capacity</b> · Compare provider pools and local agent chains with a weekly allocation across two projects and machines. Count verified work, idle capacity and manual rescues.</p><details><summary>What goes outside Aiur?</summary><p>Start with the agent’s existing harness, tools and inference. Keep a provider adapter for a missing capability. A '+link('Git worktree','https://git-scm.com/docs/git-worktree')+' separates edits while sharing repository data. Ask a sandbox provider for execution boundaries and a warm cache for speed. Compare hosted environments such as E2B, Daytona and Modal only when the same local test needs remote execution.</p><p>Use existing CI, static analysis and review tools as evidence producers. Let deployment systems apply approved releases. Do not build a model runtime, cloud platform, policy language or developer portal just to run a component.</p></details></div>';
  const groupNote={'Compare first':'These examples could change the shape of V1. Each comparison must settle a specific decision.','Targeted comparisons':'Use these when a ticket needs the particular behavior. Keep hosted case studies separate from reusable source.','Infrastructure':'Prefer existing harnesses, sandboxes, CI and runtime adapters. A provider belongs behind a tested operation only when a consumer needs it.','Borrow first':'Study these patterns before expanding the skill directory.','Targeted skills':'Try these on a real project or a single role.','Evidence':'Read the studies together. None measured Aiur or OGM.'};
  const ranks=skill?'':('<p class="rsNote">The '+link('December 15 directory','https://awesome-software-factories.fyi/')+' ranks gstack, Symphony, Gas Town, Superplane and LoopForge first. It mixes skill packs with execution systems. OpenHands and its SDK illustrate why those ranks do not cover every alternative. The '+link('re:cinq map','https://re-cinq.com/software-factory-map')+' groups 149 projects and products across 16 components. Both are useful discovery indexes.</p>');
  return about+notes+ranks+'<p class="rsNote">Snapshot · December 15, 2026. Stars are rounded repository counts. Linked dates show one recent indexed commit in Pacific time, including parent repositories where relevant. Neither signal measures reliability. These comparisons are proposed tests.</p>'+
   groups.map(g=>group(g,groupNote[g],'<div class="rsGrid">'+Object.entries(sources).filter(([,v])=>v[2]===g).map(([k,[name,path,,reason,stars,more]])=>{
    const repo=repoFor(k),seen=activity[repo],count=all.filter(t=>t.refs.includes(k)).length;
    const first=Object.entries(studies).find(([,s])=>keys(s[5]).includes(k));
    return '<article>'+subtitle([stars?'☆ '+stars:'',seen?link('Commit '+seen[0],url(repo+'/commit/'+seen[1])):''].filter(Boolean).join(' · '))+'<h3>'+src(k)+'</h3><p>'+reason+'</p><div class="rsLinks">'+(more?link('Related source',more):'')+(count?jump(count===1?'1 ticket':count+' tickets','tickets/'+k):first?jump('Shared study','tickets/'+first[0]):'')+'</div></article>';
   }).join('')+'</div>')).join('');
 }
 function own(){
  return heading('Reuse the method before adding a package','The review used the public skills repository at '+link('d79730a',personalRoot+'README.md')+'. Reuse means keeping the core instructions for a trial. Provider setup and automatic writes stay outside the default behavior.')+
   '<div class="rsLead"><div>'+subtitle('Proposed action · /aiur-pr-review deep')+'<h2>Give the strongest findings a skeptic.</h2><p>'+link('full-review-audit',readme('full-review-audit'))+' already combines several review traditions. Try it on one disputed boundary first. A routine diff can stay with one reviewer.</p></div>'+jump('Review policy','BO-14')+'</div>'+
   '<div class="rsGrid"><article><h3>1 · Review independently</h3><p>Give a maintainer, an operator and an OGM consumer the same scenario. Ask for one failure and evidence from each. Keep the first pass independent to limit anchoring.</p></article><article><h3>2 · Challenge and consolidate</h3><p>Merge findings by root cause. Later passes add or refute evidence in the same ledger. Have a fresh reviewer try to disprove each serious claim and record dissent.</p></article><article><h3>3 · Reuse existing work</h3><p>Find prior decisions, issues and active claims. Amend the matching ticket when authorized. Plan separate waves for edits to the same file. Leave proof and merge authority with their current owners.</p></article><article><h3>4 · Earn the extra pass</h3><p>Compare ordinary and deep review on a known regression and a clean change. Count additional confirmed defects, false alarms, duplicated tickets, time and tokens. Stop when another pass changes no decision.</p></article></div>'+
   '<p class="rsNote">This adapts the original cumulative review with a blind first pass. Review Policy owns disposition, Code Health owns repeatable checks, and Build Order owns sequencing. The proposed action uses an existing entry point. No skill was installed.</p>'+
   ['Reuse','Generalize','Local only'].map((g,i)=>group(['Keep the core instructions','Generalize under existing owners','Keep outside the default install'][i],['Use the current method as the comparison baseline.','Share actions and references across the related tickets below.','Preserve project-specific settings and scripts with their users.'][i],
   '<div class="rsGrid">'+personal.filter(s=>s[1]===g).map(([names,,t,note])=>'<article><h3>'+keys(names).map(n=>link(n,readme(n))).join(' · ')+'</h3><p>'+note+'</p>'+chips(ids(t))+'</article>').join('')+'</div>')).join('')+
   '<div class="rsBox"><h3>Directory drift already happened</h3><p>The reviewed README still listed remind. '+link('PR 52','https://github.com/its-everdred/skills/pull/52')+' replaced it with '+link('todo',readme('todo'))+'. Generate the directory from real entry points and validate references in CI. Check the '+link('external manifest',personalRoot+'external-skills.json')+' before suggesting another installation. Impeccable is already pinned there.</p><p>Use the '+jump('skill comparisons','skills')+' alongside the <a href="#guide/pure-skills">existing skill proposals</a> and <a href="#guide/skill-routes">shared routes</a>.</p></div>';
 }
 const body=ticket?detail(ticket):page==='tickets'?map():page==='personal'?own():page?landscape(page==='skills'):overview();
 root.innerHTML='<div class="rs bo"><div class="boHead"><div><div class="boTitle"><h1>Research plan</h1><span class="boDraft">Draft</span></div><p>'+all.length+' tickets · '+Object.keys(studies).length+' shared studies · Dec 15, 2026</p></div><div class="boTools"><a href="#build-order">'+icon('workflow',15)+' Build Order</a><button data-export-study>'+icon('download',15)+' Export briefs</button></div></div><div class="rsTabs">'+tabs.map(([k,n])=>'<a href="#research'+(k?'/'+k:'')+'" '+(k===page?'aria-current="page"':'')+'>'+n+'</a>').join('')+'</div>'+body+'</div>';
 if(ticket)root.querySelector('[data-brief]').onclick=async()=>{
   const content=JSON.stringify(ticket.brief,null,2);
   try{await navigator.clipboard.writeText(content);notify('Research brief copied.')}catch{window.prompt('Copy research brief',content)}
 };
 if(page==='tickets'&&!ticket)bindMap();
 root.querySelector('[data-export-study]').onclick=()=>{
  const a=document.createElement('a'),href=URL.createObjectURL(new Blob([JSON.stringify({title:'Aiur V1 · proposed research briefs',date:'2026-12-15',instructions:checks,tickets:all.map(t=>t.brief)},null,2)],{type:'application/json'}));
  a.href=href;a.download='aiur-research-briefs.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
 };
}
