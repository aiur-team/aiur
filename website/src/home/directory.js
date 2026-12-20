import {settingView,settingTerms} from './settings.js';
import {examples} from './examples.js';
import {invocation,currentHash} from './trials.js';
import {levels} from './balance.js';

const stop=new Set('a an the do how my for can to on i and with of in'.split(' '));
const terms={mockup:'mock',fidelity:'mock',implementation:'implement',watching:'monitor',cheaper:'cost',sandboxing:'sandbox',duplicate:'existing',duplicates:'existing',billing:'cost',pricing:'cost',pulls:'pull',limits:'limit',tokens:'token',worktrees:'checkout',worktree:'checkout',permissions:'permission',cache:'cach',caching:'cach',gh:'github',rate:'budget',agents:'agent',reviews:'review',releases:'release',handoffs:'handoff',messages:'message',monitoring:'monitor',roles:'role',testing:'test'};
const clean=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function checkTerms({method,rule,issues,workflows=[],handoffs=[]}){
 return [method,rule,...Object.keys(issues),...Object.values(issues),workflows.length?'workflow':'',handoffs.length?'handoff':''].join(' ');
}
const $=s=>document.querySelector(s);
export function directory({data,esc,menu,copy,glyph,trial}){
 const {categories,components,recipes}=data,byId=new Map(components.map(x=>[x.id,x]));
 const search=$('#libraryQuery'),modal=$('#finder'),about=$('#about');
 const groups=new Map(categories.map(c=>[c.id,c]));
 const searchText=new Map(components.map(c=>[c.id,clean([c.name,c.id,invocation(c),c.summary,settingTerms(c.settings),checkTerms(c.verification),examples[c.id][0],c.example,c.area,...c.also,groups.get(c.category).title,c.trial.goal,c.id==='group-workflow'?recipes.map(r=>[r.name,r.goal,...r.stages.flat()].join(' ')).join(' '):''].join(' '))]));
 const pill=c=>`<span class="family" data-family="${c.category}">${esc(groups.get(c.category).title)}</span>`;
 const levelMark=c=>`<span class="levelMark" data-band="${c.level-1}" title="Determinism ${c.level}/5 · ${levels[c.level-1][0]}">
   <span class="levelMeter" aria-hidden="true">${levels.map((_,i)=>`<i${i<c.level?' class="filled"':''}></i>`).join('')}</span>
   <span class="levelValue">${c.level}/5</span></span>`;
 const rank=(c,q)=>clean(c.name)===q?0:clean(c.name).startsWith(q)?1:clean(c.name).includes(q)?2:clean(invocation(c)).includes(q)?3:c.id==='group-workflow'&&recipes.some(r=>clean(r.name).includes(q))?4:5;
 let opener=null,opened=null;
 // An exact command wins. Otherwise every word must match, and the best name match comes first.
 function find(text){
  const q=clean(text),words=q.split(' ').filter(w=>w&&!stop.has(w));
  const ticket=/^(v1 \d+ [a-z]|\d{4,})$/.test(q);
  const current=components.filter(c=>q&&[c.skill,invocation(c)].some(cmd=>clean(cmd)===q));
  const exact=current.length?current:components.filter(c=>q&&c.also.some(cmd=>cmd.startsWith('/')&&clean(cmd)===q));
  const found=ticket?components.filter(c=>Object.entries(c.verification.issues).some(([key,n])=>q===clean(key)||q===String(n)))
    :exact.length?exact:components.filter(c=>words.every(w=>searchText.get(c.id).includes(w)||(terms[w]&&searchText.get(c.id).includes(terms[w]))));
  return found.sort((a,b)=>rank(a,q)-rank(b,q));
 }
 function open(id,fromLink=false){
  const c=byId.get(id);if(!c)return;
  if(!modal.open)opener=document.activeElement;
  opened=c;trial.select(id);
  $('#componentCategory').innerHTML=pill(c);
  $('#componentSpec').href=c.spec;
  const {rule,workflows,handoffs}=c.verification;
  const exampleLabel=handoffs?'Handoff examples':workflows?'Workflow examples':'Ticket examples';
  const [,...steps]=examples[id];
  about.dataset.family=c.category;
  const flow=steps.map(([icon,label])=>`<li><span>${glyph(icon,32)}</span><strong>${esc(label)}</strong></li>`).join('');
  about.innerHTML=`<div class="unitTitle">${glyph(c.icon,38)}<h2 id="componentName">${esc(c.name)}</h2></div>
   <p>${esc(c.summary)}</p>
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
 about.onclick=e=>{
  const b=e.target.closest('button,a');if(!b)return;
  if(b.dataset.copy){trial.select(b.dataset.copy);copy(b,trial.promptFor(byId.get(b.dataset.copy)))}
  if(b.hasAttribute('data-recipes')){e.preventDefault();hide();history.replaceState(null,'','#example');trial.showWorkflow()}
 };
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&$('#nav').classList.contains('show')){menu(false);$('#menu').focus()}
  if(e.key==='/'&&!modal.open&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target instanceof Element&&!e.target.matches('textarea,input,select')){
   e.preventDefault();search.focus({preventScroll:true});search.select();$('#components').scrollIntoView();
  }
 });
 window.addEventListener('popstate',restore);
 if(location.hash.startsWith('#component/')){$('#components').scrollIntoView({behavior:'instant'});restore()}
 return {open,find};
}
