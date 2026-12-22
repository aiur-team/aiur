import {assembly,interfaces,work,foundations,examples} from './stack-groups.js';

const rail=`<svg class="stackRail" viewBox="0 0 1000 30" preserveAspectRatio="none" aria-hidden="true">
 <path/><path class="lit" pathLength="1"/></svg>`;

// Measure on layout changes only. Button transforms during a card transition
// must not move the connection points between layers.
function railLayout(map){
 const center=el=>{
  let x=el.offsetWidth/2;
  for(let p=el;p&&p!==map;p=p.offsetParent)x+=p.offsetLeft;
  return Math.round(1000*x/map.offsetWidth);
 };
 const ports=el=>[...el.querySelectorAll(el.matches('.stackWork')?'.stackLane':'button')].map(node=>({
  x:center(node),active:()=>node.matches('.source,.peer')||node.querySelector('.source,.peer')
 }));
 const lanes=[...map.querySelectorAll('.stackLane')].map(center);
 const taps=(xs,y)=>[...new Set(xs)].map(x=>'M'+x+' '+y+'V15').join('');
 const path=(a,b)=>a.length&&b.length?taps(a,0)+'M'+Math.min(...a,...b)+' 15H'+Math.max(...a,...b)+taps(b,30):'';
 const traced=nodes=>nodes.filter(n=>n.active()).map(n=>n.x);
 return [...map.querySelectorAll('.stackRail')].map(rail=>{
  const above=ports(rail.previousElementSibling),below=ports(rail.nextElementSibling);
  rail.firstElementChild.setAttribute('d',path(lanes,lanes));
  return ()=>rail.lastElementChild.setAttribute('d',path(traced(above),traced(below)));
 });
}

function rovingFocus(map){
 const closest=e=>e.target.closest('.stackItems > [data-stack-id]');
 map.addEventListener('keydown',e=>{
  const b=closest(e);
  if(!b||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
  const items=[...b.parentElement.children],i=items.indexOf(b),n=items.length;
  const cols=getComputedStyle(b.parentElement).gridTemplateColumns.split(' ').length;
  const step=cols===n?1:cols;
  const next={ArrowRight:(i+1)%n,ArrowLeft:(i+n-1)%n,
              ArrowDown:(i+step)%n,ArrowUp:(i+n-step)%n,Home:0,End:n-1}[e.key];
  if(next===undefined)return;
  e.preventDefault();
  items[next].focus();
 });
 map.addEventListener('focusin',e=>{
  const b=closest(e);
  if(!b)return;
  for(const other of b.parentElement.children)other.tabIndex=other===b?0:-1;
 });
}

export function factoryStack({byId,glyph,esc}){
 const map=document.getElementById('stackMap'),example=document.getElementById('stackExample');
 const cases=new Map(examples);
 function tile(id,i){
   const c=byId.get(id);
   return `<button type="button" class="mapChip${id==='aiur'?' aiurSpectrum':''}" data-stack-id="${id}" data-entry="${id}"
    data-family="${c.category}" data-band="${c.level-1}" tabindex="${i?-1:0}"
    aria-label="${esc(c.name)}" aria-controls="finder" aria-expanded="false">
    ${glyph(c.icon,18)}<span class="stackName">${esc(c.name)}</span></button>`;
 }
 function block(group,lane=false){
  return `<div class="${lane?'stackLane':'stackBand'}" role="toolbar" aria-label="${group.title}">
   <h3>${group.title}</h3><div class="stackItems">${group.ids.map(tile).join('')}</div>
  </div>`;
 }
 // Pair adjacent support rows visually. Each still has its own toolbar and label.
 const support=[];
 for(let i=0;i<foundations.length;i+=2){
  const pair=foundations.slice(i,i+2).map(g=>block(g)).join('');
  support.push('<div class="stackPair">'+pair+'</div>');
 }
 // This entry assembles the whole stack. It has no position in the pipeline.
 map.innerHTML=`<div class="stackEntry">${assembly.ids.map(tile).join('')}</div>`+
  block(interfaces)+rail+'<div class="stackWork">'+work.map(g=>block(g,true)).join('')+'</div>'+
  rail+'<div class="stackSupport">'+support.join('')+'</div>';
 const buttons=[...map.querySelectorAll('[data-stack-id]')];
 rovingFocus(map);
 let rails=[],shown;
 function layout(){
  if(!map.offsetWidth||map.classList.contains('reflowing'))return;
  for(const lane of map.querySelectorAll('.stackLane')){
   const cols=getComputedStyle(lane.querySelector('.stackItems')).gridTemplateColumns;
   lane.setAttribute('aria-orientation',cols.includes(' ')?'horizontal':'vertical');
  }
  rails=railLayout(map);
  for(const trace of rails)trace();
 }
 new ResizeObserver(layout).observe(map);
 map.addEventListener('aiur:stack-layout',layout);
 function draw(id){
  if(shown===id)return;
  shown=id;
  const c=byId.get(id),selection=cases.get(id);
  map.classList.toggle('tracing',!!c);
  if(c)map.dataset.family=c.category;
  else delete map.dataset.family;
  for(const item of buttons){
   const key=item.dataset.stackId;
   item.classList.toggle('source',key===id);
   item.classList.toggle('peer',!!selection?.peers.includes(key));
  }
  for(const trace of rails)trace();
  example.innerHTML=c?`<span>Example</span> <strong data-family="${c.category}">${esc(c.name)}</strong> ${esc(selection.caption)}`:
   'The circle shows which components use each other. The stack follows an example task.';
 }
 draw(null);
 return draw;
}
