import {studyPage} from './study-ui.js';
import {measureSections,bindMeasures} from './measure.js';
import {dashboardSections} from './dashboard-review.js';
import {operationSections,bindOperations} from './operations.js';
import {mcpSections,bindMcp} from './mcp.js';
import {interfaceSections} from './interfaces.js';
import {auditPage,auditPreview} from './spectrum.js';
import {initBuild} from './build-order.js';
import {standaloneNote} from './standalone.js';
import {eventUnits,listenerUnits} from './events.js';
import {projection,catalogSwitch,groupIntro,reviewPlan,groupChoices} from './proposal.js';
import {guides,contextLinks} from './guides.js';
import {createFlowField} from './field.js';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const d=await fetch('catalog.json').then(x=>{if(!x.ok)throw Error('catalog');return x.json()}).catch(()=>{$('#content').textContent='The catalog could not load. Refresh the page to try again.';throw Error('load')});
import {settingView,settingTerms} from './home/settings.js';
import {glyph} from './home/glyphs.js';
import {invocation,skillAliases,currentHash,currentId,migrateReviewKeys} from './home/trials.js';
const plan=projection(d);
const mark=x=>x.icon&&page!=='original'?'<div class="thumb">'+glyph(x.icon,29)+'</div>':thumbnail(x.index,bucket(x)[1]);
const all=[...d.items,...d.ogm,...plan.groups], lookup=new Map(all.map(x=>[x.id,x])), esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const order=initBuild(plan,esc,x=>prefs.reviews[x.id]);
const tabs=[['components','Components','cube'],['build-order','Build Order','workflow'],['ogm','OGM review','game'],['fleet','Fleet plan','server'],['guide','Agent guide','bolt'],['design','Design notes','book']];
const key='aiur-library-1';
let prefs={saved:[],reviews:{},view:'grid',dark:true}, volatile=false;
try{Object.assign(prefs,JSON.parse(localStorage.getItem(key)||'{}'))}catch{volatile=true}
migrateReviewKeys(prefs);
// Keep any notes from the former Inbox + Executor grouping attached to its inbox.
function oldInbox(r){
 if(r.id!=='group-attention')return r;
 return {...r,id:'attention-inbox',state:'Pending',note:r.note||r.state!=='Pending'?('Earlier Inbox + Executor grouping · '+r.state+' '+r.note).trim():''};
}
if(prefs.reviews['group-attention']){
 const old=oldInbox({...prefs.reviews['group-attention'],id:'group-attention'});
 const inbox=prefs.reviews[old.id]||{state:'Pending',note:''};
 prefs.reviews[old.id]={...inbox,note:[inbox.note,old.note].filter(Boolean).join('\n')};
 delete prefs.reviews['group-attention'];
}
prefs.saved=[...new Set(prefs.saved.map(id=>id==='group-attention'?'attention-inbox':id))];
let timer;
function notify(t){$('#toast').textContent=t;$('#toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('#toast').hidden=true,2300)}
function persist(){try{localStorage.setItem(key,JSON.stringify(prefs));volatile=false}catch{volatile=true;notify('Browser storage unavailable. Export before leaving.')} }
let page='',cat=-1,query='',only=false,form='',role='',decision='',sort='category',current,visible=[],cats,items,isOgm=false,prior;
const opts=['Pending','Keep','Rename','Merge','Split','Internal','Drop'],oo=['Pending','Approve','Revise','Defer','Decline'];
const ogmIds=new Set(d.ogm.map(x=>x.id));
const isReading=()=>['research','design','guide','fleet','build-order','consolidation','spectrum'].includes(page);
const titleOf=x=>page==='original'?x.name:x.proposedName||x.name;
const isO=x=>ogmIds.has(x.id), choices=x=>x.members?groupChoices:isO(x)?oo:opts;
const rev=x=>prefs.reviews[x.id]||{state:x.decision,note:''}, saved=x=>prefs.saved.includes(x.id), bucket=x=>(isO(x)?d.ogcats:d.cats)[x.cat], link=(label,url)=>url.startsWith('#')?'<a class="source" href="'+esc(url)+'">'+esc(label)+'</a>':'<a target="_blank" rel="noopener noreferrer" class="source" href="'+esc(url)+'">'+icon('link',15)+esc(label)+'</a>';
const tag=(x)=>'<span class="chip '+(isO(x)&&rev(x).state!=='Pending'?'picked':x.form==='Proposed'?'proposed':'')+'">'+esc(isO(x)?rev(x).state:x.shipSeparately?'2 releases':x.members?x.members.length+' capabilities':x.form)+'</span>';
const path=x=>isO(x)?'ogm':'components';
const isCatalog=()=>['components','original','consolidation','spectrum'].includes(page);
const groupVotes=(x)=>x.members?x.members.map(m=>m.id):undefined;
function savedEntries(){return isOgm?d.ogm:page==='original'?d.items:[...plan.list,...d.items.filter(x=>!plan.list.includes(x)&&saved(x))]}
const savebtn=x=>'<button data-save="'+x.id+'" class="bookmark plain '+(saved(x)?'on':'')+'" aria-label="'+(saved(x)?'Unsave ':'Save ')+esc(titleOf(x))+'" aria-pressed="'+saved(x)+'" title="'+(saved(x)?'Remove from saved':'Save component')+'">'+icon('save',19,saved(x))+'</button>';
function theme(){document.querySelector('meta[name=theme-color]').content=prefs.dark?'#1a1b1e':'#e7d6b2';document.documentElement.dataset.theme=prefs.dark?'dark':'light';$('#theme').innerHTML=icon(prefs.dark?'sun':'moon',19);$('#theme').title=prefs.dark?'Light theme':'Dark theme'}
theme();
$('#art').innerHTML='<button class="peek" data-image="0" aria-label="Browse dashboard prototypes and screens"><img alt="" src="images/commands-dark.png"><img alt="" src="images/build-dark.png"><span>'+icon('layout',16)+' Screens</span></button>';$('#review').innerHTML=icon('notes',17)+'<span>My review</span>';$('#glass').innerHTML=icon('search',20);
$('#theme').onclick=()=>{prefs.dark=!prefs.dark;theme();persist();document.dispatchEvent(new Event('aiur:themechange'))};
const q=$('#q'), detail=$('#detail'),settings=$('#settings');
const count=(n,w)=>n+' '+w+(n===1?'':'s');
const opt=(values,now)=>values.map(s=>'<option '+(now===s?'selected':'')+' value="'+esc(s)+'">'+esc(s)+'</option>').join('');
function select(label,id,values,now){return '<label>'+label+'<span class="select"><select id="'+id+'">'+opt(values,now)+'</select>'+icon('down',16)+'</span></label>'}
function filters(){
 const n=[form,role,decision].filter(Boolean).length+(sort!=='category'?1:0);
 $('#filterBtn').innerHTML=icon('sliders',17)+'<span>Filter</span>'+(n?'<b>'+n+'</b>':'');
 $('#filterBtn').classList.toggle('active',!!n);
 $('#filterBtn').setAttribute('aria-label','Filter and sort');
 $('#filterPanel').innerHTML=(isOgm?'':select('Form today','byform',['All forms',...new Set(items.map(x=>x.form))],form)+select('Role','byrole',['All roles',...new Set(items.map(x=>x.role))],role))+select('Decision','bydecision',['All decisions',...new Set(isOgm?oo:page==='original'?opts:[...opts,...groupChoices])],decision)+select('Sort by','sort',['Category','Name A–Z','Name Z–A'],sort==='category'?'Category':sort)+'<button class="textbtn" data-clear>Reset</button>';
 $('#chosen').innerHTML=[form,role,decision,sort==='category'?'':sort].map((s,i)=>s?'<button class="chosen" data-remove="'+i+'">'+esc(s)+icon('exit',14)+'</button>':'').join('');
}
function activePage(){
 isOgm=page==='ogm';cats=isOgm?d.ogcats:d.cats; items=isOgm?d.ogm:page==='original'?d.items:plan.list;catalogSwitch(page,d,plan,$);
 $('#tabs').innerHTML=tabs.map(([slug,label,ic])=>'<a href="#'+slug+'" '+((slug===page||slug==='build-order'&&page==='research'||slug==='components'&&isCatalog())?'aria-current="page"':'')+'>'+icon(ic,18)+'<span class="fullLabel">'+label+'</span><span class="shortLabel">'+({components:'Components','build-order':'Build',ogm:'OGM',fleet:'Fleet',guide:'Guide',design:'Notes'})[slug]+'</span>'+(slug==='ogm'?'<span class="smallcount">14</span>':'')+'</a>').join('');
 document.body.classList.toggle('reading',isReading());document.body.classList.toggle('building',['build-order','research'].includes(page));
 $('#toolbar').hidden=isReading();$('#chosen').hidden=isReading();
 q.placeholder=q.ariaLabel='Search '+(isOgm?'proposals':'components')+'…';
 document.title='Aiur · '+(page==='research'?'Research plan':isCatalog()?(page==='spectrum'?'Automation spectrum':page==='consolidation'?'Consolidation':page==='original'?'Original capabilities':'Component library'):tabs.find(t=>t[0]===page)[1]);
 filters();render();
}
function side(){
 const choice=(n,name,ic,total)=>'<button data-cat="'+n+'" class="cat '+(only?n===-2?'active':'':cat===n?'active':'')+'">'+icon(ic,18)+'<span>'+esc(name)+'</span><small>'+total+'</small></button>';
 let txt='<div class="sideHead">Browse</div>'+choice(-1,isOgm?'All proposals':page==='original'?'All capabilities':'All components','grid',items.length)+choice(-2,'Saved','save',savedEntries().filter(saved).length)+'<div class="sideHead divided">Categories</div>'+cats.map(([name,ic],i)=>choice(i,name,ic,items.filter(x=>x.cat===i).length)).join('');
 $('#sidebar').innerHTML=txt;$('#mobileMenu').innerHTML=txt;$('#browse').innerHTML=icon('list',17)+'<span>'+(only?'Saved':cat<0?'Categories':esc(cats[cat][0]))+'</span>'+icon('down',14);
 $('#browse').setAttribute('aria-label','Browse categories');
}
function pageLabel(){
 const title=only?'Saved':cat<0?isOgm?'OGM review':page==='original'?'Original catalog':'Component library':cats[cat][0];
 let caption=only?'Bookmarks saved in this browser.':isOgm?'Open Game Maker proposals awaiting individual sign-off.':cat<0?''+items.length+(page==='original'?' original capabilities':' proposed components')+' across '+cats.length+' categories.':count(items.filter(x=>x.cat===cat).length,'component')+' in this category.';
 $('#banner').innerHTML='<h1>'+esc(title)+'</h1><p>'+esc(caption)+'</p>';
}
function trialLinks(x){
 if(!x.trial||page==='original')return '';
 return '<div class="wrap trialNav"><a class="chosen" href="https://aiur.team/?try='+x.id+'#example">Try this component</a><a class="chosen" href="#guide/skill-routes">Skill routes</a><code>'+esc(invocation(x))+'</code></div>';
}
function categoryBadge(x){
 if(page!=='components')return '<span>'+esc(x.role)+'</span><i></i>';
 const family=d.homepage.categories.find(g=>g.cats.includes(x.cat));
 return '<span class="family" data-family="'+family.id+'">'+esc(d.cats[x.cat][0])+'</span>';
}
const cardSettings=x=>page==='original'||isOgm?null:plan.audit.get(x.id)?.settings;
function entry(x){
 let state=rev(x).state;
 return '<article class="card"><a class="open" data-open="'+x.id+'" href="#'+path(x)+'/'+x.id+'" aria-label="Read about '+esc(titleOf(x))+'">'+mark(x)+'<div class="summary"><h3>'+esc(titleOf(x))+'</h3><p>'+esc(x.short)+'</p>'+settingView(cardSettings(x),esc)+'</div><div class="meta">'+(isOgm?'':categoryBadge(x))+tag(x)+(!isOgm&&state!=='Pending'?'<span class="keep">'+esc(state)+'</span>':'')+'</div></a>'+savebtn(x)+'</article>'
}
function render(){
 if(page==='research'){visible=plan.list;studyPage({d,order,esc,icon,notify});return}
 if(page==='spectrum'){visible=plan.list;auditPage({d,plan,order,$,esc,icon});return}
 if(page==='build-order'){visible=plan.list;order.mount();return}
 if(page==='consolidation'){visible=plan.groups;reviewPlan({d,plan,$,esc,rev,icon,opt,notify,setChoice:(id,state)=>{prefs.reviews[id]={state,note:rev(lookup.get(id)).note};persist()}});return}
 if(page==='design'){design();return}
 if(isReading()){guides(page,{d,plan,lookup,esc,link,$,notify});return}
 side();pageLabel();
 $('#switch').innerHTML=['grid','list'].map(k=>'<button class="plain" data-view="'+k+'" aria-label="'+(k==='grid'?'Grid view':'List view')+'" aria-pressed="'+(k===prefs.view)+'" title="'+(k==='grid'?'Grid view':'List view')+'">'+icon(k,18)+'</button>').join('');
 const keywords=query.toLowerCase().trim().split(/\s+/);
 const pool=only?savedEntries():query.trim()&&page==='components'?[...items,...d.items.filter(x=>d.internal.includes(x.id))]:items;
 visible=pool.filter(x=>(!only||saved(x))&&(cat===-1||x.cat===cat)&&(!role||x.role===role)&&(!form||x.form===form)&&(!decision||rev(x).state===decision)&&keywords.every(k=>[x.name,x.proposedName,x.short,x.long,settingTerms(cardSettings(x)),x.boundary,x.reason,x.role,x.example,x.alias,x.skill,...skillAliases(x),x.trial?.action,...x.reg,x.id,x.id==='tui'?'terminal ui terminal user interface':'',x.id==='cli'?'command line interface':'',x.id==='aiur-sdk'?'software development kit':'',x.id.startsWith('mcp')?'model context protocol':'',bucket(x)[0]].join(' ').toLowerCase().includes(k)));
 const phrase=query.trim().toLowerCase();
 const matchedName=x=>[x,...(x.members||[])].some(m=>[m.id,m.name,m.proposedName].some(n=>n&&n.toLowerCase()===phrase));
 if(phrase.startsWith('/')){
  const current=visible.filter(x=>x.skill===phrase||invocation(x)===phrase);
  const match=current.length?current:visible.filter(x=>skillAliases(x).includes(phrase));
  if(match.length)visible=match;
 }
 if(phrase&&visible.some(matchedName))visible=visible.filter(matchedName);
 if(sort!=='category')visible.sort((a,b)=>titleOf(a).localeCompare(titleOf(b))*(sort==='Name A–Z'?1:-1));
 const group=(name,rows,k)=>!rows.length?'':'<section class="group"><div class="groupHead"><h2>'+esc(name)+'</h2><span class="number">'+rows.length+'</span><div class="rule"></div></div><div class="cards '+prefs.view+'">'+rows.map(entry).join('')+'</div></section>';
 const content=$('#content');
 if(!visible.length){content.innerHTML='<div class="empty">'+icon(only?'save':'search',33)+'<h2>'+(only&&!savedEntries().some(saved)?'No saved items yet':'No matching results')+'</h2><p>'+(only&&!savedEntries().some(saved)?'Use the bookmark on a card to keep it here.':'Try a shorter search or remove a filter.')+'</p><button class="control" data-reset>Show all</button></div>';return}
 const grouped=cat===-1&&sort==='category'&&!only&&(page==='components'||(!query.trim()&&!decision&&!form&&!role));
 content.innerHTML=grouped?cats.map(([name],i)=>group(name,visible.filter(x=>x.cat===i),i)).join(''):group(query.trim()?'Search results':isOgm?'Proposals':'Components',visible);
}
function clear(){form=decision=role='';sort='category';query=q.value='';cat=-1;only=false;closePop();if(items)filters()}
function closePop(){$('#filterPanel').hidden=$('#mobileMenu').hidden=true;$('#filterBtn').setAttribute('aria-expanded','false');$('#browse').setAttribute('aria-expanded','false')}
function togglePanel(panel,btn){let show=panel.hidden;closePop();panel.hidden=!show;btn.setAttribute('aria-expanded',String(show))}
$('#filterBtn').onclick=()=>togglePanel($('#filterPanel'),$('#filterBtn'));
$('#browse').onclick=()=>togglePanel($('#mobileMenu'),$('#browse'));
q.oninput=()=>{query=q.value;render()};
$('#filterPanel').onchange=e=>{const v=e.target.selectedIndex===0?'':e.target.value;switch(e.target.id){case'byform':form=v;break;case'byrole':role=v;break;case'bydecision':decision=v;break;case'sort':sort=v||'category'}filters();render()};
function heading(h,b){return '<section class="bodySec"><h3>'+esc(h)+'</h3>'+b+'</section>'}
const para=(h,t)=>heading(h,'<p>'+esc(t)+'</p>');
function verification(v){
 if(!v)return '';
 const tags=(values,t)=>values.map(z=>'<'+t+'>'+esc(z)+'</'+t+'>').join('');
 return '<div class="proofBlock"><div class="mini">'+icon('check',18)+esc(v.label)+'</div><code>'+esc(v.entry).replaceAll('/', '/<wbr>')+'</code><p>'+esc(v.context)+'</p>'+
 '<table><caption>'+esc(v.title)+'</caption><thead><tr>'+tags(v.columns,'th')+'</tr></thead><tbody>'+v.rows.map(row=>'<tr>'+tags(row,'td')+'</tr>').join('')+'</tbody></table><p class="caption">'+esc(v.note)+'</p></div>';
}
function roleProfiles(x){
 if(['group-build-order','group-runner','build-order'].includes(x.id))return '<div class="wrap"><a class="chosen" href="#components/agent-roles" data-open="agent-roles">Agent Roles and starter profiles</a></div>';
 if(!x.profiles)return '';
 const rows=x.profiles.map(r=>{
  const field=(title,value)=>'<p><strong>'+esc(title)+'</strong> '+esc(value)+'</p>';
  return '<details class="roleProfile"><summary>'+esc(r.name)+'</summary>'+field('When to use it',r.trigger)+field('Load at the start',r.required)+field('Tools to check',r.tools)+field('Optional methods',r.optional)+field('Evidence',r.proof)+'</details>';
 }).join('');
 return heading('Starter profiles','<p>Pick a role to see its suggested instructions, tools and evidence. These are editable proposals. No external skill is installed.</p><div class="roleList">'+rows+'</div>')+para('How Build Order assigns roles','For a searchable feed, tag the query contract with Architecture. Once agreed, use Backend for filtering and Frontend for the search box in parallel. Assign QA to the integrated journey. The tags select instructions without creating extra work items.');
}
function show(x){
 if(!detail.open) prior=document.activeElement;
 current=x;const local=rev(x);
 const baseList=visible.includes(x)?visible:(isO(x)?d.ogm:x.members?plan.groups:plan.owner.get(x.id)?.members||d.items);
 const index=baseList.indexOf(x),og=isO(x), related=[...new Set(x.related.map(id=>page==='components'&&plan.list.includes(x)?plan.owner.get(id)||lookup.get(id):lookup.get(id)))].filter(m=>m!==x);
 const left='<div class="mini">'+icon(bucket(x)[1],17)+esc(bucket(x)[0])+'</div>';
 const nav='<div class="actions">'+savebtn(x)+'<button class="plain" data-copy aria-label="Copy link" title="Copy link">'+icon('link')+'</button><button class="plain" data-close aria-label="Close">'+icon('exit',22)+'</button></div>';
 const section=og?'Proposed change':'How it would work';
 const source=(x.refs||[]).map(([name,url])=>link(name,url)).join('')||
   (og?'<span class="caption">Generalized consumer scenario. A public test fixture is still needed.</span>':'');
 const org=[6,7].includes(x.index),reviewHelp=og?'Your choice is local. It does not authorize implementation.':'Stored in this browser. Export from My review.';
 const registry=x.reg.map(id=>'<a class="reg" target="_blank" rel="noopener" href="'+d.reg[id][1]+'"><code>'+esc(id)+'</code> '+esc(d.reg[id][0])+'</a>').join('');
 detail.innerHTML='<div class="dtop">'+left+nav+'</div><div class="sheet"><div class="descTop">'+mark(x)+'<div><h2>'+esc(x.id==='tui'?'TUI (Terminal UI)':titleOf(x))+'</h2><div class="sub">'+esc(x.shipSeparately?'One feature · Two separate releases':x.members?'Proposed grouping · '+x.members.length+' capabilities':og?'Open Game Maker proposal':org?'Native Aiur component · aiur-team/khala':x.role+' · '+x.form)+'</div></div></div><p class="lead">'+esc(x.short)+'</p>'+settingView(cardSettings(x),esc,true)+order.componentLink(x)+trialLinks(x)+roleProfiles(x)+auditPreview(x,plan,esc)+(x.proposedName?'<p class="caption">'+esc(page==='original'?'Proposed name · '+x.proposedName:'Original entry · '+x.name)+'</p>':'')+(listenerUnits.has(x.id)?'<div class="wrap"><a class="chosen" href="#consolidation/listening">Listener settings and inbox</a></div>':'')+(eventUnits.has(x.id)?'<div class="wrap"><a class="chosen" href="#consolidation/events">Message Bus and Shared Chat</a></div>':'')+verification(x.verification)+groupIntro(x,{plan,d,esc,heading,para})+(x.members?'':screensFor(x)+para(section,x.long)+'<div class="example">'+para(og?'Acceptance test':'Example',x.example)+'</div>'+para('What exists today',x.today)+(x.verification?para('What the cache can share',x.verification.scope)+para('Recommended improvements',x.verification.next):'')+(x.finding?para('From the NUC runs',x.finding):'')+(org?para('Native integration','Keep the code in the Khala repository. Use the same component discovery, configuration, skill directory, independent releases and clean-install tests as other Aiur components. Proposed ID '+x.id+'.'):'')+(og?'':heading('Associated skill','<p><code>'+esc(x.skill)+'</code> <small>Proposed mapping</small></p><p>'+esc(x.guide)+'</p>'))+(og?'':contextLinks(x,d)+heading('Compared with a direct agent','<p>'+esc(x.check)+'</p><p class="caption">Proposed comparison · No verified speed result</p><div class="wrap"><a class="chosen" href="#guide/benchmark">Benchmark method</a><a class="source" href="components/'+x.id+'.json" target="_blank" rel="noopener">Agent record</a></div>')))+(og?'':standaloneNote(x,d,esc))+heading(x.members?'Original registry links':'Sources & registry','<div class="wrap">'+source+'</div>'+(registry?'<div class="registry">'+registry+'</div>':'')+(og||x.members?'':'<p class="caption">'+esc(x.group)+(registry?'':' · No original registry ID')+'</p>'))+heading('Related components','<div class="wrap">'+related.map(z=>'<a class="source" data-open="'+z.id+'" href="#'+path(z)+'/'+z.id+'">'+esc(titleOf(z))+'</a>').join('')+'</div>')+
 '<div class="reviewbox"><h3>My review</h3>'+select('Decision','state',choices(x),local.state)+'<label>Notes<textarea id="notes" rows="3" maxlength="4000" placeholder="Add a reason, rename or proposed change…">'+esc(local.note)+'</textarea></label><p class="caption">'+(volatile?'Storage unavailable. Export before leaving.':reviewHelp)+'</p></div></div>'+
 '<div class="dfoot"><button data-open="'+baseList[(index+baseList.length-1)%baseList.length].id+'">'+icon('prev',15)+' Previous</button><span>'+(index+1)+' of '+baseList.length+'</span><button data-open="'+baseList[(index+1)%baseList.length].id+'">Next '+icon('next',15)+'</button></div>';
 if(!detail.open)detail.showModal();
 detail.querySelector('h2').setAttribute('tabindex','-1');detail.querySelector('h2').focus({preventScroll:true});detail.scrollLeft=0;
 document.body.classList.add('modal');
 detail.querySelector('.sheet').scrollTop=0;
 $('#state').onchange=()=>{updateReview();notify('Decision saved')};
 $('#notes').oninput=updateReview;
 function updateReview(){prefs.reviews[x.id]={state:$('#state').value,note:$('#notes').value};persist()}
}
function dismiss(){
 if(detail.open){
 const lastEvent=$('#eventCase')?.value, evidence=$('#evidence')?.open;
 const ownerSearch=$('#ownerQuery')?{query:$('#ownerQuery').value,mode:$('#ownerModes [aria-pressed="true"]').dataset.mode,count:$$('#ownerRows article').length}:null;
 const activeCase=page==='consolidation'?$('[data-case][aria-pressed="true"]')?.dataset.case:null;
 const expanded=page==='consolidation'?$$('.change:has(details[open])').map(b=>b.id):[];
 detail.close();document.body.classList.remove('modal');current=null;const y=scrollY;render();
 if(lastEvent!=null&&$('#eventCase')){$('#eventCase').value=lastEvent;$('#eventCase').onchange();$('#evidence').open=!!evidence}
 if(ownerSearch&&$('#ownerQuery')){
  $('#ownerModes [data-mode="'+ownerSearch.mode+'"]').click();
  $('#ownerQuery').value=ownerSearch.query;$('#ownerQuery').oninput();
  for(let k=5;k<ownerSearch.count;k+=10)$('#moreOwners').click();
 }
 if(activeCase)$('[data-case="'+activeCase+'"]')?.click();
 expanded.forEach(id=>{const box=document.getElementById(id)?.querySelector('details');if(box)box.open=true});
 window.scrollTo(0,y);
 if(prior?.dataset.open)document.querySelector('[data-open="'+prior.dataset.open+'"]')?.focus({preventScroll:true});else prior?.focus({preventScroll:true})}
}
function closeDetail(){history.replaceState(null,'','#'+page);dismiss()}
detail.addEventListener('cancel',e=>{e.preventDefault();closeDetail()});
detail.onclick=e=>{if(e.target===detail&&(e.clientX<detail.getBoundingClientRect().left||e.clientY<detail.getBoundingClientRect().top))closeDetail()};
function navigate(id,replace=false){
 let x=lookup.get(id);if(!x)return;
 let dest='#'+path(x)+'/'+id;
 if(!isO(x)&&((page==='original'&&!x.members)||page==='consolidation'))dest='#'+page+'/'+id;
 if(replace||detail.open){history.replaceState(null,'',dest);route()}else location.hash=dest;
}
function route(){
 const hash=currentHash(location.hash);
 if(hash!==location.hash)history.replaceState(history.state,'',hash);
 let [tab,id]=location.hash.slice(1).split('/');
 if(id==='group-attention')id='attention-inbox';
 if(tab==='research'&&page===tab){render();scrollTo(0,0);return}
 if(tab==='build-order'&&page===tab){order.route(id);return}
 const next=['research','original','consolidation','spectrum'].includes(tab)?tab:(!['fleet','design','guide','build-order'].includes(tab)&&lookup.has(id))?path(lookup.get(id)):tabs.some(t=>t[0]===tab)?tab:'components';
 if(next!==page){dismiss();page=next;clear();activePage();scrollTo(0,0)}else if(page==='spectrum'||(page==='design'&&id==='operations'))render();else if(page==='guide'&&(id==='pure-skills'||id==='standalone'&&location.hash.split('/')[2]))render();
 if((!isReading()||page==='consolidation')&&lookup.has(id))show(lookup.get(id));
 else{dismiss();if(isReading()){if(id==='workflow-scope'&&page==='guide')$('#workflow-scope details').open=true;if(id)document.getElementById(id)?.scrollIntoView({block:'start'});else scrollTo(0,0)}}
}
window.addEventListener('hashchange',route);
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')closePop();
 if($('#screens').open)return;
 if(e.ctrlKey||e.metaKey||e.altKey||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||settings.open)return;
 if(e.key==='/'&&!isReading()&&!detail.open){e.preventDefault();q.focus()}
 if(detail.open&&(e.key==='ArrowLeft'||e.key==='ArrowRight'))detail.querySelectorAll('.dfoot button')[e.key==='ArrowLeft'?0:1]?.click();
});
document.addEventListener('click',e=>{
 const a=e.target.closest('button,a');if(!e.target.closest('#filterPanel,#filterBtn,#browse,#mobileMenu'))closePop();
 if(!a)return;
 const z=a.dataset;
 if(a.closest('#catalogSwitch')&&a.getAttribute('href')==='#'+page){clear();render();scrollTo(0,0);return}
 if('save'in z){
  const x=lookup.get(z.save);
  prefs.saved=saved(x)?prefs.saved.filter(k=>k!==x.id):[...prefs.saved,x.id];persist();
  if(detail.open)a.outerHTML=savebtn(x);else{render();document.querySelector('[data-save="'+x.id+'"]')?.focus({preventScroll:true})}
 }else if('cat'in z){let c=+z.cat;clear();cat=c<0?-1:c;only=c===-2;render();scrollTo(0,0)}
 else if('view'in z){prefs.view=z.view;persist();render()}
 else if('clear'in z){role=form=decision='';sort='category';filters();render()}
 else if('reset'in z){clear();render();scrollTo(0,0)}
 else if('remove'in z){if(z.remove==='0')form='';if(z.remove==='1')role='';if(z.remove==='2')decision='';if(z.remove==='3')sort='category';filters();render()}
 else if('open'in z&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){e.preventDefault();if(settings.open)settings.close();navigate(z.open)}
 else if('close'in z)closeDetail();
 else if('copy'in z)navigator.clipboard?.writeText(location.href).then(()=>{let b=detail.querySelector('[data-copy]');if(b){b.innerHTML=icon('check');setTimeout(()=>b.innerHTML=icon('link'),1600)}}).catch(()=>window.prompt('Copy this link',location.href));
 else if(a.getAttribute('href')==='#'+page&&!isReading()){clear();render();scrollTo(0,0)}
});
function review(){
 const touched=all.filter(x=>rev(x).state!=='Pending'||rev(x).note);
 settings.innerHTML='<div class="dtop"><h2>My review</h2><button class="plain" data-done aria-label="Close">'+icon('exit',21)+'</button></div><div class="sheet"><p>Decisions, notes and bookmarks stay in this browser. Export a copy to move your review or share it for discussion.</p><p class="caption">'+all.filter(x=>rev(x).state!=='Pending').length+' decisions · '+prefs.saved.length+' saved · '+all.filter(x=>rev(x).note).length+' notes</p><div class="wrap"><button class="primary" id="export">Export review</button><button class="control" id="import">Import review</button><input id="file" type="file" accept=".json,application/json" hidden></div><p id="feedback" role="status"></p><div class="records">'+touched.map(x=>'<button data-open="'+x.id+'"><span>'+esc(titleOf(x))+(isO(x)?' · OGM':x.members?' · Grouping':'')+'</span><b>'+esc(rev(x).state)+'</b>'+(rev(x).note?'<p>'+esc(rev(x).note)+'</p>':'')+'</button>').join('')+'</div></div>';
 if(!settings.open)settings.showModal();
 $('[data-done]').onclick=()=>settings.close();
 $('#export').onclick=()=>{
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify({version:1,entries:all.map(x=>({id:x.id,name:x.name,section:x.members?'consolidation':path(x),members:groupVotes(x),...rev(x),saved:saved(x)}))},null,2)],{type:'application/json'}));a.href=url;a.download='Aiur-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1200)};
 $('#import').onclick=()=>$('#file').click();
 $('#file').onchange=async(e)=>{
  try{let file=e.target.files[0];if(!file||file.size>2000000)throw Error();
   let data=JSON.parse(await file.text());if(data.version!==1||!Array.isArray(data.entries)||!data.entries.length)throw Error();
   let updated={},marked=new Set(prefs.saved),conflict=0;
   for(let r of data.entries){r=oldInbox({...r,id:currentId(r.id)});let x=lookup.get(r.id);if(!x||!choices(x).includes(r.state)||typeof r.note!=='string'||r.note.length>4000||typeof r.saved!=='boolean')throw Error();
    if(r.saved)marked.add(r.id);
    if(r.note||r.state!==x.decision){let old=rev(x);if((old.state!==x.decision||old.note)&&(old.state!==r.state||old.note!==r.note))conflict++;updated[r.id]={state:r.state,note:r.note}}
   }
   if(conflict&&!window.confirm('Replace '+count(conflict,'conflicting review')+' with the imported choices?'))return;
   prefs.saved=[...marked];Object.assign(prefs.reviews,updated);persist();review();render();$('#feedback').textContent='Review imported.';
  }catch{$('#feedback').textContent='Choose a valid Aiur review JSON file.'}
 };
}
$('#review').onclick=review;
function design(){
 const b=d.base,k=d.kh,o=d.og,nuc=d.nuc;
 const cards=[
 ['principles','Design principles','bolt','The fastest route to a verified result',[
 d.method.northStar,
 'Give an agent aiur.team and a goal. It should be able to recommend a native tool, a single component, a combination or no change. Make discovery and inspection possible before setup. Read the Agent guide for examples.',
 'Tear down model silos. Preserve native strengths, bridge unavailable features with authorized open alternatives and carry the same evidence and approval rules across boundaries. Every component and composed workflow competes with a capable direct agent.',
 'Use Rust and TypeScript for rewrites. Keep useful surfaces. Finish the existing multi-repository and multi-machine commitments in the Fleet plan. Keep the direct runner independent from tickets, listeners, gateways and the optional Executor.'],
 [['Analytics','#design/analytics'],['Experiments','#design/experiments'],['Meta-improve','#design/meta-improve'],['Automation spectrum','#spectrum'],['Decisions to review','#design/decisions'],['Standalone use','#guide/standalone'],['V1 plan','#consolidation/v1'],['Ownership audit','#consolidation/owners'],['Shared state','#fleet/storage'],['Linked research','#guide/knowledge'],['Review changes','#consolidation'],['Agent guide','#guide'],['Fleet plan','#fleet']],['capability-routing','direct-agent-benchmark','event-listeners','machine-gateway']],
 ...operationSections(d,plan,esc),
 ...measureSections(d,plan,esc),
 ...dashboardSections(d,esc),
 ...mcpSections(d,plan,esc),
 ...interfaceSections(d,plan,esc),
 ['smart','Model priority','gauge','Smart account selection and effort',d.smartNotes,lookup.get('provider-selection').refs,['group-providers','group-quota','spend-limits','configuration']],
 ['config-cascade','Configuration','sliders','Each component ships its own settings',[d.configurationPolicy.component,d.configurationPolicy.bundle,d.configurationPolicy.cascade,d.configurationPolicy.example,lookup.get('configuration').check],
 [['Config audit','#design/config-audit'],['V0 root schema',b+'src/lib/aiur/config/schema.ex#L112-L160'],['V0 Smart settings','https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema/smart.ex#L1-L24'],['Smart mode','#design/smart'],['Ownership audit','#consolidation/owners']],['configuration','group-providers','group-testing']],
 ['dashboard-slots','Dashboard slots','layout','Components bring their own views',[d.dashboardPolicy.host,d.dashboardPolicy.component,d.dashboardPolicy.embed,d.dashboardPolicy.failures,d.dashboardPolicy.test],[['Visual review','#design/dashboard-review'],['Try a standalone view','#guide/standalone'],['Settings cascade','#design/config-cascade']],['dashboard','ui-kit','group-build-order','request','group-chat']],
 ['executor','Executor','bot','One command center, optional supervision',[lookup.get('executor-fallback').short,lookup.get('executor-fallback').long,lookup.get('executor-fallback').example,lookup.get('executor-fallback').check],[['Executor ticket','#build-order/BO-78'],['Listener flow','#fleet/listeners']],['executor-fallback','attention-inbox','work-claims','request','group-triggers']],
 ['cli-evidence','CLI examples','code','Where the CLI crosses into the web app',[
 'A program should be able to read a Build Order or answer a Request with a Command without running a terminal. Keep input parsing, prompts, terminal layout and exit codes in the CLI. Keep validation, permissions, work and results with the component.',
 'Today the Build Order HTTP endpoint calls BuildOrdersCLI.build. In the other direction, CommandsCLI lists decisions through a web provider. There is already a better example. The dashboard and embedded API call the same Answering code.',
 'Start with a read and a write. Compare the same Build Order, at the same revision and freshness, across clients. Then retry a rework request from another client with the same key. It should return the same result and schedule one attempt. A rejected request must have no effect.'],
 [['Web calls CLI',b+'src/lib/aiur_web/controllers/build_order_api_controller.ex#L20-L28'],['CLI calls web',b+'src/lib/aiur/commands_cli.ex#L114-L125'],['Dashboard answer',b+'src/lib/aiur_web/operator_control_center/decision_answer_commands.ex#L56-L66'],['Embedded answer',b+'src/lib/aiur/commands/host_api.ex#L197-L211']],['cli','tui','dashboard','shared-contracts']],
 ['sdk','Typed clients','cube','A small SDK, one component at a time',[
 'Expose a typed public interface from each Rust or TypeScript component. Let a TypeScript application import only the client it uses. Offer a single convenient SDK entry point without requiring the full factory or a daemon. Use the same types for local and HTTP calls.',
 'Ticket Detail already separates state, transport and rendering. OGM currently assembles an Elixir expression for rework, sends it through the control API and checks for a textual exit marker. A typed rework request would replace that dependency. OGM proposal 07 covers the consumer upgrade.'],
 [['Ticket Detail',b+'packages/aiur-ticket-detail/README.md#L1-L25'],['OGM rework',o+'packages/aiur-client/src/client.ts#L317-L355']],['aiur-sdk','web-api-host','ogm-typed-client']],
 ['khala','Khala & TUI','messages','Shared Chat ships its service and client separately',[
 'Give the Khala backend and frontend the same discovery, settings, skills, releases and independent tests as every native component. Keep their source in aiur-team/khala. Both appear as Keep in this review. Their proposed registry IDs are khala-backend and khala-frontend.',
 'The backend connects existing people and agents. Local channels can run on one machine. Hosted channels support encrypted collaboration. The frontend should let any host supply a compatible channel client and its own styling. Keep channel permissions and encryption with Khala.',
 'Aiur already imports a pinned Khala listener specification. Khala already imports Aiur theme styles. Keep these dependencies limited to small shared packages. The TUI should work directly with a run even without Khala installed.'],
 [['Khala packages',k+'README.md#repository-layout'],['Khala styles',k+'apps/web/src/brand/tokens.css#L1-L9'],['Listener spec',b+'scripts/vendor-listener-spec#L1-L18'],['TUI guide',b+'website/docs-app/guide/tui.md#L93-L102']],['khala-backend','khala-frontend','tui']],
 ['independence','Independent tools','layers','Prove the smallest useful installation',[
 'Each component should accept options directly and own its defaults. The optional configuration library delegates validation to the selected components and preserves unrelated settings. Today, 39 of 67 registry entries directly require configuration.',
 'Have Prewarming prepare the requested revision once. The Workspace Manager should hand 16 workers isolated checkouts. Verify the actual revision, clear path-sensitive files and count setup invocations. A synthetic 16-copy check isolated writes but retained a stray file and a stale absolute path. A real workload benchmark is still needed.',
 'The runner needs a prompt, path, backend, model, limits and sandbox. Verify that a clean consumer can get a final message, events and terminal record with no ticket, label workflow or running daemon.'],
 [['Configuration',b+'src/lib/aiur/config/schema.ex#L112-L160'],['Historical baseline',b+'docs/measurements/2026-06-22-prewarm-run-findings.md#L41-L76']],['configuration','workspace-prewarming','workspace-manager','agent-runner']],
 ['simplicity','Simplicity & adoption','shield','Make reuse measurable',[
 'For each approved replacement, ship only the relevant Rust or TypeScript component. Check dependency cycles, duplicated logic, growth and the installed size. Record what was retired. Treat a tenfold reduction as a hypothesis to test against the same behavior.',
 'Before filing, look for an existing request. Before starting, verify current ownership and overlapping work. A repeated request should reach the existing worker once. Each shipped tool needs a discoverable skill and a working clean-install example.',
 'Select changed components and skills for nightlies, including bundled templates and scripts. Let each project configure patch, minor and major automation independently. Verify published artifacts before upgrading consumers.',
 'For every affected OGM feature, the implementing agent must upgrade OGM, prove the new package is actually in use, verify affected consumers, record rollback and retire the old path. OGM proposals await individual approval. Chat and embedded review design still await the approved prototype.'],
 [['OGM adoption issue','https://github.com/its-everdred/open-game-maker/issues/2963'],['Nightly targets',b+'.github/nightly-release.json']],['duplication-and-growth','related-work-search','work-overlap-check','release-automation','consumer-tests']],
 ['field-notes','NUC findings','pulse','Count time lost and repeated rescues',[
 'The December 15 handoff covers about 545 logs. The NUC ran the December 6 build b647ed64a8. Treat these as historical reproductions to check against current code. Some original logs stayed on the host.',
 'Start with the independent runner. The detailed count is 169 completed runs across 95 tickets. Of 109 ticket folders, 11 earlier attempts never finished and three were still running. Six of the 11 stalled before their first event. Record phase, timeout, process exit and work outcome separately. Have a supervisor close abandoned records.',
 'The highest-cost recurring failure was work that only an operator could unstick. One recovery rule logged 460 lines across 65 tickets left in human review after merge. Multiple lines can describe a single action. Require a next check with a deadline or an explicit human decision for every wait. A merged PR should never request another coding turn just to reconcile the ticket.',
 'Next, diagnose idle capacity. Codex failed to start for 9.5 hours while status suggested a shortage of work. Report the actual reason a ready job cannot start. Stop retrying the failing provider and test recovery before admitting more jobs.',
 'Then address landing. OGM core’s latest completed main check was red for 91.6 of 168 hours in one measured week. Keep publishing outside the merge lock. Treat a cancelled or skipped check as unknown. Verify recovery against the intended revision.',
 'Leave the hourly audit off. Group recurring failures by one signature and owning ticket. Record cost, owner and whether an attempted fix held. Remove the temporary rule or script when the owning fix is verified. Track idle capacity with ready work, stranded ticket-hours, review latency, main-red time and rescues per day.'],
 [['Handoff',nuc+'HANDOFF.md'],['Five-week synthesis',nuc+'meta-improve-synthesis.md#L23-L40'],['Recovery log',nuc+'nuc-findings/incidents.md#L49-L64'],['Driver counts',nuc+'nuc-findings/codex-driver-runs.md#L6-L40'],['Build version',nuc+'nuc-findings/operational-lessons.md#L18-L20'],['Main health',nuc+'ogm-merge-bottleneck-report.md#L1-L6']],['agent-runner','waits-and-recovery','scheduler','main-branch-health','incident-alerts']],
 ['workflows','Example workflows','workflow','From an approved mock to a working app',d.workflowNotes,
 [['Meta-improve','#design/meta-improve'],['Try the workflow examples','https://aiur.team/?try=group-workflow#example'],...d.items.find(x=>x.id==='workflow-packs').refs],
 ['group-workflow','workflow-packs','request','group-triggers','group-testing','pr-evidence-check']],
 ['homepage','Homepage','layout','A single page for people and their agents',[
 d.homepage.publication,d.homepage.iconPolicy,
 'Start with one task. Let readers follow a ticket, see which event wakes a listener and try a review that sends work back. An optional Executor can intervene. It never has to relay routine events. Keep the emitter and listener together on phones.',
 'The prototype condenses queue and dispatch into Claim, planning and local tests into Build, then follows the PR through review, checks and merge. Deployment stays separate. Ticket examples use the existing event vocabulary and proposed listeners. The playback order illustrates automation. It does not estimate time saved.',
 'Show the five positions on the spectrum using real examples. A new model or provider feature should trigger a fresh comparison. Keep a component only where its contribution is measurable or protects a necessary guarantee.'],
 [['Open homepage','https://aiur.team/'],['Simulated fleet','https://aiur.team/#demo'],['Skill routes','#guide/skill-routes'],['Original timeline brief','https://github.com/aiur-team/aiur/issues/4597'],['Timeline data',b+'website/docs-app/.vitepress/theme/components/lifecycle-data.ts'],['Automation spectrum','#spectrum']],['documentation-site','ui-kit','event-listeners','direct-agent-benchmark']],
 ['docs','Docs redesign','book','Ship the documentation with the component',[
 'Refresh aiur.team/docs in the same release as the library changes. Use aiur-style for the logo, fonts, colors, light and dark modes and navigation. Preserve current deep links and product switching. Add the catalog categories and searchable pages for each supported component, including Khala in its own repository.',
 'Start each page with the smallest installation that works. Show standalone use, a factory example, settings, the matching skill, versions and a migration guide. Use the same operation for CLI, SDK and MCP examples where supported. State which features require a host or live run.',
 'Test the examples against the published artifact in a clean project. Verify old links, keyboard navigation, phone screens, both themes and screenshot captions. Keep design exports separate from actual product captures. Update the guide when an operation changes and retire obsolete setup steps.'],
 [['Live Docs','https://aiur.team/docs/guide/quick-start'],['VitePress integration',b+'website/docs-app/.vitepress/theme/index.ts'],['Aiur styles',b+'packages/aiur-style/README.md']],['documentation-site','ui-kit','skill-directory','consumer-tests']],
 ['scope','Sources & scope','book','How to read this catalog',[
 'This December 15 research snapshot maps all 67 original Aiur registry IDs to '+d.items.length+' capabilities. The consolidation proposal groups them into '+plan.list.length+' public entries with one internal helper. One capability can span several packages, and one package can cover several capabilities. Categories describe what a person wants to do. A package count or an independent installation audit would answer a different question.',
 'Descriptions and examples describe the target design. Each entry distinguishes current implementation from proposed use. An existing package may still depend on its host. Skill mappings are recommendations. Registry IDs link to source manifests. The 14 OGM proposals are counted separately.',
 'Keep means the capability belongs in the catalog. Review choices on this site apply to your local copy. They do not change any source repository, file tickets, release components or authorize implementation.'],
 [['Registry',b+'components.json'],['Component review',d.rev],['Replaceable core',d.arch],['Khala',k+'README.md'],['Open Game Maker',o+'AGENTS.md']],[]]
 ];
 $('#sidebar').innerHTML='<div class="sideHead">Design notes</div>'+cards.map(r=>'<a class="cat" href="#design/'+r[0]+'">'+icon(r[2],18)+esc(r[1])+'</a>').join('');
 $('#banner').innerHTML='<h1>Design notes</h1><p>What the code does today and where the boundaries could move.</p>';
 $('#content').innerHTML='<div class="essays">'+cards.map(([id,title,ic,h,ps,refs,rel,extra=''])=>'<section id="'+id+'"><div class="mini">'+icon(ic)+esc(title)+'</div><h2>'+esc(h)+'</h2>'+ps.map(p=>'<p>'+esc(p)+'</p>').join('')+extra+'<div class="wrap">'+rel.map(r=>'<a class="chosen" href="#'+path(lookup.get(r))+'/'+r+'">'+esc(titleOf(lookup.get(r)))+'</a>').join('')+'</div><div class="wrap">'+refs.map(([l,u])=>link(l,u)).join('')+'</div></section>').join('')+'</div>';
 bindOperations(plan,order.ticketFor,esc,$);
 bindMeasures(plan,esc,$);
 bindMcp(d,plan,esc,$);
 const tabs=$$('#interfaces [data-size]');
 for(const t of tabs)t.onclick=()=>{
   tabs.forEach(b=>b.setAttribute('aria-pressed',String(b===t)));
   $$('#interfaces [data-demo]').forEach(p=>p.hidden=p.dataset.demo!==t.dataset.size);
 };
}
const pictures=[
 ['prototype','Build Kanban','Dashboard prototype','Design export with desktop and phone layouts.',d.base+'docs/design/build-kanban/README.md'],
 ['build-dark','Build dashboard','Product capture','Desktop dashboard with example usage and tickets.',d.base+'website/scripts/capture-dashboard.mjs#L21-L40'],
 ['build-phone','Build board on mobile','Implementation preview','Phone layout with a two-column view and sample tickets.',d.base+'docs/design/build-kanban/README.md'],
 ['chat-prototype','Executor chat','Dashboard prototype','Design export with message delivery and disconnected states.',d.base+'docs/design/executor-chat-pane/README.md'],
 ['chat-implemented','Executor chat panel','Implementation preview','A test conversation shown beside the operator controls.',d.base+'docs/design/executor-chat-pane/README.md'],
 ['commands-dark','Request','V0 product capture','This older dashboard shows the former name. In V1 the question is a Request and the reply is a Command.',d.base+'website/scripts/capture-dashboard.mjs#L21-L40'],
 ['khala','Khala channels','Test capture','The Khala web shell with synthetic messages and members.',d.kh+'apps/web/src/shell/shell.visual.spec.ts#L4-L9'],
 ['streamdeck-dark','Stream Deck','Product capture','Example device controls in Aiur’s dashboard.',d.base+'website/scripts/capture-dashboard.mjs#L21-L40']
];
// Khala owns the public, synthetic browser fixture used by this one screenshot.
const imagePath=name=>name==='khala'
 ? 'https://raw.githubusercontent.com/aiur-team/khala/19421c70f4770fd5ea373e4329ddecb76449d12f/apps/web/src/shell/shell.visual.spec.ts-snapshots/dark-frame-1440.png'
 : 'images/'+name+'.png';
const screenMap={121:[3,4],0:[1],1:[5],5:[0,1,3,4,2,5],6:[6],7:[6],11:[1],12:[1],23:[0,1],50:[3,4],51:[3,6],52:[5],65:[1],66:[0,1,2],67:[5],68:[3,4,6],71:[1,5,6],77:[7],89:[1,5],102:[0,2],105:[3,4],106:[5],113:[3,4]};
function screensFor(x){const rows=screenMap[x.index];if(!rows)return '';
return '<div class="shots">'+rows.map(i=>{let [src,title,kind]=pictures[i];return '<button class="shot" data-image="'+i+'"><img loading="lazy" referrerpolicy="no-referrer" src="'+imagePath(src)+'" alt="'+title+'"><span>'+kind+'</span></button>'}).join('')+'</div>'}
const screenBox=$('#screens');
let picture=0;
function displayPicture(i){
 picture=(i+pictures.length)%pictures.length;
 const [src,title,kind,description,source]=pictures[picture];
 screenBox.innerHTML='<div class="dtop"><div><span class="mini">'+kind+'</span><h2>'+title+'</h2></div><button class="plain" data-leave aria-label="Close screenshot" autofocus>'+icon('exit',23)+'</button></div><div class="photo"><button data-zoom aria-label="Toggle zoom"><img referrerpolicy="no-referrer" src="'+imagePath(src)+'" alt="'+title+'"></button></div><div class="picInfo">'+description+' '+link('Source',source)+'</div><div class="dfoot"><button data-image="'+(picture-1)+'">'+icon('prev',16)+' Previous</button><span>'+(picture+1)+' of '+pictures.length+'</span><button data-image="'+(picture+1)+'">Next '+icon('next',16)+'</button></div>';
 if(!screenBox.open)screenBox.showModal()
}
document.addEventListener('click',e=>{
 let el=e.target.closest('[data-image]');if(el)displayPicture(Number(el.dataset.image));
 if(e.target.closest('[data-leave]')||e.target===screenBox)screenBox.close();
 if(e.target.closest('[data-zoom]'))$('.photo').classList.toggle('zoom');
});
screenBox.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.stopPropagation();displayPicture(picture+(e.key==='ArrowLeft'?-1:1))}});
createFlowField($('#field'),{host:$('.hero'),gap:14,spacing:19,fade:0,entranceMs:540});
route();
