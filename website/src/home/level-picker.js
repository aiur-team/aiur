import {levels} from './balance.js';

// Keep focus on the trigger. Only confirming an option changes the map or its URL.
export function levelPicker(root,glyph,commit){
 const trigger=root.querySelector('#mapLevel'),label=trigger.querySelector('.levelText');
 const clear=root.querySelector('#clearLevel'),menu=root.querySelector('#levelChoices');
 const names=['All levels',...levels.map(([name])=>name)];
 const meter=n=>levels.map((_,i)=>'<i'+(i<n?' class="lit"':'')+'></i>').join('');
 menu.innerHTML=names.map((name,i)=>
  `<div role="option" id="level-${i}" data-index="${i}"${i?' data-band="'+(i-1)+'"':''}>
   <span aria-hidden="true">${i?meter(i):''}</span>${name}${glyph('check',16)}</div>`
 ).join('');
 const choices=[...menu.children];
 let active=0,value=0;
 function highlight(index){
  choices[active].classList.remove('active');
  active=index;
  const option=choices[index];
  option.classList.add('active');
  trigger.setAttribute('aria-activedescendant',option.id);
  if(option.offsetTop<menu.scrollTop)menu.scrollTop=option.offsetTop;
  else if(option.offsetTop+option.offsetHeight>menu.scrollTop+menu.clientHeight)
   menu.scrollTop=option.offsetTop+option.offsetHeight-menu.clientHeight;
 }
 function position(){
  const rect=trigger.getBoundingClientRect(),gap=7;
  const top=document.getElementById('mast').getBoundingClientRect().bottom;
  if(rect.bottom<=top||rect.top>=innerHeight){close();return}
  const below=innerHeight-rect.bottom-2*gap,above=rect.top-top-2*gap;
  // Allow the list to overlap its trigger on short landscape screens.
  menu.style.maxHeight=Math.max(44,innerHeight-top-2*gap)+'px';
  const height=menu.offsetHeight;
  const target=below<height&&above>below?rect.top-gap-height:rect.bottom+gap;
  const left=rect.left+(rect.width-menu.offsetWidth)/2;
  menu.style.left=Math.max(gap,Math.min(left,innerWidth-menu.offsetWidth-gap))+'px';
  menu.style.top=Math.max(top+gap,Math.min(target,innerHeight-height-gap))+'px';
 }
 function show(index){
  trigger.focus({preventScroll:true});
  menu.hidden=false;
  menu.showPopover?.();
  trigger.setAttribute('aria-expanded','true');
  position();
  if(menu.hidden)return;
  highlight(index);
  window.addEventListener('resize',position);
  window.addEventListener('scroll',position,{passive:true});
 }
 function close(){
  if(menu.hidden)return;
  menu.hidePopover?.();
  menu.hidden=true;
  trigger.setAttribute('aria-expanded','false');
  trigger.removeAttribute('aria-activedescendant');
  window.removeEventListener('resize',position);
  window.removeEventListener('scroll',position);
 }
 function pick(next){
  close();
  commit(next);
  trigger.focus({preventScroll:true});
 }
 trigger.onclick=()=>menu.hidden?show(value):close();
 clear.onclick=()=>pick(0);
 menu.onpointermove=e=>{
  const item=e.target.closest('[role=option]');
  if(item&&e.pointerType==='mouse'&&active!==+item.dataset.index)highlight(+item.dataset.index);
 };
 menu.onmousedown=e=>e.preventDefault();
 menu.onclick=e=>{
  const item=e.target.closest('[role=option]');
  if(item)pick(+item.dataset.index);
 };
 document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))close()});
 root.onfocusout=e=>{if(e.relatedTarget&&!root.contains(e.relatedTarget))close()};
 trigger.onkeydown=e=>{
  if(e.key==='Tab'){close();return}
  if(e.key==='Escape'&&!menu.hidden){
   e.preventDefault();e.stopPropagation();close();return;
  }
  if(e.altKey||e.ctrlKey||e.metaKey)return;
  const last=names.length-1;
  if(e.key===' '||e.key==='Enter'){
   e.preventDefault();
   if(menu.hidden)show(value);else pick(active);
   return;
  }
  let next;
  if(e.key==='ArrowDown')next=menu.hidden?value:Math.min(last,active+1);
  else if(e.key==='ArrowUp')next=menu.hidden?value:Math.max(0,active-1);
  else if(e.key==='Home')next=0;
  else if(e.key==='End')next=last;
  else if(e.key.length===1){
   const start=menu.hidden?value:active;
   next=names.map((_,i)=>(start+i+1)%names.length).find(i=>names[i].toLowerCase().startsWith(e.key.toLowerCase()));
  }
  if(next===undefined)return;
  e.preventDefault();
  if(menu.hidden)show(next);else highlight(next);
 };
 return level=>{
  close();
  value=level;
  label.textContent=level?names[level]:'Determinism';
  clear.hidden=!level;
  if(level)trigger.dataset.band=level-1;else delete trigger.dataset.band;
  choices.forEach((el,i)=>el.setAttribute('aria-selected',String(level===i)));
 };
}
