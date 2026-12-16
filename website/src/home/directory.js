import {settingView,settingTerms} from './settings.js';
import {examples} from './examples.js';
import {invocation,currentHash} from './trials.js';

const featured=['group-build-order','workspace-prewarming','group-quota','request','group-code-health','group-skills'];
const stop=new Set('a an the do how my for can to on i and with of in'.split(' '));
const terms={mockup:'mock',fidelity:'mock',implementation:'implement',watching:'monitor',cheaper:'cost',sandboxing:'sandbox',duplicate:'existing',duplicates:'existing',billing:'cost',pricing:'cost',pulls:'pull',limits:'limit',tokens:'token',worktrees:'checkout',worktree:'checkout',permissions:'permission',cache:'cach',caching:'cach',gh:'github',rate:'budget',agents:'agent',reviews:'review',releases:'release',handoffs:'handoff',messages:'message',monitoring:'monitor',roles:'role',testing:'test'};
const clean=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const $=s=>document.querySelector(s);
export function directory({data,esc,menu,copy,glyph,trial}){
 const {categories,components,recipes}=data,byId=new Map(components.map(x=>[x.id,x]));
 const search=$('#libraryQuery'),nav=$('#categories'),list=$('#results'),tally=$('#tally'),action=$('#all'),modal=$('#finder'),about=$('#about');
 const groups=new Map(categories.map(c=>[c.id,c]));
 const searchText=new Map(components.map(c=>[c.id,clean([c.name,c.id,invocation(c),c.summary,settingTerms(c.settings),examples[c.id][0],c.example,c.area,...c.also,groups.get(c.category).title,c.trial.goal,c.id==='group-workflow'?recipes.map(r=>[r.name,r.goal,...r.stages.flat()].join(' ')).join(' '):''].join(' '))]));
 const pill=c=>`<span class="family" data-family="${c.category}">${esc(groups.get(c.category).title)}</span>`;
 const menuItems=[{id:'featured',art:'sparkles',title:'Featured'},{id:'all',art:'squares-2x2',title:'All components'},...categories];
 const initial=new URLSearchParams(location.search).get('category');
 let selected=menuItems.find(m=>m.id===initial)?.id||'featured',matches=[],opener=null,opened=null,view='grid';
 try{view=localStorage.getItem('aiur-view')||view}catch{}

 if(!['grid','list'].includes(view))view='grid';
 const navRow=g=>`<button class="category" data-nav="${g.id}" data-family="${g.id}" aria-pressed="false">${glyph(g.art,20)}<span>${esc(g.title)}</span><small></small></button>`;
 nav.innerHTML=menuItems.map(navRow).join('');
 const rank=(c,q)=>clean(c.name)===q?0:clean(c.name).startsWith(q)?1:clean(c.name).includes(q)?2:clean(invocation(c)).includes(q)?3:c.id==='group-workflow'&&recipes.some(r=>clean(r.name).includes(q))?4:5;
 function card(c){
  return `<article class="unit" data-family="${c.category}">
    <button class="readUnit" data-entry="${c.id}" aria-label="Explore ${esc(c.name)}" aria-haspopup="dialog">
      <span class="unitTop">${glyph(c.icon,30)}${pill(c)}</span>
      <strong>${esc(c.name)}</strong><span class="unitSummary">${esc(examples[c.id][0])}</span>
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
  const current=components.filter(c=>q&&[c.skill,invocation(c)].some(cmd=>clean(cmd)===q));
  const exact=current.length?current:components.filter(c=>q&&c.also.some(cmd=>cmd.startsWith('/')&&clean(cmd)===q));
  const pool=exact.length?exact:components.filter(c=>words.every(w=>searchText.get(c.id).includes(w)||(terms[w]&&searchText.get(c.id).includes(terms[w]))));
  const filtered=id=>id==='featured'?featured.map(k=>byId.get(k)).filter(x=>pool.includes(x)):id==='all'?pool:pool.filter(c=>c.category===id);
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
  list.innerHTML=cards||`<div class="empty"><h3>No matching components</h3><p>${pool.length?'Try the same search across all categories.':'Try a shorter search or a task like “review” or “token limits”.'}</p><button class="secondary" data-reset="${pool.length?'scope':'clear'}">${pool.length?'Search all categories':'Clear filters'}</button></div>`;
  action.hidden=!matches.length||!!q;
  action.textContent=selected==='all'?'Show featured components':'Browse all '+components.length+' components';
 }
 function setView(next){
  view=next;list.dataset.view=view;
  document.querySelectorAll('[data-view][aria-pressed]').forEach(b=>b.setAttribute('aria-pressed',String(b.getAttribute('data-view')===view)));
  try{localStorage.setItem('aiur-view',view)}catch{}
 }
 function selectCategory(id){
  selected=id;
  const url=new URL(location.href);
  if(id==='featured')url.searchParams.delete('category');
  else url.searchParams.set('category',id);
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
  const btn=nav.querySelector('[data-nav="'+id+'"]');
  if(nav.scrollWidth>nav.clientWidth)nav.scrollLeft=btn.offsetLeft-nav.offsetLeft-10;
 }
 nav.onclick=e=>{const b=e.target.closest('[data-nav]');if(b)choose(b.dataset.nav)};
 $('.viewChoice').onclick=e=>{const b=e.target.closest('button');if(b)setView(b.dataset.view)};
 action.onclick=()=>{choose(selected==='all'?'featured':'all',true);list.querySelector('button')?.focus({preventScroll:true})};
 search.oninput=()=>{if(selected==='featured'&&search.value)selectCategory('all');render()};
 search.onkeydown=e=>{
  if(e.key==='Enter'&&matches.length){e.preventDefault();open(matches[0].id)}
  if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('button')?.focus()}
 };
 function open(id,fromLink=false){
  const c=byId.get(id);if(!c)return;
  if(!modal.open)opener=document.activeElement;
  opened=c;trial.select(id);
  $('#componentCategory').innerHTML=pill(c);
  const [subtitle,...steps]=examples[id];
  about.dataset.family=c.category;
  const flow=steps.map(([icon,label])=>`<li><span>${glyph(icon,32)}</span><strong>${esc(label)}</strong></li>`).join('');
  about.innerHTML=`<div class="unitTitle">${glyph(c.icon,38)}<h2 id="componentName">${esc(c.name)}</h2></div>
   <p>${esc(subtitle)}</p>
   <ol class="flow" aria-label="Example">${flow}</ol>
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

  if(b.hasAttribute('data-reset'))choose('all',b.dataset.reset==='clear');
  if(b.hasAttribute('data-recipes')){e.preventDefault();hide();history.replaceState(null,'','#example');trial.showWorkflow()}
 }
 list.onclick=about.onclick=handle;
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&$('#nav').classList.contains('show')){menu(false);$('#menu').focus()}
  if(e.key==='/'&&!modal.open&&!$('#yardView').open&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target instanceof Element&&e.target!==search&&!e.target.matches('textarea,input')){
   e.preventDefault();search.focus({preventScroll:true});search.select();$('#components').scrollIntoView();
  }
 });
 setView(view);render();
 window.addEventListener('popstate',restore);
 if(location.hash.startsWith('#component/')){$('#components').scrollIntoView({behavior:'instant'});restore()}
 return open;
}
