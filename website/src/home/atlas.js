import {needs} from './needs.js';
import {levels} from './balance.js';

// The catalog on one map. Angle shows the category. Distance from the centre shows determinism.
const TAU=Math.PI*2,polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)],n=v=>Math.round(v*10)/10;
const arc=(r,a,b)=>`M${polar(r,a).map(n)}A${r} ${r} 0 ${b-a>Math.PI?1:0} 1 ${polar(r,b).map(n)}`;
const base=200,rim=444,radius=level=>230+(level-1)*45;
// The gap at the top holds the scale. The other gaps separate the categories.
const gap=.07,scale=.5;

export function atlas({data,glyph,esc,open,find,search}){
 const $=s=>document.querySelector(s),stage=$('#mapStage'),info=$('#mapInfo'),legend=$('#mapLegend'),list=$('#results');
 const {categories}=data,groups=new Map(categories.map(g=>[g.id,g]));
 // Each category lists agent-led components first, then by name.
 const rows=categories.flatMap(g=>data.components.filter(c=>c.category===g.id).sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name)));
 const byId=new Map(rows.map(c=>[c.id,c])),count=id=>rows.filter(c=>c.category===id).length;
 const pairs=Object.entries(needs).flatMap(([from,list])=>list.map(to=>[from,to])).filter(p=>p.every(id=>byId.has(id)));
 const neededBy=id=>pairs.filter(p=>p[1]===id).map(p=>p[0]),builtAfter=id=>(needs[id]||[]).filter(x=>byId.has(x));
 const asked=new URLSearchParams(location.search).get('category');
 let family=groups.has(asked)?asked:null,pinned=null,shown=null,pool=rows;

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
 const rings=levels.map(([name],i)=>`<circle class="mapGuide" r="${radius(i+1)}"/><text class="mapLevel" data-band="${i}" y="${-radius(i+1)+5}">${i+1}<tspan> ${name}</tspan></text>`).join('');
 stage.innerHTML=`<svg id="mapSvg" viewBox="-500 -500 1000 1000" role="group" aria-label="Map of ${rows.length} components. Each one sits in its category, at a distance from the centre that shows its determinism level.">
  <circle class="mapGuide mapBase" r="${base}"/>${rings}${art}<g id="mapLinks">${pairs.map(([a,b])=>{
   const [ax,ay]=at.get(a).anchor,[bx,by]=at.get(b).anchor;
   return `<path pathLength="1" data-from="${a}" data-to="${b}" data-family="${byId.get(a).category}" d="M${n(ax)} ${n(ay)}Q0 0 ${n(bx)} ${n(by)}"/>`;
  }).join('')}</g>
  <g id="mapNodes">${rows.map(c=>{
   const p=at.get(c.id);
   return `<a class="mapNode" href="#component/${c.id}" data-id="${c.id}" data-family="${c.category}" tabindex="-1" transform="translate(${n(p.x)} ${n(p.y)})" aria-label="${esc(c.name)}. ${esc(groups.get(c.category).title)}. Determinism ${c.level} of 5.">
   <path class="mapStem" transform="rotate(${n(p.turn)})" d="M-8 0H${-n(p.stem)}"/><circle r="7"/></a>`;
  }).join('')}</g></svg>
  <p class="mapScale"><span>Centre: agent judgment</span>${levels.map(([name],i)=>`<b data-band="${i}">${i+1} ${name}</b>`).join('')}<span>Edge: fixed code</span></p>`;
 const svg=$('#mapSvg'),nodes=new Map([...svg.querySelectorAll('.mapNode')].map(e=>[e.dataset.id,e]));
 legend.innerHTML=`<button type="button" class="family" data-legend="" aria-pressed="false">All <b>${rows.length}</b></button>`+
  categories.map(g=>`<button type="button" class="family" data-family="${g.id}" data-legend="${g.id}" aria-pressed="false">${glyph(g.art,16)}${esc(g.title)} <b>${count(g.id)}</b></button>`).join('');

 const names=(ids,word)=>ids.length?`<div class="mapNear"><h4>${word} <span>${ids.length}</span></h4><p>${ids.map(id=>`<button type="button" class="family" data-family="${byId.get(id).category}" data-go="${id}">${esc(byId.get(id).name)}</button>`).join('')}</p></div>`:'';
 // The list under the map shows the same selection as names, grouped by colour.
 function fill(){
  const q=search.value.trim();
  pool=(q?find(q):rows).filter(c=>!family||c.category===family);
  for(const b of legend.children)b.setAttribute('aria-pressed',String(b.dataset.legend===(family||'')));
  $('#tally').textContent=pool.length+(pool.length===1?' component':' components');
  list.innerHTML=categories.map(g=>{
   const mine=pool.filter(c=>c.category===g.id);
   return mine.length?`<section class="mapGroup" data-family="${g.id}" aria-labelledby="group-${g.id}"><h3 id="group-${g.id}">${glyph(g.art,18)}${esc(g.title)}<span>${mine.length}</span></h3>
    <div>${mine.map(c=>`<button type="button" class="mapChip" data-entry="${c.id}" data-band="${c.level-1}" aria-haspopup="dialog" title="Determinism ${c.level}/5 · ${levels[c.level-1][0]}">${glyph(c.icon,18)}<span>${esc(c.name)}</span><i>${c.level}</i></button>`).join('')}</div></section>`:'';
  }).join('')||`<div class="empty"><h3>No matching components</h3><p>Try a shorter search or a task like “review” or “token limits”.</p><button type="button" class="secondary" data-reset>Clear filters</button></div>`;
  mark();
 }
 function mark(){
  const id=shown,after=id?builtAfter(id):[],before=id?neededBy(id):[],near=new Set([id,...after,...before]),lit=new Set(pool.map(c=>c.id));
  svg.classList.toggle('picked',!!id||pool.length<rows.length);
  for(const [key,e] of nodes){
   e.classList.toggle('on',key===id);
   e.classList.toggle('near',id?near.has(key):lit.has(key));
  }
  for(const e of svg.querySelectorAll('.mapSector'))e.classList.toggle('off',!!family&&e.dataset.legend!==family);
  for(const p of svg.querySelectorAll('#mapLinks path')){
   p.classList.toggle('out',p.dataset.from===id);
   p.classList.toggle('in',p.dataset.to===id);
  }
  for(const b of list.querySelectorAll('.mapChip'))b.classList.toggle('on',b.dataset.entry===id);
  const c=byId.get(id),g=groups.get(family);
  if(c)info.innerHTML=`<div class="mapCard" data-family="${c.category}">
    <div class="mapCardTop">${glyph(c.icon,30)}<span class="family" data-family="${c.category}">${esc(groups.get(c.category).title)}</span></div>
    <h3>${esc(c.name)}</h3>
    <p class="mapMeter" data-band="${c.level-1}"><span aria-hidden="true">${levels.map((_,i)=>`<i${i<c.level?' class="filled"':''}></i>`).join('')}</span>Determinism ${c.level}/5 · ${levels[c.level-1][0]}</p>
    <p>${esc(c.summary)}</p>
    ${names(after,'Built after')}${names(before,'Needed by')}
    <button type="button" class="secondary" data-open="${c.id}">Explore ${esc(c.name)}</button></div>`;
  else if(g)info.innerHTML=`<div class="mapCard" data-family="${g.id}"><div class="mapCardTop">${glyph(g.art,30)}<span class="family" data-family="${g.id}">${count(g.id)} components</span></div>
    <h3>${esc(g.title)}</h3><p>${esc(g.example)}</p>
    <dl class="mapTotals mapLevels">${levels.map(([name],i)=>`<div data-band="${i}"><dt>${rows.filter(x=>x.category===g.id&&x.level===i+1).length}</dt><dd>${name}</dd></div>`).join('')}</dl>
    <button type="button" class="textButton" data-legend="">Show all categories</button></div>`;
  else info.innerHTML=`<div class="mapCard"><h3>Point at a component</h3>
    <p>Each mark is one proposed V1 component. Its colour is its category. Its distance from the centre is its determinism: agent judgment is near the centre and fixed code is at the edge.</p>
    <dl class="mapTotals"><div><dt>${rows.length}</dt><dd>components</dd></div><div><dt>${categories.length}</dt><dd>categories</dd></div><div><dt>${pairs.length}</dt><dd>build prerequisites</dd></div></dl>
    <p class="mapHint">A selected component shows lines to the components that the build plan finishes first.</p></div>`;
 }
 function show(id,pin){
  if(pin)pinned=id;
  const next=id||pinned;
  if(next===shown)return;
  shown=next;
  for(const [key,e] of nodes)e.tabIndex=key===(shown||rows[0].id)?0:-1;
  mark();
 }
 function choose(id){
  family=id||null;pinned=shown=null;
  const url=new URL(location.href);
  if(family)url.searchParams.set('category',family);else url.searchParams.delete('category');
  history.replaceState(history.state,'',url);
  fill();
 }
 // A finger or pointer selects the closest mark, so a small target stays easy to reach.
 function closest(e){
  const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  let best=null,reach=40;
  for(const [id,p] of at){const d=Math.hypot(p.x-point.x,p.y-point.y);if(d<reach){reach=d;best=id}}
  return best;
 }
 svg.onpointermove=e=>{if(e.pointerType==='mouse')show(closest(e))};
 svg.onpointerleave=()=>show(null);
 svg.onclick=e=>{
  e.preventDefault();
  const id=closest(e),sector=e.target.closest('.mapSector');
  if(sector)return choose(family===sector.dataset.legend?null:sector.dataset.legend);
  // A mouse previews on hover, so its click opens the component. A touch selects first.
  if(id&&(e.pointerType==='mouse'||e.detail===0))open(id);
  else show(id,true);
 };
 // There is no onfocusin property, so this handler needs a listener. A dialog that
 // returns focus to a mark after a click must not select it again.
 svg.addEventListener('focusin',e=>{const node=e.target.closest('.mapNode');if(node?.matches(':focus-visible'))show(node.dataset.id,true)});
 svg.onkeydown=e=>{
  const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
  if(!step)return;
  e.preventDefault();
  const i=rows.findIndex(c=>c.id===shown);
  nodes.get(rows[(i+step+rows.length)%rows.length].id).focus();
 };
 // Closing the component dialog clears the selection and its lines.
 $('#finder').addEventListener('close',()=>{pinned=null;show(null)});
 info.onclick=e=>{
  const go=e.target.closest('[data-go]'),start=e.target.closest('[data-open]'),all=e.target.closest('[data-legend]');
  if(go)show(go.dataset.go,true);
  if(start)open(start.dataset.open);
  if(all)choose(null);
 };
 legend.onclick=e=>{const b=e.target.closest('[data-legend]');if(b)choose(b.dataset.legend===family?null:b.dataset.legend)};
 list.onclick=e=>{
  const entry=e.target.closest('[data-entry]');
  if(entry)open(entry.dataset.entry);
  if(e.target.closest('[data-reset]')){search.value='';choose(null);search.focus()}
 };
 list.onpointerover=e=>{if(e.pointerType==='mouse')show(e.target.closest('[data-entry]')?.dataset.entry||null)};
 list.onpointerleave=()=>show(null);
 search.oninput=fill;
 nodes.get(rows[0].id).tabIndex=0;
 fill();
}
