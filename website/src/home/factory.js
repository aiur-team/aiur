import {glyph} from './glyphs.js';
import {at,ease,job,loop,offset,order,orders,period,playback,scaleOf,wrap} from './yard-motion.js';
import {projects,inputs,paint,heights} from './projects.js';
import {flowOf,stories} from './stories.js';
import {itineraryCaptions,stops} from './itinerary.js';
import {makeScene,wide} from './scene.js';
const round=v=>Math.round(v*100)/100;
const shift=(el,x,y)=>el.setAttribute('transform',`translate(${round(x)} ${round(y)})`);

export function factory(host){
 const scene=makeScene(host),svg=host.querySelector('svg'),marker=svg.querySelector('[data-focus]');
 const $=s=>document.querySelector(s),modal=$('#yardView'),seek=$('#yardTime'),play=$('#yardPlay'),zoom=$('#zoomYard');
 const parent=host.parentElement,first=Number(seek.min);
 const pick=$('#yardModel');
 const stages=$('#yardParts'),types=$('.routeSwitch');
 // Use the same three symbols on the selection buttons and the train.
 types.innerHTML=inputs.map((name,i)=>`<button type="button" aria-label="${name}" title="${name}" data-mode="${i}">
  <svg viewBox="-20 -20 40 40" aria-hidden="true" fill="none" stroke-linecap="round"><use href="#yd-input-${i}"/></svg>
  <span>${['Message','Mic','Live chat'][i]}</span></button>`).join('');
 pick.innerHTML=projects.map(p=>`<option value="${p.id}">${String(p.id+1).padStart(2,'0')} · ${stories[flowOf(p.id)].title}</option>`).join('');
 let run=order(0,0),mode=run.mode,story=itineraryCaptions(run,mode),end=run.release+4,activePart=-1;
 let visible=false,paused=true,dialogPaused=false,follow=true,clock=.76,storyTime=first,last=0,raf=0,step=-1;
 const viewer=()=>modal.open;
 function render(){
  const detail=viewer(),t=detail?storyTime:clock;
  // Rotate the pair together so the companion car still carries a different icon.
  scene(t+(detail?run.j*period:0),detail?wrap(mode-run.mode,inputs.length):0);
  if(detail){
   const p=job(t-offset(run.l),run);
   const [x,y]=at(p.x,p.y,p.z+(p.stage?heights[run.id][p.stage-1]*scaleOf(p.stage)*.42:6));
   shift(marker,x,y);marker.setAttribute('opacity',String(ease((1575-x)/54)*ease((y+98)/55)));
   if(activePart!==p.stage){
    activePart=p.stage;
    [...stages.children].forEach((button,i)=>{
     button.setAttribute('aria-current',i+1===activePart?'step':'false');
     button.classList.toggle('completed',i<activePart);
    });
   }
   const index=story.findLastIndex(([when])=>t>=when);
   if(index!==step){
    step=index;
    $('#yardStep').textContent=story[index][1];$('#yardCaption').textContent=story[index][2];
   }
   seek.value=t;
   seek.setAttribute('aria-valuetext',story[index][1]);
   if(follow){
    const ratio=Math.max(.52,Math.min(3,host.clientWidth/Math.max(1,host.clientHeight)));
    const w=ratio<1?370:Math.min(620,443*ratio),h=w/ratio;
    const cx=Math.max(w*.43-60,Math.min(x,1515-w*.43)),cy=Math.max(h*.35-80,Math.min(y-10,840-h*.35));
    svg.setAttribute('viewBox',[round(cx-w/2),round(cy-h/2),round(w),round(h)].join(' '));
   }else svg.setAttribute('viewBox',wide.join(' '));
  }
 }
 function tick(ms){
  if(!last||ms-last>=1000/40-1){
   const delta=last?playback*Math.min(.25,(ms-last)/1000):0;
   if(viewer())storyTime=Math.min(end,storyTime+delta);else clock=(clock+delta)%(loop*100);
   render();last=ms;
   if(viewer()&&storyTime>=end){dialogPaused=true;refresh();return}
  }
  raf=requestAnimationFrame(tick);
 }
 function refresh(){
  cancelAnimationFrame(raf);last=0;
  const running=!document.hidden&&(viewer()?!dialogPaused:visible&&!paused);
  host.classList.toggle('still',!running);
  if(viewer()){
   const replay=storyTime>=end;
   play.innerHTML=glyph(replay?'arrow-path':dialogPaused?'play':'pause',20);
   play.setAttribute('aria-label',replay?'Replay':dialogPaused?'Play':'Pause');
  }
  if(running)raf=requestAnimationFrame(tick);
 }
 function lens(){
  zoom.textContent=follow?'Overview':'Follow';
  zoom.setAttribute('aria-pressed',String(follow));
  render();
 }
 function selectRoute(){
  const id=Number(pick.value);
  run=orders.flat().find(r=>r.id===id&&r.l===id%2);
  story=itineraryCaptions(run,mode);step=-1;activePart=-1;
  end=run.release+4;seek.max=end;
  storyTime=first;dialogPaused=paused;
  for(const b of types.children)b.setAttribute('aria-pressed',String(+b.dataset.mode===mode));
  marker.lastElementChild.setAttribute('stroke',paint[id]);
  stages.innerHTML=stops.map((name,i)=>`<button type="button" aria-label="Inspect step ${i+1}, ${name}" data-step="${i}">
   <svg viewBox="-42 -71 84 91" aria-hidden="true" fill="none" stroke-linejoin="round" stroke-linecap="round" color="${paint[id]}"><use href="#model-${id}-${i+1}"/></svg><span>${name}</span></button>`).join('');
  lens();refresh();
 }
 stages.onclick=e=>{
  const target=e.target.closest('[data-step]');if(!target)return;
  storyTime=run.steps[+target.dataset.step].inspect+offset(run.l);
  dialogPaused=true;follow=true;lens();refresh();
 };
 pick.onchange=selectRoute;
 types.onclick=e=>{
  const b=e.target.closest('[data-mode]');if(!b)return;
  mode=+b.dataset.mode;
  selectRoute();
 };
 $('#follow').onclick=()=>{
  $('#viewport').append(host);modal.showModal();document.documentElement.classList.add('locked');
  follow=true;marker.setAttribute('visibility','visible');
  selectRoute();
 };
 $('#yardClose').onclick=()=>modal.close();
 modal.addEventListener('close',()=>{
  parent.prepend(host);document.documentElement.classList.remove('locked');
  if(location.hash==='#factory-tour')history.replaceState(null,'',location.pathname+location.search);
  svg.setAttribute('viewBox',wide.join(' '));marker.setAttribute('visibility','hidden');render();refresh();
 });
 modal.onclick=e=>{if(e.target===modal)modal.close()};
 zoom.onclick=()=>{follow=!follow;lens()};
 play.onclick=()=>{if(storyTime>=end)storyTime=first;dialogPaused=!dialogPaused;refresh()};
 $('#yardReset').onclick=()=>{storyTime=first;dialogPaused=paused;render();refresh()};
 seek.oninput=()=>{storyTime=Number(seek.value);dialogPaused=true;render();refresh()};
 new ResizeObserver(()=>{if(viewer()&&dialogPaused)render()}).observe(host);
 new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()}).observe(parent);
 document.addEventListener('visibilitychange',refresh);
 render();
 return stop=>{paused=stop;if(viewer()&&stop)dialogPaused=true;refresh()};
}
