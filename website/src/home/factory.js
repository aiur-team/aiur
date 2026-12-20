import {loop,playback} from './yard-motion.js';
import {makeScene} from './scene.js';

// Keep one scene and one clock. Offscreen and paused time never accumulates.
export function factory(host){
 const scene=makeScene(host);
 let visible=false,paused=true,clock=.76,uptime=0,last=0,raf=0;
 function tick(ms){
  if(!last||ms-last>=1000/40-1){
   const delta=last?Math.min(.08,(ms-last)/1000):0;
   uptime+=delta;
   if(uptime>=1.6)clock=(clock+delta*playback)%(loop*100);
   scene(clock,0,uptime);
   last=ms;
  }
  raf=requestAnimationFrame(tick);
 }
 function refresh(){
  cancelAnimationFrame(raf);last=0;
  const running=!document.hidden&&visible&&!paused;
  host.classList.toggle('still',!running);
  if(running)raf=requestAnimationFrame(tick);
 }
 new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()}).observe(host);
 document.addEventListener('visibilitychange',refresh);
 // The still illustration shows two available machines.
 scene(clock,0,1.6);
 return stop=>{paused=stop;refresh()};
}
