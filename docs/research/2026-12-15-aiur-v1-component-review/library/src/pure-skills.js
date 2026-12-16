// Design review only. These examples never register a skill or alter a ticket.
import {skillRoute} from './home/trials.js';

export function skillDrafts(library,plan){
 const {actions,sources}=library.study;
 const homes=new Map(plan.list.map(x=>[x.id,x]));
 return actions.map(a=>{
  const owner=homes.get(a.owner);
  const entry=owner&&skillRoute(owner).entry;
  const rule=library.shared[a.rule]?.text;
  const instruction=[a.method,rule,'Use only the supplied evidence. Make no changes.'].join(' ');
  return {...a,owner,command:entry+' '+a.action,ruleText:rule,instruction,
   examplePrompt:instruction+'\n\n'+a.example,refs:a.sources.map(id=>sources[id])};
 });
}

export function pureSkills({d,plan,block,details,refs,esc,p,line}){
 const lib=d.skillLibrary,source=lib.study.sources;
 const items=skillDrafts(lib,plan);
 const groups=[...new Set(items.map(a=>a.group))];
 const title=x=>x.proposedName||x.name;
 const ownerLink=x=>'<a class="inlineUnit" href="#components/'+esc(x.id)+'">'+esc(title(x))+'</a>';
 const groupTitles=['Try first','Plan the work','Review and learn'];
 const menu=groups.map((group,i)=>{
  const rows=items.filter(a=>a.group===group);
  return {label:groupTitles[i],rows};
 });
 const chooser=menu.map(({label,rows})=>`<optgroup label="${label}">${rows.map(a=>`<option value="${a.action}">${esc(a.title)}</option>`).join('')}</optgroup>`).join('');
 const list=menu.map(({label,rows})=>`<div class="psGroup"><h3>${label}</h3>${rows.map(a=>`<button data-draft="${a.action}">${esc(a.title)}</button>`).join('')}</div>`).join('');
 const pureNames=plan.list.filter(x=>plan.audit.get(x.id)?.level===1).map(title);
 const html=block(7,'What can an agent do with instructions alone?',
  p(`Of ${plan.list.length} components, ${esc(pureNames.join(', '))} stands alone at the skill-only end of the spectrum. Try these ${items.length} smaller tasks in a fresh chat with no Aiur installation.`)+
  `<div class="psNote">For review · Existing skill names · No new packages</div>
   <div class="psDesk">
    <div class="psList" role="group" aria-label="Skill proposals">${list}</div>
    <label class="psPicker picker">Choose a skill<select id="psChoice">${chooser}</select></label>
    <div class="psResult" id="psResult" aria-live="polite"></div>
   </div>`+
  details('How the five pilot tasks compared with a direct request',
   p('Fresh agents answered the same five fictional tasks with either a short direct request or the proposed instructions and a shared rule. Each answer was limited to 45 words. Two pairs of agents covered the five tasks. These are single examples, with no timing, cost or production evidence.')+
   items.filter(a=>a.comparison).map(a=>line(esc(a.title),esc(a.comparison))).join('')+
   p('Start with handoffs, reuse reviews and proof planning. Keep the short instructions optional. Compare time to a verified result, missed requirements and repeat questions on real work in Aiur and OGM. Retire a step if direct work matches its quality and takes less time.')+
   refs(['Benchmark method','#guide/benchmark']))+
  details('How to share a procedure without duplicating a skill',
   line('1 · Entry point','An entry such as <code>/aiur-work-intake</code> recognizes the request and selects one action. Projects can also point straight to that action.')+
   line('2 · Action','The <code>delta</code> procedure compares new scope with existing work. An editor, planner or reviewer can all call it. The copied instructions include only the selected procedure and its rule.')+
   line('3 · Shared reference','Keep the evidence or decision rule in one place. Resolve it when packaging a standalone action. A dictation glossary is another shared reference. It can help interpret “IR” in context without replacing a real acronym.')+
   line('4 · Project context','The project supplies its vocabulary, decisions and fixtures. A role selects the required procedures for this step. It does not own another copy of their text.')+
   line('Execution boundary','A skill can suggest who should own a ticket. Work Claims validates ownership when a caller actually reserves it. The same separation applies to approvals, retries, quota enforcement and releases.')+
   refs(source.design,source.routing,source.roles,source.voice,['Full skill map','#guide/skill-routes']))+
  details('What the earlier work already covers',
   p('The December 8 OGM audit found 137 of 249 rules were missing or only partly reachable. It also found 14 groups of rules repeated in three to ten skills. Use a single source for each procedure and test that the right agent receives it.')+
   p('Workflow Audit is already inside Skill Directory. Daily Digest is inside Analytics. The proposed handoff and debugging actions adapt existing Aiur guidance. Keep old names for search only. The improvement checkpoint can consult the lesson review without starting another listener.')+
   p('Start with one past request, load only its required instructions, and remove all other packages. The result should still cite the input and leave unanswered questions open. Track which version of each guide was supplied separately from whether the agent followed it.')+
   refs(source.audit,source.facts,source.handoff,source.debug,source.lessons)));
 const paint=a=>`<div class="psRoute"><code>${esc(a.command)}</code>${ownerLink(a.owner)}</div>
  <h3>${esc(a.title)}</h3>
  <p>${esc(a.method)}</p>
  <div class="psDemo"><strong>Sample task</strong><p>${esc(a.example)}</p>
  <div class="wrap"><button class="control primary" data-ps-copy="examplePrompt">Copy sample prompt</button><button class="control" data-ps-copy="instruction">Copy skill</button></div></div>
  <strong>What to look for</strong><p>${esc(a.pass)}</p>
  ${a.comparison?line(esc(a.outcome)+'.',esc(a.comparison)):''}
  <details><summary>Shared guidance and ownership</summary><p><code>${esc(a.rule)}</code> · ${ownerLink(plan.list.find(x=>x.id===lib.shared[a.rule].owner))}</p><p>${esc(a.ruleText)}</p><p>${esc(a.boundary)}</p>${refs(...a.refs)}</details>`;
 return {html,bind($,notify){
  const select=$('#psChoice'),out=$('#psResult'),box=$('#pure-skills');
  function choose(action,update){
   const current=items.find(a=>a.action===action)||items[0];
   select.value=current.action;
   for(const b of box.querySelectorAll('[data-draft]'))b.setAttribute('aria-pressed',String(b.dataset.draft===current.action));
   out.innerHTML=paint(current);
   if(update)history.replaceState(history.state,'','#guide/pure-skills/'+current.action);
   for(const button of out.querySelectorAll('[data-ps-copy]'))button.onclick=async()=>{
    const text=current[button.dataset.psCopy];
    try{await navigator.clipboard.writeText(text);notify(button.dataset.psCopy==='instruction'?'Skill instructions copied':'Sample prompt copied')}
    catch{window.prompt('Copy the instructions',text)}
   };
  }
  select.onchange=()=>choose(select.value,true);
  for(const b of box.querySelectorAll('[data-draft]'))b.onclick=()=>{
   choose(b.dataset.draft,true);
   if(out.getBoundingClientRect().top<0)out.scrollIntoView({block:'start'});
  };
  choose(location.hash.split('/')[1]==='pure-skills'?location.hash.split('/')[2]:null,false);
 }};
}
