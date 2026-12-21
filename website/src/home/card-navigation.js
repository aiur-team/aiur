// Only the content moves. The controls keep their position and focus across cards.
export function cardNavigation(panel,reduced,visit){
 const steps=panel.querySelector('.cardSteps'),content=panel.querySelector('#about'),frame=content.parentElement;
 const prev=steps.querySelector('[data-step="-1"]'),next=steps.querySelector('[data-step="1"]');
 let effects=[],outgoing;
 function stop(){
  for(const effect of effects)effect.cancel();
  effects=[];
  outgoing?.remove();
  outgoing=null;
 }
 function select(component,items){
  const index=items.indexOf(component),n=items.length;
  steps.hidden=n===0||n===1&&index===0;
  if(steps.hidden)return;
  const before=items[index<0?n-1:(index+n-1)%n],after=items[(index+1)%n];
  prev.title='Previous — '+before.name;
  next.title='Next — '+after.name;
  prev.onclick=()=>visit(before.id,-1);
  next.onclick=()=>visit(after.id,1);
  steps.querySelector('.stepCount').textContent=index<0?'– / '+n:(index+1)+' / '+n;
  steps.querySelector('[role=status]').textContent=component.name+(index<0?'':', '+(index+1)+' of '+n);
 }
 steps.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey)return;
  e.preventDefault();
  (e.key==='ArrowLeft'?prev:next).click();
 };
 function begin(direction){
  if(!direction||reduced.matches){stop();return}
  // Prevent the page shrinking between removal of the old content and the
  // first animation frame. This also keeps the scroll position on mobile.
  const height=frame.getBoundingClientRect().height;
  frame.style.height=height+'px';
  stop();
  // Retire the previous content as a visual layer only. Never duplicate live IDs.
  const old=outgoing=document.createElement('div');
  old.className='unitBody outgoing';
  old.inert=true;
  old.setAttribute('aria-hidden','true');
  old.dataset.family=panel.dataset.family;
  old.dataset.band=panel.dataset.band;
  old.append(...content.childNodes);
  for(const el of old.querySelectorAll('[id]'))el.removeAttribute('id');
  frame.append(old);
  return ()=>{
   const slide=(el,frames)=>el.animate(frames,{duration:400,easing:'cubic-bezier(.22,.72,.2,1)',fill:'both'});
   const offset=n=>`translateX(${direction*n}%)`;
   const exit=slide(old,[{opacity:1,transform:offset(0)},{opacity:0,transform:offset(-30)}]);
   const enter=slide(content,[{opacity:0,transform:offset(30)},{opacity:1,transform:offset(0)}]);
   effects=[exit,enter,slide(frame,[{height:height+'px'},{height:content.offsetHeight+'px'}])];
   frame.style.removeProperty('height');
   enter.onfinish=()=>{if(outgoing===old)stop()};
   return enter;
  };
 }
 // Enabling motion can deliver a late event after a new slide has begun.
 reduced.addEventListener('change',()=>{if(reduced.matches)stop()});
 return {begin,select,stop};
}
