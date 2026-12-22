// Place the permanent name and temporary relationships in map-local CSS pixels.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const dot=(point,size)=>({x:size*(.5+point.x/1000),y:size*(.5+point.y/1000),r:size*(point.radius??33)/1000});
const overlap=(a,b,pad=3)=>a.x<b.x+b.w+pad&&a.x+a.w>b.x-pad&&a.y<b.y+b.h+pad&&a.y+a.h>b.y-pad;
const around=({x,y},r)=>({x:x-r,y:y-r,w:r*2,h:r*2});
const separation=(p,{x,y,w,h})=>Math.hypot(p.x-clamp(p.x,x,x+w),p.y-clamp(p.y,y,y+h));
function place(el,{x,y}){
 el.style.left=Math.round(x)+'px';
 el.style.top=Math.round(y)+'px';
}

function labelChoices(p,size,w,h){
 const choices=[];
 for(const gap of [p.r+5,size*.08,size*.13,size*.18]){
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
 const w=label.offsetWidth,h=label.offsetHeight,icon=around(p,p.r);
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
 // Keep long tables inside the map and leave space to reach nearby icons.
 const w=tip.offsetWidth,gap=p.r+6;
 const full=Math.min(clamp(size*.6,176,292),tip.scrollHeight+2);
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
    // A partial table captures pointer events for scrolling. Prefer a full
    // table that lets the pointer pass straight through to other dots.
    const scroll=h<tip.scrollHeight+1;
    const cost=(h<Math.min(full,92)?1e5:0)+(scroll?1200:0)+(full-h)*5+covers*(scroll?600:35)+distance;
    if(cost<score){score=cost;best={x,y,h}}
   }
  }
 }
 return best;
}

function tipPosition(tip,p,size,bounds,avoid,points){
 // Prefer two columns, then stack the tables if the controls and the
 // pinned name leave too little space to read a row above the arrow.
 let area;
 for(const layout of ['full','narrow','stack']){
  tip.dataset.layout=layout;
  const next=tipArea(tip,p,size,bounds,avoid,points);
  if(!area||next.h>area.h)area={...next,layout};
  if(next.h>=Math.min(92,tip.scrollHeight+2))break;
 }
 tip.dataset.layout=area.layout;
 tip.style.maxHeight=Math.floor(area.h)+'px';
 tip.toggleAttribute('data-scroll',tip.scrollHeight>tip.clientHeight+1);
 return area;
}

export function mapHints({stage,tip,nodes,byId,at,list,edges,glyph,esc,show}){
 const $=s=>document.querySelector(s),label=$('#mapName');
 // Keep the control outside the tooltip's accessible description. Its place
 // after the SVG also lets a keyboard user tab directly from the active dot.
 const frame=document.createElement('div');
 frame.className='mapTipFrame';
 frame.innerHTML=`<div class="mapTipFade" hidden><button type="button" aria-controls="mapTip">${glyph('chevron-down',18)}</button></div>`;
 const fade=frame.firstElementChild,button=fade.firstElementChild;
 $('#mapSvg').after(frame);
 frame.prepend(tip);
 tip.tabIndex=-1;
 let pinned,preview,timer;
 function updateControl(){
  fade.hidden=tip.hidden||!tip.hasAttribute('data-scroll');
  if(fade.hidden)return;
  const end=tip.scrollHeight-tip.clientHeight-tip.scrollTop<=1;
  fade.classList.toggle('atEnd',end);
  button.setAttribute('aria-label',end?'Back to top of connections':'Scroll down through connections');
 }
 function page(direction){
  // Leave overlap between pages so the fade cannot hide a skipped row.
  tip.scrollTop=direction?tip.scrollTop+direction*Math.max(20,tip.clientHeight-2*fade.offsetHeight):0;
  updateControl();
 }
 tip.onscroll=updateControl;
 button.onmousedown=e=>e.preventDefault();
 button.onclick=()=>page(fade.classList.contains('atEnd')?0:1);
 button.onwheel=e=>{
  if(e.ctrlKey||!e.deltaY)return;
  e.preventDefault();
  tip.scrollTop+=e.deltaY;
 };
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
   avoid.push(around(p,p.r+1),labelPosition(label,p,size,controls,sectors,neighbors));
  }
  if(tip.hidden)return;
  const target=dot(at.get(preview),size);
  const stack=$('#results').getBoundingClientRect();
  const desktop=stack.left>=box.right;
  const right=desktop?stack.left:document.documentElement.clientWidth;
  const section=$('#components').getBoundingClientRect();
  const upper=Math.max($('#mast').getBoundingClientRect().bottom,section.top),lower=Math.min(innerHeight,section.bottom);
  const bounds={left:12-box.left,right:right-box.left-12,top:upper-box.top+6,bottom:lower-box.top-8};
  if(!desktop&&!$('#finder').hidden){
   avoid.push(rect($('#close')));
   if(!$('.cardSteps').hidden)avoid.push(rect($('.cardSteps')));
  }
  if(preview!==pinned)avoid.push(around(target,target.r));
  avoid.push(rect($('.mapHeading')),rect($('.mapFilters')));
  place(frame,tipPosition(tip,target,size,bounds,[...avoid,...controls],neighbors));
  updateControl();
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
  if(!hover){fade.hidden=true;return position()}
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
 frame.onpointerenter=()=>clearTimeout(timer);
 frame.onpointerleave=e=>{if(e.pointerType==='mouse')show(null)};
 frame.onfocusout=e=>{
  if(!frame.contains(e.relatedTarget)&&e.relatedTarget?.getAttribute('aria-describedby')!=='mapTip')show(null);
 };
 stage.addEventListener('keydown',e=>{
  if(tip.hidden||!tip.hasAttribute('data-scroll')||!['PageUp','PageDown'].includes(e.key))return;
  e.preventDefault();
  page(e.key==='PageDown'?1:-1);
 });
 const resize=new ResizeObserver(position);
 resize.observe(stage);
 resize.observe($('#mapBody'));
 window.addEventListener('resize',position);
 window.addEventListener('scroll',position,{passive:true});
 return {hint,position,inspect};
}
