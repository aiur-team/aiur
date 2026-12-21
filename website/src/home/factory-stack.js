import * as components from './stack-map.js';
import * as offerings from './stack-groups.js';

// Highlight connections only within one example. The rails describe how
// layers cooperate, independent of the build prerequisites on the circle.
const rail=`<svg class="stackRail" viewBox="0 0 1000 30" preserveAspectRatio="none" aria-hidden="true">
 <path/><path class="lit" pathLength="1"/></svg>`;

function drawRails(map){
 const box=map.getBoundingClientRect();
 if(!box.width)return;
 const center=el=>{
  const b=el.getBoundingClientRect();
  return Math.round(1000*(b.left-box.left+b.width/2)/box.width);
 };
 const lit=':is(.source,.peer):not([hidden])';
 const work=map.querySelector('.stackWork');
 const ports=el=>[...el.querySelectorAll(el===work?'.stackLane:has('+lit+')':'button'+lit)].map(center);
 const lanes=[...work.children].map(center);
 const line=xs=>'M'+Math.min(...xs)+' 15H'+Math.max(...xs);
 const taps=(xs,y)=>[...new Set(xs)].map(x=>'M'+x+' '+y+'V15').join('');
 for(const rail of map.querySelectorAll('.stackRail')){
  const above=rail.previousElementSibling,below=rail.nextElementSibling;
  const a=ports(above),b=ports(below);
  const spine=above===work||below===work?lanes:[500];
  rail.firstElementChild.setAttribute('d',line(spine)+taps(spine,0)+taps(spine,30));
  rail.lastElementChild.setAttribute('d',a.length&&b.length?taps(a,0)+line([...a,...b])+taps(b,30):'');
 }
}

export function factoryStack({byId,glyph,esc,grouped=false}){
 const {interfaces,work,foundations,examples}=grouped?offerings:components;
 const section=document.getElementById('stack'),map=section.querySelector('#stackMap');
 const example=section.querySelector('#stackExample'),actions=section.querySelector('#stackActions');
 const modes=section.querySelectorAll('[data-density]'),cases=new Map(examples);
 const link=actions.querySelector('a');
 if(grouped){
  section.classList.add('groupedStack');
  map.setAttribute('aria-label','Group interfaces, work and shared services');
  link.innerHTML=glyph('squares-2x2',17)+'Explore group';
  link.onclick=e=>{
   if(e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
   // A card that's already open doesn't scroll on hash changes or repeated links.
   const deck=document.getElementById('cardDeck');
   if(!deck||deck.hidden)return;
   document.getElementById('finder').focus({preventScroll:true});
   const target=matchMedia('(max-width:800px)').matches?deck:document.getElementById('mapBody');
   target.scrollIntoView({block:'start',behavior:'instant'});
  };
 }
 function block(group,i){
  const tile=(id,extra)=>{
   const c=byId.get(id);
   return `<button type="button" data-stack-id="${id}" data-family="${c.category}"
    aria-label="Trace ${esc(c.name)}" aria-pressed="false" tabindex="-1"${extra?' data-more hidden':''}>
    ${glyph(c.icon,19)}<span>${esc(c.name)}</span></button>`;
  };
  const lane=Number.isInteger(i);
  return `<div class="${lane?'stackLane':'stackBand'}" role="toolbar" aria-orientation="${lane?'vertical':'horizontal'}" aria-label="${group.title}">
   <h3>${group.title}</h3>
   <div class="stackItems">${group.first.map(id=>tile(id,false)).join('')}${group.more.map(id=>tile(id,true)).join('')}</div>
  </div>`;
 }
 const [automation,services]=foundations;
 map.innerHTML=block(interfaces)+rail+'<div class="stackWork">'+work.map(block).join('')+'</div>'+
  rail+block(automation)+rail+block(services);
 const buttons=[...map.querySelectorAll('[data-stack-id]')];
 const groups=[...map.querySelectorAll('[role=toolbar]')];
 new ResizeObserver(()=>{
  const stacked=map.querySelector('.stackWork').clientWidth===map.querySelector('.stackLane').offsetWidth;
  for(const lane of map.querySelectorAll('.stackLane'))lane.setAttribute('aria-orientation',stacked?'horizontal':'vertical');
  drawRails(map);
 }).observe(map);
 const parts=el=>[...el.querySelectorAll('button:not([hidden])')];
 let pinned=null,shown;
 function draw(button){
  if(shown===button)return;
  shown=button;
  const id=button?.dataset.stackId,c=byId.get(id);
  const selection=cases.get(id),related=new Set(selection?.peers);
  map.classList.toggle('tracing',!!id);
  if(c)map.dataset.family=c.category;
  else delete map.dataset.family;
  for(const item of buttons){
   const near=related.has(item.dataset.stackId);
   item.classList.toggle('source',button===item);
   item.classList.toggle('peer',near);
  }
  drawRails(map);
  example.innerHTML=c?`<strong data-family="${c.category}">${esc(c.name)}</strong> ${esc(selection.caption)}`:
   grouped?'Select a group to see how it works with others.':'Select a component to trace a V1 example.';
 }
 function pin(button){
  pinned?.setAttribute('aria-pressed','false');
  pinned=button;
  if(button){
   button.setAttribute('aria-pressed','true');
   const c=byId.get(button.dataset.stackId);
   link.href=grouped?'#component/'+c.id:c.spec;
   link.setAttribute('aria-label',(grouped?'Explore group ':'Read about ')+c.name);
  }
  actions.hidden=!button;
  draw(button);
 }
 modes[1].textContent='All '+buttons.length;
 modes[1].setAttribute('aria-label','All '+buttons.length+(grouped?' groups':' components')+' in the stack');
 function density(all){
  modes.forEach(btn=>btn.setAttribute('aria-pressed',String((btn.dataset.density==='all')===all)));
  for(const b of map.querySelectorAll('[data-more]'))b.hidden=!all;
  map.classList.toggle('expanded',all);
  for(const group of groups){
   const current=group.querySelector('[tabindex="0"]');
   if(current&&!current.hidden)continue;
   if(current)current.tabIndex=-1;
   parts(group)[0].tabIndex=0;
  }
  if(pinned?.hidden)pin(null);
  shown=undefined;
  draw(pinned);
 }
 for(const btn of modes)btn.onclick=()=>density(btn.dataset.density==='all');
 const closest=e=>e.target.closest('[data-stack-id]');
 map.onpointerover=e=>{if(!pinned&&e.pointerType==='mouse')draw(closest(e))};
 map.onpointerleave=()=>draw(pinned);
 map.onclick=e=>{
  const b=closest(e);
  if(b)pin(b===pinned?null:b);
 };
 function clear(){
  const origin=pinned;
  origin?.focus({preventScroll:true});
  pin(null);
 }
 actions.querySelector('button').onclick=clear;
 section.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&pinned){e.preventDefault();clear();return}
  const b=closest(e);
  if(!b||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
  const icons=parts(b.closest('[role=toolbar]')),i=icons.indexOf(b),n=icons.length;
  const cols=getComputedStyle(b.parentElement).gridTemplateColumns.split(' ').length;
  const next={ArrowRight:(i+1)%n,ArrowLeft:(i+n-1)%n,
              ArrowDown:(i+cols)%n,ArrowUp:(i+n-cols)%n,Home:0,End:n-1}[e.key];
  if(next===undefined)return;
  e.preventDefault();
  icons[next].focus();
 });
 map.addEventListener('focusin',e=>{
  const b=closest(e);
  if(!b)return;
  for(const other of parts(b.closest('[role=toolbar]')))other.tabIndex=other===b?0:-1;
  if(!pinned&&b.matches(':focus-visible'))draw(b);
 });
 map.addEventListener('focusout',()=>draw(pinned));
 density(false);
 section.hidden=false;
}
