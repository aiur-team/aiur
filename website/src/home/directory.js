import {settingView,settingTerms} from './settings.js';
import {examples} from './examples.js';
import {invocation,currentHash} from './trials.js';
import {levels} from './balance.js';

const featured=['group-build-order','workspace-prewarming','group-quota','request','group-code-health','group-skills'];
const stop=new Set('a an the do how my for can to on i and with of in'.split(' '));
const terms={mockup:'mock',fidelity:'mock',implementation:'implement',watching:'monitor',cheaper:'cost',sandboxing:'sandbox',duplicate:'existing',duplicates:'existing',billing:'cost',pricing:'cost',pulls:'pull',limits:'limit',tokens:'token',worktrees:'checkout',worktree:'checkout',permissions:'permission',cache:'cach',caching:'cach',gh:'github',rate:'budget',agents:'agent',reviews:'review',releases:'release',handoffs:'handoff',messages:'message',monitoring:'monitor',roles:'role',testing:'test'};
const clean=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function checkTerms({method,rule,issues,workflows=[],handoffs=[]}){
 return [method,rule,...Object.keys(issues),...Object.values(issues),workflows.length?'workflow':'',handoffs.length?'handoff':''].join(' ');
}
const $=s=>document.querySelector(s);
export function directory({data,esc,menu,copy,glyph,trial}){
 const {categories,components,recipes}=data,byId=new Map(components.map(x=>[x.id,x]));
 const search=$('#libraryQuery'),nav=$('#categories'),list=$('#results'),tally=$('#tally'),action=$('#all'),modal=$('#finder'),about=$('#about');
 const groups=new Map(categories.map(c=>[c.id,c]));
 const searchText=new Map(components.map(c=>[c.id,clean([c.name,c.id,invocation(c),c.summary,settingTerms(c.settings),checkTerms(c.verification),examples[c.id][0],c.example,c.area,...c.also,groups.get(c.category).title,c.trial.goal,c.id==='group-workflow'?recipes.map(r=>[r.name,r.goal,...r.stages.flat()].join(' ')).join(' '):''].join(' '))]));
 const pill=c=>`<span class="family" data-family="${c.category}">${esc(groups.get(c.category).title)}</span>`;
 const menuItems=[{id:'featured',art:'sparkles',title:'Featured'},{id:'all',art:'squares-2x2',title:'All components'},...categories];
 const params=new URLSearchParams(location.search),filter=$('#levelFilter');
 let level=/^[1-5]$/.test(params.get('level'))?params.get('level'):'all';
 let selected=menuItems.find(m=>m.id===params.get('category'))?.id||(level==='all'?'featured':'all');
 let matches=[],opener=null,opened=null,view='grid';
 try{view=localStorage.getItem('aiur-view')||view}catch{}

 if(!['grid','list'].includes(view))view='grid';
 const navRow=g=>`<button class="category" data-nav="${g.id}" data-family="${g.id}" aria-pressed="false">${glyph(g.art,20)}<span>${esc(g.title)}</span><small></small></button>`;
 nav.innerHTML=menuItems.map(navRow).join('');
 filter.innerHTML=`<div class="levelHeading"><b>Determinism</b><span id="levelGuide"></span></div>
   <div class="levelChoices">
    <button type="button" data-filter-level="all" aria-controls="results" aria-label="All levels">All<span> levels</span></button>
    ${levels.map(([label,description],i)=>`<button type="button" data-filter-level="${i+1}" data-band="${i}" aria-controls="results" title="${esc(description)}"><b>${i+1}</b> ${label}</button>`).join('')}
   </div>`;
 const levelMark=c=>`<span class="levelMark" data-band="${c.level-1}" title="Determinism ${c.level}/5 · ${levels[c.level-1][0]}">
   <span class="levelMeter" aria-hidden="true">${levels.map((_,i)=>`<i${i<c.level?' class="filled"':''}></i>`).join('')}</span>
   <span class="levelValue">${c.level}/5</span></span>`;
 const rank=(c,q)=>clean(c.name)===q?0:clean(c.name).startsWith(q)?1:clean(c.name).includes(q)?2:clean(invocation(c)).includes(q)?3:c.id==='group-workflow'&&recipes.some(r=>clean(r.name).includes(q))?4:5;
 function card(c){
  return `<article class="unit" data-family="${c.category}" data-level="${c.level}">
    <button class="readUnit" data-entry="${c.id}" aria-label="Explore ${esc(c.name)}" aria-description="Determinism ${c.level} of 5 · ${levels[c.level-1][0]}" aria-haspopup="dialog">
      <span class="unitTop">${glyph(c.icon,30)}${pill(c)}</span>
      <span class="unitHeading"><strong>${esc(c.name)}</strong>${levelMark(c)}</span>
      <span class="unitSummary">${esc(examples[c.id][0])}</span>
      ${settingView(c.settings,esc)}
    </button>
    <div class="unitFoot"><code>${esc(c.skill.split(' ')[0])}</code><button class="copyUnit" data-copy="${c.id}" aria-label="Copy agent prompt for ${esc(c.name)}" title="Copy agent prompt">${glyph('clipboard',16)}Copy prompt</button></div>
   </article>`;
 }
 function groupedCards(q){
  const sections=categories.map(g=>({g,rows:matches.filter(c=>c.category===g.id)})).filter(s=>s.rows.length);
  // Lead with the best search result and keep keyboard navigation in reading order.
  if(q)sections.sort((a,b)=>rank(a.rows[0],q)-rank(b.rows[0],q));
  matches=sections.flatMap(s=>s.rows);
  return sections.map(({g,rows})=>`<section class="directoryGroup" data-family="${g.id}" aria-labelledby="group-${g.id}">
    <h4 id="group-${g.id}">${glyph(g.art,18)}${esc(g.title)}<span>${rows.length}</span></h4>
    ${rows.map(card).join('')}
   </section>`).join('');
 }
 function render(){
  const q=clean(search.value),words=q.split(' ').filter(w=>w&&!stop.has(w));
  const ticket=/^(v1 \d+ [a-z]|\d{4,})$/.test(q);
  const current=components.filter(c=>q&&[c.skill,invocation(c)].some(cmd=>clean(cmd)===q));
  const exact=current.length?current:components.filter(c=>q&&c.also.some(cmd=>cmd.startsWith('/')&&clean(cmd)===q));
  const found=ticket?components.filter(c=>Object.entries(c.verification.issues).some(([key,n])=>q===clean(key)||q===String(n)))
    :exact.length?exact:components.filter(c=>words.every(w=>searchText.get(c.id).includes(w)||(terms[w]&&searchText.get(c.id).includes(terms[w]))));
  const pool=level==='all'?found:found.filter(c=>c.level===Number(level));
  const filtered=(id,rows=pool)=>id==='featured'?featured.map(k=>byId.get(k)).filter(x=>rows.includes(x)):id==='all'?rows:rows.filter(c=>c.category===id);
  for(const b of filter.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.filterLevel===level));
  $('#levelGuide').textContent=level==='all'?'From agent judgment to fixed rules':levels[level-1][1];
  for(const b of nav.children){
   b.setAttribute('aria-pressed',String(b.dataset.nav===selected));
   b.querySelector('small').textContent=filtered(b.dataset.nav).length;
  }
  matches=filtered(selected).slice();
  if(q)matches.sort((a,b)=>rank(a,q)-rank(b,q));
  $('#scopeName').textContent=q&&selected==='all'?'Search results':menuItems.find(m=>m.id===selected).title;
  tally.textContent=matches.length+(matches.length===1?' component':' components');
  list.dataset.scope=selected;list.classList.toggle('dense',matches.length>9);
  const cards=selected==='all'?groupedCards(q):matches.map(card).join('');
  const reset=filtered(selected,found).length?'level':pool.length?'scope':'clear';
  const recovery={
   level:['Other levels match your selection.','Show all levels'],
   scope:['Try the same filters across all categories.','Search all categories'],
   clear:['Try a shorter search or a task like “review” or “token limits”.','Clear filters']
  }[reset];
  list.innerHTML=cards||`<div class="empty"><h3>No matching components</h3><p>${recovery[0]}</p><button class="secondary" data-reset="${reset}">${recovery[1]}</button></div>`;
  action.hidden=!matches.length||!!q;
  action.textContent=level!=='all'?'Show all levels':selected==='all'?'Show featured components':'Browse all '+components.length+' components';
 }
 function setView(next){
  view=next;list.dataset.view=view;
  document.querySelectorAll('[data-view][aria-pressed]').forEach(b=>b.setAttribute('aria-pressed',String(b.getAttribute('data-view')===view)));
  try{localStorage.setItem('aiur-view',view)}catch{}
 }
 function selectCategory(id){
  selected=id;
  const url=new URL(location.href);
  if(id==='featured'&&level==='all')url.searchParams.delete('category');
  else url.searchParams.set('category',id);
  if(level==='all')url.searchParams.delete('level');
  else url.searchParams.set('level',level);
  history.replaceState(history.state,'',url);
 }
 function choose(id,reset=false){
  if(reset)search.value='';
  selectCategory(id);render();
  const top=$('#directoryBody').getBoundingClientRect().top,head=$('#mast').offsetHeight;
  const bottom=list.getBoundingClientRect().bottom;
  if(top<head||bottom>innerHeight||top>innerHeight*.6){
   window.scrollTo({top:scrollY+top-head-6,behavior:'instant'});
  }
  revealCategory();
 }
 function revealCategory(){
  if(nav.scrollWidth<=nav.clientWidth)return;
  const btn=nav.querySelector('[aria-pressed="true"]'),left=btn.getBoundingClientRect().left-nav.getBoundingClientRect().left;
  if(left<0||left+btn.offsetWidth>nav.clientWidth)nav.scrollLeft+=left-10;
 }
 nav.onclick=e=>{const b=e.target.closest('[data-nav]');if(b)choose(b.dataset.nav)};
 filter.onclick=e=>{
  const button=e.target.closest('[data-filter-level]');if(!button)return;
  const browseAll=selected==='featured'&&level==='all'&&button.dataset.filterLevel!=='all';
  level=button.dataset.filterLevel;
  selectCategory(browseAll?'all':selected);
  render();revealCategory();
 };
 $('.viewChoice').onclick=e=>{const b=e.target.closest('button');if(b)setView(b.dataset.view)};
 action.onclick=()=>{
  if(level!=='all'){level='all';choose(selected)}
  else choose(selected==='all'?'featured':'all',true);
  list.querySelector('button')?.focus({preventScroll:true});
 };
 search.oninput=()=>{if(selected==='featured'&&search.value)selectCategory('all');render();revealCategory()};
 search.onkeydown=e=>{
  if(e.key==='Enter'&&matches.length){e.preventDefault();open(matches[0].id)}
  if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('button')?.focus()}
 };
 function open(id,fromLink=false){
  const c=byId.get(id);if(!c)return;
  if(!modal.open)opener=document.activeElement;
  opened=c;trial.select(id);
  $('#componentCategory').innerHTML=pill(c);
  $('#componentSpec').href=c.spec;
  const {rule,workflows,handoffs}=c.verification;
  const exampleLabel=handoffs?'Handoff examples':workflows?'Workflow examples':'Ticket examples';
  const [subtitle,...steps]=examples[id];
  about.dataset.family=c.category;
  const flow=steps.map(([icon,label])=>`<li><span>${glyph(icon,32)}</span><strong>${esc(label)}</strong></li>`).join('');
  about.innerHTML=`<div class="unitTitle">${glyph(c.icon,38)}<h2 id="componentName">${esc(c.name)}</h2></div>
   <p>${esc(subtitle)}</p>
   <ol class="flow" aria-label="Example">${flow}</ol>
   <div class="proposedCheck">
    <p><strong>Proposed check</strong> · ${esc(rule)}</p>
    <a href="${esc(c.spec)}#verification-plan">Verification plan</a>
    <a href="${esc(c.spec)}#ticket-examples">${exampleLabel}</a>
   </div>
   <details class="levelDetail">
    <summary>Determinism ${levelMark(c)}<span>${levels[c.level-1][0]}</span>${glyph('chevron-down',18)}</summary>
    <dl><dt>Agent judgment</dt><dd>${esc(c.judgment)}</dd><dt>Code</dt><dd>${esc(c.operation)}</dd></dl>
   </details>
   ${settingView(c.settings,esc,true)}
   <div class="trial"><p id="previewPrompt">${esc(trial.promptFor(c))}</p>
    <button class="primary" data-copy="${c.id}">${glyph('clipboard',18)}Copy prompt</button>
   </div>
   <div class="trialLinks"><code>Proposed skill · ${esc(invocation(c))}</code>
    ${id==='group-workflow'?'<a href="#example" data-recipes>Choose workflow</a>':''}
    <a href="/docs/skills">Available skills</a></div>`;
  if(!modal.open){modal.showModal();document.documentElement.classList.add('locked')}
  about.scrollTop=0;$('#close').focus({preventScroll:true});
  if(!fromLink)history.pushState({aiurDemo:true},'','#component/'+id);
 }
 function hide(){if(modal.open)modal.close();document.documentElement.classList.remove('locked');opener?.focus?.({preventScroll:true});opened=null}
 function close(){
  hide();if(history.state?.aiurDemo)history.back();else history.replaceState(null,'','#components');
 }
 function restore(){
  const hash=currentHash(location.hash);
  if(hash!==location.hash)history.replaceState(history.state,'',hash);
  const id=hash.split('#component/')[1];
  if(id&&byId.has(id)){if(opened?.id!==id)open(id,true)}
  else if(modal.open)hide();
 }
 $('#close').onclick=close;
 modal.oncancel=e=>{e.preventDefault();close()};
 modal.onclick=e=>{
  if(e.target!==modal)return;
  const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
 };
 function handle(e){
  const b=e.target.closest('button,a');if(!b)return;
  if(b.dataset.entry)open(b.dataset.entry);
  if(b.dataset.copy){trial.select(b.dataset.copy);copy(b,trial.promptFor(byId.get(b.dataset.copy)))}

  if(b.hasAttribute('data-reset')){
   const reset=b.dataset.reset;
   if(reset!=='scope')level='all';
   choose(reset==='level'?selected:'all',reset==='clear');
   list.querySelector('button')?.focus({preventScroll:true});
  }
  if(b.hasAttribute('data-recipes')){e.preventDefault();hide();history.replaceState(null,'','#example');trial.showWorkflow()}
 }
 list.onclick=about.onclick=handle;
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&$('#nav').classList.contains('show')){menu(false);$('#menu').focus()}
  if(e.key==='/'&&!modal.open&&!$('#yardView').open&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target instanceof Element&&!e.target.matches('textarea,input,select')){
   e.preventDefault();search.focus({preventScroll:true});search.select();$('#components').scrollIntoView();
  }
 });
 setView(view);render();revealCategory();
 window.addEventListener('popstate',restore);
 if(location.hash.startsWith('#component/')){$('#components').scrollIntoView({behavior:'instant'});restore()}
 return open;
}
