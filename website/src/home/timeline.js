import {modelMark,modelColors} from './model-marks.js';
import {projects} from './projects.js';
import {stations,stories,storySteps} from './stories.js';

const $=q=>document.querySelector(q);
const two=n=>String(n).padStart(2,'0');
const slug=i=>projects[i].title.toLowerCase().replaceAll(' ','-');
const logo=key=>`<svg viewBox="-13 -13 26 26" aria-hidden="true" style="color:${modelColors[key]}">${modelMark(key)}</svg>`;

function workshop(mark){
 return `<div class="lineWorld">
  <div class="stationList">${stations.map(({title,component},i)=>`<button data-station="${i}" aria-label="Go to ${title}">
    <span>${title}</span><span class="stationMark">${mark(component)}</span>
   </button>`).join('')}</div>
  <div class="lineBelt" aria-hidden="true"><div id="parcel"></div></div>
  <div id="lineLights" aria-hidden="true">${stations.map(()=>'<i></i>').join('')}</div>
 </div>`;
}

export function timeline({byId,open,glyph,esc}){
 const pick=$('#storyPick'),range=$('#storyTime'),rail=$('#assembly'),log=$('#storySteps');
 const yard=$('#yardModel'),frame=$('#frame'),play=$('#play');
 const key=new URLSearchParams(location.search);
 let index=Math.max(0,stories.findIndex((_,i)=>slug(i)===key.get('story')));
 let revise=key.get('review')!=='pass',cursor=0,steps=[],timer;
 const rest=()=>document.body.classList.contains('quiet')?'instant':'smooth';
 const last=()=>cursor===steps.length-1;

 const mark=id=>glyph(byId.get(id).icon,26);
 rail.innerHTML=workshop(mark);
 const machines=[...rail.querySelectorAll('[data-station]')];
 pick.innerHTML=stories.map((s,i)=>`<option value="${i}">${two(i+1)} · ${esc(s.title)} — ${esc(s.short)}</option>`).join('');

 function save(){
  const url=new URL(location.href);
  url.searchParams.set('story',slug(index));
  url.searchParams.set('step',cursor+1);
  if(revise)url.searchParams.delete('review');else url.searchParams.set('review','pass');
  url.hash='lifecycle';
  history.replaceState(history.state,'',url);
 }
 function playback(on){
  clearTimeout(timer);timer=null;
  if(on&&!last())timer=setTimeout(()=>move(cursor+1,true),steps[cursor].message?8500:6000);
  const label=timer?'Pause':last()?'Replay':'Play';
  play.innerHTML=glyph(timer?'pause':last()?'arrow-path':'play',18)+label;
  play.setAttribute('aria-label',label+' story');
  $('#assembly').classList.toggle('rolling',!!timer);
 }
 function present(step){
  const c=byId.get(step.component),m=step.message;
  const handoffs=steps.map((s,i)=>s.model?`<button data-jump="${i}" aria-current="${cursor===i?'step':'false'}">
    ${logo(s.model)}<span>${s.model[0].toUpperCase()+s.model.slice(1)}</span></button>`:'').join('');
  frame.innerHTML=`<div class="storyMeta">${glyph(c.icon,18)}${stations[step.station].title} <span>·</span> Step ${cursor+1} of ${steps.length}${step.rework?' · Revision':''}</div>
   <h3>${esc(step.title)}</h3><p>${esc(step.detail)}</p>
   ${m?`<div class="handoff"><strong>${esc(m.from)} ${glyph('chevron-right',16)} ${esc(m.to)}</strong><q>${esc(m.text)}</q></div>`:''}
   <div class="stepLinks">
    <button class="componentLink" data-component="${c.id}">${glyph(c.icon,19)}${esc(c.name)}${glyph('chevron-right',15)}</button>
    ${handoffs?`<div class="modelHops" role="group" aria-label="Jump to a model handoff">${handoffs}</div>`:''}
   </div>`;
  $('#stepStatus').textContent=`Step ${cursor+1}. ${step.title}. ${step.detail}`;
 }
 function place(step,instant){
  machines.forEach((m,i)=>{
   const id=i===step.station?step.component:stations[i].component;
   if(m.dataset.owner!==id){
    m.dataset.owner=id;
    m.title=byId.get(id).name;
    m.querySelector('.stationMark').innerHTML=mark(id);
   }
   m.setAttribute('aria-current',i===step.station?'step':'false');
   m.classList.toggle('completed',i<step.station);
   $('#lineLights').children[i].className=i<=step.station?'lit':'';
  });
  const machine=machines[step.station];
  const cargo=$('#parcel');
  // Show progress inside a bundle even when several operations use the same station.
  let start=cursor,end=cursor;
  while(steps[start-1]?.station===step.station)start--;
  while(steps[end+1]?.station===step.station)end++;
  const part=(cursor-start+1)/(end-start+2);
  cargo.style.left=(step.station+.12+.76*part)*10+'%';
  cargo.innerHTML=glyph('ticket',24);
  rail.scrollTo({left:machine.offsetLeft+machine.clientWidth/2-rail.clientWidth/2,behavior:instant?'instant':rest()});
 }
 function move(n,run=false,init=false){
  cursor=Math.max(0,Math.min(steps.length-1,n));
  const step=steps[cursor];
  $('#prev').disabled=cursor===0;
  $('#next').disabled=last();
  range.value=String(cursor+1);
  range.setAttribute('aria-valuetext',`${cursor+1} of ${steps.length}, ${step.title}`);
  $('#storyProgress').textContent=two(cursor+1)+' / '+two(steps.length);
  for(const b of log.children)b.setAttribute('aria-current',+b.dataset.jump===cursor?'step':'false');
  const active=log.children[cursor];
  log.scrollTo({top:active.offsetTop-(log.clientHeight-active.clientHeight)/2,behavior:init?'instant':rest()});
  place(step,init);present(step);
  playback(run);
  if(!init)save();
 }
 function load(i,n=0,init=false){
  index=(i+stories.length)%stories.length;
  const story=stories[index];
  pick.value=String(index);
  $('#storyCount').textContent=`${two(index+1)} / ${stories.length} · ${story.short}`;
  $('#storyName').textContent=story.title;
  $('#storyAsk').textContent=story.ask;
  $('#productArt').innerHTML=mark('group-tickets');
  steps=storySteps(story,revise);
  for(const b of document.querySelectorAll('[data-scenario]'))b.setAttribute('aria-pressed',String((b.dataset.scenario==='revise')===revise));
  range.max=String(steps.length);
  log.innerHTML=steps.map((s,i)=>`<button data-jump="${i}"><span>${two(i+1)}</span>${esc(s.title)}${glyph(byId.get(s.component).icon,18)}</button>`).join('');
  // A new project owns a new list. Stop the previous project's smooth
  // scroll before a visitor selects a step in the replacement list.
  if(n===0)log.scrollTo({top:0,behavior:'instant'});
  move(n,false,init);
 }
 pick.onchange=()=>load(+pick.value);
 $('#storyBack').onclick=()=>load(index-1);
 $('#storyForward').onclick=()=>load(index+1);
 $('#next').onclick=()=>move(cursor+1);
 $('#prev').onclick=()=>move(cursor-1);
 $('#reset').onclick=()=>move(0);
 play.onclick=()=>last()?move(0,true):playback(!timer);
 range.oninput=()=>move(+range.value-1);
 rail.onclick=e=>{
  const b=e.target.closest('[data-station]');
  if(b)move(steps.findIndex(s=>s.station===+b.dataset.station));
 };
 $('#demo').onclick=e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.dataset.component){playback(false);open(b.dataset.component)}
  if(b.hasAttribute('data-jump')){
   const keepFocus=frame.contains(b);
   move(+b.dataset.jump);
   if(keepFocus)frame.querySelector(`[data-jump="${cursor}"]`)?.focus({preventScroll:true});
  }
  if(b.dataset.scenario){
   revise=b.dataset.scenario==='revise';
   const source=stories[index].steps;
   const branch=source.findIndex(s=>s.rework);
   load(index,branch);
  }
 };
 $('#yardStory').hidden=false;
 $('#yardStory').onclick=()=>{
  $('#yardView').close();
  if(index!==+yard.value)load(+yard.value);
  save();$('#lifecycle').scrollIntoView();
  pick.focus({preventScroll:true});
 };
 $('#storyTour').onclick=()=>{
  playback(false);yard.value=String(index);$('#follow').click();
 };
 const watch=$('#watch');
 watch.onclick=()=>{if(rest()!=='instant')playback(true)};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)playback(false)});
 $('#motion').addEventListener('click',()=>playback(false));
 new IntersectionObserver(([entry])=>{if(!entry.isIntersecting)playback(false)}).observe($('#demo'));
 new ResizeObserver(()=>place(steps[cursor],true)).observe(rail);
 const first=Number(key.get('step'));
 load(index,Number.isSafeInteger(first)?first-1:0,true);
}
