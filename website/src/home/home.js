import {glyph,strokes} from './glyphs.js';
import {factory} from './factory.js';
import {directory} from './directory.js';
import {compare} from './compare.js';
import {atlas} from './atlas.js';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
import {balance} from './balance.js';
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let quiet=reduce.matches;
try{quiet=quiet||localStorage.getItem('aiur-quiet')==='yes'}catch{}
let setPaused;
function motion(){
 setPaused?.(quiet);
 document.body.classList.toggle('quiet',quiet);
 $('#motion').innerHTML=glyph(quiet?'play':'pause',18);
 $('#motion').setAttribute('aria-pressed',String(quiet));
 $('#motion').title=quiet?'Resume motion':'Pause motion';
 $('#motion').setAttribute('aria-label',$('#motion').title);
}
export function displayTheme(theme){
 const light=theme==='light';
 $('#themeToggle').innerHTML=glyph(light?'moon':'sun',22);
 $('meta[name="theme-color"]').content=light?'#f7f1e5':'#11161f';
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
 compare($('#compare'),esc);
 $$('[data-glyph]').forEach(e=>e.innerHTML=glyph(e.dataset.glyph,22));
 motion();
 $('#motion').onclick=()=>{quiet=!quiet;motion();try{localStorage.setItem('aiur-quiet',quiet?'yes':'no')}catch{}};
 reduce.onchange=()=>{if(reduce.matches){quiet=true;motion()}};
 $('#menu').onclick=()=>menu(!$('#nav').classList.contains('show'));
 document.addEventListener('click',e=>{if(!e.composedPath().includes($('#menu'))&&$('#nav').classList.contains('show'))menu(false)});
 $('#mast').onfocusout=e=>{if(e.relatedTarget&&!$('#mast').contains(e.relatedTarget))menu(false)};
 setPaused=factory($('#factory'));setPaused(quiet);
 legacyFactoryLink();
 window.addEventListener('hashchange',legacyFactoryLink);
}
async function copy(button,value){
 const original=button.dataset.label||button.innerHTML;
 button.dataset.label=original;
 const key=String(Number(button.dataset.key||0)+1);button.dataset.key=key;
 try{
  await navigator.clipboard.writeText(value);
  if(button.dataset.key!==key)return;
  button.innerHTML=glyph('check',19)+'Copied';
  setTimeout(()=>{if(button.dataset.key===key)button.innerHTML=original},2100);
 }catch{
  button.innerHTML=original;
  let box=button.nextElementSibling;
  if(!box?.classList.contains('manual')){box=document.createElement('textarea');box.className='manual';box.readOnly=true;button.after(box)}
  box.setAttribute('aria-label','Copy this prompt');box.value=value;box.focus();box.select();
 }
}
export function displayDirectory(data){
 const {components}=data;
 const byId=new Map(components.map(c=>[c.id,c]));
 // The animation can load without the catalog. Its component badges use the same paths as the list.
 const marks=$('#factory defs');
 const ids=new Set();
 for(const ref of $$('#factory [href^="#yd-icon-"]'))ids.add(ref.getAttribute('href').slice('#yd-icon-'.length));
 for(const owner of ids){
  const c=byId.get(owner),id='yd-icon-'+owner;
  marks.insertAdjacentHTML('beforeend',`<symbol id="${id}" viewBox="0 0 24 24"><path d="${strokes[c.icon]}" fill="none" stroke-width="2"/></symbol>`);
 }
 $('#ask').textContent=data.prompt;
 $('#copyPrompt').onclick=e=>copy(e.currentTarget,$('#ask').textContent);
 const trial=balance({data,glyph,esc,copy});
 const {open,find}=directory({data,esc,menu,copy,glyph,trial});
 atlas({data,glyph,esc,open,find,search:$('#libraryQuery')});
 settleAnchor();
}
function settleAnchor(){
 // A direct link can arrive before fonts and the generated sections above it have a height.
 // Keep shared trial links from earlier previews pointed at the selected demo.
 const query=new URLSearchParams(location.search);
 if(location.hash==='#workflows'&&(query.has('try')||query.has('workflow')))history.replaceState(history.state,'','#example');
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
