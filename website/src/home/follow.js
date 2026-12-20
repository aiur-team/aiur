import {buildings} from './yard-art.js';
import {ease,lerp,clamp} from './yard-motion.js';
import {journeys} from './journeys.js';

const $=s=>document.querySelector(s);
const dwell=6.8,transfer=1.65;

// Each integer is the centre of a selected building. The incoming and
// outgoing trains sit one step outside the range. Keep the cargo in sight
// while the viewer reads, without tracking the height of each crane lift.
function camera(host,marker){
 const svg=host.firstElementChild;
 const wide=svg.getAttribute('viewBox').split(' ').map(Number);
 let width,height;
 function measure(){width=host.clientWidth;height=host.clientHeight}
 new ResizeObserver(measure).observe(host);
 return (point,zoom,stopped,measureNow)=>{
  if(measureNow||!width)measure();
  if(!width||!height)return;
  const {x,y,z}=point;
  const ratio=width/height,h=Math.max(295,Math.min(430,670/ratio)),w=h*ratio;
  const cx=Math.min(1450-w*.27,Math.max(25+w*.29,x));
  const cy=y+z-4;
  const box=[cx-w/2,cy-h/2,w,h].map((v,i)=>lerp(wide[i],v,zoom));
  svg.setAttribute('viewBox',box.map(n=>n.toFixed(2)).join(' '));
  const scale=Math.min(width/box[2],height/box[3]);
  const left=width/2+(x-box[0]-box[2]/2)*scale;
  const top=height/2+(y-box[1]-box[3]/2-(stopped?94:53))*scale;
  marker.style.left=left+'px';
  marker.style.top=Math.max(40,top)+'px';
  marker.style.opacity=String(zoom);
  marker.classList.toggle('moving',!stopped);
 };
}

export function follow({yard,byId,families,glyph,esc}){
 const hero=$('.hero'),start=$('#followTicket'),host=$('#factory'),marker=$('#ticketBeacon');
 const choices=$('#examples'),rail=$('#routeStops'),play=$('#playStory'),beat=$('#ticketBeat');
 const previous=$('#previousStep'),next=$('#nextStep'),label=host.getAttribute('aria-label');
 const stations=buildings.flat().map(id=>byId.get(id));
 const stationName=station=>families.get(station.category);
 const focus=camera(host,marker);
 let story,stops,index,elapsed,position,finished,active,clock=1.6;
 const entry=()=>stops[0]===0?3.2:4;
 const exit=()=>stops.at(-1)===5?3.2:4;
 const end=()=>entry()+stops.length*dwell+(stops.length-1)*transfer+exit();
 const time=i=>entry()+i*(dwell+transfer);
 const tour={
  playing:false,
  pause(){tour.playing=false;controls()},
  frame(scene,delta){
   if(tour.playing){
    elapsed=Math.min(end(),elapsed+delta);
    clock+=delta;
    // Keep text, camera and playback controls on the same timeline.
    const part=Math.floor((elapsed-entry())/(dwell+transfer));
    const local=elapsed-time(part);
    const last=stops.length-1;
    if(part<0)position=-1+clamp((elapsed-.45)/(entry()-.45));
    else if(elapsed>=time(last)+dwell)position=last+clamp((elapsed-time(last)-dwell)/exit());
    else position=part+clamp((local-dwell)/transfer);
    const at=Math.max(0,Math.min(last,Math.round(position)));
    if(at!==index)describe(at);
    if(elapsed>=end()){finished=true;tour.pause()}
   }
   const point=scene.follow(stops,position,clock);
   const stopped=point.inside&&Math.abs(index-position)<.28;
   focus(point,ease(elapsed/.7),stopped,delta===0);
   hero.classList.toggle('atStation',stopped);
  }
 };
 function controls(){
  previous.disabled=index===0&&!finished;
  next.disabled=index===stops.length-1;
  const action=finished?'Replay ticket':tour.playing?'Pause ticket':'Play ticket';
  play.title=action;
  play.setAttribute('aria-label',action);
  play.innerHTML=glyph(finished?'arrow-path':tour.playing?'pause':'play',18);
 }
 function describe(i){
  index=i;
  const {station,title,text,parts}=story.steps[i];
  const owner=stations[station],name=stationName(owner);
  const symbol=glyph(owner.icon,18);
  beat.dataset.family=marker.dataset.family=owner.category;
  marker.innerHTML=`${symbol}<span>${esc(name)}</span>`;
  beat.innerHTML=`<div class="stageName">${symbol}${esc(name)} <span>${i+1} / ${stops.length}</span></div>
   <h2>${esc(title)}</h2><p>${esc(text)}</p>
   <div class="ticketParts" aria-label="Components at this step">${parts.map(id=>{
    const c=byId.get(id);
    return `<a href="${esc(c.spec)}" data-family="${c.category}">${glyph(c.icon,16)}${esc(c.name)}</a>`;
   }).join('')}</div>`;
  host.setAttribute('aria-label',`${story.name}. Stop ${i+1} of ${stops.length}. ${name}. ${title}.`);
  for(const button of rail.querySelectorAll('button')){
   const current=+button.dataset.step;
   if(current===i)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');
   button.classList.toggle('visited',current<i);
  }
  active?.removeAttribute('data-active');
  active=host.querySelector(`[data-chamber="0 ${Math.floor(station/2)} ${station%2}"]`);
  active.setAttribute('data-active','');
  controls();
 }
 function select(n,playing){
  story=journeys[n];
  for(const [i,b] of Array.from(choices.children).entries())b.setAttribute('aria-pressed',String(i===n));
  stops=story.steps.map(s=>s.station);
  $('#ticketPrompt').textContent='“'+story.prompt+'”';
  rail.innerHTML=stations.map((c,k)=>{
   const i=stops.indexOf(k),name=esc(stationName(c));
   return i<0?`<span class="bypass" title="Skips ${name}"><span class="sr">Skips ${name}</span></span>`:
    `<button type="button" data-family="${c.category}" data-step="${i}" aria-label="Step ${i+1}, ${name}" title="${name}">${glyph(c.icon,17)}</button>`;
  }).join('');
  tour.playing=playing;finished=false;
  elapsed=playing?0:time(0);position=playing?-1:0;
  describe(0);
  yard.guide(tour);
 }
 function seek(i){
  if(i<0||i>=stops.length)return;
  tour.playing=finished=false;
  position=i;elapsed=time(i);
  describe(i);
  yard.guide(tour);
 }
 function close(){
  hero.classList.remove('following','atStation');
  active.removeAttribute('data-active');
  host.setAttribute('aria-label',label);
  yard.guide(null);
  start.focus({preventScroll:true});
 }
 choices.innerHTML=journeys.map((s,i)=>`<button type="button" data-example="${i}">${glyph(s.icon,17)}${esc(s.name)}</button>`).join('');
 start.hidden=false;
 start.onclick=()=>{
  hero.classList.add('following');
  select(0,!$('#motion').checked);
  choices.firstElementChild.focus({preventScroll:true});
  hero.scrollIntoView({block:'start',behavior:'instant'});
 };
 choices.onclick=e=>{
  const option=e.target.closest('button');
  if(option&&option.getAttribute('aria-pressed')!=='true')select(+option.dataset.example,tour.playing);
 };
 rail.onclick=e=>{
  const button=e.target.closest('button');
  if(button)seek(+button.dataset.step);
 };
 previous.onclick=()=>seek(index-1);
 next.onclick=()=>seek(index+1);
 play.onclick=()=>{
  if(finished)return select(journeys.indexOf(story),true);
  tour.playing=!tour.playing;controls();yard.guide(tour);
 };
 beat.onfocusin=()=>{if(tour.playing){tour.pause();yard.guide(tour)}};
 $('#exitTour').onclick=close;
 hero.addEventListener('keydown',e=>{
  if(!hero.classList.contains('following')||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Escape')close();
  else if(e.key==='ArrowLeft')seek(index-1);
  else if(e.key==='ArrowRight')seek(index+1);
  else return;
  e.preventDefault();
 });
}
