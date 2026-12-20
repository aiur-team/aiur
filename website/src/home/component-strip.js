// Reuse the exact result order and card transition. One tab stop for the entire strip.
export function componentStrip(root,{glyph,esc,reduced,visit}){
 const track=root.querySelector('.stripTrack');
 let items=[],buttons=[],current=-1,tab;
 function ends(){
  root.classList.toggle('earlier',root.scrollLeft>1);
  root.classList.toggle('later',root.scrollLeft+root.clientWidth<root.scrollWidth-1);
 }
 root.addEventListener('scroll',ends,{passive:true});
 let frame;
 function stop(){
  cancelAnimationFrame(frame);
  frame=null;
 }
 function place(x,scroll){
  tab.style.transform='translateX('+x+'px)';
  root.scrollLeft=scroll;
 }
 function align(animate=false){
  stop();
  const button=buttons[current];
  if(!button||!root.clientWidth)return;
  const x=button.offsetLeft,width=root.clientWidth;
  const left=Math.max(0,Math.min(root.scrollWidth-width,x+(button.offsetWidth-width)/2));
  if(!animate||reduced.matches){
   place(x,left);
   ends();
   return;
  }
  // Interpolate both in the same coordinate system. Even on a long jump the
  // marker stays in view as the rail speeds up under it and then settles.
  const from=tab.getBoundingClientRect().left-track.getBoundingClientRect().left;
  const scroll=root.scrollLeft;
  let start;
  function tick(now){
   start??=now;
   const t=Math.min(1,(now-start)/400),ease=t*t*(3-2*t);
   place(from+(x-from)*ease,scroll+(left-scroll)*ease);
   frame=t<1?requestAnimationFrame(tick):null;
  }
  frame=requestAnimationFrame(tick);
 }
 function settle(){align()}
 new ResizeObserver(settle).observe(root);
 reduced.addEventListener('change',settle);
 // Yield immediately to a swipe or trackpad without leaving the marker mid-trip.
 for(const name of ['wheel','pointerdown'])root.addEventListener(name,()=>{
  if(!frame)return;
  stop();
  place(buttons[current].offsetLeft,root.scrollLeft);
 },{passive:true});
 function show(component,rows,animate){
  const index=rows.indexOf(component);
  const previous=buttons[current];
  if(items!==rows){
   // A dependency may lift an active filter. Anchor the enlarged strip to
   // the old component's screen position before starting the transition.
   const offset=previous&&previous.getBoundingClientRect().left-root.getBoundingClientRect().left;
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
   else animate=false;
  }
  if(previous){previous.tabIndex=-1;previous.setAttribute('aria-pressed','false')}
  current=index;
  const next=buttons[index];
  next.tabIndex=0;
  next.setAttribute('aria-pressed','true');
  tab.dataset.family=component.category;
  align(animate);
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
