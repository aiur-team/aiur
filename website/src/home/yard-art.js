import {modelColors,modelMark} from './model-marks.js';
import {foundation,railBed,railFrame} from './railway.js';
import {buildings} from './stations.js';
import {strokes} from './glyphs.js';
import {models} from './app-art.js';
import {trainDefinitions} from './rolling-stock.js';
import {at,beltPoint,beltSpeed,branch,bus,decks,depth,diverters,order,skew,slope,slatPitch,stationX,wrap} from './yard-motion.js';

import {paint,inputs,inputIcons} from './projects.js';
const ink='#071429',blue='#4ecfff',gold='#ffb443',mint='#62f1c4',metal='#789fc5',navy='#223f62',night='#0f243d';
const rep=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const R=(x,y,w,h,c,r=0,s='none',k=1)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" stroke="${s}" stroke-width="${k}"/>`;
const C=(x,y,r,c,s='none',k=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${s}" stroke-width="${k}"/>`;
const P=(d,c,w,attrs='')=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" ${attrs}/>`;
const fill=(d,c,s=ink,w=1.6)=>`<path d="${d}" fill="${c}" stroke="${s}" stroke-width="${w}"/>`;
const G=(transform,s,attr='')=>`<g transform="${transform}" ${attr}>${s}</g>`;
const tr=(x,y,s,attr='')=>G(`translate(${x} ${y})`,s,attr);
const place=(x,y,z,s)=>tr(...at(x,y,z),s);
const plane=(s,z=0)=>G(`matrix(1 ${slope} ${skew} ${depth} 0 ${-z})`,s);
const face=(s,y,z)=>G(`matrix(1 ${slope} 0 1 ${skew*y} ${depth*y-z})`,s);
const use=(id,attrs='')=>`<use href="#yd-${id}" ${attrs}/>`;
const light=(x,y,c)=>C(x,y,4.3,ink)+C(x,y,2.8,c)+C(x-.6,y-.9,1.35,'#f9ffff');
const bolt=(x,y)=>C(x,y,2.3,ink)+C(x,y-.6,1.55,'#9bbadd');
const glow=(x,y,r,warm=false)=>C(x,y,r,warm?'url(#fm-amber)':'url(#fm-glow)');
const stripe=(x,y,w)=>R(x,y,w,7,'url(#fm-warn)',1,ink);
function slab(w,d,h,z,top,front=navy,edge=ink){
 const a=w/2,b=d/2;
 return plane(R(-a,-b,w,d,night,4,edge,2),z-h)+
  G(`matrix(${skew} ${depth} 0 1 ${a} ${a*slope-z})`,R(-b,0,d,h,'#16304a',1,edge,1.6))+
  face(R(-a,0,w,h,front,1,edge,1.7),b,z)+plane(R(-a,-b,w,d,top,3,edge,2),z);
}
function symbol(name,size,c,w=2.15){
 return G(`scale(${size/24}) translate(-12 -12)`,P(strokes[name],c,w));
}
function fan(r){
 return G(`scale(${r/24})`,C(0,0,24,'#49678c',ink,2)+C(0,0,21,ink,'#91b6d2')+
  `<g data-fan>${rep(8,i=>G('rotate('+45*i+')',fill('M2 -3 Q2 -18 14 -14L18 -7 Q9 -9 4 1Z','#628cb0','#9ec5e4',.7)))}</g>`+
  C(0,0,7,'#1f476b',ink,2)+C(0,0,3,blue));
}
function requestSymbols(){
 const tile=slab(50,50,5,4,night)+plane(R(-24,-24,48,48,ink,7,'currentColor',2.3),5);
 return rep(inputs.length,i=>`<g id="yd-input-${i}">${symbol(inputIcons[i],40,'currentColor',2)}</g><g id="yd-cargo-${i}">${tile}${plane(use('input-'+i),6)}</g>`);
}
export function yardDefs(){
 return `<defs>
  ${trainDefinitions()}
  <linearGradient id="yd-roof" x2="1" y2="1"><stop stop-color="#718fae"/><stop offset=".4" stop-color="#365d8a"/><stop offset="1" stop-color="#203d5b"/></linearGradient>
  <linearGradient id="yd-edge" x2="0" y2="1"><stop stop-color="#78a9cd"/><stop offset=".5" stop-color="#345277"/><stop offset="1" stop-color="#172f51"/></linearGradient>
  <linearGradient id="yd-north" x2="0" y2="1"><stop stop-color="#234460"/><stop offset="1" stop-color="#102b44"/></linearGradient>
  <linearGradient id="yd-south" x2="0" y2="1"><stop stop-color="#2a3258"/><stop offset="1" stop-color="#181f3c"/></linearGradient>
  <pattern id="yd-scanlines" patternUnits="userSpaceOnUse" width="1254" height="89">
   <rect width="1254" height="89" fill="white" opacity=".2"/>
   <rect width="1254" height="58" fill="white" opacity=".83"/>
  </pattern>
  <linearGradient id="yd-sweep" x2="0" y2="1">
   <stop stop-color="white" stop-opacity="0"/><stop offset=".32" stop-color="white"/>
   <stop offset=".42" stop-color="white" stop-opacity=".75"/><stop offset="1" stop-color="white" stop-opacity="0"/>
  </linearGradient>
  <pattern id="yd-track" patternUnits="userSpaceOnUse" width="${slatPitch*3}" height="48" data-tread="${beltSpeed}">
   ${rep(3,k=>R(k*slatPitch,0,slatPitch-3,48,'#243e5d',1))}
   ${P('M19 14L30 24L19 34','#89bad8',4)}
  </pattern>
  <g id="yd-engine"><use href="#yard-locomotive" transform="scale(1 1.23)"/></g>
  <g id="yd-car"><use href="#yard-wagon" transform="scale(1 1.14)"/></g>
  <path id="yd-engine-sill" d="M-49 -22L-43 -28H29L41 -23L49 -12V12L41 23L29 28H-43L-49 22Z" fill="currentColor"/>
  <path id="yd-car-sill" d="M-38 -21L-32 -28H32L38 -21V21L32 28H-32L-38 21Z" fill="currentColor"/>
  ${requestSymbols()}
  ${models()}
  <g id="yd-rail-tie">${R(-5,-27,10,54,'#243a53',2,ink,1.5)+bolt(0,-22)+bolt(0,22)}</g>
 </defs>`;
}
// Each uninterrupted run shares a repeating pattern, so the marks travel with the slats.
function belt(a,b,y,c){
 const w=b-a;
 return tr(a,y-24,R(0,-10,w,68,ink)+R(0,-7,w,62,'#102138',0,'#486886',3)+
  R(0,0,w,48,'url(#yd-track)')+R(0,-6,w,2,c)+R(0,52,w,2,c));
}
function spurBed(d,c){
 const cap='stroke-linecap="butt"';
 return P(d,ink,68,cap)+P(d,'#57728e',62,cap)+P(d,c,58,cap)+P(d,'#102138',54,cap);
}
// Sweep the seams and chevrons along the same continuous tread, including
// the radii. Two paths per lane avoid animating dozens of separate nodes.
export function treadMarks(l,travel){
 const {start,end}=diverters[l];
 const point=(x,y)=>Math.round(x*10)/10+' '+Math.round(y*10)/10;
 let seams='',arrows='';
 for(let d=start+wrap(travel-1.5-start,slatPitch);d<=end;d+=slatPitch){
  const [x,y,u,v]=beltPoint(l,d);
  seams+='M'+point(x-24*v,y+24*u)+'L'+point(x+24*v,y-24*u);
 }
 const spacing=3*slatPitch;
 for(let d=start+wrap(travel+24-start,spacing);d<=end+8;d+=spacing){
  const [x,y,u,v]=beltPoint(l,d);
  arrows+='M'+point(x-5*u+10*v,y-5*v-10*u)+'L'+point(x+6*u,y+6*v)+'L'+point(x-5*u-10*v,y-5*v+10*u);
 }
 return {seams,arrows};
}
function serviceBelt({l,y,track,lip:[x,edge]}){
 const {seams,arrows}=treadMarks(l,0);
 const clip=`<clipPath id="yd-tread-${l}"><rect x="0" y="${l?edge:0}" width="1400" height="${l?710-edge:edge}"/></clipPath>`;
 const moving=`<g data-spur="${l}" clip-path="url(#yd-tread-${l})">`+
  P(seams,'#102138',3,'stroke-linecap="butt" data-seams')+P(arrows,'#89bad8',4,'data-arrows')+'</g>';
 const roller=R(x-33,edge-2,66,7,ink,2)+R(x-31,edge-2,62,4,metal,1,ink);
 return belt(118,1357,y,lanes[l])+spurBed(track,lanes[l])+
  P(track,'#243e5d',48,'stroke-linecap="butt"')+clip+moving+roller;
}
const lanes=['#68dceb','#af9bff'];
function traces(l,c){
 // Follow the long clear strip between the belt and the machine cases.
 const path='M206 0V34L233 61H375L391 77H468M326 51H381L397 67H424'+
  'M541 87H646L663 70H826L842 86H936M787 58H833L850 75H883'+
  'M1002 85H1107L1131 61H1281L1312 30V-4M1144 49H1275L1298 26V12';
 const pads=[[326,51],[424,67],[787,58],[883,75],[1144,49],[1298,12]];
 return G(`translate(0 ${branch[l]}) scale(1 ${l?-1:1})`,
  P(path,c,2.2)+pads.map(([x,y])=>C(x,y,4,c)).join(''),'opacity=".23"');
}
function platform(l){
 const {x,y,height:h,width:w}=decks[l],c=lanes[l];
 const top=l?'url(#yd-south)':'url(#yd-north)';
 // The front corners share the rail's turn centers. Keep the back corners
 // tight so the two crane rows retain their full footing.
 const corner=l?railFrame.bendX-x:24;
 const base=l?railFrame.bendY+corner-y-h:20;
 function plate(inset,drop,color,stroke,width){
  const left=x+inset,right=x+w-inset,back=y+drop+inset,front=y+drop+h-inset;
  const a=24-inset,b=corner-inset;
  const arc=(r,u,v)=>`A${r} ${r} 0 0 1 ${u} ${v}`;
  const d=`M${left+a} ${back}H${right-a}`+arc(a,right,back+a)+
   `V${front-b}`+arc(b,right-b,front)+`H${left+b}`+arc(b,left,front-b)+
   `V${back+a}`+arc(a,left+a,back)+'Z';
  return fill(d,color,stroke,width);
 }
 // A single recessed I/O panel marks the front edge of each computer.
 const socket=R(-12,-4,24,8,'#050e1c',2,'#84a7c7',1)+R(-9,-2,18,2,'#728cb5');
 const panel=R(0,0,170,14,'#12293e',3,'#7490a9',1.4)+bolt(8,7)+bolt(162,7)+
  tr(29,7,socket)+tr(59,7,socket)+R(79,4,47,6,ink,2)+light(136,7,c)+light(149,7,mint);
 return `<g data-platform="${l}">`+
  plate(0,base,ink,ink,4)+plate(0,base-3,'#355374',ink,2)+
  plate(6,base,'#456687','#537b9b',2)+
  tr(Math.max(119,x+corner),y+h+2,panel)+
  plate(0,0,top,c,3)+plate(7,0,'none','#95bce349',2)+
  traces(l,c)+
  [102,1366].map(x=>bolt(x,y+22)+bolt(x,y+h-22)).join('')+'</g>';
}
export function baseArt(){
 const deck=foundation();
 return place(0,0,0,plane(fill(deck,'#061022','#0b1827',5),-9)+plane(fill(deck,'#0c1a2e','#36506c',3))+
  plane(platform(0)+platform(1))+plane(railBed()));
}
export function floorArt(){
 const belts=diverters.map(serviceBelt).join('');
 return place(0,0,0,plane(belts,-3))+diverters.map(splitter).join('');
}

function door(side,c){
 const x=side*36;
 const gates=[-1,1].map(s=>G('translate('+x+' '+s*15+')',R(-4,-15,8,30,'#7e9bb5',1,ink,1)+rep(4,i=>R(-3,-13+i*7,6,3,'#254564',1))+R(-4,-s*13-1.5,8,3,c),`data-door="${side} ${s}"`)).join('');
 return plane(gates)+[1,-1].map(s=>tr(x+skew*s*36,slope*x+depth*s*36,slab(12,14,18,14,metal)+plane(R(-4,-5,8,10,night,2)+R(-2,-4,4,8,c,1),15))).join('');
}
// Paired stations share a crane. Each gateway shows one actual component per family.
export {buildings};
function chamberArt(l,i,k){
 const x=stationX(i,k),y=branch[l];
 const c='var(--family,#8bbcff)',owner=buildings[i][k];
 const top=plane(R(-28,-44,56,88,night,4,metal,2)+R(-25,-41,50,82,'#203e60',4,ink,2)+
  (k?tr(-12,-24,fan(11))+tr(12,-24,fan(11)):tr(0,-24,fan(15)))+
  tr(0,13,R(-21,-20,42,40,'var(--paper,#071429)',4,c,1.7)+`<use href="#yd-icon-${owner}" x="-15" y="-15" width="30" height="30" stroke="${c}"/>`)+
  rep(3,j=>light(-15+j*15,37,j===k?c:'#477197')),34);
 return place(x,y,0,`<g data-chamber="${l} ${i} ${k}">${door(-1,c)+door(1,c)+
  slab(64,98,12,9,navy)+slab(60,96,17,24,night)+slab(64,98,4,26,c,c)+slab(62,96,8,33,'url(#yd-roof)','#4e6e94')+top+
  face(R(-25,0,50,13,ink,2)+R(-21,3,42,7,'#204061',1)+`<rect data-fill x="-21" y="3" width="42" height="7" fill="${c}" rx="2"/>`+stripe(-22,15,44),49,22)+
  `<g data-work>${glow(-3,-38,57)+plane(R(-27,-42,54,84,'none',4,c,3),35)}</g>`}</g>`);
}
function splitter({x,y,l}){
 return place(x,y,0,plane(C(0,0,33,ink,lanes[l],4)+
  `<g data-switch="${l}">${P('M-17 0H17M3 -14L17 0L3 14','#ebfaff',7)}</g>`,2));
}
function gateway(l){
 const size=82,c=lanes[l];
 // A low, inset projector keeps the southern edge clear of the railway.
 const projector=slab(76,64,18,12,'#365881')+slab(72,60,5,16,c,c)+slab(68,58,8,24,'url(#yd-roof)')+
  face(R(-30,4,25,6,ink,2)+light(11,7,c)+light(25,7,mint),32,12)+
  plane(C(0,0,28,ink,metal,2)+C(0,0,23,night,blue,3)+C(0,0,18,'#1468b6',c,2),26);
 const beam=glow(0,-76,97)+fill('M-20 -27L-62 -137H62L20 -27Z','url(#fm-glass)','none')+
  P('M-18 -26L-54 -113M18 -26L54 -113M-7 -26L-16 -100M7 -26L16 -100','#8cfbff75',1.6)+
  '<ellipse cy="-28" rx="20" ry="7" stroke="#b4fbff" stroke-width="2"/>';
 // An offset afterimage gives the projection some depth. Both layers use
 // the same rigid arms and floating diamond as the standalone gateway.
 const mark=`<g transform="translate(${-size/2} ${-size-32}) scale(${size/1254})">
  <mask id="yd-lines-${l}" maskUnits="userSpaceOnUse" x="0" y="0" width="1254" height="1254">
   <rect width="1254" height="1254" fill="url(#yd-scanlines)"/>
   <rect width="1254" height="460" fill="url(#yd-sweep)" data-scan/>
  </mask>
  <g data-projection>
   ${use('mark-'+l,'x="62" y="-48" opacity=".25"')}
   <g mask="url(#yd-lines-${l})"><g id="yd-mark-${l}" data-gateway="${l}"></g></g>
  </g></g>`;
 const here=s=>place(...decks[l].projector,0,s);
 return {base:here(projector),hologram:here(beam+mark)};
}
export function plant(){
 const pads=bus.map((y,l)=>place(1334,y,0,plane(R(-39,-38,78,76,'#0c1a2b',8,metal,2)+
  R(-34,-32,68,64,'#1e3a57',5,lanes[l],2),2))).join('');
 const gates=decks.map((_,l)=>gateway(l));
 const row=l=>rep(3,i=>rep(2,k=>chamberArt(l,i,k)));
 return {below:gates.map(g=>g.base).join('')+pads,far:row(0),near:row(1),
  holograms:gates.map(g=>g.hologram).join('')};
}
function vehicle(delta,car){
 const key=car?'car':'engine',sill=key+'-sill';
 // Vertically stack the underframe and roof in screen space. Every layer
 // turns with the axle, but the visible side always faces the viewer.
 const layer=(z,id,color)=>plane(use(id,`data-stock color="${color}"`),z);
 return `<g data-axle="${delta}">`+
  layer(-10,sill,ink)+layer(-7,sill,'#355478')+layer(-4,sill,'#76a6c5')+
  (car?'':layer(-2,sill,'#15385b')+layer(2,sill,'#245282'))+
  layer(car?0:6,key,ink)+'</g>';
}
export function trainArt(){
 return rep(4,j=>`<g data-train="${j}">${vehicle(143,false)}${vehicle(44,true)}${vehicle(-44,true)}</g>`);
}
export function productArt(j,l){
 const {id:index,mode}=order(j,l),c=paint[index];
 return `<g data-piece="${j} ${l}" color="${c}">
 <ellipse data-shadow rx="26" ry="18" fill="#020b1f" opacity=".55"/>
 <g data-load data-model="${index}">${use('cargo-'+mode)}</g>
 </g>`;
}
const hinge=(r,c)=>C(0,0,r,ink)+C(0,0,r-3,c)+C(0,0,r-6,navy)+C(0,0,r-9,'#bad9ee');
function strut(upper){
 const w=upper?21:15,c=upper?'#f2a035':'#81a9ca',edge=upper?'#ffdb81':'#e6f5ff';
 return P('M0 0H100',ink,w+5)+P('M0 0H100',c,w)+P(`M8 ${-w*.27}H92`,edge,3)+P('M19 4H81',ink,3,'stroke-dasharray="10 6"')+
   P(`M0 5Q40 ${w+11} 98 5`,ink,4)+P(`M0 5Q40 ${w+11} 98 5`,'#6087b0',1.5);
}
// Example providers are visual labels. A ticket can change provider at any handoff.
const providers=[['codex','claude','gemini','deepseek','kimi'],['claude','kimi','codex','deepseek','gemini']];
export function craneArt(a){
 const key=providers[a.l][a.i],color=modelColors[key];
 // A projected, stacked steel foot supports a round, front-facing pivot cap.
 const foot=(r,c,z)=>plane(C(0,0,r,c,ink,2),z);
 const base=place(...a.base,0,foot(34,ink,0)+foot(32,'#4c7396',3)+foot(31,night,5)+
  foot(29,'url(#fm-steel)',10)+foot(28,'#93b1c7',14));
 const bearing=place(...a.base,30,C(0,3,32,ink)+C(0,0,31,'url(#fm-steel)',ink,3)+
  C(0,0,27,navy,'#9ab9d2',1.5)+C(0,0,23,ink,color,1.9)+
  rep(4,i=>G('rotate('+(45+90*i)+')',C(0,-28,1.9,'#d6edff',ink,1)))+
  `<g data-provider="${key}" color="${color}">${modelMark(key,34)}</g>`+
  `<g data-grip-light>${light(0,27,mint)}</g>`);
 const claw=R(-6,-25,12,24,'url(#fm-steel)',2,ink,1.8)+R(-19,-7,38,14,'#ffbd55',4,ink,2)+stripe(-15,-4,30)+
  [-1,1].map(k=>`<g data-finger="${k}">${G('scale('+k+' 1)',P('M13 -1L26 9V24L21 27',ink,9)+P('M13 -1L26 9V24L21 27','#bbdaee',4.5)+C(14,0,3.8,navy,ink))}</g>`).join('');
 // The pivot cap covers the shoulder link. The forearm swings in front of it.
 return `<g data-crane="${a.l} ${a.i}">${base}<g data-upper>${strut(true)}</g>${bearing}
 <g data-lower>${strut(false)}</g><g data-elbow>${hinge(15,gold)}</g>
 <g data-grip>${claw}</g><g data-wrist>${hinge(12,metal)}</g></g>`;
}
