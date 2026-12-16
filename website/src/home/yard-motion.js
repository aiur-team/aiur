import {rail,quarter,eastDock} from './railway.js';
import {projects,heights,inputs} from './projects.js';
export {rail,quarter};
export const playback=2.25,period=7;
const railCycle=period*4;
export const slots=projects.length, loop=slots*period;
export const clamp=x=>Math.max(0,Math.min(1,x));
export const ease=v=>{const t=clamp(v);return t*t*(3-2*t)};
export const wrap=(n,w)=>(n%w+w)%w;
export const lerp=(a,b,t)=>a+(b-a)*t;
export const at=(x,y,z=0)=>[x-.26*(y-355),355+.16*(x-735)+.83*(y-355)-z];
export const bus=[311,399],branch=[151,559],starts=[234,594,954],pitch=136;
export const offset=l=>l*.32;
// Each train carries two different requests. Both lanes build the full
// project range, with different projects on neighboring cars.
export const variant=(j,l)=>wrap(j+3*l,slots);
export const stationX=(i,k)=>starts[i]+pitch*(k+.5);
export const routes=bus.map((y,l)=>{
 const mid=(branch[l]+y)/2,sign=l?1:-1;
 const bases=[[107,y+sign*78],...starts.flatMap(x=>[[x+30,mid],[x+2*pitch-30,mid]]),[eastDock-158,y+sign*80]];
 const arms=bases.map((base,i)=>({base,parkX:base[0]+(i%2?64:-64),parkY:base[1]+(l?40:-4),i,l,moves:[]}));
 // Keep the through outlet visible. Stow the claw over the branch,
 // clear of its neighbor and the bearing on the relocated base.
 if(l===1){
  arms[1].base[0]+=26;
  arms[1].parkY=branch[l];
 }
 return arms;
});
// The train stops before its payload can be detached.
export function distance(t){
 const i=Math.floor(t/period),u=clamp((t-i*period-1.28)/(period-2.13)),a=.22;
 const f=u<a?u*u/(2*a):u>1-a?1-a-(1-u)**2/(2*a):u-a/2;
 return quarter*(i+f/(1-a));
}
function wagon(t,l,incoming,release){
 const s=distance(incoming?t:t-release)+(incoming?0:2*quarter);
 return rail(s+(l?1:-1)*(incoming?44:-44));
}
const spurStart=starts[0]-36;
function diverter(u){
 const d=clamp(u)*(124+18*Math.PI);
 if(d<124)return [spurStart,bus[1]+d];
 const a=(d-124)/36;
 return [starts[0]-36*Math.cos(a),branch[1]+36*(Math.sin(a)-1)];
}
export function connector(u){
 const r=22,q=r*Math.PI/2,leg=34,x=starts[0]+2*pitch,y=branch[0];
 const mirror=u>.5,d=(mirror?1-u:u)*(4*q+2*leg);
 let px,py;
 if(d<q){px=x+r*Math.sin(d/r);py=y-r+r*Math.cos(d/r)}
 else if(d<q+leg){px=x+r;py=y-r-d+q}
 else{const a=(d-q-leg)/r;px=x+2*r-r*Math.cos(a);py=y-r-leg-r*Math.sin(a)}
 return [mirror?2*(x+2*r)-px:px,py];
}
export const switchPath=fn=>'M'+Array.from({length:61},(_,i)=>fn(i/60).map(x=>+x.toFixed(2))).join('L');
export const spurs=[{fn:diverter,lane:1},{fn:connector,lane:0}].map(({fn,lane},id)=>({fn,lane,id,path:switchPath(fn),moves:[]}));
export const stations=branch.map((y,l)=>starts.map((_,i)=>[0,1].map(k=>({x:stationX(i,k),l,i,k,moves:[]}))));
const stageScale=[1,.86,.86,.86,1.06];
const anchor=(id,stage)=>stage?Math.max(8,heights[id][stage-1]*stageScale[stage]-9):5;

// Compile one itinerary per load. The same segments drive claws, loads, doors,
// switch blades, the camera, captions and the four inspection buttons.
function itinerary(j,l){
 const id=variant(j,l),product=projects[id],y=bus[l],b=branch[l];
 const segments=[],steps=[];
 let t=0,pos=[30,y],stage=0;
 function add(end,to,type,device){
  const s={start:t,end,from:pos,to,type,stage,id,device:device?.i,epoch:j*period+t,top:anchor(id,stage)};
  if(device)device.moves.push(s);
  segments.push(s);t=end;pos=to;return s;
 }
 const arm=(end,i,to)=>add(end,to,'arm',routes[l][i]);
 const belt=(end,x)=>add(end,[x,y],'belt');
 const release=railCycle;
 arm(1.85,0,[146,y]);
 const linked=!l&&(product.pairs[0]&2)&&(product.pairs[1]&1);
 const switched=l&&(product.pairs[0]&1);
 const times=[2.9,10.45,18];
 for(const [i,mask] of product.pairs.entries()){
  const a=starts[i],z=a+2*pitch,start=times[i],end=start+6.75;
  const first=mask===2?1:0,last=mask===1?0:1;
  const enter=start+(first?2.45:1.6),leave=end-(last?1.6:2.45);
  if(!(linked&&i===1)){
   const turn=switched&&i===0;
   belt(start,turn?spurStart:a);
   if(turn)add(enter,[a,b],'switch',spurs[0]);
   else arm(enter,1+i*2,[a+first*pitch,b]);
  }
  for(let k=first;k<=last;k++){
   const station=stations[l][i][k],finish=k===last?leave:(enter+leave)/2;
   const segment=add(finish,[station.x+pitch/2,b],'machine',station);
   const mid=(finish+segment.start)/2;
   Object.assign(segment,{i,k,mid,hold:.37,inspect:finish-.01});
   steps.push(segment);stage++;
  }
  if(linked&&i===0)add(times[1]+1.6,[starts[1],b],'connector',spurs[1]);
  else arm(end,2+i*2,[z,y]);
 }
 const ship=release-2+.68*l;
 belt(ship-.34,eastDock-106);
 belt(ship,eastDock-106);
 arm(release-.2+.68*l,7,[eastDock,y]);
 return {id,j,l,release,steps,segments,linked:!!linked,switched:!!switched,mode:(j+l)%inputs.length};
}
export const orders=Array.from({length:slots},(_,j)=>bus.map((_,l)=>itinerary(j,l)));
export const order=(j,l)=>orders[wrap(j,slots)][l];
// Cyclic time relative to a specific device's most recent engagement.
function schedule(device,t){
 const moves=device.moves;
 if(!moves.length)return null;
 const phase=wrap(t,loop);
 const index=moves.findLastIndex(s=>s.epoch<=phase);
 const previous=moves.at(index),next=moves[(index+1)%moves.length];
 return {previous,next,age:wrap(phase-previous.epoch,loop),until:wrap(next.epoch-phase,loop)};
}
for(const d of [...routes.flat(),...stations.flat(2),...spurs]){
 for(const s of d.moves)s.epoch=wrap(s.epoch,loop);
 d.moves.sort((a,b)=>a.epoch-b.epoch);
}
const grip=.24;
export function carry(s,u){
 const w=s.end-s.start;
 const f=clamp((u-.34)/(w-.68)),h=ease((u-grip)/.27)*ease((w-.15-u)/.27);
 let dx=ease(f),dy=dx;
 // On a long reach, align with the opening before descending between machines.
 if(Math.abs(s.to[0]-s.from[0])===pitch){
  const entering=s.device%2;
  dx=ease((f-(entering?0:.32))/.68);dy=ease((f-(entering?.32:0))/.68);
 }
 return {x:lerp(s.from[0],s.to[0],dx),y:lerp(s.from[1],s.to[1],dy),z:h*39,
   closed:ease((u-.018)/.18)*ease((w-u)/.15),top:s.top};
}
export function armPose(a,t){
 const {previous:s,next,age,until}=schedule(a,t),w=s.end-s.start;
 if(age<w)return carry(s,age);
 const since=age-w,retreat=ease((since-.26)/.85),approach=ease((until-.25)/.85);
 // Stow each pair facing inward. Stay parallel to arriving freight until
 // the open fingers are directly over the flatcar, then lower the wrist.
 const dock=a.i===0||a.i===7;
 const py=dock?bus[a.l]+(a.l?18:-14):a.parkY;
 const px=dock?a.base[0]+(a.i===0?26:56):a.parkX+.26*(py-a.base[1]);
 const slide=(n,park)=>lerp(next.from[n],lerp(s.to[n],park,retreat),approach);
 return {x:slide(0,px),y:slide(1,py),closed:0,z:39*ease(since/.30)*ease(until/.30),
   top:lerp(next.top,lerp(s.top,17,retreat),approach)};
}
export function chamber(t,station){
 const run=schedule(station,t);
 if(!run)return {input:0,output:0,busy:0,progress:0};
 const {previous:s,age,until}=run;
 const w=s.end-s.start,travel=(w-s.hold)/2;
 return {input:Math.max(ease((.33-until)/.30),ease((travel+.08-age)/.14)),
  output:ease((age-travel-s.hold+.1)/.17)*ease((w+.33-age)/.30),
  busy:ease((age-travel+.25)/.25)*ease((w-travel+.25-age)/.25),
  progress:clamp((age-travel)/s.hold)};
}
export function switchState(t,d){
 const {previous:s,age,until}=schedule(d,t);
 return Math.max(ease((.55-until)/.38),ease((s.end-s.start+.54-age)/.38));
}
export function job(t,run){
 const {l,segments}=run;
 const incoming=t<grip;
 if(incoming||t>=segments.at(-1).end){
  const [x,y]=wagon(t+offset(l),l,incoming,run.release);
  return {x,y,z:0,stage:incoming?0:run.steps.length,rail:true};
 }
 const s=segments.find(s=>t<s.end),u=t-s.start,w=s.end-s.start;
 if(s.type==='arm')return {...carry(s,u),stage:s.stage,claw:s.device};
 let f=u/w,stage=s.stage;
 if(s.type==='machine'){
  const travel=(w-s.hold)/2;
  f=(clamp(u/travel)+clamp((u-travel-s.hold)/travel))/2;
  if(t>=s.mid)stage++;
 }
 const [x,y]=s.type==='switch'?diverter(f):s.type==='connector'?connector(f):
  [lerp(s.from[0],s.to[0],f),s.from[1]];
 // Clearance equals the 36-unit gate offset plus half the pallet width.
 const inside=s.type==='machine'&&Math.abs(x-stationX(s.i,s.k))<61;
 return {x,y,z:0,stage,inside};
}
export const scaleOf=stage=>stageScale[stage];
