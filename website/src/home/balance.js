import {tryPrompt,currentId} from './trials.js';

// The directory, detail sheet and prompt picker share the proposal's five levels.
export const levels=[
 ['Skill only','An agent uses existing tools.'],
 ['Skill-led','An agent leads. Code handles a small, repeatable task.'],
 ['Shared','An agent decides and code verifies the result.'],
 ['Code-led','Code runs the task. An agent can handle exceptions.'],
 ['Code','Routine execution needs no model judgment.']
];

export function balance({data,glyph,esc,copy}){
 const $=s=>document.querySelector(s);
 const {components,categories,recipes}=data;
 const byId=new Map(components.map(c=>[c.id,c]));
 const inspector=$('#example'),pick=$('#tryPick'),workflow=$('#tryRecipe');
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
  $('#tryIcon').innerHTML=glyph(c.icon,31);
  $('#tryName').textContent=c.name;
  $('#tryLevel').textContent=`Determinism ${c.level}/5 · ${levels[c.level-1][0]}`;
  $('#whichFlow').hidden=c.id!=='group-workflow';
  renderPrompt();
 }
 function reveal(){
  inspector.scrollIntoView({block:'nearest',behavior:'instant'});
 }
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
