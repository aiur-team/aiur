import {glyph,strokes} from './glyphs.js';
import {factory} from './factory.js';
import {follow} from './follow.js';
import {groupDirectory} from './groups.js';
import {directory} from './directory.js';
import {currentId} from './trials.js';
import {factoryStack} from './factory-stack.js';
import {atlas} from './atlas.js';
import {backdrop} from './backdrop.js';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let yard;
// Match the actual typeface, including its weight and letter spacing. Only
// Runtime determines the width, so a resize cannot feed back into its input.
function fitTitle(){
 const runtime=$('.runtimeLine'),lines=$$('.unitLine,.yardTitle p span');
 function fit(){
  if($('.hero').classList.contains('following'))return;
  // Animated title spans are visually scaled during the transition. Their
  // untransformed layout widths stay accurate on the very first frame back.
  const widthOf=el=>parseFloat(getComputedStyle(el).width);
  const width=widthOf(runtime);
  if(!Number.isFinite(width)||width<=0)return;
  $('.yardLayout').style.setProperty('--headline-width',width+'px');
  for(const line of lines){
   line.style.removeProperty('font-size');
   line.style.removeProperty('letter-spacing');
  }
  const sizes=lines.map(line=>width*parseFloat(getComputedStyle(line).fontSize)/widthOf(line));
  lines.forEach((line,i)=>line.style.fontSize=sizes[i]+'px');
  // Correct the last fraction of a pixel after the browser rounds each glyph.
  const tracking=lines.map(line=>(parseFloat(getComputedStyle(line).letterSpacing)||0)+
   (width-widthOf(line))/line.textContent.length);
  lines.forEach((line,i)=>line.style.letterSpacing=tracking[i]+'px');
 }
 new ResizeObserver(fit).observe(runtime);
 $('.hero').addEventListener('aiur:title',fit);
 document.fonts.ready.then(fit);
}
export function displayTheme(theme){
 const light=theme==='light';
 $('#themeToggle').innerHTML=glyph(light?'moon':'sun',22);
 $('meta[name="theme-color"]').content=getComputedStyle(document.documentElement).backgroundColor;
}
function menu(open){
 $('#menu').setAttribute('aria-expanded',String(open));
 $('#menu').innerHTML=glyph(open?'x-mark':'bars-3',22);
 $('#nav').classList.toggle('show',open);
}
// Keep old bookmarks pointed at the single factory.
function legacyFactoryLink(){
 if(!['#ready-build','#factory-tour','#lifecycle','#demo'].includes(location.hash))return;
 history.replaceState(history.state,'','#top');
 window.scrollTo({top:0,behavior:'instant'});
}
export function initializeHome(){
 // Keep links from earlier versions useful after moving the long guides into Docs.
 const legacy=new URL(location.href);
 const target=legacy.searchParams.has('workflow')?'group-workflow':currentId(legacy.searchParams.get('try'));
 if(target&&['','#example','#spectrum','#workflows'].includes(legacy.hash)){
  legacy.searchParams.delete('try');legacy.searchParams.delete('workflow');
  legacy.hash='component/'+target;
  history.replaceState(null,'',legacy);
 }else if(legacy.hash==='#compare')location.replace('/docs/v1/benchmark#compare-documented-behavior');
 else if(['#workflows','#parallel-work'].includes(legacy.hash))location.replace('/docs/v1/verification'+(legacy.hash==='#parallel-work'?'#when-parallel-work-meets':''));
 else if(['#spectrum','#example'].includes(legacy.hash))history.replaceState(null,'','#components');
 $$('[data-glyph]').forEach(e=>e.innerHTML=glyph(e.dataset.glyph,22));
 fitTitle();
 $('#menu').onclick=()=>menu(!$('#nav').classList.contains('show'));
 document.addEventListener('click',e=>{if(!e.composedPath().includes($('#menu'))&&$('#nav').classList.contains('show'))menu(false)});
 $('#mast').onfocusout=e=>{if(e.relatedTarget&&!$('#mast').contains(e.relatedTarget))menu(false)};
 yard=factory($('#factory'));
 yard.pause(reduced.matches);
 reduced.addEventListener('change',()=>yard.pause(reduced.matches));
 legacyFactoryLink();
 window.addEventListener('hashchange',legacyFactoryLink);
}
let copyAttempt=0;
async function copy(button,value){
 const attempt=++copyAttempt;
 const box=$('.prompt textarea'),status=$('#copyStatus');
 try{
  await navigator.clipboard.writeText(value);
 }catch{
  if(attempt!==copyAttempt)return;
  button.innerHTML=glyph('clipboard',22);
  status.textContent='Copy manually';
  $('#ask').hidden=true;
  box.hidden=false;box.value=value;box.focus();box.select();
  return;
 }
 if(attempt!==copyAttempt)return;
 box.hidden=true;
 $('#ask').hidden=false;
 button.innerHTML=glyph('check',22);
 status.textContent='Copied';
 setTimeout(()=>{
  if(attempt!==copyAttempt)return;
  button.innerHTML=glyph('clipboard',22);
  status.textContent='';
 },2100);
}
export function displayDirectory(data){
 const {components}=data;
 backdrop($('#catalogBackdrop'),components);
 const byId=new Map(components.map(c=>[c.id,c]));
 // The animation can load without the catalog. Its component badges use the same paths as the list.
 const marks=$('#factory defs');
 const families=new Map(data.categories.map(g=>[g.id,g.title]));
 for(const ref of $$('#factory [href^="#yd-icon-"]')){
  const id=ref.getAttribute('href').slice(1);
  const c=byId.get(id.slice('yd-icon-'.length));
  const building=ref.closest('[data-chamber]');
  building.dataset.family=c.category;
  const title=document.createElementNS('http://www.w3.org/2000/svg','title');
  title.textContent=c.name+' ('+families.get(c.category)+')';
  building.prepend(title);
  if(document.getElementById(id))continue;
  marks.insertAdjacentHTML('beforeend',`<symbol id="${id}" viewBox="0 0 24 24"><path d="${strokes[c.icon]}" fill="none" stroke-width="2"/></symbol>`);
 }
 $('#ask').textContent=data.prompt;
 $('#copyPrompt').onclick=e=>copy(e.currentTarget,$('#ask').textContent);
 follow({yard,byId,families,glyph,esc,reduced});
 // Review a regrouping without changing the ticket demo, guides or component IDs.
 const grouped=new URLSearchParams(location.search).get('view')==='groups';
 if(grouped){
  data=groupDirectory(data);
  $('#components').classList.add('groupedDirectory');
  $('#catalogTitle').textContent='Components';
  $('#catalogTitle').insertAdjacentHTML('afterend',
   `<span class="groupCount"><a href="./#components" aria-label="Compare the ungrouped list of ${components.length} tools">${components.length} tools</a> in ${data.components.length} groups</span>`);
  $('#results').setAttribute('aria-label','Groups by category');
 }
 const panel=directory({data,esc,menu,glyph});
 const select=atlas({data,glyph,esc,...panel});
 panel.connect(select);
 factoryStack({byId:grouped?new Map(data.components.map(c=>[c.id,c])):byId,glyph,esc,grouped});
 $('#nav [href="#stack"]').hidden=false;
 settleAnchor();
}
function settleAnchor(){
 // A direct link can arrive before fonts and the generated sections above it have a height.
 const destination=location.hash;
 const anchor=document.getElementById(destination.slice(1));
 if(anchor){
  const settle=()=>{
   if(location.hash!==destination)return;
   const top=scrollY+anchor.getBoundingClientRect().top-$('#mast').offsetHeight-8;
   scrollTo({top,behavior:'instant'});
  };
  settle();
  // Stop adjusting as soon as the user interacts, including during a slow font load.
  const guard=new AbortController();
  const sizeWatcher=new ResizeObserver(settle);
  const finish=()=>{
   guard.abort();sizeWatcher.disconnect();
   document.documentElement.classList.add('ready');
  };
  for(const ev of ['wheel','touchstart','pointerdown','keydown','hashchange'])window.addEventListener(ev,finish,{passive:true,signal:guard.signal});
  sizeWatcher.observe(document.body);
  document.fonts.ready.then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
   if(!guard.signal.aborted)settle();
   finish();
  })));
 }else document.documentElement.classList.add('ready');
}
