import {arrival,ease,lerp,playback,scheduleWith} from './yard-motion.js';
import {makeScene} from './scene.js';

// Only the selected load takes a new path. Clock time is continuous across
// opening and closing, and runs more slowly while the reader is at a stop.
export function factory(host){
 const scene=makeScene(host),svg=host.firstElementChild;
 const base=host.querySelector('.yardBase svg');
 const original=svg.getAttribute('viewBox'),wide=original.split(' ').map(Number);
 const guides=new Map(),shared=d=>d;
 let tour=null,device=shared,unzoom=null;
 let visible=false,paused=true,clock=.76,uptime=0,last=0,raf=0;
 // One camera keeps the stationary deck under the moving parts in both modes.
 function setView(box){
  if(svg.getAttribute('viewBox')===box)return;
  svg.setAttribute('viewBox',box);
  base.setAttribute('viewBox',box);
 }
 function render(delta){
  for(const [j,g] of guides){
   if(clock<=g.origin+g.run.release+5)continue;
   guides.delete(j);
   device=guides.size?scheduleWith(guides):shared;
  }
  const point=scene(clock,0,paused&&!tour?1.6:uptime,guides,device,tour?.route);
  if(tour)tour.frame(point,delta);
  else if(unzoom){
   const mix=ease((uptime-unzoom.at)/.52);
   setView(wide.map((n,i)=>lerp(unzoom.box[i],n,mix)).join(' '));
   if(mix===1)unzoom=null;
  }
 }
 function tick(ms){
  const delta=last?Math.min(.08,(ms-last)/1000):0;
  uptime+=delta;
  if(tour)clock=tour.advance(delta);
  else if(uptime>=1.6)clock+=delta*playback;
  render(delta);
  if(tour?.finished)tour=null;
  last=ms;
  if(!tour&&paused){refresh();return}
  raf=requestAnimationFrame(tick);
 }
 function refresh(){
  cancelAnimationFrame(raf);last=0;
  const running=!document.hidden&&visible&&(tour?tour.playing:!paused);
  host.classList.toggle('still',!running);
  if(running)raf=requestAnimationFrame(tick);
 }
 new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()}).observe(host);
 document.addEventListener('visibilitychange',refresh);
 render(0);
 new ResizeObserver(()=>{if(tour)render(0)}).observe(host);
 return {
  setView,
  arrival:()=>arrival(clock),
  pause(stop){
   paused=stop;
   if(stop&&tour)tour.pause();
   if(stop&&unzoom){unzoom=null;setView(original)}
   refresh();
  },
  guide(next){
   tour=next;
   if(tour){
    const {route}=tour;
    unzoom=null;
    if(guides.get(route.run.j)!==route){
     guides.set(route.run.j,route);
     device=scheduleWith(guides);
    }
    clock=tour.advance(0);
   }else if(paused)setView(original);
   else unzoom={at:uptime,box:svg.getAttribute('viewBox').split(' ').map(Number)};
   render(0);
   refresh();
  }
 };
}
