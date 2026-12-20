import {examples} from './examples.js';
import {runDiagram} from './run-diagram.js';
import {invocation,currentHash} from './trials.js';
import {dependencies} from './dependencies.js';
import {levels} from './balance.js';

const stop=new Set('a an the do how my for can to on i and with of in'.split(' '));
const terms={mockup:'mock',fidelity:'mock',implementation:'implement',watching:'monitor',cheaper:'cost',sandboxing:'sandbox',duplicate:'existing',duplicates:'existing',billing:'cost',pricing:'cost',pulls:'pull',limits:'limit',tokens:'token',worktrees:'checkout',worktree:'checkout',permissions:'permission',cache:'cach',caching:'cach',gh:'github',rate:'budget',agents:'agent',reviews:'review',releases:'release',handoffs:'handoff',messages:'message',monitoring:'monitor',roles:'role',testing:'test'};
const clean=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function checkTerms({method,rule,issues,workflows=[],handoffs=[]}){
 return [method,rule,...Object.keys(issues),...Object.values(issues),workflows.length?'workflow':'',handoffs.length?'handoff':''].join(' ');
}
const $=s=>document.querySelector(s);
const symbols={
 CLI:'command-line',Terminal:'window',Skill:'book-open',Dashboard:'rectangle-group',
 SDK:'code-bracket',MCP:'puzzle-piece',HTTP:'globe-alt',stdio:'arrows-right-left',
 Khala:'chat-bubble-left-right',Embed:'code-bracket-square',Widget:'squares-2x2',
 Library:'archive-box',Webhook:'signal-pulse',Web:'globe-alt',Script:'document-text',
 Inbox:'inbox-stack',Voice:'microphone','Stream Deck':'squares-deck',Phone:'device-phone-mobile',Watch:'watch-face'
};
export function directory({data,esc,menu,glyph}){
 const {categories,components,recipes}=data,byId=new Map(components.map(x=>[x.id,x]));
 const search=$('#libraryQuery'),panel=$('#finder'),about=$('#about');
 const edges=dependencies({byId,esc,glyph});
 const groups=new Map(categories.map(c=>[c.id,c]));
 const searchText=new Map(components.map(c=>[c.id,clean([c.name,c.id,invocation(c),c.summary,c.settings?.options.join(' '),c.settings?.example,checkTerms(c.verification),examples[c.id][0],c.example,c.area,...c.also,groups.get(c.category).title,c.trial.goal,c.id==='group-workflow'?recipes.map(r=>[r.name,r.goal,...r.stages.flat()].join(' ')).join(' '):''].join(' '))]));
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
 let select;
 function open(id,fromLink=false,dot=null){
  const c=byId.get(id);if(!c)return;
  if(opened===c){if(!fromLink)close();return}
  const replace=!!opened;
  if(dot){
   // Inspect the graph in place. Moving focus to the article would blur the
   // dot, dismiss the popover and move the graph away from the pointer.
   dot.focus({preventScroll:true});
   opener=dot;
  }else if(!panel.contains(document.activeElement))opener=document.activeElement;
  opened=c;
  select(id,!!dot);
  const {rule,workflows,handoffs}=c.verification;
  const exampleLabel=handoffs?'Handoff examples':workflows?'Workflow examples':'Ticket examples';
  panel.dataset.family=c.category;
  panel.dataset.band=c.level-1;
  const [brief,...steps]=examples[id];
  const [balance,meaning]=levels[c.level-1];
  const channels=(c.interfaces??[]).map(name=>
   `<span>${glyph(symbols[name],15)}${esc(name)}</span>`).join('');
  const command=(label,icon,value)=>`<code aria-label="${label} ${esc(value)}" title="${label}">${glyph(icon,16)}<span>${esc(value)}</span></code>`;
  const illustration=id==='group-runner'?runDiagram(steps,glyph,esc):
   `<ol class="unitExample" aria-label="Example">${steps.map(([icon,name])=>`<li><span>${glyph(icon,27)}</span>${esc(name)}</li>`).join('')}</ol>`;
  about.innerHTML=`<div class="unitIntro">
    <div class="unitTitle"><span class="unitIcon">${glyph(c.icon,26)}</span><h2 id="componentName">${esc(c.name)}</h2></div>
    <div class="unitTags"><span class="family">${esc(groups.get(c.category).title)}</span>
     <span class="levelName" title="${esc(meaning)}" aria-label="Determinism is ${esc(balance)}">
      <span aria-hidden="true">${levels.map((_,i)=>`<i class="${i<c.level?'lit':''}"></i>`).join('')}</span>${esc(balance)}</span>
     <span class="previewTag">V1 preview</span></div>
    <p>${esc(c.summary||brief)}</p>
    ${channels?`<div class="channels" role="group" aria-label="Interfaces">${channels}</div>`:''}
    <div class="unitCommands">${command('Skill','sparkles',invocation(c))}${c.cli?command('CLI','command-line',c.cli):''}</div>
   </div>
   ${illustration}
   ${edges.render(id)}
   <div class="unitLinks">
    <a href="${esc(c.spec)}">${glyph('book-open',17)}Component guide${glyph('chevron-right',15)}</a>
    <a href="${esc(c.spec)}#ticket-examples">${glyph('ticket',17)}${exampleLabel}</a>
    <a href="${esc(c.spec)}#verification-plan" title="${esc(rule)}">${glyph('check-badge',17)}Verification plan</a></div>`;
  panel.hidden=false;
  if(!fromLink)history[replace?'replaceState':'pushState']({aiurDemo:true},'','#component/'+id);
  if(dot)return;
  const focusTarget=fromLink?panel:$('#close');
  focusTarget.focus({preventScroll:true});
  panel.scrollIntoView({block:'nearest',behavior:'instant'});
 }
 function hide(focus){
  if(!opened)return;
  panel.hidden=true;
  opened=null;
  if(focus)opener?.focus?.({preventScroll:true});
  select(null);
 }
 function close(){
  hide(true);
  history.replaceState(null,'','#components');
 }
 function clear(){
  if(!opened)return;
  hide(false);
  history.replaceState(null,'','#components');
 }
 function restore(){
  const hash=currentHash(location.hash);
  if(hash!==location.hash)history.replaceState(history.state,'',hash);
  const id=hash.split('#component/')[1];
  if(byId.has(id))open(id,true);else hide(false);
 }
 $('#close').onclick=close;
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented){
   if($('#nav').classList.contains('show')){menu(false);$('#menu').focus()}
   else if(opened)close();
  }
  if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target instanceof Element&&!e.target.matches('textarea,input,select')){
   e.preventDefault();search.focus({preventScroll:true});search.select();$('#components').scrollIntoView();
  }
 });
 function connect(setSelection){
  select=setSelection;
  window.addEventListener('hashchange',restore);
  restore();
 }
 return {open,find,clear,connect,edges};
}
