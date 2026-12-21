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

export function atlas({data,glyph,esc,open,clear,edges}){
 const $=s=>document.querySelector(s),stage=$('#mapStage'),legend=$('#mapLegend'),list=$('#results');
 const {categories}=data,groups=new Map(categories.map(g=>[g.id,g]));
 // Each category lists agent-led components first, then by name.
 const rows=categories.flatMap(g=>data.components.filter(c=>c.category===g.id).sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name)));
 const byId=new Map(rows.map(c=>[c.id,c])),count=id=>rows.filter(c=>c.category===id).length;
 const {pairs,links}=edges;
 let level=0,family=null,pinned=null,shown=null,preview=null,pool=rows;
 function readFilters(){
  const params=new URLSearchParams(location.search),asked=params.get('category');
  const next=groups.has(asked)?asked:null;
  const band=/^[1-5]$/.test(params.get('level'))?Number(params.get('level')):0;
  if(next===family&&band===level&&list.childElementCount)return;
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
 // Start compact, then show names when filtering until the visitor chooses a view.
 const views=$('#catalogView'),preference=data.owner?'aiur-group-view':'aiur-component-view';
 let view;
 try{view=sessionStorage.getItem(preference)}catch{}
 function syncView(){
  const icons=view==='icons'||(!data.owner&&view!=='list'&&!family&&!level);
  list.classList.toggle('overview',icons);
  for(const button of views.children)button.setAttribute('aria-pressed',String(button.dataset.view===(icons?'icons':'list')));
 }
 views.onclick=e=>{
  const button=e.target.closest('button[data-view]');
  if(!button)return;
  view=button.dataset.view;
  try{sessionStorage.setItem(preference,view)}catch{}
  syncView();
  clear();
 };
 function fill(keepCard=false){
  const overview=!family&&!level;
  // A tool can have a different level from its group's first example.
  // Under a level filter, show the matching tool on the corresponding ring.
  if(data.owner){
   for(const c of rows){
    const tool=c.members.find(m=>m.level===level)??c.members[0];
    c.level=tool.level;
    const node=nodes.get(c.id);
    node.setAttribute('href','#component/'+tool.id);
    node.setAttribute('aria-label',c.name+'. '+groups.get(c.category).title+'. Determinism is '+levels[c.level-1][0]+'.');
   }
   arranged=undefined;
  }
  syncView();
  pool=rows.filter(c=>(!family||c.category===family)&&(!level||c.level===level));
  syncLevel(level);
  for(const b of stage.querySelectorAll('[data-filter-level]'))b.setAttribute('aria-pressed',String(+b.dataset.filterLevel===level));
  for(const b of legend.children){
   const selected=b.dataset.legend===(family||'');
   b.setAttribute('aria-pressed',String(selected));
   if(selected&&family)b.setAttribute('aria-label','Clear '+groups.get(family).title+' filter');
   else b.removeAttribute('aria-label');
  }
  $('#tally').textContent=pool.length+(data.owner?' group':' component')+(pool.length===1?'':'s');
  list.innerHTML=categories.map(g=>{
   const mine=pool.filter(c=>c.category===g.id);
   return mine.length?`<section class="mapGroup" data-family="${g.id}" aria-labelledby="group-${g.id}"><h3 id="group-${g.id}">${glyph(g.art,18)}${esc(g.title)}<span>${mine.length}</span></h3>
    <div>${mine.map(c=>{
     const starter=overview&&starters[g.id]===c.id;
     return `<button type="button" class="mapChip"${starter?' data-starter':''} data-entry="${c.id}"${c.members?` title="${esc(c.members.map(m=>m.name).join(', '))}"`:''} data-band="${c.level-1}" aria-controls="finder" aria-expanded="false" aria-label="${esc(c.name)}" aria-description="${starter?'Suggested starting point. ':''}Determinism is ${levels[c.level-1][0]}">${glyph(c.icon,18)}<span>${esc(c.name)}</span>${c.members?.length>1?`<small aria-hidden="true">${c.members.length}</small>`:''}</button>`;
    }).join('')}</div></section>`:'';
  }).join('')||`<div class="empty"><h3>No matching components</h3><button type="button" class="secondary" data-reset>Clear filters</button></div>`;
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

 function flow(){
  const move=!motion.matches;
  // A category shows its visible components' prerequisites, including other categories.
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
   e.tabIndex=key===(id||pool[0]?.id)?0:-1;
   e.classList.toggle('on',key===id);
   if(key===pinned)e.setAttribute('aria-current','true');else e.removeAttribute('aria-current');
   e.classList.toggle('near',near.has(key));
   e.classList.toggle('linked',!!id&&near.has(key)&&key!==id);
  }
  for(const e of svg.querySelectorAll('.mapSector'))e.classList.toggle('off',!!family&&e.dataset.legend!==family);
  flow();
  for(const b of list.querySelectorAll('.mapChip')){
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
  for(const {id} of rows){const p=at.get(id),d=Math.hypot(p.x-point.x,p.y-point.y);if(d<reach){reach=d;best=id}}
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
  reveal(id);
  open(id,false,nodes.get(id));
  if(e.pointerType==='touch')show(null);
  if(e.pointerType==='mouse'&&pinned){
   still=true;
   document.addEventListener('pointermove',moved,{capture:true,once:true});
  }
  for(const move of stage.getAnimations())move.addEventListener('finish',position,{once:true});
 };
 document.addEventListener('click',e=>{
  if(pinned&&e.target instanceof Element&&!e.target.closest('#mapStage,#cardDeck,#results,#mapLegend,.levelPicker,#stack'))clear();
 });
 svg.addEventListener('focusin',e=>{const node=e.target.closest('.mapNode');if(node?.matches(':focus-visible'))show(node.dataset.id)});
 svg.addEventListener('focusout',e=>{if(!e.relatedTarget?.closest('.mapTipFrame'))show(null)});
 svg.onkeydown=e=>{
  const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
  if(!step)return;
  e.preventDefault();
  const i=pool.findIndex(c=>c.id===e.target.dataset.id);
  if(i>=0)nodes.get(pool[(i+step+pool.length)%pool.length].id).focus();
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
  if(entry)open(entry.dataset.entry);
  if(e.target.closest('[data-reset]')){level=0;choose(null);legend.firstElementChild.focus()}
 };
 list.onpointerover=e=>{if(e.pointerType==='mouse')inspect(e.target.closest('[data-entry]')?.dataset.entry||null)};
 list.onpointerleave=()=>inspect(null);
 list.addEventListener('focusin',e=>{if(e.target.matches('.mapChip:focus-visible'))show(e.target.dataset.entry)});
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
  return pool;
 };
}
