import {buildings} from './yard-art.js';
import {ease,lerp,clamp,journey,playback} from './yard-motion.js';
import {actions,forInput,journeys,stages} from './journeys.js';
import {ticketProgress} from './ticket-progress.js';

const $=s=>document.querySelector(s);

// Track the floor position of the load without copying every crane lift.
function camera(host,marker,setView){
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
  setView(box.map(n=>n.toFixed(2)).join(' '));
  const scale=Math.min(width/box[2],height/box[3]);
  const left=width/2+(x-box[0]-box[2]/2)*scale;
  const top=height/2+(y-box[1]-box[3]/2-(stopped?94:point.stage?80:53))*scale;
  marker.style.left=left+'px';
  marker.style.top=Math.max(point.stage&&stopped?61:40,top)+'px';
  marker.style.opacity=String(zoom);
  marker.classList.toggle('moving',!stopped);
 };
}

// FLIP the existing words and drawing in place. Snapshotting the whole page
// would turn the moving factory into a still image during the transition.
function layout(open,still){
 const hero=$('.hero');
 // The tour crops the yard. Its visible route links take over keyboard navigation.
 for(const link of hero.querySelectorAll('#factory a:has([data-chamber^="0 "])')){
  if(open)link.setAttribute('tabindex','-1');
  else link.removeAttribute('tabindex');
 }
 if(still){
  hero.classList.toggle('following',open);
  if(!open)hero.dispatchEvent(new Event('aiur:title'));
  return;
 }
 const targets=[...hero.querySelectorAll('#pitch span,.yardStage')];
 const before=targets.map(e=>e.getBoundingClientRect());
 const h=hero.getBoundingClientRect().height;
 for(const a of hero.getAnimations({subtree:true}))if(a.id==='guide')a.cancel();
 hero.classList.toggle('following',open);
 if(!open)hero.dispatchEvent(new Event('aiur:title'));
 const after=targets.map(e=>e.getBoundingClientRect());
 const options={id:'guide',duration:520,easing:'cubic-bezier(.22,.75,.2,1)'};
 hero.animate([{height:h+'px'},{height:hero.getBoundingClientRect().height+'px'}],options);
 targets.forEach((el,i)=>{
  const a=before[i],b=after[i],x=a.left-b.left+(a.width-b.width)/2,y=a.top-b.top+(a.height-b.height)/2;
  el.animate([{translate:`${x}px ${y}px`,scale:a.width/b.width},{translate:'0px 0px',scale:1}],options);
 });
 for(const el of hero.querySelectorAll(open?'#ticketPrompt,#ticketStory,#exitTour':'.yardTitle p,.yardActions')){
  el.animate([{opacity:0,translate:'0 6px'},{opacity:1,translate:'0 0'}],{...options,delay:145,duration:340,fill:'backwards'});
 }
}

export function follow({yard,byId,owner,glyph,esc,reduced}){
 const hero=$('.hero'),start=$('#followTicket'),host=$('#factory'),marker=$('#ticketBeacon');
 const exit=$('#exitTour'),rail=$('#routeStops'),play=$('#playStory');
 const previous=$('#previousStep'),next=$('#nextStep'),label=host.getAttribute('aria-label');
 const stations=buildings.flat().map(id=>byId.get(owner.get(id)));
 const focus=camera(host,marker,yard.setView);
 let story,stops,progress,index,active,time,zoom,origin,initial,finish;
 // The train supplies the original input. Each new Follow picks a different
 // assignment, even if the visitor reopens it before the next train arrives.
 let nextStory=0;
 // Let a reader follow the highlighted names without pausing between buildings.
 // Approach and leave at belt speed. Slow down smoothly only inside a chamber.
 function readingRate(s){
  const weights=Object.values(story.steps[stops.indexOf(s)].parts);
  const total=weights.reduce((a,b)=>a+b,0);
  let position=(.5+(time-s.mid)/s.hold)*total;
  const size=weights.find(w=>(position-=w)<0)??weights.at(-1);
  // Preserve segment widths, with time to read even the smallest label.
  const share=size/total;
  return s.hold*share/(1.7+1.6*share);
 }
 const tour={
  playing:false,finished:false,
  pause(){tour.playing=false;controls()},
  advance(delta){
   if(tour.playing){
    const s=stops.find(s=>Math.abs(time-s.mid)<s.hold/2+.32);
    let rate=playback;
    if(s){
     const edge=Math.abs(time-s.mid)-s.hold/2;
     rate=lerp(readingRate(s),playback,ease(edge/.32));
    }
    time=Math.min(finish,time+delta*rate);
    zoom=Math.min(1,zoom+delta/.82);
   }
   return origin+time;
  },
  frame(point,delta){
   const next=stops.findIndex(s=>time<s.end);
   const at=next<0?stops.length-1:next;
   const current=stops[at],inside=point?.inside&&time>=current.start&&time<current.end;
   const done=time>=finish;
   if(at!==index)describe(at);
   if(done&&!tour.finished){
    tour.finished=true;tour.pause();
    active?.removeAttribute('data-active');
    $('#ticketUpdate').textContent='Ticket delivered.';
    host.setAttribute('aria-label',label);
   }
   const value=clamp(.5+(time-current.mid)/current.hold);
   // Count work at the six buildings. A long train approach cannot complete
   // part of the ticket before the first component has started.
   progress.update(at,value,(at+value)/stops.length,done);
   const approaching=ease((time+1.95)/1.7),leaving=ease((finish-time)/3);
   if(point){
    // The chamber roof covers the pallet while the machines work. Show
    // the same SVG build above the roof, then reveal it on the actual belt.
    if(marker.dataset.stage!==String(point.stage)){
     marker.dataset.stage=point.stage;
     marker.firstElementChild.innerHTML=point.stage?
      `<svg viewBox="-41 -73 82 90" width="36" height="40"><use href="#model-${story.model}-${point.stage}"/></svg>`:progress.icon;
    }
    focus(point,ease(zoom)*approaching*leaving,inside,delta===0);
   }
   hero.classList.toggle('atStation',!!inside);
  }
 };
 function controls(){
  previous.disabled=index===0;
  next.disabled=index===stops.length-1;
  const action=tour.finished?'Replay ticket':tour.playing?'Pause ticket':'Play ticket';
  play.title=action;
  play.setAttribute('aria-label',action);
  play.innerHTML=glyph(tour.finished?'arrow-path':tour.playing?'pause':'play',18);
 }
 function describe(i){
  index=i;
  const {station}=story.steps[i];
  marker.dataset.family=stations[station].category;
  delete marker.dataset.stage;
  marker.innerHTML=`<i></i><span>${esc(stages[station])}</span>`;
  const status=`${story.name}. ${actions[station]}. ${Object.keys(story.steps[i].parts).map(id=>byId.get(id).name).join(', ')}.`;
  host.setAttribute('aria-label',status);
  $('#ticketUpdate').textContent=status;
  active?.removeAttribute('data-active');
  active=host.querySelector(`[data-chamber="0 ${Math.floor(station/2)} ${station%2}"]`);
  active.setAttribute('data-active','');
  controls();
 }
 function seek(i){
  if(i<0||i>=stops.length)return;
  tour.finished=false;
  time=stops[i].mid;zoom=1;
  describe(i);
  yard.guide(tour);
 }
 function close(){
  active?.removeAttribute('data-active');
  host.setAttribute('aria-label',label);
  hero.classList.remove('atStation');
  layout(false,reduced.matches);
  yard.guide(null);
  start.focus({preventScroll:true});
 }
 start.hidden=false;
 start.onclick=()=>{
  const arrival=yard.arrival();
  origin=arrival.origin;
  story=forInput(journeys[nextStory],arrival.input,owner);
  nextStory=(nextStory+1)%journeys.length;
  tour.route={...journey(story.steps.map(s=>s.station),arrival.j,story.model),origin};
  stops=tour.route.run.steps;
  finish=tour.route.run.handoff;
  initial=arrival.age;
  tour.playing=!reduced.matches;tour.finished=false;
  time=tour.playing?initial:stops[0].mid;
  zoom=tour.playing?0:1;
  progress=ticketProgress({story,input:arrival.input,stations,byId,glyph,esc});
  describe(0);
  layout(true,reduced.matches);
  yard.guide(tour);
  exit.focus({preventScroll:true});
  hero.scrollIntoView({block:'start',behavior:'instant'});
 };
 rail.onclick=e=>{
  const button=e.target.closest('button');
  if(button)seek(+button.dataset.step);
 };
 previous.onclick=()=>seek(index-1);
 next.onclick=()=>seek(index+1);
 play.onclick=()=>{
  if(tour.finished){
   tour.finished=false;
   time=initial;zoom=0;
   describe(0);
  }
  tour.playing=!tour.playing;controls();yard.guide(tour);
 };
 exit.onclick=close;
 hero.addEventListener('keydown',e=>{
  if(!hero.classList.contains('following')||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Escape')close();
  else if(e.key==='ArrowLeft')seek(index-1);
  else if(e.key==='ArrowRight')seek(index+1);
  else return;
  e.preventDefault();
 });
}
