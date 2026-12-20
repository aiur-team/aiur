import {flowGradient} from './dependencies.js';
import {levels} from './balance.js';

// The catalog on one map. Angle shows the category. Distance from the centre shows determinism.
const TAU=Math.PI*2,polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)],n=v=>Math.round(v*10)/10;
const arc=(r,a,b)=>`M${polar(r,a).map(n)}A${r} ${r} 0 ${b-a>Math.PI?1:0} 1 ${polar(r,b).map(n)}`;
const base=200,rim=444,radius=level=>230+(level-1)*45;
// The gap at the top holds the scale. The other gaps separate the categories.
const gap=.07,scale=1.02;
// One way into each category for new visitors. Preserve the same order as the map.
const starters={
 plan:'group-build-order',run:'group-runner',ship:'release-manager',
 usage:'group-delivery',connect:'group-chat',extend:'dashboard'
};

export function atlas({data,glyph,esc,open,find,clear,search,edges}){
 const $=s=>document.querySelector(s),stage=$('#mapStage'),legend=$('#mapLegend'),list=$('#results');
 const picker=$('#mapLevel');
 picker.append(...levels.map(([name],i)=>new Option(name,String(i+1))));
 const {categories}=data,groups=new Map(categories.map(g=>[g.id,g]));
 // Each category lists agent-led components first, then by name.
 const rows=categories.flatMap(g=>data.components.filter(c=>c.category===g.id).sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name)));
 const byId=new Map(rows.map(c=>[c.id,c])),count=id=>rows.filter(c=>c.category===id).length;
 const {pairs,links}=edges;
 const params=new URLSearchParams(location.search),asked=params.get('category');
 let level=/^[1-5]$/.test(params.get('level'))?Number(params.get('level')):0;
 let family=groups.has(asked)?asked:null,pinned=null,shown=null,preview=null,pool=rows;

 // A category takes a share of the circle equal to its share of the catalog.
 const at=new Map(),room=TAU-scale-gap*(categories.length-1);
 let from=-Math.PI/2+scale/2,art='';
 for(const g of categories){
  const mine=rows.filter(c=>c.category===g.id),to=from+room*mine.length/rows.length,mid=(from+to)/2;
  mine.forEach((c,i)=>{
   const a=from+(to-from)*(i+.5)/mine.length,r=radius(c.level);
   at.set(c.id,{x:r*Math.cos(a),y:r*Math.sin(a),turn:a*360/TAU,stem:r-base,anchor:polar(base-6,a)});
  });
  // The label follows the outside of the arc. It reads left to right in the lower half too.
  const pad=.02,text=Math.sin(mid)>.25?`M${polar(rim+25,to-pad).map(n)}A${rim+25} ${rim+25} 0 0 0 ${polar(rim+25,from+pad).map(n)}`:arc(rim+8,from+pad,to-pad);
  art+=`<g class="mapSector" data-family="${g.id}" data-legend="${g.id}"><path class="mapArc" d="${arc(rim,from,to)}"/><path id="mapArc-${g.id}" d="${text}" fill="none"/>
   <text class="mapLabel"><textPath href="#mapArc-${g.id}" startOffset="50%">${esc(g.title)}</textPath></text></g>`;
  from=to+gap;
 }
 // Widen the opening so every ring can carry its own filter without hiding a node.
 const rings=levels.map((_,i)=>`<circle class="mapGuide" r="${radius(i+1)}"/>`).join('');
 const scaleButtons=levels.map(([name,meaning],i)=>`<button type="button" data-filter-level="${i+1}" data-band="${i}"
  style="top:${50-radius(i+1)/10}%" title="${meaning}" aria-description="${meaning}">${name}</button>`).join('');
 stage.innerHTML=`<svg id="mapSvg" viewBox="-500 -500 1000 1000" role="group" aria-label="Map of ${rows.length} components. Each one sits in its category, with agent judgment nearer the centre and code at the rim. Lines flow toward build dependencies.">
  <defs id="mapFlow"></defs>
  <circle class="mapGuide mapBase" r="${base}"/>${rings}${art}<g id="mapLinks">${pairs.map(([a,b])=>{
   const [ax,ay]=at.get(a).anchor,[bx,by]=at.get(b).anchor;
   return `<path pathLength="1" data-from="${a}" data-to="${b}" data-family="${byId.get(a).category}" d="M${n(ax)} ${n(ay)}Q0 0 ${n(bx)} ${n(by)}"/>`;
  }).join('')}</g>
  <g id="mapNodes">${rows.map(c=>{
   const p=at.get(c.id);
   return `<a class="mapNode" href="#component/${c.id}" data-id="${c.id}" data-family="${c.category}" tabindex="-1" transform="translate(${n(p.x)} ${n(p.y)})" aria-label="${esc(c.name)}. ${esc(groups.get(c.category).title)}. Determinism is ${levels[c.level-1][0]}.">
   <path class="mapStem" transform="rotate(${n(p.turn)})" d="M-8 0H${-n(p.stem)}"/><circle r="7"/></a>`;
  }).join('')}</g></svg>
  <div class="mapScale" role="group" aria-label="Filter by determinism"><span>Determinism</span>
   <svg class="scaleArrow" viewBox="0 0 16 180" aria-hidden="true" preserveAspectRatio="none"><path d="M8 0 16 17 12.4 16 8.7 180H7.3L3.6 16 0 17Z" fill="currentColor"/></svg>
   ${scaleButtons}</div>
  <div id="mapTip" role="tooltip" hidden></div>`;
 const tip=$('#mapTip'),svg=$('#mapSvg'),nodes=new Map([...svg.querySelectorAll('.mapNode')].map(e=>[e.dataset.id,e]));
 legend.innerHTML=`<button type="button" class="family" data-legend="" aria-pressed="false">All <b>${rows.length}</b></button>`+
  categories.map(g=>`<button type="button" class="family" data-family="${g.id}" data-legend="${g.id}" aria-pressed="false"><span class="familyGlyph">${glyph(g.art,16)}${glyph('x-mark',16)}</span>${esc(g.title)} <b>${count(g.id)}</b></button>`).join('');

 // The overview shows only icons. Searching or narrowing to a category reveals names.
 function fill(keepCard=false){
  const q=search.value.trim();
  const overview=!family&&!q&&!level;
  list.classList.toggle('overview',overview);
  pool=(q?find(q):rows).filter(c=>(!family||c.category===family)&&(!level||c.level===level));
  picker.value=String(level);
  if(level)picker.dataset.band=level-1;else delete picker.dataset.band;
  for(const b of stage.querySelectorAll('[data-filter-level]'))b.setAttribute('aria-pressed',String(+b.dataset.filterLevel===level));
  for(const b of legend.children){
   const selected=b.dataset.legend===(family||'');
   b.setAttribute('aria-pressed',String(selected));
   if(selected&&family)b.setAttribute('aria-label','Clear '+groups.get(family).title+' filter');
   else b.removeAttribute('aria-label');
  }
  $('#tally').textContent=pool.length+(pool.length===1?' component':' components');
  list.innerHTML=categories.map(g=>{
   const mine=pool.filter(c=>c.category===g.id);
   return mine.length?`<section class="mapGroup" data-family="${g.id}" aria-labelledby="group-${g.id}"><h3 id="group-${g.id}">${glyph(g.art,18)}${esc(g.title)}<span>${mine.length}</span></h3>
    <div>${mine.map(c=>{
     const starter=overview&&starters[g.id]===c.id;
     return `<button type="button" class="mapChip"${starter?' data-starter':''} data-entry="${c.id}" data-band="${c.level-1}" aria-controls="finder" aria-expanded="false" aria-label="${esc(c.name)}" aria-description="${starter?'Suggested starting point. ':''}Determinism is ${levels[c.level-1][0]}">${glyph(c.icon,18)}<span>${esc(c.name)}</span></button>`;
    }).join('')}</div></section>`:'';
  }).join('')||`<div class="empty"><h3>No matching components</h3><p>Try a shorter search or a task like “review” or “token limits”.</p><button type="button" class="secondary" data-reset>Clear filters</button></div>`;
  if(!keepCard){
   clear();
   pinned=shown=preview=null;
  }
  mark();
 }
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 const paths=[...svg.querySelectorAll('#mapLinks path')];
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
  hint();
 }
 function hint(){
  const c=byId.get(preview);
  for(const el of document.querySelectorAll('[aria-describedby="mapTip"]'))el.removeAttribute('aria-describedby');
  tip.hidden=!c;
  if(tip.hidden)return;
  nodes.get(preview).setAttribute('aria-describedby','mapTip');
  const entry=list.querySelector(`[data-entry="${preview}"]`);
  entry?.setAttribute('aria-describedby','mapTip');
  const suggestion=!pinned&&entry?.hasAttribute('data-starter')?'<small class="starterHint">Suggested starting point</small>':'';
  tip.dataset.family=c.category;
  tip.innerHTML=`<strong>${glyph(c.icon,19)}${esc(c.name)}</strong>${suggestion}${pinned&&preview!==pinned?'':edges.render(preview,true)}`;
  position();
 }
 function position(){
  if(tip.hidden)return;
  const p=at.get(preview),box=stage.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;
  const x=box.width*(.5+p.x/1000),y=box.height*(.5+p.y/1000);
  // Try each corner beside the dot. Keep the connected dots and the centre
  // of the map clear where the screen allows, even near a viewport edge.
  const right=pinned&&list.hidden&&matchMedia('(min-width:801px)').matches
   ?$('#finder').getBoundingClientRect().left:document.documentElement.clientWidth;
  const gap=12,start=gap-box.left,end=right-box.left-w-gap;
  const above=Math.max($('#mast').getBoundingClientRect().bottom,$('#components').getBoundingClientRect().top)-box.top+6;
  const below=innerHeight-box.top-h-8;
  const points=[p,at.get(shown),...Object.values(links.get(shown)).flat().map(c=>at.get(c.id))].flatMap(({x,y,anchor})=>[[x,y],anchor]);
  const inside=(a,b,v)=>Math.max(a,Math.min(b,v));
  const u=box.width/1000,mid=box.width/2;
  const options=[[-w-gap,-h-gap],[-w-gap,gap],[gap,-h-gap],[gap,gap],[-w-gap,-h/2],[gap,-h/2],[-w/2,-h-gap],[-w/2,gap]];
  let best=Infinity;
  for(const [dx,dy] of options){
   const a=inside(start,end,x+dx),b=inside(above,below,y+dy);
   const covers=([px,py])=>mid+u*px>a-7&&mid+u*px<a+w+7&&mid+u*py>b-7&&mid+u*py<b+h+7;
   const penalty=(covers(points[0])?100:0)+points.filter(covers).length+(covers([0,0])?2:0);
   const score=1000*penalty+Math.hypot(x-a-w/2,y-b-h/2)-.65*Math.hypot(mid-a-w/2,mid-b-h/2);
   if(score>=best)continue;
   best=score;
   tip.style.left=Math.round(a)+'px';
   tip.style.top=Math.round(b)+'px';
  }
 }
 new ResizeObserver(position).observe(stage);
 window.addEventListener('scroll',position,{passive:true});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!tip.hidden)show(null)});
 function show(id){
  if(preview===id)return;
  preview=id;
  // Inspection never re-routes a pinned graph or restarts its moving gradients.
  if(pinned)return hint();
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
  if(!svg.contains(e.target))show(null);
 }
 svg.onpointerenter=svg.onpointermove=e=>{if(!still&&e.pointerType==='mouse')show(closest(e))};
 svg.onpointerleave=()=>{if(!still)show(null)};
 svg.onclick=e=>{
  e.preventDefault();
  const id=e.detail===0?e.target.closest('.mapNode')?.dataset.id:closest(e),sector=e.target.closest('.mapSector');
  if(sector)return choose(family===sector.dataset.legend?null:sector.dataset.legend);
  if(!id){clear();show(null);return}
  // A filter dims other marks, but does not disable them. Retain any
  // compatible filters and make the selected component visible in the list.
  if(!pool.includes(byId.get(id))){
   const c=byId.get(id);
   if(level&&c.level!==level)level=0;
   if(search.value&&!find(search.value).includes(c))search.value='';
   choose(c.category===family?family:null,true);
  }
  open(id,false,nodes.get(id));
  if(e.pointerType==='mouse'&&pinned){
   still=true;
   document.addEventListener('pointermove',moved,{capture:true,once:true});
  }
  for(const move of stage.getAnimations())move.addEventListener('finish',position,{once:true});
 };
 document.addEventListener('click',e=>{
  if(pinned&&e.target instanceof Element&&!e.target.closest('#mapStage,#finder,#results,#mapLegend,#openSearch,.levelPicker'))clear();
 });
 svg.addEventListener('focusin',e=>{const node=e.target.closest('.mapNode');if(node?.matches(':focus-visible'))show(node.dataset.id)});
 svg.addEventListener('focusout',()=>show(null));
 svg.onkeydown=e=>{
  const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
  if(!step)return;
  e.preventDefault();
  const i=pool.findIndex(c=>c.id===e.target.dataset.id);
  if(i>=0)nodes.get(pool[(i+step+pool.length)%pool.length].id).focus();
 };
 picker.onchange=()=>{level=Number(picker.value);choose(family)};
 $('#clearLevel').onclick=()=>{level=0;choose(family);picker.focus({preventScroll:true})};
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
  if(e.target.closest('[data-reset]')){search.value='';level=0;choose(null);search.focus()}
 };
 list.onpointerover=e=>{if(e.pointerType==='mouse')show(e.target.closest('[data-entry]')?.dataset.entry||null)};
 list.onpointerleave=()=>show(null);
 search.oninput=()=>fill();
 list.addEventListener('focusin',e=>{if(e.target.matches('.mapChip:focus-visible'))show(e.target.dataset.entry)});
 list.addEventListener('focusout',()=>show(null));
 search.onkeydown=e=>{
  if(e.key==='Enter'&&search.value.trim()&&pool.length){e.preventDefault();open(pool[0].id)}
  if(e.key==='ArrowDown'){e.preventDefault();clear();list.querySelector('button')?.focus()}
 };
 fill();
 return (id,fromDot=false)=>{
  if(fromDot)preview=id;
  else if(preview!==id)preview=null;
  pinned=shown=id;
  mark();
 };
}
