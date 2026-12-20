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
 Terminal:'window',Dashboard:'rectangle-group',
 SDK:'code-bracket',MCP:'puzzle-piece',HTTP:'globe-alt',stdio:'arrows-right-left',
 Khala:'chat-bubble-left-right',Embed:'code-bracket-square',Widget:'squares-2x2',
 Webhook:'signal-pulse',Web:'globe-alt',Script:'document-text',
 Inbox:'inbox-stack',Voice:'microphone','Stream Deck':'squares-deck',Phone:'device-phone-mobile',Watch:'watch-face'
};
export function directory({data,esc,menu,glyph}){
 const {categories,components,recipes}=data,byId=new Map(components.map(x=>[x.id,x]));
 const search=$('#libraryQuery'),panel=$('#finder'),about=$('#about'),results=$('#results');
 const edges=dependencies({byId,esc,glyph});
 const groups=new Map(categories.map(c=>[c.id,c]));
 const searchText=new Map(components.map(c=>[c.id,clean([c.name,c.id,invocation(c),c.summary,c.settings?.options.join(' '),c.settings?.example,checkTerms(c.verification),examples[c.id][0],c.example,c.area,...c.also,groups.get(c.category).title,c.trial.goal,c.id==='group-workflow'?recipes.map(r=>[r.name,r.goal,...r.stages.flat()].join(' ')).join(' '):''].join(' '))]));
 const rank=(c,q)=>clean(c.name)===q?0:clean(c.name).startsWith(q)?1:clean(c.name).includes(q)?2:clean(invocation(c)).includes(q)?3:c.id==='group-workflow'&&recipes.some(r=>clean(r.name).includes(q))?4:5;
 let opener=null,opened=null;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const quiet=()=>reduced.matches||document.body.classList.contains('quiet');
 // Measure the two settled layouts once. Move the map and filters between those
 // positions without rewrapping the card or rebuilding the list on every frame.
 let motion=[];
 function present(detail){
  if(results.hidden===detail)return;
  const animate=document.documentElement.classList.contains('ready')&&!quiet();
  const body=$('#directoryBody'),map=$('#mapStage'),field=$('#openSearch');
  const controls=animate?[map,field,$('#catalogTitle'),...$('#mapLegend').children]:[];
  const before=controls.map(el=>el.getBoundingClientRect());
  const height=body.offsetHeight;
  for(const item of motion)item.cancel();
  motion=[];
  results.hidden=detail;
  panel.hidden=!detail;
  if(!animate)return;
  const move=(el,frames)=>motion.push(el.animate(frames,{duration:340,easing:'cubic-bezier(.22,.7,.24,1)'}));
  const after=controls.map(el=>el.getBoundingClientRect());
  const nextHeight=body.offsetHeight;
  controls.forEach((el,i)=>{
   const x=before[i].left-after[i].left,y=before[i].top-after[i].top;
   const scale=el===map?before[i].width/after[i].width:1;
   if(!x&&!y&&scale===1)return;
   if(el===field)move(el,[{marginLeft:x+'px'},{marginLeft:'0px'}]);
   else move(el,[{transform:`translate(${x}px,${y}px) scale(${scale})`},{transform:'none'}]);
  });
  if(height!==nextHeight)move(body,[{height:height+'px'},{height:nextHeight+'px'}]);
  const offset=matchMedia('(min-width:801px)').matches?before[2].left-after[2].left:0;
  for(const el of detail?[panel]:[results,$('.guideLink')]){
   move(el,[{opacity:0,transform:`translateX(${offset}px)`},{opacity:1,transform:'none'}]);
  }
 }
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
  }else if(!opened)opener=fromLink?results.querySelector(`[data-entry="${id}"]`)||search:document.activeElement;
  opened=c;
  select(id,!!dot);
  panel.dataset.family=c.category;
  panel.dataset.band=c.level-1;
  const [brief,...steps]=examples[id];
  const [balance,meaning]=levels[c.level-1];
  const channels=(c.interfaces??[]).filter(name=>!['Skill','CLI','Library'].includes(name)).map(name=>
   `<span>${glyph(symbols[name],15)}${esc(name)}</span>`).join('');
  const command=(label,...items)=>`<div><dt>${label}</dt><dd>${items.map(value=>
   `<code aria-label="${label} ${esc(value)}">${esc(value)}</code>`).join('')}</dd></div>`;
  const illustration=id==='group-runner'?runDiagram(steps,glyph,esc):
   `<ol class="unitExample" aria-label="Example">${steps.map(([icon,name])=>`<li><span>${glyph(icon,27)}</span>${esc(name)}</li>`).join('')}</ol>`;
  about.innerHTML=`<div class="unitIntro">
    <div class="unitTitle"><span class="unitIcon">${glyph(c.icon,26)}</span><h2 id="componentName">${esc(c.name)}</h2></div>
    <div class="unitTags"><span class="family">${esc(groups.get(c.category).title)}</span>
     <span class="levelName" title="${esc(meaning)}" aria-label="Determinism is ${esc(balance)}">
      <span aria-hidden="true">${levels.map((_,i)=>`<i class="${i<c.level?'lit':''}"></i>`).join('')}</span>${esc(balance)}</span>
     <span class="previewTag">V1 preview</span></div>
    <p>${esc(c.summary||brief)}</p>
    <dl class="unitCommands">${command('Skill',invocation(c))}${c.cli?command('CLI',c.cli):''}
     ${c.library?.length?command('Library',...c.library):''}</dl>
    ${channels?`<dl class="channels" role="group" aria-label="Interfaces"><dt>Interfaces</dt><dd>${channels}</dd></dl>`:''}
    ${edges.render(id)}
   </div>
   ${illustration}
   <a class="unitDocs" href="${esc(c.spec)}">Read docs${glyph('chevron-right',15)}</a>`;
  present(true);
  if(!fromLink)history[replace?'replaceState':'pushState']({aiurDemo:true},'','#component/'+id);
  if(dot)return;
  const focusTarget=fromLink?panel:$('#close');
  focusTarget.focus({preventScroll:true});
  const target=matchMedia('(max-width:800px)').matches?panel:$('#mapBody');
  const top=target.getBoundingClientRect().top;
  if(top<$('#mast').offsetHeight||top>innerHeight-270){
   target.scrollIntoView({block:'start',behavior:fromLink||quiet()?'instant':'smooth'});
  }
 }
 function hide(focus){
  if(!opened)return;
  present(false);
  opened=null;
  if(focus){
   opener?.focus?.({preventScroll:true});
   if(results.contains(opener))opener.scrollIntoView({block:'nearest',behavior:quiet()?'instant':'smooth'});
  }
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
