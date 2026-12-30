import {stackTransition} from './stack-transition.js';
import {cardNavigation} from './card-navigation.js';
import {providerTags} from './provider-tags.js';
import {componentDiagram} from './component-diagram.js';
import {invocation,currentHash} from './trials.js';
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

export function directory({data,esc,menu,glyph}){
 const {categories,components}=data,byId=new Map(components.map(x=>[x.id,x]));
 const deck=$('#cardDeck'),panel=$('#finder'),about=$('#about'),results=$('#results');
 const edges=dependencies({byId,esc,glyph,needs:data.graph,via:data.via});
 const groups=new Map(categories.map(c=>[c.id,c]));
 let opener=null,opened=null,current=null;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const present=stackTransition({deck,panel,reduced});
 let select;
 const visit=(id,step)=>open(id,false,null,step);
 const navigation=cardNavigation(panel,reduced,visit);
 function open(id,fromLink=false,dot=null,step=0,touch=false){
  const c=byId.get(data.owner.get(id));
  if(!c)return;
  // Bookmarks for a specific tool point on to its original reference.
  // They always render the same group features, providers and diagram.
  const guide=fromLink&&id!==c.id?data.tools.get(id):c;
  const inside=opened===c;
  if(inside&&!fromLink){close();return}
  if(inside&&current===guide){
   // Back can change just the filters while keeping the same bookmarked tool.
   navigation.select(c,select(c.id));
   return;
  }
  id=c.id;
  const replace=!!opened;
  // Follow a relationship as one step, regardless of its distance in the list.
  if(replace&&!inside&&!step&&!dot)step=1;
  if(dot){
   // Inspect the graph in place. Moving focus to the article would blur the
   // dot, dismiss the popover and move the graph away from the pointer.
   dot.focus({preventScroll:true});
   opener=dot;
  }else if(!opened)opener=document.activeElement;
  opened=c;
  current=guide;
  const play=navigation.begin(step);
  // Selecting a dimmed component can drop an incompatible filter. Change
  // the card's history entry so Back still has the original directory.
  if(!fromLink)history[replace?'replaceState':'pushState']({aiurDemo:true},'','#component/'+guide.id);
  const pool=select(id,!!dot);
  // Following a relationship keeps the original opener unless filtering rebuilt it.
  const keepOpener=replace&&fromLink&&opener?.isConnected;
  if((fromLink||step)&&!keepOpener)opener=results.querySelector(`[data-entry="${id}"]`)||$('#mapLegend [aria-pressed=true]');
  navigation.select(c,pool);
  panel.dataset.family=c.category;
  panel.dataset.band=c.level-1;
  const {label:balance,meaning}=c;
  const channels=(c.interfaces??[]).filter(name=>!['Skill','CLI','Library'].includes(name)).map(name=>
   `<span>${glyph(symbols[name],15)}${esc(name)}</span>`).join('');
  const codes=(label,items)=>items.map(value=>
   `<code aria-label="${label} ${esc(value)}">${esc(value)}</code>`).join('');
  const command=(label,...items)=>`<div><dt>${label}</dt><dd>${codes(label,items)}</dd></div>`;
  const docs=`<a class="unitDocs" href="${esc(guide.spec)}" aria-label="Read more about ${esc(guide.name)}">${glyph('document-text',18)}Read more</a>`;
  about.innerHTML=`<div class="unitIntro">
    <div class="unitHeading">
     <div class="unitTitle"><span class="unitIcon${c.id==='aiur'?' aiurSpectrum':''}">${glyph(c.icon,26)}</span><h2 id="componentName">${esc(c.name)}</h2></div>
     <div class="unitTags"><span class="family">${esc(groups.get(c.category).title)}</span>
      <span class="levelName" role="img" title="${esc(meaning)}" aria-label="Determinism is ${esc(balance)}" aria-description="${esc(meaning)}">
       <span aria-hidden="true">${levels.map((_,i)=>`<i class="${i<c.level?'lit':''}"></i>`).join('')}</span>${esc(balance)}</span>
     </div>
    </div>
    <p>${esc(c.summary)}</p>
    ${features(c.features,esc)}
   </div>
   ${componentDiagram(c)}
   <div class="unitAccess">
    <dl class="unitCommands">${c.skill?command('Skill',invocation(c)):''}
     ${c.cli?command('CLI',c.cli):''}${c.library?.length?command('Library',...c.library):''}</dl>
    ${channels?`<dl class="channels" aria-label="Interfaces"><dt>Interfaces</dt><dd>${channels}</dd></dl>`:''}
    ${providerTags(c.providers)}
   </div>
   <div class="unitBottom">
    ${edges.render(id)}
    ${docs}
   </div>`;
  present(true);
  play?.();
  if(inside)return;
  if(touch&&(dot||step)){
   // Reveal the new title on short screens. Keep a tapped dot in view
   // for a second tap, even when the title cannot fit alongside it.
   let delta=$('#componentName').getBoundingClientRect().bottom+12-innerHeight;
   if(dot){
    const limit=Math.min(dot.getBoundingClientRect().top,$('#mapName').getBoundingClientRect().top);
    delta=Math.min(delta,limit-$('#mast').offsetHeight-8);
   }
   if(delta>0)window.scrollBy({top:delta,behavior:reduced.matches?'instant':'smooth'});
  }
  if(dot)return;
  if(step){
   if(fromLink)panel.focus({preventScroll:true});
   return;
  }
  const focusTarget=fromLink?panel:$('#close');
  focusTarget.focus({preventScroll:true});
  reveal(fromLink);
 }
 function reveal(fromLink=false){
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
   if(opener?.closest('.hero'))opener.scrollIntoView({block:'center',behavior:reduced.matches?'instant':'smooth'});
   else if(results.contains(opener))opener.scrollIntoView({block:'nearest',behavior:reduced.matches?'instant':'smooth'});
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
  const stackLink=location.hash==='#stack';
  let hash=stackLink?'#components':currentHash(location.hash);
  const id=hash.split('#component/')[1];
  const all=data.owner;
  if(id!==undefined&&!all.has(id))hash='#components';
  if(hash!==location.hash)history.replaceState(history.state,'',hash);
  if(all.has(id))open(id,true);else hide(false);
  if(stackLink)$('#components').scrollIntoView({block:'start',behavior:'instant'});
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
  $('.hero').addEventListener('click',event=>{
   const link=event.target.closest('a[href^="#component/"]');
   if(!link||event.defaultPrevented||event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   event.preventDefault();
   const id=link.getAttribute('href').slice('#component/'.length);
   const replacing=!!opened;
   if(opened?.id!==id)open(id);
   // Visits from the factory must also reveal a card replaced in place.
   if(replacing){
    $('#close').focus({preventScroll:true});
    reveal();
   }
   opener=link;
  });
  // A change to both query and fragment can arrive as popstate alone.
  window.addEventListener('popstate',restore);
  window.addEventListener('hashchange',restore);
  restore();
 }
 return {open,clear,connect,edges};
}
