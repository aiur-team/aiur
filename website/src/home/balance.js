import {tryPrompt,currentId} from './trials.js';

// The chart, name picker and directory share a single current demonstration.
export function balance({data,glyph,esc,copy}){
 const $=s=>document.querySelector(s);
 const {components,categories,recipes}=data;
 const byId=new Map(components.map(c=>[c.id,c]));
 const board=$('#shelf'),inspector=$('#example'),pick=$('#tryPick'),workflow=$('#tryRecipe');
 const labels=['Explore','Interpret','Collaborate','Automate','Enforce'];
 const direction=['Agent judgment leads','Tools inform the decision','Agents and code share the work','Code handles routine cases','Rules apply every time'];
 const bins=labels.map((label,i)=>components.filter(x=>x.level===i+1));
 board.innerHTML=bins.map((entries,i)=>`<div class="bin" data-band="${i}">
  <div class="binLabel"><strong>${labels[i]}</strong><span>${entries.length}</span></div>
  <div class="parts">${entries.map(c=>`<button aria-label="${esc(c.name)}" data-part="${c.id}" title="${esc(c.name)}" aria-pressed="false" tabindex="-1">${glyph(c.icon,21)}</button>`).join('')}</div>
 </div>`).join('');
 const buttons=[...board.querySelectorAll('button')];
 pick.innerHTML=categories.map(g=>`<optgroup label="${esc(g.title)}">${components.filter(c=>c.category===g.id).sort((a,b)=>a.name.localeCompare(b.name)).map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>`).join('');
 workflow.innerHTML='<option value="">Plan to review</option>'+recipes.map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('');
 const params=new URLSearchParams(location.search);
 const trialId=currentId(params.get('try'));
 if(trialId!==params.get('try')){
  params.set('try',trialId);
  history.replaceState(history.state,'','?'+params+location.hash);
 }
 const recipe=recipes.find(r=>r.id===params.get('workflow'));
 if(recipe)workflow.value=recipe.id;
 function promptFor(c){
  return tryPrompt(c,c.id==='group-workflow'?recipes.find(r=>r.id===workflow.value):null);
 }
 function renderPrompt(){
  const prompt=promptFor(byId.get(pick.value));
  $('#workText').textContent=prompt;
  // Replace the action along with its copy feedback, including a manual fallback.
  $('#workAction').innerHTML=`<button class="primary" id="tryCopy" aria-live="polite">${glyph('clipboard',19)}Copy prompt</button>`;
  $('#tryCopy').onclick=e=>copy(e.currentTarget,prompt);
 }
 function select(id){
  const c=byId.get(id);
  if(!c||inspector.dataset.selected===id)return;
  inspector.dataset.selected=id;
  inspector.dataset.band=c.level-1;
  pick.value=c.id;
  for(const b of buttons){
   const selected=b.dataset.part===id;
   b.tabIndex=selected?0:-1;
   b.setAttribute('aria-pressed',String(selected));
  }
  $('#tryIcon').innerHTML=glyph(c.icon,31);
  $('#tryName').textContent=c.name;
  $('#tryLevel').textContent=direction[c.level-1];
  $('#whichFlow').hidden=c.id!=='group-workflow';
  renderPrompt();
 }
 function reveal(){
  inspector.scrollIntoView({block:'nearest',behavior:'instant'});
 }
 board.onfocusin=e=>select(e.target.closest('[data-part]')?.dataset.part);
 board.onclick=e=>{
  const b=e.target.closest('[data-part]');
  if(!b)return;
  select(b.dataset.part);
  reveal();
 };
 board.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
  const next=buttons[buttons.indexOf(e.target)+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)];
  if(next){e.preventDefault();next.focus();reveal()}
 });
 pick.onchange=()=>{select(pick.value);reveal()};
 workflow.onchange=renderPrompt;
 for(const b of document.querySelectorAll('.abstraction button')){
  if(b instanceof HTMLButtonElement)b.onclick=()=>{select(b.dataset.level);reveal()};
 }
 select(recipe?'group-workflow':byId.has(trialId)?trialId:'work-claims');
 function showWorkflow(){
  select('group-workflow');
  inspector.scrollIntoView({block:'center'});
  workflow.focus({preventScroll:true});
 }
 return {select,promptFor,showWorkflow};
}
