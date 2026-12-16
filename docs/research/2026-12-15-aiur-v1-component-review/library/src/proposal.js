import {isolation} from './v1.js';
import {ownership} from './owners.js';
import {eventView,bindTrace,listenerView,bindListener} from './events.js';
// A proposed catalog is a projection of the same reviewable capabilities.
export function projection(d){
 const src=new Map(d.items.map(x=>[x.id,x])),owner=new Map();
 const groups=d.groups.map(g=>{
   const members=g.members.map(id=>src.get(id)),lead=members[0];
   const x={...g,index:lead.index,cat:lead.cat,role:lead.role,form:'Proposed',decision:'Pending',
    alias:members.map(m=>[m.id,m.name,m.skill,...(m.searchAliases||[]),m.alias,m.short,m.long,m.example,m.role,d.cats[m.cat][0]].join(' ')).join(' '),
    reg:[...new Set(members.flatMap(m=>m.reg))],members,related:[]};
   members.forEach(m=>owner.set(m.id,x));return x;
 });
 const list=d.items.flatMap(x=>d.internal.includes(x.id)?[]:owner.has(x.id)?(owner.get(x.id).members[0]===x?[owner.get(x.id)]:[]):[x]);
 for(const x of groups){
   x.related=[...new Set(x.members.flatMap(m=>m.related).map(id=>owner.get(id)?.id||id))].filter(id=>id!==x.id&&!d.internal.includes(id)).slice(0,6);
 }
 const epics=d.homepage.categories.map(g=>({key:g.id,title:g.title,features:g.cats.map(n=>'feature-'+n)}));
 const features=d.cats.map(([title],n)=>({key:'feature-'+n,title,epic:epics.find(e=>e.features.includes('feature-'+n))?.key}));
 return {owner,list,groups,epics,features,measurement:d.measurement,dashboard:d.dashboardPolicy,method:d.method,standalone:d.standalone,audit:new Map((d.audit||[]).map(a=>[a.component,a]))};
}
export const groupChoices=['Pending','Group','Keep separate','Revise'];
export function catalogSwitch(page,d,plan,$){
 const bar=$('#catalogSwitch');
 const show=['components','original','consolidation','spectrum'].includes(page);
 bar.hidden=!show;
 if(!show)return;
 bar.innerHTML=[['components','Proposed',plan.list.length],['spectrum','Automation spectrum',null],['original','Original',d.items.length],['consolidation','Review changes',null]].map(([p,label,n])=>'<a href="#'+p+'" '+(page===p?'aria-current="page"':'')+'>'+label+(n?' <b>'+n+'</b>':'')+'</a>').join('');
}
export function groupIntro(x,{plan,d,esc,heading,para}){
 const open=(m,body)=>'<a class="unitLink" data-open="'+m.id+'" href="#components/'+m.id+'">'+body+'</a>';
 if(x.members){
  const paths=x.members.map(m=>open(m,'<strong>'+esc(m.name)+'</strong><small>'+esc(m.short)+'</small>')).join('');
  return para('Why group these',x.reason)+para('What stays independent',x.boundary)+
    (x.id==='group-providers'?para('What exists today',x.members[0].today)+'<div class="wrap"><a class="chosen" href="#design/smart">Smart mode and sources</a><a class="chosen" href="#design/config-cascade">Settings cascade</a></div>':'')+
    heading(x.shipSeparately?'Separate releases':'Original capabilities','<div class="unitList">'+paths+'</div><p class="caption">Open any capability for its evidence, skill and original review.</p>')+
    '<div class="example">'+para('Example',x.example)+'</div>'+
    heading('Suggested entry point','<p><code>'+esc(x.skill)+'</code> <small>Proposed skill route</small></p><p>Keep individual operations callable directly. This grouping does not certify an installable package.</p>')+
    heading('Test the boundary','<p>'+esc(x.check)+'</p><div class="wrap"><a class="chosen" href="#guide/benchmark">Benchmark method</a><a class="source" href="#consolidation/'+x.id.replace(/^group-/,'')+'-change">Review this grouping</a></div>');
 }
 if(plan.owner.has(x.id)){
  const target=plan.owner.get(x.id);
  return '<div class="proposalHint"><span>Proposed home</span>'+open(target,'<strong>'+esc(target.proposedName||target.name)+'</strong><small>'+target.members.length+' capabilities · View grouping</small>')+'</div>';
 }
 if(d.internal.includes(x.id))return '<div class="proposalHint">Proposed as an internal helper. Keep this record for traceability and revisit if a second project needs a stable public interface.</div>';
 return '';
}
const sections=[
 ['agent-work','Agent workflow','bot','Start with a prompt and a workspace. Add ticket handling only when ownership or review evidence matters. Add an engine only when a job has dependencies that the native tool cannot express.'],
 ['platform','Gateways and integrations','server','Keep each adapter optional. A read-only client should never have to host agents or install another tracker.'],
 ['measure','Usage and experiments','chart','Measure once. Reuse observations for accounting, reports and experiments. Keep hard limits and offline statistics independent.'],
 ['tooling','Skills and checks','shield','Share manifests and fixtures. Let a consumer run one skill or one check with the smallest possible installation.'],
 ['paired','Features with separate packages','layers','Review one outcome and track it with one ticket. Publish each service or tool separately from its UI. Test and version each side on its own.']
];
export function reviewPlan({d,plan,$,esc,rev,icon,opt,notify,setChoice}){
 const {groups,list}=plan,base=d.items.length,subset=i=>groups.filter(g=>g.section===i);
 const before=rows=>rows.reduce((v,x)=>v+x.members.length,0);
 const links='<a class="cat" href="#consolidation/owners">'+icon('shield',17)+'Ownership audit</a><a class="cat" href="#consolidation/v1">'+icon('branch',17)+'V1 plan</a>'+sections.map(([id,n,ic])=>'<a class="cat" href="#consolidation/'+id+'">'+icon(ic,17)+esc(n)+'</a>').join('')+'<a class="cat" href="#consolidation/events">'+icon('messages',17)+'Messages and events</a><a class="cat" href="#consolidation/listening">'+icon('sliders',17)+'Listener settings and inbox</a><a class="cat" href="#consolidation/limits">'+icon('layers',17)+'Where to stop</a>';
 $('#sidebar').innerHTML='<div class="sideHead">Review changes</div>'+links+'<div class="sideHead divided">Your review</div><div class="reviewTally"></div>';
 $('#banner').innerHTML='<h1>Consolidation</h1><p>'+base+' capabilities organized into '+list.length+' proposed entries.</p>';
 const route=(id,n)=>'<a class="inlineUnit" data-open="'+id+'" href="#consolidation/'+id+'">'+esc(n)+'</a>';
 const audit=ownership(d,plan,route,esc,icon);
 const choice=g=>'<label class="vote"><span class="srLabel">Decision for '+esc(g.proposedName||g.name)+'</span><span class="select"><select data-vote="'+g.id+'" aria-label="Decision for '+esc(g.proposedName||g.name)+'">'+opt(groupChoices,rev(g).state)+'</select>'+icon('down',16)+'</span></label>';
 const row=g=>'<article class="change" id="'+g.id.replace(/^group-/,'')+'-change"><div class="oldNames">'+g.members.map(m=>route(m.id,m.name)).join('')+'</div><div class="newName">'+route(g.id,g.proposedName||g.name)+'<p>'+esc(g.reason)+'</p><details><summary>What stays independent</summary><p>'+esc(g.boundary)+'</p></details></div>'+choice(g)+'</article>';
 const section=([id,title,ic,t],i)=>{
   const part=subset(i);
   return '<section class="changeSet" id="'+id+'"><div class="changeTitle">'+icon(ic,21)+'<h2>'+title+'</h2><span>'+before(part)+' to '+part.length+'</span></div><p>'+esc(t)+'</p><div class="columnLabels"><div>Original capabilities</div><div>Proposed component</div><div>My decision</div></div>'+part.map(row).join('')+'</section>';
 };
 const scenario=[
 ['Run one agent','Give Agent Runner a workspace, prompt and provider. Return a durable result. A direct native call can skip Aiur entirely.',['group-runner','agent-sandbox']],
 ['Work one ticket','Ticket Handling checks for overlap, acquires a claim and calls the runner. It can attach an existing PR instead of launching a second worker.',['group-tickets','group-intake','work-claims']],
 ['Run the factory','Triggers wake ready work. The scheduler assigns capacity. Workflows handle gates. An optional Executor can lead the work from one session. Only unresolved exceptions reach the inbox.',['group-triggers','group-scheduler','group-workflow','attention-inbox','executor-fallback']]
 ];
 const showFlow=i=>{
   const [,text,ids]=scenario[i];
   return '<p>'+esc(text)+'</p><div class="wrap">'+ids.map(id=>route(id,list.find(m=>m.id===id).proposedName||list.find(m=>m.id===id).name)).join('')+'</div>';
 };
 $('#content').innerHTML='<div class="changePage"><div class="guideToc">'+links+'</div><section class="caseStudy"><div class="mini">'+icon('layers',18)+'A smaller public interface</div><h2>One job should take one call</h2><p>Keep '+(list.length-groups.length)+' entries independent. Group '+before(groups)+' related capabilities under '+groups.length+' components. Make '+route('system-utilities','System Utilities')+' internal. All original records remain available. The 14 OGM proposals stay separate.</p><div class="wrap"><a class="chosen" href="#consolidation/owners">Find an owner</a><a class="chosen" href="#consolidation/v1">V1 plan</a><a class="chosen" href="#fleet/storage">Shared state</a><a class="chosen" href="#guide/knowledge">Obsidian pilot</a></div><div class="paths">'+scenario.map(([name],i)=>'<button type="button" data-case="'+i+'" aria-pressed="'+(i===0)+'">'+name+'</button>').join('')+'</div><div id="caseAnswer" aria-live="polite">'+showFlow(0)+'</div></section>'+
 '<div class="reviewIntro"><p>Open a name to read its scope and leave a note. Choices stay in this browser and export with My review. They do not change repositories or original decisions.</p><div class="reviewTally"></div></div>'+
 audit.html+isolation(d,icon,esc)+sections.map(section).join('')+eventView(d,route,icon)+listenerView(d.listenerPolicy,route,icon,esc)+
 '<section id="limits" class="changeSet finalScope"><h2>Where to stop</h2><p><strong>Split for a real consumer.</strong> Keep '+route('github-access','GitHub Access')+' usable outside the issue tracker, '+route('workspace-prewarming','Workspace Prewarming')+' usable by scripts, '+route('agent-sandbox','Agent Sandbox')+' usable by non-agent processes and '+route('work-claims','Work Claims')+' usable by competing launchers. Each can prove its value independently.</p>'+
 '<p><strong>Keep permission boundaries visible.</strong> Publishing a release and deploying it, collecting usage and enforcing spend, or hosting Shared Chat and embedding its UI have different callers and consequences. Keep their interfaces and releases separate.</p>'+
 '<p><strong>Test a smaller surface before adding another package.</strong> Start with a named operation, optional adapter, recipe or view. Split it when a clean consumer needs a different runtime, permission boundary, delivery schedule or dependency set. Require a working standalone example and a direct-agent benchmark.</p>'+
 '<p><strong>Let each feature own its view.</strong> Dashboard supplies slots and layout. The UI Kit supplies shared controls. A feature publishes its own view so another host can load and theme it independently. Test this in Open Game Maker with just one view.</p>'+
 '<p>These are proposed public entry points. Package, process and release counts depend on clean-install tests. No code or speed reduction has been measured.</p></section></div>';
 audit.bind();bindTrace();bindListener(d.listenerPolicy);
 function tally(){
   const reviewed=groups.filter(g=>rev(g).state!=='Pending').length;
   const separate=groups.filter(g=>rev(g).state==='Keep separate');
   const n=list.length+before(separate)-separate.length;
   for(const el of document.querySelectorAll('.reviewTally'))el.innerHTML='<b>'+reviewed+' of '+groups.length+' reviewed</b><span>'+n+' entries with your splits</span>';
 }
 tally();
 for(const el of document.querySelectorAll('[data-vote]'))el.onchange=()=>{setChoice(el.dataset.vote,el.value);tally();notify('Decision saved')};
 for(const el of document.querySelectorAll('[data-case]'))el.onclick=()=>{
   document.querySelectorAll('[data-case]').forEach(b=>b.setAttribute('aria-pressed',String(b===el)));
   $('#caseAnswer').innerHTML=showFlow(+el.dataset.case);
 };
}
