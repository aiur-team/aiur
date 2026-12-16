import {animateModels} from './app-art.js';
import {armPose,at,chamber,distance,job,lerp,loop,offset,order,orders,period,rail,routes,scaleOf,spurs,stations,switchState,wrap} from './yard-motion.js';
import {inputs} from './projects.js';
import {craneArt,floorArt,plant,productArt,trainArt,yardDefs} from './yard-art.js';
import {definitions} from './station.js';

export const wide=[-105,-98,1680,910];
const projectClock=(time,j)=>wrap(time-j*period+period,loop)-period;
const numbers=(el,key)=>{
 const values=el.dataset[key].split(' ').map(Number);
 if(values.some(x=>!Number.isFinite(x)))throw Error('Invalid '+key+' coordinates');
 return values;
};
const round=v=>Math.round(v*100)/100;
const transform=(el,m)=>el.setAttribute('transform',m);
const shift=(el,x,y)=>transform(el,`translate(${round(x)} ${round(y)})`);
/** @type {(node: SVGElement, from: number[], to: number[]) => void} */
const bar=(node,[x,y],[u,v])=>transform(node,`translate(${round(x)} ${round(y)}) rotate(${round(Math.atan2(v-y,u-x)*180/Math.PI)}) scale(${round(Math.hypot(v-y,u-x)/100)} 1)`);
const buildArm=(el,hands)=>{
 const [l,i]=numbers(el,'crane'),a=routes[l][i];
 const get=s=>el.querySelector('[data-'+s+']');
 const shoulder=at(...a.base,30),upper=get('upper'),lower=get('lower'),elbow=get('elbow'),grip=get('grip'),wrist=get('wrist');
 const fingers=Array.from(el.querySelectorAll('[data-finger]')),light=get('grip-light');
 hands.append(grip,wrist);
 return time=>{
  const t=time-offset(l),p=armPose(a,t);
  const z=p.z+p.top+48;
  const end=at(p.x,p.y,z),dx=p.x-a.base[0],dy=p.y-a.base[1],dz=z-30;
  // Solve an equal-length two link arm in the vertical plane of its target.
  const r=Math.max(.001,Math.hypot(dx,dy)),length=Math.hypot(r,dz),link=i===7?117:i===0?88:93;
  const h=Math.sqrt(Math.max(0,link**2-length**2/4)),f=.5-h*dz/(r*length);
  const mid=at(a.base[0]+f*dx,a.base[1]+f*dy,30+dz/2+h*r/length);
  bar(upper,shoulder,mid);bar(lower,mid,end);shift(elbow,...mid);shift(wrist,...end);
  shift(grip,end[0],end[1]+23);
  light.setAttribute('opacity',round(.18+.82*p.closed));
  fingers.forEach(v=>transform(v,`translate(${round((p.top>12?5:0)*v.dataset.finger)} 0) rotate(${round(-v.dataset.finger*26*(1-p.closed))} ${14*v.dataset.finger} 0)`));
 };
};
function buildPiece(el,freight){
 const [j,l]=numbers(el,'piece');
 const load=el.querySelector('[data-load]'),tile=load.querySelector('use'),model=load.dataset.model,shadow=el.querySelector('[data-shadow]');
 const run=order(j,l);
 load.setAttribute('color',el.getAttribute('color'));
 let stage=-1,hidden=false,mode;
 return (time,rotation)=>{
  const t=projectClock(time,j);
  const off=t>=run.release+4.3||t< -4;
  if(off!==hidden){el.style.display=load.style.display=off?'none':'';hidden=off}
  if(hidden)return;
  const cur=job(t-offset(l),run),{x,y,z}=cur;
  const nextMode=(run.mode+rotation)%inputs.length;
  if(stage!==cur.stage||mode!==nextMode){
   mode=nextMode;
   stage=cur.stage;
   tile.setAttribute('href',stage===0?'#yd-cargo-'+mode:'#model-'+model+'-'+stage);
   transform(tile,'scale('+scaleOf(stage)+')');
  }
  // The pallet passes under the roof only while crossing a machine.
  // Keep its shadow on the ground and the claws above it at every depth.
  const layer=cur.inside?el:freight;
  if(load.parentNode!==layer)layer.append(load);
  shift(load,...at(x,y,z));shift(shadow,...at(x,y,-4));
 };
}
export function makeScene(host){
 const art=plant();
 const loads=orders.flat().map(({j,l})=>productArt(j,l)).join('');
 host.innerHTML=`<svg viewBox="${wide.join(' ')}" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">
  ${definitions}${yardDefs()}
  <clipPath id="yardBounds"><rect x="-105" y="-98" width="1680" height="910"/></clipPath>
  <g clip-path="url(#yardBounds)">${floorArt()}
  <g transform="matrix(1 .16 -.26 .83 92.3 -57.25)">${trainArt()}</g>
  ${art.below}${loads}${art.above}
  ${routes.flat().map(craneArt).join('')}
  <g data-freight></g><g data-hands></g>
  <g data-focus visibility="hidden"><ellipse rx="51" ry="45" fill="none" stroke="#081426" stroke-width="5" opacity=".65"/><ellipse rx="51" ry="45" fill="none" stroke="#7cf7ff" stroke-width="2.6" stroke-dasharray="14 6"/></g>
 </g></svg>`;
 const all=s=>Array.from(host.querySelectorAll(s));
 const hands=host.querySelector('[data-hands]'),freight=host.querySelector('[data-freight]');
 const loadsAt=all('[data-piece]').map(el=>buildPiece(el,freight)),arms=all('[data-crane]').map(el=>buildArm(el,hands));
 const axles=all('[data-axle]').map(el=>[el,+el.parentElement.dataset.train,+el.dataset.axle]);
 const fans=all('[data-fan]');
 const doors=all('[data-chamber]').map(el=>({
  pair:numbers(el,'chamber'),bars:Array.from(el.querySelectorAll('[data-door]')).map(o=>[o,...numbers(o,'door')]),
  work:el.querySelector('[data-work]'),fill:el.querySelector('[data-fill]')
 }));
 const animate=animateModels(host);
 const runners=all('[data-direction]');
 const switches=all('[data-splitter]').map(el=>{
  const spur=spurs[+el.dataset.splitter],rotor=el.querySelector('[data-switch]');
  const exits=Array.from(el.querySelectorAll('[data-outlet]'),port=>({
   bearing:+port.dataset.outlet,light:port.querySelector('[data-signal]'),stop:port.querySelector('[data-stop]')
  }));
  let last=-1;
  return t=>{
   const turn=switchState(t-offset(spur.lane),spur);
   if(turn===last)return;
   last=turn;
   transform(rotor,'rotate('+round(lerp(exits[0].bearing,exits[1].bearing,turn))+')');
   exits.forEach(({light,stop},i)=>{
    const open=i?turn:1-turn;
    light.setAttribute('opacity',round(open));
    transform(stop,`scale(1 ${round(1-open)})`);
   });
  };
 });
 const spurBelts=all('[data-spur]').map(el=>[el,+el.dataset.spur]);
 const belts=all('[data-tread]').map(el=>[el,...numbers(el,'tread')]);
 return (t,rotation)=>{
  animate(t);
  for(const [el,j,delta] of axles){
   const [x,y,a]=rail(distance(t-period*j)+delta);
   transform(el,`translate(${round(x)} ${round(y)}) rotate(${round(a)})`);
  }
  loadsAt.forEach(render=>render(t,rotation));arms.forEach(render=>render(t));
  fans.forEach((el,i)=>transform(el,'rotate('+round(t*(i%2?122:-97)%360)+')'));
  for(const {pair:[l,i,k],bars,work,fill} of doors){
   const s=chamber(t-offset(l),stations[l][i][k]);
   for(const [el,x,y] of bars)shift(el,36*x,y*(15+29*(x<0?s.input:s.output)));
   work.setAttribute('opacity',round(s.busy));fill.setAttribute('width',round(42*s.progress));
  }
  switches.forEach(render=>render(t));
  for(const [el,speed] of spurBelts)el.setAttribute('stroke-dashoffset',-round(t*speed%15));
  for(const el of runners)el.setAttribute('stroke-dashoffset',-round(t*115%44));
  for(const [el,l,k] of belts)el.setAttribute('stroke-dashoffset',-round((t*(k?96:115))%15));
 };
}

