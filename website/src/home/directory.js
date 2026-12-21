import {componentStrip} from './component-strip.js';
import {cardNavigation} from './card-navigation.js';
import {providerTags} from './provider-tags.js';
import {componentDiagram} from './component-diagram.js';
import {invocation,currentHash,optionalGroups} from './trials.js';
import {dependencies} from './dependencies.js';
import {levels} from './balance.js';

const $=s=>document.querySelector(s);
const symbols={
 Terminal:'window',Dashboard:'rectangle-group',
 SDK:'code-bracket',MCP:'puzzle-piece',HTTP:'globe-alt',stdio:'arrows-right-left',
 Khala:'chat-bubble-left-right',Embed:'code-bracket-square',Widget:'squares-2x2',
 Webhook:'signal-pulse',Web:'globe-alt',Script:'document-text',
 Inbox:'inbox-stack',Voice:'microphone','Stream Deck':'squares-deck'
};
function features(items,esc){
 const rows=items.map(item=>{
  const start=item.startsWith('Launch once,')?'Launch once':item.split(' ')[0];
  return `<li><strong>${esc(start)}</strong>${esc(item.slice(start.length))}</li>`;
 });
 return `<div class="unitFeatures">
  <h3 id="cardFeatures">Features</h3>
  <ul aria-labelledby="cardFeatures">${rows.join('')}</ul>
 </div>`;
}

function toolPicker(group,c,esc){
 return `<nav class="toolPicker" aria-label="Tools in ${esc(group.name)}">
   ${group.members.map(tool=>`<a href="#component/${tool.id}"${tool===c?' aria-current="true"':''}>${esc(tool.name)}</a>`).join('')}
  </nav><p class="toolNote" role="status">${esc(c.summary)}</p>`;
}

export function directory({data,esc,menu,glyph}){
 const {categories,components}=data,byId=new Map(components.map(x=>[x.id,x]));
 const deck=$('#cardDeck'),panel=$('#finder'),about=$('#about'),results=$('#results');
 const edges=dependencies({byId,esc,glyph,needs:data.graph,via:data.via});
 const groups=new Map(categories.map(c=>[c.id,c]));
 let opener=null,opened=null,current=null;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 // Measure the two settled layouts once. Move the map and filters between those
 // positions without rewrapping the card or rebuilding the list on every frame.
 let motion=[];
 function present(detail){
  if(results.hidden===detail)return;
  const animate=document.documentElement.classList.contains('ready')&&!reduced.matches;
  const body=$('#directoryBody'),map=$('#mapStage');
  const controls=animate?[map,$('.mapTools'),$('#catalogTitle'),...$('#mapLegend').children]:[];
  const before=controls.map(el=>el.getBoundingClientRect());
  const height=body.offsetHeight;
  for(const item of motion)item.cancel();
  motion=[];
  results.hidden=detail;
  deck.hidden=panel.hidden=!detail;
  if(!animate)return;
  const move=(el,frames)=>motion.push(el.animate(frames,{duration:340,easing:'cubic-bezier(.22,.7,.24,1)'}));
  const after=controls.map(el=>el.getBoundingClientRect());
  const nextHeight=body.offsetHeight;
  controls.forEach((el,i)=>{
   const x=before[i].left-after[i].left,y=before[i].top-after[i].top;
   const scale=el===map?before[i].width/after[i].width:1;
   if(!x&&!y&&scale===1)return;
   move(el,[{transform:`translate(${x}px,${y}px) scale(${scale})`},{transform:'none'}]);
  });
  if(height!==nextHeight)move(body,[{height:height+'px'},{height:nextHeight+'px'}]);
  const offset=matchMedia('(min-width:801px)').matches?before[2].left-after[2].left:0;
  for(const el of detail?[deck]:[results,$('.guideLink')]){
   move(el,[{opacity:0,transform:`translateX(${offset}px)`},{opacity:1,transform:'none'}]);
  }
 }
 let select;
 const visit=(id,step)=>open(id,false,null,step);
 const navigation=cardNavigation(panel,reduced,visit);
 const showStrip=componentStrip($('#componentStrip'),{glyph,esc,reduced,visit});
 function open(id,fromLink=false,dot=null,step=0){
  const group=byId.get(data.owner?.get(id)??id);
  if(!group)return;
  const c=fromLink?data.tools?.get(id)??group:group.members?.find(m=>m.level===group.level)??group;
  const inside=opened===group;
  if(inside&&(!fromLink||current===c)){if(!fromLink)close();return}
  const multiple=group.members?.length>1;
  id=group.id;
  const replace=!!opened;
  // Follow a relationship as one step, regardless of its distance in the list.
  if(replace&&fromLink&&!inside)step=1;
  if(dot){
   // Inspect the graph in place. Moving focus to the article would blur the
   // dot, dismiss the popover and move the graph away from the pointer.
   dot.focus({preventScroll:true});
   opener=dot;
  }else if(!opened)opener=document.activeElement;
  opened=group;
  current=c;
  const play=navigation.begin(step);
  const pool=select(id,!!dot);
  // Following a relationship keeps the original opener unless filtering rebuilt it.
  const keepOpener=replace&&fromLink&&opener?.isConnected;
  if((fromLink||step)&&!keepOpener)opener=results.querySelector(`[data-entry="${id}"]`)||$('#mapLegend [aria-pressed=true]');
  navigation.select(group,pool);
  panel.dataset.family=group.category;
  panel.dataset.band=c.level-1;
  const [balance,meaning]=levels[c.level-1];
  const channels=(c.interfaces??[]).filter(name=>!['Skill','CLI','Library'].includes(name)).map(name=>
   `<span>${glyph(symbols[name],15)}${esc(name)}</span>`).join('');
  const codes=(label,items)=>items.map(value=>
   `<code aria-label="${label} ${esc(value)}">${esc(value)}</code>`).join('');
  const command=(label,...items)=>`<div><dt>${label}</dt><dd>${codes(label,items)}</dd></div>`;
  const optional=optionalGroups(c.optionalSkills).map(({slug,items})=>
   `<div><dt>Optional skills from <a href="#component/${esc(slug)}">${esc((data.tools??byId).get(slug).name)}</a></dt>
    <dd>${codes('Optional skill',items.map(item=>item.name))}</dd></div>`).join('');
  about.innerHTML=`<div class="unitIntro">
    <div class="unitTitle"><span class="unitIcon">${glyph(group.icon,26)}</span><h2 id="componentName">${esc(group.name)}</h2></div>
    <div class="unitTags"><span class="family">${esc(groups.get(group.category).title)}</span>
     <span class="levelName" title="${esc(meaning)}" aria-label="Determinism is ${esc(balance)}">
      <span aria-hidden="true">${levels.map((_,i)=>`<i class="${i<c.level?'lit':''}"></i>`).join('')}</span>${esc(balance)}</span>
     <span class="previewTag">V1 proposal</span></div>
    <p>${esc(group.summary)}</p>
    ${multiple?toolPicker(group,c,esc):features(c.features,esc)}
   </div>
   ${componentDiagram(c)}
   <div class="unitAccess">
    <dl class="unitCommands">${command('Skill',invocation(c))}
     ${c.cli?command('CLI',c.cli):''}${c.library?.length?command('Library',...c.library):''}</dl>
    ${channels?`<dl class="channels" role="group" aria-label="Interfaces"><dt>Interfaces</dt><dd>${channels}</dd></dl>`:''}
    ${providerTags(c.providers)}
    ${c.skillActions?.length?`<details class="accountSkills"><summary>Account skills</summary>
      <dl class="unitCommands">${command('Optional account skills',...c.skillActions)}${optional}</dl>
     </details>`:''}
   </div>
   <div class="unitBottom">
    ${edges.render(id)}
    <a class="unitDocs" href="${esc(c.spec)}"${multiple?` aria-label="Read more about ${esc(c.name)}"`:''}>${glyph('document-text',18)}Read more</a>
   </div>`;
  present(true);
  showStrip(group,pool,play?.());
  if(inside){
   about.querySelector('.toolPicker [aria-current]')?.focus({preventScroll:true});
   return;
  }
  if(!fromLink)history[replace?'replaceState':'pushState']({aiurDemo:true},'','#component/'+c.id);
  if(dot)return;
  if(step){
   if(fromLink)panel.focus({preventScroll:true});
   return;
  }
  const focusTarget=fromLink?panel:$('#close');
  focusTarget.focus({preventScroll:true});
  const target=matchMedia('(max-width:800px)').matches?deck:$('#mapBody');
  const top=target.getBoundingClientRect().top;
  if(fromLink||top<$('#mast').offsetHeight||panel.getBoundingClientRect().bottom>innerHeight){
   target.scrollIntoView({block:'start',behavior:fromLink||reduced.matches?'instant':'smooth'});
  }
 }
 function hide(focus){
  if(!opened)return;
  navigation.stop();
  present(false);
  opened=null;
  if(focus){
   opener?.focus?.({preventScroll:true});
   if(results.contains(opener))opener.scrollIntoView({block:'nearest',behavior:reduced.matches?'instant':'smooth'});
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
  let hash=currentHash(location.hash);
  const id=hash.split('#component/')[1];
  const all=data.tools??byId;
  if(id!==undefined&&!all.has(id))hash='#components';
  if(hash!==location.hash)history.replaceState(history.state,'',hash);
  if(all.has(id))open(id,true);else hide(false);
 }
 $('#close').onclick=close;
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.defaultPrevented){
   if($('#nav').classList.contains('show')){menu(false);$('#menu').focus()}
   else if(opened)close();
  }
 });
 function connect(setSelection){
  select=setSelection;
  // A change to both query and fragment can arrive as popstate alone.
  window.addEventListener('popstate',restore);
  window.addEventListener('hashchange',restore);
  restore();
 }
 return {open,clear,connect,edges};
}
