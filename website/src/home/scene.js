import gateway from '../../public/images/gateway.svg?raw';
import {animateModels} from './app-art.js';
import {armPose,at,chamber,depth,distance,diverters,ease,freightLayer,job,loop,offset,order,orders,period,projection,rail,routes,scaleOf,skew,slatPitch,slope,stations,switchState,wrap} from './yard-motion.js';
import {trackEdge,center} from './railway.js';
import {inputs,paint} from './projects.js';
import {baseArt,craneArt,floorArt,plant,productArt,trainArt,treadMarks,yardDefs} from './yard-art.js';
import {definitions} from './station.js';

const wide=[-80,-84,1630,873];
const projectClock=(time,j)=>wrap(time-j*period+period,loop)-period;
const numbers=(el,key)=>{
 const values=el.dataset[key].split(' ').map(Number);
 if(values.some(x=>!Number.isFinite(x)))throw Error('Invalid '+key+' coordinates');
 return values;
};
const round=v=>Math.round(v*100)/100;
// Parked arms and closed doors can hold the same pose for many frames.
const write=(el,key,value)=>{
 if(el.getAttribute(key)!==String(value))el.setAttribute(key,value);
};
const transform=(el,m)=>write(el,'transform',m);
const shift=(el,x,y)=>transform(el,`translate(${round(x)} ${round(y)})`);
/** @type {(node: SVGElement, from: number[], to: number[]) => void} */
const bar=(node,[x,y],[u,v])=>transform(node,`translate(${round(x)} ${round(y)}) rotate(${round(Math.atan2(v-y,u-x)*180/Math.PI)}) scale(${round(Math.hypot(v-y,u-x)/100)} 1)`);
const buildArm=(el,hands)=>{
 const [l,i]=numbers(el,'crane'),a=routes[l][i];
 const get=s=>el.querySelector('[data-'+s+']');
 const shoulder=at(...a.base,30),upper=get('upper'),lower=get('lower'),elbow=get('elbow'),grip=get('grip'),wrist=get('wrist');
 const fingers=Array.from(el.querySelectorAll('[data-finger]')),light=get('grip-light');
 hands.append(grip,wrist);
 return (time,device)=>{
  const t=time-offset(l),p=armPose(device(a),t);
  const z=p.z+p.top+48;
  const end=at(p.x,p.y,z),dx=p.x-a.base[0],dy=p.y-a.base[1],dz=z-30;
  // Solve an equal-length two link arm in the vertical plane of its target.
  const r=Math.max(.001,Math.hypot(dx,dy)),length=Math.hypot(r,dz),link=a.outbound?101:i===0?88:91;
  const h=Math.sqrt(Math.max(0,link**2-length**2/4)),f=.5-h*dz/(r*length);
  const mid=at(a.base[0]+f*dx,a.base[1]+f*dy,30+dz/2+h*r/length);
  bar(upper,shoulder,mid);bar(lower,mid,end);shift(elbow,...mid);shift(wrist,...end);
  shift(grip,end[0],end[1]+23);
  write(light,'opacity',round(.18+.82*p.closed));
  fingers.forEach(v=>transform(v,`translate(${round((p.top>12?5:0)*v.dataset.finger)} 0) rotate(${round(-v.dataset.finger*26*(1-p.closed))} ${14*v.dataset.finger} 0)`));
 };
};
function placeLoad(cur,load,shadow,under,freight,guided){
 // The roof hides cargo inside a chamber. Everywhere else floor depth
 // determines which arms are in front, independently of lift height.
 const {x,y,z}=cur;
 // Lift the whole pallet past the crane badge before changing depth.
 const lifted=guided&&cur.claw===1&&z>0;
 const layer=cur.inside?under:freight[lifted?1:freightLayer(y)];
 if(load.parentNode!==layer)layer.append(load);
 const center=at(x,y,z);
 shift(load,...center);shift(shadow,...at(x,y,-4));
 return center;
}
function buildPiece(el,freight){
 const [j,l]=numbers(el,'piece');
 const load=el.querySelector('[data-load]'),tile=load.querySelector('use'),shadow=el.querySelector('[data-shadow]');
 const normal=order(j,l);
 load.setAttribute('color',el.getAttribute('color'));
 let stage=-1,hidden=false,mode,model;
 return (time,rotation,guides,following)=>{
  const t=projectClock(time,j);
  const off=t>=normal.release+4.3||t< -4.4;
  if(off!==hidden){el.style.display=load.style.display=off?'none':'';hidden=off}
  if(hidden)return;
  const guide=!l&&guides.get(j);
  const run=guide?guide.run:normal;
  // Remove wrap-around rounding at an exact user-selected midpoint.
  const cur=job(t-offset(l)+(guide?1e-9:0),run);
  const nextMode=(run.mode+rotation)%inputs.length;
  if(stage!==cur.stage||mode!==nextMode||model!==run.id){
   mode=nextMode;
   stage=cur.stage;
   model=run.id;
   load.dataset.model=model;
   load.setAttribute('color',paint[stage?model:normal.id]);
   tile.setAttribute('href',stage===0?'#yd-cargo-'+mode:'#model-'+model+'-'+stage);
   transform(tile,'scale('+scaleOf(stage)+')');
  }
  const selected=guide&&guide===following;
  load.toggleAttribute('data-follow-ticket',!!selected);
  const [x,y]=placeLoad(cur,load,shadow,el,freight,guide);
  if(selected)return {x,y,z:cur.z,stage,inside:!!cur.inside};
 };
}
// Inline the same drawing twice. Each instance needs its own mask and paint IDs.
function mountGateway(node,lane){
 const prefix=`gw${lane}-`;
 node.innerHTML=gateway.replaceAll('gw-',prefix);
 const arms=node.querySelectorAll('.'+prefix+'hinge'),core=node.querySelector('.'+prefix+'core');
 const projection=node.closest('[data-projection]'),scan=projection.parentNode.querySelector('[data-scan]');
 // Lift the brightness for the translucent projection. The gradient stops
 // remain fixed as the arms open and the scan moves across the mark.
 for(const gradient of node.querySelectorAll('linearGradient')){
  const colors=['#b9ffff','#64f6ff','#21d2ff','#2ecbff','#55a7ff'];
  gradient.querySelectorAll('stop').forEach((stop,i)=>stop.setAttribute('stop-color',colors[i]));
 }
 for(const el of [...arms,core])el.style.animation='none';
 let last;
 return t=>{
  const age=t-lane*.45,open=ease(age/1.15);
  if(last!==open){
   for(const arm of arms)arm.style.transform=`rotate(${-43*open}deg)`;
   last=open;
  }
  const bob=age<1.15?0:32*(Math.cos((age-1.15)*Math.PI/1.8)-1);
  core.style.transform=`translateY(${round(bob)}px)`;
  const phase=Math.max(0,age-1.15);
  shift(projection,0,25*(Math.cos(phase*1.9)-1));
  shift(scan,0,1254-wrap(phase*660,1714));
 };
}
export function makeScene(host){
 const art=plant();
 const loads=orders.flat().map(({j,l})=>productArt(j,l)).join('');
 // Keep the stationary deck and its shadow out of the machinery's repaint.
 const opening=`<svg viewBox="${wide.join(' ')}" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">`;
 host.innerHTML=`${opening}
  ${definitions}${yardDefs()}
  <clipPath id="yardBounds"><rect transform="${projection}" x="${trackEdge}" y="-150" width="${2*(center-trackEdge)}" height="1010"/></clipPath>
  <g clip-path="url(#yardBounds)">${floorArt()}
  ${trainArt()}
  ${art.below}${loads}${art.far}
  ${routes.map(row=>'<g data-freight></g>'+row.map(craneArt).join('')).join('')}
  <g data-freight></g><g data-hands></g>
  ${art.near}${art.holograms}
 </g></svg>
 <div class="yardBase">${opening}<g clip-path="url(#yardBounds)">${baseArt()}</g></svg></div>`;
 const all=s=>Array.from(host.querySelectorAll(s));
 const hands=host.querySelector('[data-hands]'),freight=all('[data-freight]');
 const loadsAt=all('[data-piece]').map(el=>buildPiece(el,freight)),arms=all('[data-crane]').map(el=>buildArm(el,hands));
 const axles=all('[data-axle]').map(el=>({
  el,j:+el.parentElement.dataset.train,delta:+el.dataset.axle,
  layers:el.querySelectorAll('[data-stock]'),angle:null
 }));
 const fans=all('[data-fan]');
 const doors=all('[data-chamber]').map(el=>({
  pair:numbers(el,'chamber'),bars:Array.from(el.querySelectorAll('[data-door]')).map(o=>[o,...numbers(o,'door')]),
  work:el.querySelector('[data-work]'),fill:el.querySelector('[data-fill]')
 }));
 const animate=animateModels(host);
 const gates=all('[data-gateway]').map(mountGateway);
 const rotors=all('[data-switch]');
 const belt=host.querySelector('[data-tread]'),spurs=all('[data-spur]').map(el=>({
  l:Number(el.dataset.spur),seams:el.querySelector('[data-seams]'),arrows:el.querySelector('[data-arrows]')
 }));
 return (t,rotation,uptime,guides,device,following)=>{
  for(const render of gates)render(uptime);
  animate(t);
  for(const axle of axles){
   const clock=t-period*axle.j;
   const [x,y,a]=rail(distance(clock)+axle.delta);
   shift(axle.el,...at(x,y));
   if(axle.angle===a)continue;
   axle.angle=a;
   for(const layer of axle.layers)transform(layer,`rotate(${round(a)})`);
  }
  let point;
  for(const place of loadsAt)point=place(t,rotation,guides,following)??point;
  arms.forEach(render=>render(t,device));
  fans.forEach((el,i)=>transform(el,'rotate('+round(uptime*(i%2?122:-97)%360)+')'));
  for(const {pair:[l,i,k],bars,work,fill} of doors){
   const s=chamber(t-offset(l),device(stations[l][i][k]));
   for(const [el,x,y] of bars)shift(el,36*x,y*(15+29*(x<0?s.input:s.output)));
   write(work,'opacity',round(s.busy));
   write(fill,'opacity',round(s.fillOpacity));
   write(fill,'width',round(42*s.progress));
  }
  for(const rotor of rotors){
   const l=Number(rotor.dataset.switch),turn=switchState(t-offset(l),device(diverters[l]));
   transform(rotor,'rotate('+round((l?90:-90)*turn)+')');
  }
  const travel=t*Number(belt.dataset.tread);
  belt.setAttribute('patternTransform',`translate(${round(travel%(3*slatPitch))} 0)`);
  for(const spur of spurs){
   const marks=treadMarks(spur.l,travel);
   spur.seams.setAttribute('d',marks.seams);
   spur.arrows.setAttribute('d',marks.arrows);
  }
  return point;
 };
}
