// Place the permanent name and temporary relationships in map-local CSS pixels.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const dot=(point,size)=>({x:size*(.5+point.x/1000),y:size*(.5+point.y/1000)});
const overlap=(a,b,pad=3)=>a.x<b.x+b.w+pad&&a.x+a.w>b.x-pad&&a.y<b.y+b.h+pad&&a.y+a.h>b.y-pad;
const around=({x,y},r)=>({x:x-r,y:y-r,w:r*2,h:r*2});
const separation=(p,{x,y,w,h})=>Math.hypot(p.x-clamp(p.x,x,x+w),p.y-clamp(p.y,y,y+h));
function place(el,{x,y}){
 el.style.left=Math.round(x)+'px';
 el.style.top=Math.round(y)+'px';
}

function labelChoices(p,size,w,h){
 const choices=[];
 for(const gap of [size*.033+5,size*.08,size*.13,size*.18]){
  for(const part of [-.15,0,.2,.4,.5,.6,.8,1,1.15]){
   choices.push([p.x-w*part,p.y-h-gap],[p.x-w*part,p.y+gap],
    [p.x-w-gap,p.y-h*part],[p.x+gap,p.y-h*part]);
  }
 }
 return choices;
}

// Favor the closest side that keeps the icon, filters, neighboring
// connections and curved category names legible, in that order.
function labelPosition(label,p,size,controls,sectors,points){
 const w=label.offsetWidth,h=label.offsetHeight,icon=around(p,size*.033);
 let score=Infinity,best;
 for(const [x,y] of labelChoices(p,size,w,h)){
  const area={x:clamp(x,0,size-w),y:clamp(y,-8,size-h+8),w,h};
  const distance=3*separation(p,area)+Math.hypot(area.x+w/2-p.x,area.y+h/2-p.y);
  const covers=points.filter(point=>overlap(area,around(point,size*.03))).length;
  const blocked=controls.some(rect=>overlap(area,rect));
  const cost=(overlap(area,icon)?1e6:0)+(blocked?1e5:0)+covers*1000+
   (sectors.some(rect=>overlap(area,rect,1))?200:0)+distance;
  if(cost<score){best=area;score=cost}
 }
 place(label,best);
 return best;
}

// Split the available vertical interval around protected controls, marks
// and the name. A long table scrolls inside its own remaining space.
function intervals(left,width,bounds,avoid){
 const spaces=[];
 let y=bounds.top;
 for(const r of avoid){
  if(left+width<r.x-5||left>r.x+r.w+5)continue;
  const bottom=Math.min(r.y-6,bounds.bottom);
  if(bottom>y)spaces.push([y,bottom]);
  y=Math.max(y,r.y+r.h+6);
 }
 if(y<bounds.bottom)spaces.push([y,bounds.bottom]);
 return spaces;
}

function tipArea(tip,p,size,bounds,avoid,points){
 const w=tip.offsetWidth,gap=size*.033+6,full=Math.min(292,tip.scrollHeight+2);
 const positions=[p.x-w/2,p.x-w-gap,p.x+gap,bounds.left,bounds.right-w];
 avoid.sort((a,b)=>a.y-b.y);
 let best={x:bounds.left,y:bounds.top,h:full},score=Infinity;
 for(const x of new Set(positions.map(v=>clamp(v,bounds.left,bounds.right-w)))){
  for(const [a,b] of intervals(x,w,bounds,avoid)){
   const h=Math.min(full,b-a);
   const near=clamp(p.y-h/2,a,b-h);
   for(const y of [near,clamp(near-55,a,b-h),clamp(near+55,a,b-h)]){
    const area={x,y,w,h};
    const covers=points.filter(point=>overlap(area,around(point,4))).length;
    const distance=2*separation(p,area)+Math.hypot(p.x-x-w/2,p.y-y-h/2);
    const cost=(h<Math.min(full,92)?1e5:0)+(full-h)*5+Math.min(covers,4)*35+distance;
    if(cost<score){score=cost;best={x,y,h}}
   }
  }
 }
 return best;
}

function tipPosition(tip,p,size,bounds,avoid,points){
 tip.style.removeProperty('max-width');
 let area=tipArea(tip,p,size,bounds,avoid,points);
 // On a narrow phone a two-column preview may fit only on one side of
 // the selection. Prefer wrapping a row to showing just its heading.
 if(area.h<92&&tip.scrollHeight>area.h&&tip.offsetWidth>200){
  tip.style.maxWidth='200px';
  const compact=tipArea(tip,p,size,bounds,avoid,points);
  if(compact.h>area.h)area=compact;
  else tip.style.removeProperty('max-width');
 }
 tip.style.maxHeight=Math.floor(area.h)+'px';
 tip.toggleAttribute('data-scroll',tip.scrollHeight>tip.clientHeight+1);
 place(tip,area);
}

export function mapHints({stage,tip,nodes,byId,at,list,edges,glyph,esc,show}){
 const $=s=>document.querySelector(s),label=$('#mapName');
 let pinned,preview,timer;
 function position(){
  if(label.hidden&&tip.hidden)return;
  const box=stage.getBoundingClientRect(),size=stage.clientWidth;
  const rect=el=>{
   const b=el.getBoundingClientRect();
   return {x:b.left-box.left,y:b.top-box.top,w:b.width,h:b.height};
  };
  const controls=[...stage.querySelectorAll('.mapScale > *')].map(rect);
  const selected=at.get(pinned),p=selected&&dot(selected,size);
  const neighbors=Object.values(edges.links.get(pinned||preview)).flat().map(c=>dot(at.get(c.id),size));
  const avoid=[];
  if(p){
   const sectors=[...stage.querySelectorAll('.mapSector:not(.off) .mapLabel')].map(rect);
   avoid.push(around(p,size*.034),labelPosition(label,p,size,controls,sectors,neighbors));
  }
  if(tip.hidden)return;
  const target=dot(at.get(preview),size);
  const desktop=matchMedia('(min-width:801px)').matches;
  const right=desktop?$('.mapBar').getBoundingClientRect().left:document.documentElement.clientWidth;
  const section=$('#components').getBoundingClientRect();
  const upper=Math.max($('#mast').getBoundingClientRect().bottom,section.top),lower=Math.min(innerHeight,section.bottom);
  const bounds={left:12-box.left,right:right-box.left-12,top:upper-box.top+6,bottom:lower-box.top-8};
  if(!desktop&&!$('#finder').hidden){
   avoid.push(rect($('#close')));
   if(!$('.cardSteps').hidden)avoid.push(rect($('.cardSteps')));
  }
  if(preview!==pinned)avoid.push(around(target,size*.03));
  if(!desktop)avoid.push(rect($('.mapBar')));
  tipPosition(tip,target,size,bounds,[...avoid,...controls],neighbors);
 }
 function hint(id,hover){
  clearTimeout(timer);
  pinned=id;preview=hover;
  label.hidden=!id;
  if(id){
   label.textContent=byId.get(id).name;
   label.dataset.family=byId.get(id).category;
  }
  for(const el of document.querySelectorAll('[aria-describedby="mapTip"]'))el.removeAttribute('aria-describedby');
  tip.hidden=!hover;
  if(!hover)return position();
  const c=byId.get(hover),node=nodes.get(hover),entry=list.querySelector(`[data-entry="${hover}"]`);
  node.setAttribute('aria-describedby','mapTip');
  entry?.setAttribute('aria-describedby','mapTip');
  const suggestion=!id&&entry?.hasAttribute('data-starter')?'<small class="starterHint">Suggested starting point</small>':'';
  const related=!id||node.classList.contains('near');
  tip.dataset.family=c.category;
  tip.innerHTML=`<strong>${glyph(c.icon,19)}${esc(c.name)}</strong>${suggestion}${related?edges.render(hover,true):''}`;
  tip.scrollTop=0;
  position();
 }
 // Leave time to cross the gap between the hovered dot and a long table.
 function inspect(id){
  clearTimeout(timer);
  if(!tip.hidden&&tip.hasAttribute('data-scroll')&&preview!==id){
   timer=setTimeout(()=>show(id),id?100:220);
  }else show(id);
 }
 tip.onpointerenter=()=>clearTimeout(timer);
 tip.onpointerleave=()=>show(null);
 stage.addEventListener('keydown',e=>{
  if(tip.hidden||!tip.hasAttribute('data-scroll')||!['PageUp','PageDown'].includes(e.key))return;
  e.preventDefault();
  tip.scrollTop+=tip.clientHeight*(e.key==='PageDown'?1:-1);
 });
 const resize=new ResizeObserver(position);
 resize.observe(stage);
 resize.observe($('#mapBody'));
 window.addEventListener('resize',position);
 window.addEventListener('scroll',position,{passive:true});
 return {hint,position,inspect};
}
