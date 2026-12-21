// Reuse the exact result order and card transition. One tab stop for the entire strip.
export function componentStrip(root,{glyph,esc,reduced,visit}){
 const track=root.querySelector('.stripTrack');
 let items=[],buttons=[],current=-1,tab;
 function ends(){
  root.classList.toggle('earlier',root.scrollLeft>1);
  root.classList.toggle('later',root.scrollLeft+root.clientWidth<root.scrollWidth-1);
 }
 root.addEventListener('scroll',ends,{passive:true});
 let frame,alignedWidth;
 function stop(){
  cancelAnimationFrame(frame);
  frame=null;
 }
 function place(x,scroll,color=''){
  tab.style.transform='translateX('+x+'px)';
  tab.style.color=color;
  root.scrollLeft=scroll;
 }
 function align(slide,color){
  stop();
  const button=buttons[current];
  if(!button||!root.clientWidth)return;
  const x=button.offsetLeft,width=root.clientWidth;
  alignedWidth=width;
  const left=Math.max(0,Math.min(root.scrollWidth-width,x+(button.offsetWidth-width)/2));
  if(!slide||reduced.matches){
   place(x,left);
   ends();
   return;
  }
  // Use the incoming card's eased progress for both the marker and the rail.
  // A new navigation starts at their current positions, even mid-slide.
  const from=tab.getBoundingClientRect().left-track.getBoundingClientRect().left;
  const scroll=root.scrollLeft;
  function tick(){
   const t=slide.effect.getComputedTiming().progress??1;
   const tint=t<1?`color-mix(in srgb,${color},var(--family) ${100*t}%)`:'';
   place(from+(x-from)*t,scroll+(left-scroll)*t,tint);
   frame=t<1?requestAnimationFrame(tick):null;
  }
  tick();
 }
 // Initial observer delivery and delayed motion enablement can fall inside a
 // new slide. Only a real size change or reduced motion should interrupt it.
 new ResizeObserver(()=>{if(root.clientWidth!==alignedWidth)align()}).observe(root);
 reduced.addEventListener('change',()=>{if(reduced.matches)align()});
 // A native swipe cancels the pointer. A tap can start the next slide
 // without first snapping the marker to the previous destination.
 for(const name of ['wheel','pointercancel'])root.addEventListener(name,()=>{
  if(!frame)return;
  stop();
  place(buttons[current].offsetLeft,root.scrollLeft);
 },{passive:true});
 function show(component,rows,slide){
  const index=rows.indexOf(component);
  const previous=buttons[current];
  const color=slide&&tab&&getComputedStyle(tab).color;
  if(items!==rows){
   // A dependency may lift an active filter. Anchor the enlarged strip to
   // the old component's screen position before starting the transition.
   const offset=previous&&tab.getBoundingClientRect().left-root.getBoundingClientRect().left;
   const origin=items[current];
   items=rows;
   track.innerHTML='<span aria-hidden="true"></span>'+rows.map((c,i)=>
    `<button type="button" data-strip-id="${c.id}" data-family="${c.category}"${i&&rows[i-1].category!==c.category?' class="stripBreak"':''}
     aria-label="${esc(c.name)}" title="${esc(c.name)}" aria-pressed="false" aria-controls="finder" tabindex="-1">${glyph(c.icon,19)}</button>`
   ).join('');
   tab=track.firstElementChild;
   buttons=[...track.querySelectorAll('button')];
   const anchor=buttons[items.indexOf(origin)];
   if(anchor)place(anchor.offsetLeft,anchor.offsetLeft-offset);
   else slide=null;
  }
  if(previous){previous.tabIndex=-1;previous.setAttribute('aria-pressed','false')}
  current=index;
  const next=buttons[index];
  next.tabIndex=0;
  next.setAttribute('aria-pressed','true');
  tab.dataset.family=component.category;
  align(slide,color);
 }
 function go(index,step){
  if(index!==current)visit(items[index].id,step);
  buttons[index].focus({preventScroll:true});
 }
 root.onclick=e=>{
  const index=buttons.indexOf(e.target.closest('button'));
  if(index>=0)go(index,Math.sign(index-current));
 };
 root.onkeydown=e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
  const n=items.length;
  const target={ArrowLeft:(current+n-1)%n,ArrowRight:(current+1)%n,Home:0,End:n-1}[e.key];
  if(target===undefined)return;
  e.preventDefault();
  go(target,e.key==='ArrowLeft'||e.key==='Home'?-1:1);
 };
 return show;
}
