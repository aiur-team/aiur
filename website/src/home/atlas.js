import {needs} from './needs.js';
import {levels} from './balance.js';

// One catalog map in three layouts. Every layout places the same nodes, so a switch animates.
export const layouts=[['ring','Ring','queue-list'],['orbit','Orbits','globe-alt'],['grid','Blocks','squares-2x2']];
const TAU=Math.PI*2,polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)],n=v=>Math.round(v*10)/10;
const arc=(r,a,b)=>`M${polar(r,a).map(n)}A${r} ${r} 0 ${b-a>Math.PI?1:0} 1 ${polar(r,b).map(n)}`;

// Each category takes a share of the circle equal to its share of the catalog.
function sectors(categories,rows){
 const gap=.07,room=TAU-gap*categories.length;let from=-Math.PI/2+gap/2;
 return new Map(categories.map(g=>{
  const span=room*rows.filter(c=>c.category===g.id).length/rows.length,s={from,to:from+span};
  from+=span+gap;return [g.id,s];
 }));
}
// The label follows the outside of a sector. It reads left to right in the lower half too.
function label(g,s,r){
 const mid=(s.from+s.to)/2,low=Math.sin(mid)>.25,pad=.02;
 const d=low?`M${polar(r+25,s.to-pad).map(n)}A${r+25} ${r+25} 0 0 0 ${polar(r+25,s.from+pad).map(n)}`:arc(r+8,s.from+pad,s.to-pad);
 return `<g data-family="${g.id}"><path class="mapArc" d="${arc(r,s.from,s.to)}"/><path id="mapArc-${g.id}" d="${d}" fill="none"/>
  <text class="mapLabel"><textPath href="#mapArc-${g.id}" startOffset="50%">${g.title}</textPath></text></g>`;
}
const plans={
 // Components sit on a ring by category. A longer spike means more of the task is fixed code.
 ring({categories,rows}){
  const at=new Map(),sec=sectors(categories,rows),base=292;
  for(const g of categories){
   const mine=rows.filter(c=>c.category===g.id),s=sec.get(g.id);
   mine.forEach((c,i)=>{
    const a=s.from+(s.to-s.from)*(i+.5)/mine.length,r=base+14+c.level*22;
    at.set(c.id,{x:r*Math.cos(a),y:r*Math.sin(a),turn:a*360/TAU,stem:r-base,anchor:polar(base-6,a)});
   });
  }
  return {at,box:[-500,-500,1000,1000],curve:()=>[0,0],
   art:`<circle class="mapGuide" r="${base}"/>`+categories.map(g=>label(g,sec.get(g.id),444)).join('')};
 },
 // Five orbits, one for each determinism level. Agent judgment is at the centre.
 orbit({categories,rows}){
  const at=new Map(),sec=sectors(categories,rows),radius=l=>96+(l-1)*81;
  for(const g of categories)for(let l=1;l<=5;l++){
   const mine=rows.filter(c=>c.category===g.id&&c.level===l),s=sec.get(g.id),r=radius(l);
   // A crowded inner orbit alternates between two radii so that no two nodes touch.
   const tight=(s.to-s.from)*r/mine.length<26;
   mine.forEach((c,i)=>{const [x,y]=polar(r+(tight?(i%2?13:-13):0),s.from+(s.to-s.from)*(i+.5)/mine.length);at.set(c.id,{x,y})});
  }
  const rings=levels.map(([name],i)=>`<circle class="mapGuide" r="${radius(i+1)}"/><text class="mapLevel" data-band="${i}" y="${-radius(i+1)+5}">${i+1} ${name}</text>`).join('');
  const spokes=categories.map(g=>{const a=sec.get(g.id).from-.035;return `<path class="mapGuide" d="M${polar(54,a).map(n)}L${polar(446,a).map(n)}"/>`}).join('');
  return {at,box:[-500,-500,1000,1000],curve:(a,b)=>[(a.x+b.x)*.3,(a.y+b.y)*.3],
   art:rings+spokes+categories.map(g=>label(g,sec.get(g.id),456)).join('')};
 },
 // One block for each category. Tiles fill from agent judgment to fixed code. A phone gets two blocks in a row.
 grid({categories,rows,narrow}){
  const at=new Map(),per=narrow?4:3,across=narrow?2:categories.length,cell=50,width=per*cell+16;let art='',top=0,depth=0;
  categories.forEach((g,k)=>{
   if(k&&k%across===0){top+=depth*cell+66;depth=0}
   const mine=rows.filter(c=>c.category===g.id),left=(k%across)*width;
   mine.forEach((c,i)=>at.set(c.id,{x:left+cell/2+(i%per)*cell,y:top+58+Math.floor(i/per)*cell}));
   depth=Math.max(depth,Math.ceil(mine.length/per));
   art+=`<g data-family="${g.id}"><text class="mapLabel mapHead" x="${left+per*cell/2}" y="${top+14}">${g.title}</text><path class="mapArc" d="M${left+4} ${top+26}h${per*cell-8}"/></g>`;
  });
  return {at,box:[-10,-10,across*width+4,top+depth*cell+56],tiles:true,
   curve:(a,b)=>[(a.x+b.x)/2+(b.y-a.y)*.18,(a.y+b.y)/2-(b.x-a.x)*.18],art};
 }
};

export function atlas({data,glyph,esc,open}){
 const $=s=>document.querySelector(s),stage=$('#mapStage'),info=$('#mapInfo'),choice=$('#mapChoice'),legend=$('#mapLegend');
 const {categories}=data,groups=new Map(categories.map(g=>[g.id,g]));
 // Each category lists agent-led components first, then by name.
 const rows=data.components.slice().sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name));
 const byId=new Map(rows.map(c=>[c.id,c]));
 const pairs=Object.entries(needs).flatMap(([from,list])=>list.map(to=>[from,to])).filter(p=>p.every(id=>byId.has(id)));
 const neededBy=id=>pairs.filter(p=>p[1]===id).map(p=>p[0]),builtAfter=id=>(needs[id]||[]).filter(x=>byId.has(x));
 const wanted=new URLSearchParams(location.search).get('map');
 const small=matchMedia('(max-width:860px)');
 let layout=plans[wanted]?wanted:'ring',plan,pinned=null,shown=null,family=null;

 stage.innerHTML=`<svg id="mapSvg" role="group" aria-label="Map of ${rows.length} components in ${categories.length} categories">
  <g id="mapArt"></g><g id="mapLinks"></g>
  <g id="mapNodes">${rows.map(c=>`<a class="mapNode" href="#component/${c.id}" data-id="${c.id}" data-family="${c.category}" data-level="${c.level}" tabindex="-1" aria-label="${esc(c.name)}. ${esc(groups.get(c.category).title)}. Determinism ${c.level} of 5.">
   <g class="mapTurn"><path class="mapStem"/></g><rect class="mapTile" x="-21" y="-21" width="42" height="42" rx="9"/><circle r="8"/><g class="mapIcon" transform="translate(-12 -12)">${glyph(c.icon,24)}</g></a>`).join('')}</g></svg>`;
 const svg=$('#mapSvg'),nodes=new Map([...svg.querySelectorAll('.mapNode')].map(e=>[e.dataset.id,e]));
 choice.innerHTML=layouts.map(([id,name,art])=>`<button type="button" data-map="${id}" aria-pressed="false">${glyph(art,18)}${name}</button>`).join('');
 legend.innerHTML=categories.map(g=>`<button type="button" class="family" data-family="${g.id}" data-legend="${g.id}" aria-pressed="false">${esc(g.title)} <b>${rows.filter(c=>c.category===g.id).length}</b></button>`).join('');

 function draw(){
  plan=plans[layout]({categories,rows,narrow:small.matches});
  svg.setAttribute('viewBox',plan.box.join(' '));
  svg.dataset.layout=layout;
  $('#mapArt').innerHTML=plan.art;
  for(const [id,e] of nodes){
   const p=plan.at.get(id);
   e.style.transform=`translate(${n(p.x)}px,${n(p.y)}px)`;
   e.querySelector('.mapTurn').setAttribute('transform',`rotate(${n(p.turn||0)})`);
   e.querySelector('.mapStem').setAttribute('d',p.stem?`M-9 0H${-n(p.stem)}`:'');
  }
  $('#mapLinks').innerHTML=pairs.map(([from,to])=>{
   const a=plan.at.get(from),b=plan.at.get(to),[ax,ay]=a.anchor||[a.x,a.y],[bx,by]=b.anchor||[b.x,b.y];
   return `<path pathLength="1" data-from="${from}" data-to="${to}" data-family="${byId.get(from).category}" d="M${n(ax)} ${n(ay)}Q${plan.curve(a,b).map(n)} ${n(bx)} ${n(by)}"/>`;
  }).join('');
  for(const b of choice.children)b.setAttribute('aria-pressed',String(b.dataset.map===layout));
  mark();
 }
 const names=(ids,word)=>ids.length?`<div class="mapNear"><h4>${word} <span>${ids.length}</span></h4><p>${ids.map(id=>`<button type="button" class="family" data-family="${byId.get(id).category}" data-go="${id}">${esc(byId.get(id).name)}</button>`).join('')}</p></div>`:'';
 function mark(){
  const id=shown,after=id?builtAfter(id):[],before=id?neededBy(id):[],near=new Set([id,...after,...before]);
  svg.classList.toggle('picked',!!id||!!family);
  for(const [key,e] of nodes){
   e.classList.toggle('on',key===id);
   e.classList.toggle('near',id?near.has(key):byId.get(key).category===family);
  }
  for(const p of svg.querySelectorAll('#mapLinks path')){
   p.classList.toggle('out',p.dataset.from===id);
   p.classList.toggle('in',p.dataset.to===id);
  }
  for(const b of legend.children)b.setAttribute('aria-pressed',String(b.dataset.legend===family));
  const c=byId.get(id),g=groups.get(family);
  if(c)info.innerHTML=`<div class="mapCard" data-family="${c.category}">
    <div class="mapCardTop">${glyph(c.icon,30)}<span class="family" data-family="${c.category}">${esc(groups.get(c.category).title)}</span></div>
    <h3>${esc(c.name)}</h3>
    <p class="mapMeter" data-band="${c.level-1}"><span aria-hidden="true">${levels.map((_,i)=>`<i${i<c.level?' class="filled"':''}></i>`).join('')}</span>Determinism ${c.level}/5 · ${levels[c.level-1][0]}</p>
    <p>${esc(c.summary)}</p>
    ${names(after,'Built after')}${names(before,'Needed by')}
    <button type="button" class="secondary" data-open="${c.id}">Explore ${esc(c.name)}</button></div>`;
  else if(g){
   const mine=rows.filter(x=>x.category===family);
   info.innerHTML=`<div class="mapCard" data-family="${g.id}"><div class="mapCardTop">${glyph(g.art,30)}<span class="family" data-family="${g.id}">${mine.length} components</span></div>
    <h3>${esc(g.title)}</h3><p>${esc(g.example)}</p>
    <div class="mapNear"><p>${mine.map(x=>`<button type="button" class="family" data-family="${g.id}" data-go="${x.id}">${esc(x.name)}</button>`).join('')}</p></div></div>`;
  }else info.innerHTML=`<div class="mapCard"><h3>Point at a component</h3>
    <p>Each mark is one proposed V1 component. Colour shows its category. Position shows how much of the task is fixed code and how much is agent judgment.</p>
    <dl class="mapTotals"><div><dt>${rows.length}</dt><dd>components</dd></div><div><dt>${categories.length}</dt><dd>categories</dd></div><div><dt>${pairs.length}</dt><dd>build prerequisites</dd></div></dl>
    <p class="mapHint">Lines join a component to the components that the build plan finishes first.</p></div>`;
 }
 function show(id,pin){
  if(pin)pinned=id;
  if(id)family=null;
  const next=id||pinned;
  if(next===shown&&!pin)return;
  shown=next;
  for(const [key,e] of nodes)e.tabIndex=key===(shown||rows[0].id)?0:-1;
  mark();
 }
 // A finger or pointer selects the closest mark, so a small target stays easy to reach.
 function closest(e){
  const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  let best=null,reach=plan.tiles?32:44;
  for(const [id,p] of plan.at){const d=Math.hypot(p.x-point.x,p.y-point.y);if(d<reach){reach=d;best=id}}
  return best;
 }
 svg.onpointermove=e=>{if(e.pointerType==='mouse')show(closest(e))};
 svg.onpointerleave=()=>show(null);
 svg.onclick=e=>{
  e.preventDefault();
  const id=closest(e);
  // A mouse previews on hover, so its click opens the component. A touch selects first.
  if(id&&(e.pointerType==='mouse'||e.detail===0))open(id);
  else show(id,true);
 };
 // There is no onfocusin property, so this handler needs a listener.
 svg.addEventListener('focusin',e=>{const id=e.target.closest('.mapNode')?.dataset.id;if(id)show(id,true)});
 svg.onkeydown=e=>{
  const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
  if(!step)return;
  e.preventDefault();
  const order=categories.flatMap(g=>rows.filter(c=>c.category===g.id)),i=order.findIndex(c=>c.id===shown);
  nodes.get(order[(i+step+order.length)%order.length].id).focus();
 };
 info.onclick=e=>{
  const go=e.target.closest('[data-go]'),start=e.target.closest('[data-open]');
  if(go)show(go.dataset.go,true);
  if(start)open(start.dataset.open);
 };
 legend.onclick=e=>{
  const b=e.target.closest('[data-legend]');
  if(!b)return;
  family=family===b.dataset.legend?null:b.dataset.legend;pinned=shown=null;mark();
 };
 choice.onclick=e=>{
  const b=e.target.closest('[data-map]');
  if(!b)return;
  layout=b.dataset.map;
  const url=new URL(location.href);url.searchParams.set('map',layout);history.replaceState(history.state,'',url);
  draw();
 };
 small.onchange=draw;
 nodes.get(rows[0].id).tabIndex=0;
 draw();
}
