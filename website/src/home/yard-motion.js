import {rail,quarter,eastDock} from './railway.js';
import {projects,heights,inputs} from './projects.js';
export {rail,quarter};
export const playback=1.62,period=7;
export const slatPitch=52,beltSpeed=88;
const railCycle=period*4;
export const slots=projects.length, loop=slots*period;
export const clamp=x=>Math.max(0,Math.min(1,x));
export const ease=v=>{const t=clamp(v);return t*t*(3-2*t)};
export const wrap=(n,w)=>(n%w+w)%w;
export const lerp=(a,b,t)=>a+(b-a)*t;
// One projection for both machines, the cargo and the rail. All bends are square in floor space.
export const skew=-.26,slope=.16,depth=.83;
export const at=(x,y,z=0)=>[x+skew*(y-355),355+slope*(x-735)+depth*(y-355)-z];
export const projection=`matrix(1 ${slope} ${skew} ${depth} ${at(0,0).join(' ')})`;
export const bus=[311,399],branch=[151,559],pitch=150;
const chassis={x:72,width:1326,height:174};
export const decks=[
 {...chassis,y:95,projector:[206,151]},
 {...chassis,y:436,projector:[206,560]}
];
const boundary=k=>316+k*pitch;
export const starts=[0,2,4].map(boundary);
export const offset=l=>l*.32;
// Leave the shared claws time to reposition between projects. The second
// wagon starts three slots ahead so the first train shows both switch states.
const timetable=[0,4,5,2,3,1,8,9,6,7];
export const variant=(j,l)=>timetable[wrap(j+3*l,slots)];
export const stationX=(i,k)=>starts[i]+pitch*(k+.5);
export const routes=bus.map((y,l)=>{
 const sign=l?1:-1,mid=y+sign*83;
 // Keep the three shared cranes centered and equally spaced. Leave the
 // pivots clear of the wrist paths to avoid flipping either elbow.
 const pivots=[-1,0,1].map(i=>[decks[l].x+decks[l].width/2+i*240,mid]);
 const bases=[[113,mid],...pivots,[eastDock-105,mid]];
 return bases.map((base,i)=>({base,parkX:base[0]+(i===2?97:80),
  parkY:base[1]+15,i,l,outbound:i===bases.length-1,moves:[]}));
});
// Larger floor Y is nearer the viewer, independent of a product's height.
// Each rank paints after the rows of cranes that are behind the product.
export const freightLayer=y=>Number(y>routes[0][0].base[1])+Number(y>routes[1][0].base[1]);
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
const r=36,arc=Math.PI*r/2,span=Math.abs(branch[0]-bus[0]);
const spurStart=starts[0]-r,spurEnd=boundary(6);
const straight=span-r,entryLength=straight+arc,runLength=spurEnd-starts[0];
// The last roller extends three units onto the 48-unit main tread.
const drop=21;
export const diverters=bus.map((y,l)=>{
 const sign=l?1:-1,turn=`a${r} ${r} 0 0 `;
 const lip=[spurEnd+r,y+sign*drop];
 const track=`M${spurStart} ${y}v${sign*straight}${turn}${1-l} ${r} ${sign*r}`+
  `H${spurEnd}${turn}${1-l} ${r} ${-sign*r}V${lip[1]}`;
 return {x:spurStart,y,l,moves:[],track,lip,start:-entryLength,end:runLength+entryLength-drop};
});
// Position and unit tangent along the service belt. Zero is the start of
// the straight run through the buildings. Freight and treads share the path.
export function beltPoint(l,d){
 const sign=l?-1:1;
 if(d>=0&&d<=runLength)return [starts[0]+d,branch[l],1,0];
 const side=d<0?-1:1,dist=side<0?-d:d-runLength,x=side<0?starts[0]:spurEnd;
 if(dist>=arc)return [x+side*r,branch[l]+sign*(r+dist-arc),0,side*sign];
 const a=dist/r,c=Math.cos(a),s=Math.sin(a);
 return [x+side*r*s,branch[l]+sign*r*(1-c),c,side*sign*s];
}
export const stations=branch.map((y,l)=>starts.map((_,i)=>[0,1].map(k=>({x:stationX(i,k),l,i,k,moves:[]}))));
const stageScale=[1,.86,.86,.86,1.06];
const anchor=(id,stage)=>stage?Math.max(8,heights[id][stage-1]*stageScale[stage]-9):5;
const shared=device=>device;
// The last part of each lift opens the fingers with the load already down.
const ungrip=.15;

// The same itinerary drives claws, loads, doors and switch blades.
function itinerary(j,l,stops,resource=shared,id=variant(j,l)){
 const y=bus[l],b=branch[l];
 const segments=[],steps=[];
 let t=0,pos=[30,y],stage=0;
 function add(end,to,type,device){
  const s={start:t,end,from:pos,to,type,stage,id,device:device?.i,epoch:j*period+t,top:anchor(id,stage)};
  if(device)resource(device).moves.push(s);
  segments.push(s);t=end;pos=to;return s;
 }
 const arm=(end,i,to)=>add(end,to,'arm',routes[l][i]);
 const belt=(end,x)=>add(end,[x,y],'belt');
 const release=railCycle;
 arm(1.85,0,[146,y]);
 // Each bit selects one of the six stations. Stay on the same belt through
 // consecutive operations, and change lanes only when the next bit changes.
 const visits=stops?stations[l].flat().map((_,k)=>stops.includes(k)):
  projects[id].pairs.flatMap(mask=>[Boolean(mask&1),Boolean(mask&2)]);
 const switched=visits[0],returning=visits.at(-1);
 const ship=release-2+.68*l,exit=eastDock-106,turnTime=1.5;
 const crosses=k=>Boolean(visits[k-1])!==Boolean(visits[k]);
 const turns=visits.filter((_,k)=>k>0&&crosses(k)).length;
 const extra=(Number(switched)+Number(returning))*(entryLength-r)/beltSpeed;
 // Trains run to a timetable. Spend spare time inside working stations, never
 // waiting on a moving belt or doing a second lift at the same position.
 const hold=(ship-t-(exit-pos[0])/beltSpeed-turns*turnTime-extra)/visits.filter(Boolean).length;
 const advance=x=>belt(t+(x-pos[0])/beltSpeed,x);
 advance(switched?spurStart:boundary(0));
 if(switched)add(t+entryLength/beltSpeed,[boundary(0),b],'switch',diverters[l]);
 for(let k=0;k<visits.length;k++){
  if(k>0&&crosses(k))arm(t+turnTime,[0,1,1,2,3,3][k],[boundary(k),visits[k]?b:y]);
  const target=boundary(k+1);
  if(!visits[k]){advance(target);continue}
  const i=Math.floor(k/2),index=k%2,finish=t+pitch/beltSpeed+hold;
  const segment=add(finish,[target,b],'machine',stations[l][i][index]);
  Object.assign(segment,{i,k:index,mid:(finish+segment.start)/2,hold,inspect:finish-.01});
  // A tour has six stops but the product has four layers. Intake keeps
  // the source icon. Verify completes the model and Measure observes it.
  stage=stops?Math.min(4,k):stage+1;
  segment.nextStage=stage;
  steps.push(segment);
 }
 if(returning)add(t+entryLength/beltSpeed,[spurEnd+r,y],'return');
 advance(exit);
 const handoff=arm(release-.2+.68*l,routes[l].length-1,[eastDock,y]).end-ungrip;
 return {id,j,l,release,handoff,steps,segments,switched:!!switched,mode:(j+l)%inputs.length};
}
export const orders=Array.from({length:slots},(_,j)=>bus.map((_,l)=>itinerary(j,l)));
export const order=(j,l)=>orders[wrap(j,slots)][l];
// Follow the upper wagon while it is still on the inbound train or first
// belt. The next decision, at the switch, is always ahead of it.
export function arrival(time){
 const slot=Math.ceil((time-2.65)/period),origin=slot*period;
 const run=order(slot,0);
 return {origin,j:run.j,input:run.mode,age:time-origin};
}

// Only change the operations for that wagon. Keep every other train, load
// and machine on its existing schedule, including when a tour closes early.
export function journey(stops,j=0,model=variant(j,0)){
 if(!stops.length||stops.some((n,i)=>!Number.isInteger(n)||n<0||n>=6||n<=stops[i-1])){
  throw Error('Expected ordered stations on the six-stop line');
 }
 const moves=new Map();
 const run=itinerary(j,0,stops,d=>{
  if(!moves.has(d))moves.set(d,{moves:[]});
  return moves.get(d);
 },model);
 for(const s of run.segments)s.epoch=wrap(s.epoch,loop);
 return {run,moves};
}

export function scheduleWith(guides){
 const devices=new Map(),removed=new Set();
 for(const j of guides.keys())for(const s of order(j,0).segments)removed.add(s);
 for(const d of [...routes[0],...stations[0].flat(),diverters[0]]){
  const moves=d.moves.filter(s=>!removed.has(s));
  for(const guide of guides.values())moves.push(...(guide.moves.get(d)?.moves??[]));
  moves.sort((a,b)=>a.epoch-b.epoch);
  devices.set(d,{...d,moves});
 }
 return d=>devices.get(d)??d;
}
// Cyclic time relative to a specific device's most recent engagement.
function schedule(device,t){
 const moves=device.moves;
 if(!moves.length)return null;
 const phase=wrap(t,loop);
 const index=moves.findLastIndex(s=>s.epoch<=phase);
 const previous=moves.at(index),next=moves[(index+1)%moves.length];
 return {previous,next,age:wrap(phase-previous.epoch,loop),until:wrap(next.epoch-phase,loop)};
}
for(const d of [...routes.flat(),...stations.flat(2),...diverters]){
 for(const s of d.moves)s.epoch=wrap(s.epoch,loop);
 d.moves.sort((a,b)=>a.epoch-b.epoch);
}
const grip=.24;
export function carry(s,u){
 const w=s.end-s.start;
 const f=clamp((u-.34)/(w-.68)),h=ease((u-grip)/.27)*ease((w-ungrip-u)/.27);
 const move=ease(f);
 return {x:lerp(s.from[0],s.to[0],move),y:lerp(s.from[1],s.to[1],move),z:h*39,
   closed:ease((u-.018)/.18)*ease((w-u)/ungrip),top:s.top};
}
export function armPose(a,t){
 // Stow each pair facing inward. Stay parallel to arriving freight until
 // the open fingers are directly over the flatcar, then lower the wrist.
 const dock=a.i===0||a.outbound;
 const py=dock?bus[a.l]+(a.l?18:-14):a.parkY;
 const px=dock?a.base[0]+(a.l?59:94):a.parkX-skew*(py-a.base[1]);
 const run=schedule(a,t);
 const parkZ=a.parkZ??39;
 if(!run)return {x:px,y:py,closed:0,z:parkZ,top:17};
 const {previous:s,next,age,until}=run,w=s.end-s.start;
 if(age<w)return carry(s,age);
 const since=age-w,retreat=ease((since-.26)/.85),approach=ease((until-.25)/.85);
 const slide=(n,park)=>lerp(next.from[n],lerp(s.to[n],park,retreat),approach);
 return {x:slide(0,px),y:slide(1,py),closed:0,z:lerp(39,parkZ,retreat*approach)*ease(since/.30)*ease(until/.30),
   top:lerp(next.top,lerp(s.top,17,retreat),approach)};
}
export function chamber(t,station){
 const run=schedule(station,t);
 if(!run)return {input:0,output:0,busy:0,progress:0,fillOpacity:0};
 const {previous:s,age,until}=run;
 const w=s.end-s.start,travel=(w-s.hold)/2;
 // Keep the completed bar full as the pallet leaves. Fade in scene time
 // and reset its width only once invisible, before the next arrival.
 const fillOpacity=1-ease((age-w)/1.2);
 return {input:Math.max(ease((.33-until)/.30),ease((travel+.08-age)/.14)),
  output:ease((age-travel-s.hold+.1)/.17)*ease((w+.33-age)/.30),
  busy:ease((age-travel+.25)/.25)*ease((w-travel+.25-age)/.25),
  fillOpacity,progress:fillOpacity?clamp((age-travel)/s.hold):0};
}
export function switchState(t,d){
 if(!d.moves.length)return 0;
 const {previous:s,age,until}=schedule(d,t);
 return Math.max(ease((.55-until)/.38),ease((s.end-s.start+.54-age)/.38));
}
export function job(t,run){
 const {l,segments}=run;
 const incoming=t<grip;
 if(incoming||t>=segments.at(-1).end){
  const [x,y]=wagon(t+offset(l),l,incoming,run.release);
  return {x,y,z:0,stage:incoming?0:segments.at(-1).stage,rail:true};
 }
 const s=segments.find(s=>t<s.end),u=t-s.start,w=s.end-s.start;
 if(s.type==='arm')return {...carry(s,u),stage:s.stage,claw:s.device};
 let f=u/w,stage=s.stage;
 if(s.type==='machine'){
  const travel=(w-s.hold)/2;
  f=(clamp(u/travel)+clamp((u-travel-s.hold)/travel))/2;
  if(t>=s.mid)stage=s.nextStage;
 }
 if(s.type==='switch'||s.type==='return'){
  const inbound=s.type==='switch',d=f*entryLength;
  const [x,y]=beltPoint(l,inbound?d-entryLength:runLength+d);
  // A subtle lift up the final rollers, then settle once onto the bus.
  const fall=clamp((d-entryLength+drop)/drop);
  const z=inbound?0:5*ease((d-arc)/(straight-drop))*(1-fall*fall);
  return {x,y,z,stage};
 }
 const x=lerp(s.from[0],s.to[0],f),y=s.from[1];
 // Clearance equals the 36-unit gate offset plus half the pallet width.
 const inside=s.type==='machine'&&Math.abs(x-stationX(s.i,s.k))<61;
 return {x,y,z:0,stage,inside};
}
export const scaleOf=stage=>stageScale[stage];
