import {flowGradient} from './dependencies.js';
import {levels} from './balance.js';
import {levelPicker} from './level-picker.js';
import {arrange,mapDrawing} from './atlas-layout.js';
import {mapHints} from './atlas-hints.js';

// One way into each category for new visitors. Preserve the same order as the map.
const starters={
 plan:'group-build-order',run:'group-runner',ship:'release-manager',
 usage:'group-delivery',connect:'group-chat',extend:'dashboard'
};

export function atlas({data,glyph,esc,trace,open,clear,edges}){
 const $=s=>document.querySelector(s),stage=$('#mapStage'),legend=$('#mapLegend'),list=$('#results');
 const {categories}=data,groups=new Map(categories.map(g=>[g.id,g]));
 // Sort by group rating once. Filtering only changes which dots are lit.
 const rows=categories.flatMap(g=>data.components.filter(c=>c.category===g.id).sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name,'en')));
 const byId=new Map(rows.map(c=>[c.id,c])),count=id=>rows.filter(c=>c.category===id).length;
 const {pairs,links}=edges;
 const entries=[...list.querySelectorAll('[data-entry]')];
 // Keep arrow navigation on the circle in ring order. The card pager
 // reads the stack in document order, even when its labels collapse.
 const stackOrder=entries.map(button=>byId.get(button.dataset.entry));
 let level=0,family=null,pinned=null,shown=null,preview=null,pool;
 function readFilters(){
  const params=new URLSearchParams(location.search),asked=params.get('category');
  const next=groups.has(asked)?asked:null;
  const band=/^[1-5]$/.test(params.get('level'))?Number(params.get('level')):0;
  if(pool&&next===family&&band===level)return;
  family=next;
  level=band;
  fill(true);
 }

 const at=new Map();
 stage.innerHTML=mapDrawing({levels,rows,groups,pairs,byId,esc,glyph});
 const tip=$('#mapTip'),svg=$('#mapSvg'),nodes=new Map([...svg.querySelectorAll('.mapNode')].map(e=>[e.dataset.id,e]));
 legend.innerHTML=`<button type="button" class="family" data-legend="" aria-pressed="false">All <b>${rows.length}</b></button>`+
  categories.map(g=>`<button type="button" class="family" data-family="${g.id}" data-legend="${g.id}" aria-pressed="false"><span class="familyGlyph">${glyph(g.art,16)}${glyph('x-mark',16)}</span>${esc(g.title)} <b>${count(g.id)}</b></button>`).join('');

 const syncLevel=levelPicker($('.levelPicker'),glyph,next=>{level=next;choose(family)});
 const empty=list.querySelector('.empty'),reset=empty.querySelector('[data-reset]');
 const skillGroup=rows.find(g=>g.members.some(m=>m.level===1));
 const skill=skillGroup?.members.find(m=>m.level===1);
 const skillOnlyInside=skill&&!rows.some(g=>g.level===1);
 function explainEmpty(){
  if(level===1&&skillOnlyInside){
   const link=document.createElement('a');
   link.href=skill.spec;
   link.textContent=skill.name;
   empty.replaceChildren('No group averages Skill only. ',link,' is a skill inside '+skillGroup.name+'. ',reset);
  }else empty.replaceChildren('No matching components. ',reset);
 }
 function fill(keepCard=false){
  const overview=!family&&!level;
  pool=rows.filter(c=>(!family||c.category===family)&&(!level||c.level===level));
  syncLevel(level);
  for(const b of stage.querySelectorAll('[data-filter-level]'))b.setAttribute('aria-pressed',String(+b.dataset.filterLevel===level));
  for(const b of legend.children){
   const selected=b.dataset.legend===(family||'');
   b.setAttribute('aria-pressed',String(selected));
   if(selected&&family)b.setAttribute('aria-label','Clear '+groups.get(family).title+' filter');
   else b.removeAttribute('aria-label');
  }
  $('#tally').textContent=pool.length+' component'+(pool.length===1?'':'s');
  // Keep the whole stack available. Filtering changes emphasis, not position.
  empty.hidden=!!pool.length;
  if(!pool.length)explainEmpty();
  for(const button of entries){
   const c=byId.get(button.dataset.entry),starter=overview&&starters[c.category]===c.id;
   button.toggleAttribute('data-muted',!pool.includes(c));
   button.toggleAttribute('data-starter',starter);
   button.setAttribute('aria-description',(starter?'Suggested starting point. ':'')+'Determinism is '+c.label);
  }
  if(!keepCard){
   clear();
   pinned=shown=preview=null;
  }
  mark();
 }
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 const paths=[...svg.querySelectorAll('#mapLinks path')];
 const {hint,position,inspect}=mapHints({stage,tip,nodes,byId,at,list,edges,glyph,esc,show});
 let arranged;
 // When inspecting an outer component, leave the center free to dismiss
 // its card. The compact stack still offers Aiur in that state.
 const visible=id=>id!=='aiur'||!pinned||pinned==='aiur';

 function flow(){
  const move=!motion.matches;
  // A category shows its visible components' dependencies, including other categories.
  const origins=!shown&&family?new Set(pool.map(c=>c.id)):null;
  const gradients=[];
  for(const p of paths){
   const from=p.dataset.from===shown,to=p.dataset.to===shown;
   p.classList.toggle('origin',origins?.has(p.dataset.from)??false);
   p.classList.toggle('out',from);
   p.classList.toggle('in',to);
   if(from||to){
    const key='edge-'+gradients.length;
    gradients.push(flowGradient(p,at,key,move));
    p.style.stroke='url(#'+key+')';
   }else p.style.removeProperty('stroke');
  }
  $('#mapFlow').innerHTML=gradients.join('');
 }
 motion.addEventListener('change',flow);
 function mark(){
  if(arranged!==pinned){
   arrange({rows,groups,nodes,paths,at,esc},pinned);
   arranged=pinned;
  }
  const id=shown,near=new Set(id?[id,...Object.values(links.get(id)).flat().map(c=>c.id)]:pool.map(c=>c.id));
  svg.classList.toggle('picked',!!id||pool.length<rows.length);
  for(const [key,e] of nodes){
   if(key==='aiur')e.setAttribute('aria-hidden',String(!visible(key)));
   e.tabIndex=key===(id||pool[0]?.id)?0:-1;
   e.classList.toggle('on',key===id);
   if(key===pinned)e.setAttribute('aria-current','true');else e.removeAttribute('aria-current');
   e.classList.toggle('near',near.has(key));
   e.classList.toggle('linked',!!id&&near.has(key)&&key!==id);
  }
  for(const e of svg.querySelectorAll('.mapSector'))e.classList.toggle('off',!!family&&e.dataset.legend!==family);
  flow();
  trace(id);
  for(const b of entries){
   b.classList.toggle('on',b.dataset.entry===id);
   b.classList.toggle('related',!!id&&near.has(b.dataset.entry)&&b.dataset.entry!==id);
   b.setAttribute('aria-expanded',String(b.dataset.entry===pinned));
  }
  hint(pinned,preview);
 }
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!tip.hidden)show(null)});
 function show(id){
  if(preview===id)return;
  preview=id;
  // Inspection never re-routes a pinned graph or restarts its moving gradients.
  if(pinned)return hint(pinned,preview);
  shown=id;
  mark();
 }
 function choose(id,keepCard=false){
  family=id||null;
  const url=new URL(location.href);
  if(level)url.searchParams.set('level',level);else url.searchParams.delete('level');
  if(family)url.searchParams.set('category',family);else url.searchParams.delete('category');
  history.replaceState(history.state,'',url);
  fill(keepCard);
 }
 // A finger or pointer selects the closest mark, so a small target stays easy to reach.
 function closest(e){
  const dot=e.target.closest('.mapNode circle');
  if(dot)return dot.parentNode.dataset.id;
  const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  let best=null,reach=40;
  for(const {id} of rows){
   if(!visible(id))continue;
   const p=at.get(id),d=Math.hypot(p.x-point.x,p.y-point.y);
   if(d<reach){reach=d;best=id}
  }
  return best;
 }
 // A shrinking map can cross a stationary pointer. Keep the clicked mark's
 // tooltip until the pointer actually moves to inspect something else.
 let still=false;
 function moved(e){
  still=false;
  if(!stage.contains(e.target))show(null);
 }
 svg.onpointerenter=svg.onpointermove=e=>{if(!still&&e.pointerType==='mouse')inspect(closest(e))};
 svg.onpointerleave=e=>{if(!still&&e.pointerType==='mouse')inspect(null)};
 // A bookmark may predate a category change. Keep compatible filters just
 // as when selecting a dimmed dot, so the card belongs to the active list.
 function reveal(id){
  const c=byId.get(id);
  if(!c||pool.includes(c))return;
  if(level&&c.level!==level)level=0;
  choose(c.category===family?family:null,true);
 }
 svg.onclick=e=>{
  e.preventDefault();
  const id=e.detail===0?e.target.closest('.mapNode')?.dataset.id:closest(e),sector=e.target.closest('.mapSector');
  if(sector)return choose(family===sector.dataset.legend?null:sector.dataset.legend);
  if(!id){clear();show(null);return}
  // A second tap on a pinned dot offers the same inspection as hover.
  if(e.pointerType==='touch'&&id===pinned){show(preview===id?null:id);return}
  open(id,false,nodes.get(id),0,e.pointerType==='touch');
  if(e.pointerType==='touch')show(null);
  if(e.pointerType==='mouse'&&pinned){
   still=true;
   document.addEventListener('pointermove',moved,{capture:true,once:true});
  }
  for(const move of stage.getAnimations())move.addEventListener('finish',position,{once:true});
 };
 document.addEventListener('click',e=>{
  if(!e.defaultPrevented&&pinned&&e.target instanceof Element&&!e.target.closest('#mapStage,#cardDeck,#results,#mapLegend,.levelPicker'))clear();
 });
 svg.addEventListener('focusin',e=>{const node=e.target.closest('.mapNode');if(node?.matches(':focus-visible'))show(node.dataset.id)});
 svg.addEventListener('focusout',e=>{if(!e.relatedTarget?.closest('.mapTipFrame'))show(null)});
 svg.onkeydown=e=>{
  const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
  if(!step)return;
  e.preventDefault();
  const dots=pool.filter(c=>visible(c.id));
  const i=dots.findIndex(c=>c.id===e.target.dataset.id);
  if(i>=0)nodes.get(dots[(i+step+dots.length)%dots.length].id).focus();
 };
 $('.mapScale').onclick=e=>{
  const b=e.target.closest('[data-filter-level]');
  if(b){level=level===+b.dataset.filterLevel?0:+b.dataset.filterLevel;choose(family)}
 };
 legend.onclick=e=>{
  const b=e.target.closest('[data-legend]');if(!b)return;
  if(!b.dataset.legend)level=0;
  choose(b.dataset.legend===family?null:b.dataset.legend);
 };
 list.onclick=e=>{
  const entry=e.target.closest('[data-entry]');
  if(entry)open(entry.dataset.entry,false,null,0,e.pointerType==='touch');
  if(e.target.closest('[data-reset]')){level=0;choose(null);legend.firstElementChild.focus()}
 };
 // A closing card can uncover another tile under a stationary cursor.
 list.onpointermove=e=>{if(!pinned&&e.pointerType==='mouse')inspect(e.target.closest('[data-entry]')?.dataset.entry||null)};
 list.onpointerleave=()=>{if(!pinned)inspect(null)};
 list.addEventListener('focusin',e=>{if(!pinned&&e.target.matches('.mapChip:focus-visible'))show(e.target.dataset.entry)});
 list.addEventListener('focusout',()=>show(null));
 // Back can restore both filters and a card. Rebuild its pool before the card opens.
 readFilters();
 window.addEventListener('popstate',readFilters);
 return (id,fromDot=false)=>{
  reveal(id);
  if(fromDot)preview=id;
  else if(preview!==id)preview=null;
  pinned=shown=id;
  mark();
  return stackOrder.filter(component=>pool.includes(component));
 };
}
