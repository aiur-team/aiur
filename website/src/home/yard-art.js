import {modelColors,modelMark} from './model-marks.js';
import {railBed} from './railway.js';
import {strokes} from './glyphs.js';
import {models} from './app-art.js';
import {trainDefinitions} from './rolling-stock.js';
import {at,branch,bus,order,starts,pitch,spurs,stationX} from './yard-motion.js';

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
const plane=(s,z=0)=>G(`matrix(1 .16 -.26 .83 0 ${-z})`,s);
const face=(s,y,z)=>G(`matrix(1 .16 0 1 ${-.26*y} ${.83*y-z})`,s);
const use=(id,attrs='')=>`<use href="#yd-${id}" ${attrs}/>`;
const light=(x,y,c)=>C(x,y,4.3,ink)+C(x,y,2.8,c)+C(x-.6,y-.9,1.35,'#f9ffff');
const bolt=(x,y)=>C(x,y,2.3,ink)+C(x,y-.6,1.55,'#9bbadd');
const vent=(x,y,w,n)=>R(x-2,y-2,w+4,n*5+3,ink,3,'#4d7093',1.4)+rep(n,i=>R(x,y+i*5,w,2.5,'#476d93',1));
const glow=(x,y,r,warm=false)=>C(x,y,r,warm?'url(#fm-amber)':'url(#fm-glow)');
const stripe=(x,y,w)=>R(x,y,w,7,'url(#fm-warn)',1,ink);
function slab(w,d,h,z,top,front=navy,edge=ink){
 const a=w/2,b=d/2;
 return plane(R(-a,-b,w,d,night,4,edge,2),z-h)+
  G(`matrix(-.26 .83 0 1 ${a} ${a*.16-z})`,R(-b,0,d,h,'#16304a',1,edge,1.6))+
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
  <pattern id="yd-tiles" width="68" height="68" patternUnits="userSpaceOnUse">
   ${R(.5,.5,67,67,'#1a324c',3,'#0b1b30',1.6)+P('M3 53V4H59','#3a5473',1.4)+P('M7 10h7M55 60h6','#101e33',2)+bolt(60,7)+bolt(7,60)}
  </pattern>
  <pattern id="yd-tread" width="15" height="61" patternUnits="userSpaceOnUse">${R(0,0,12,61,'#264263',1)+R(0,0,2,61,'#385877')}</pattern>
  <g id="yd-engine"><use href="#yard-locomotive"/></g>
  <g id="yd-car"><use href="#yard-wagon"/></g>
  ${requestSymbols()}
  ${models()}
  <g id="yd-cabinet">${slab(54,42,17,12,'#38577a')+slab(48,38,6,18,'#7495b3')+
    plane(vent(-17,-12,34,5),19)+face(light(16,6,mint)+vent(-18,4,22,2),21,12)}</g>
  <g id="yd-strobe">${plane(C(0,0,9,ink)+C(0,0,6,metal))+R(-2,-28,4,28,metal,1,ink)+R(-5,-33,10,11,gold,3,ink)+glow(0,-28,18,true)}</g>
  <g id="yd-rail-tie">${R(-5,-27,10,54,'#243a53',2,ink,1.5)+bolt(0,-22)+bolt(0,22)}</g>
 </defs>`;
}
function tube(path,lit){
 return P(path,ink,16)+P(path,'#354e6c',12)+P(path,'#88abc5',5)+P(path,'#152b49',15,'stroke-dasharray="4 21"')+(lit?P(path,lit,3,'stroke-dasharray="10 50" class="yd-current"'):'');
}
function belt(a,b,y,tag){
 const w=b-a,main=w>600,body=R(a-7,y-34,w+14,68,ink,6,'#091221',2)+R(a-6,y-32,w+12,64,'#465f7c',6,metal)+R(a-4,y-27,w+8,54,ink,5);
 return body+P(`M${a} ${y}h${w}`,main?'#30577e':'#2d4867',48,`stroke-linecap="butt" stroke-dasharray="12 3" data-tread="${tag}"`)+
 rep(Math.floor((w-20)/44),i=>tr(a+28+i*44,y,P('M-6 -10L4 0L-6 10',main?'#acdafa':'#8fb5d5',main?4.6:3.5)))+
 [-1,1].map(side=>rep(Math.floor(w/46),k=>tr(a+14+46*k,y+30*side,R(-8,-2.5,16,5,'#102641',2)+R(-6,-1.5,12,3,side<0?'#b2ccdf':blue,1)))).join('');
}
// A single continuous spine. The bright margins stay visible under passing loads.
function mainBus(){
 const x=118,w=1239;
 const lines=bus.map((y,l)=>{
  const c=l?'#ada9ff':'#58eaff';
  return belt(x,x+w,y,l+' 0')+
   [-1,1].map(side=>P('M118 '+(y+side*28)+'h'+w,c,2.4)).join('')+
   starts.flatMap(x=>[x,x+pitch*2]).map(j=>[-1,1].map(side=>tr(j,y+side*29,
     R(-30,-5,60,10,ink,2,c,1.5)+rep(4,k=>R(-26+k*14,-2,10,4,c)))).join('')).join('')+
   P('M122 '+y+'h1226',c,4,'data-direction="1" stroke-dasharray="7 37" opacity=".75"');
 }).join('');
 return R(108,271,w+21,168,ink,13,metal,2)+lines+
  R(x,349,w,12,'#12253e',4)+P('M118 355h1239','#3696d5',2)+
  rep(31,i=>tr(x+39*i+12,355,P('M-7 -5L0 0L-7 5M1 -5L8 0L1 5','#8addff',3)));
}
export function floorArt(){
 const pipes=rep(2,l=>G(l?'translate(0 710) scale(1 -1)':'translate(0)',[
 'M91 258V165Q91 120 136 120H225V163H291',
 'M120 259V211Q120 185 148 185H213Q235 185 235 209V308',
 ...starts.flatMap(x=>[
  `M${x+26} 160V210Q${x+26} 260 ${x+64} 260H${x+110}Q${x+132} 260 ${x+132} 236V160`,
  `M${x+205} 158V224Q${x+205} 257 ${x+237} 257H${x+302}V308`,
  `M${x+72} 158V111Q${x+72} 72 ${x+106} 72H${x+194}Q${x+228} 72 ${x+228} 111V162`]),
 'M1250 145H1302Q1340 145 1340 178V251',
 'M1240 200H1280V284H1340'
 ].map((d,i)=>tube(d,i%2?null:l?mint:blue)).join('')+
 stripe(147,95,54)+stripe(1276,171,52)+stripe(884,113,31)+P('M142 254H185M1306 209H1356','#9aacba',3,'stroke-dasharray="5 5"')));
 const belts=branch.map((y,l)=>starts.map((x,i)=>belt(x-27,x+pitch*2+27,y,l+' '+(i+1))+
  [0,1,2].map(k=>tr(x+k*pitch,y,[-1,1].map(n=>P('M-16 '+(n*25)+'h32',k===1?gold:mint,3)).join(''))).join('')).join('')).join('')+mainBus();
 const deck=R(-18,-5,1506,720,'#061022',149,'#0b1827',5)+R(-15,-5,1500,709,'#304860',145,'#576f8b',2)+R(-8,0,1486,704,'url(#yd-tiles)',142,ink,3);
 const railBase=railBed();
 const inner=R(72,83,1326,544,'none',70,'#7493ae',2)+R(76,87,1318,536,'none',66,ink,2);
 return place(0,0,0,plane(deck+inner+pipes,-18)+plane(railBase)+plane(belts+switches(),-3))+
  spurs.map(splitter).join('');
}


function door(side,c){
 const x=side*36;
 const gates=[-1,1].map(s=>G('translate('+x+' '+s*15+')',R(-4,-15,8,30,'#7e9bb5',1,ink,1)+rep(4,i=>R(-3,-13+i*7,6,3,'#254564',1))+R(-4,-s*13-1.5,8,3,c),`data-door="${side} ${s}"`)).join('');
 return plane(gates)+[1,-1].map(s=>tr(x-.26*s*36,.16*x+.83*s*36,slab(12,14,18,14,metal)+plane(R(-4,-5,8,10,night,2)+R(-2,-4,4,8,c,1),15))).join('');
}
function chamberArt(l,i,k){
 const x=stationX(i,k),y=branch[l];
 const c=[[gold,blue],['#bca4ff','#60f8db'],['#ff9292',mint]][i][k];
 const owner=[['group-intake','group-build-order'],['group-runner','workspace-manager'],['group-testing','review-policy']][i][k];
 const top=plane(R(-28,-44,56,88,night,4,metal,2)+R(-25,-41,50,82,'#203e60',4,ink,2)+
  (k?tr(-12,-24,fan(11))+tr(12,-24,fan(11)):tr(0,-24,fan(15)))+
  tr(0,13,R(-21,-20,42,40,ink,4,c,1.7)+`<use href="#yd-icon-${owner}" x="-15" y="-15" width="30" height="30" stroke="${c}"/>`)+
  rep(3,j=>light(-15+j*15,37,j===k?c:'#477197')),34);
 return place(x,y,0,`<g data-chamber="${l} ${i} ${k}">${door(-1,c)+door(1,c)+
  slab(64,98,12,9,navy)+slab(60,96,17,24,night)+slab(64,98,4,26,c,c)+slab(62,96,8,33,'url(#yd-roof)','#4e6e94')+top+
  face(R(-25,0,50,13,ink,2)+R(-21,3,42,7,'#204061',1)+`<rect data-fill x="-21" y="3" width="42" height="7" fill="${c}" rx="2"/>`+stripe(-22,15,44),49,22)+
  tr(31,-54,use('strobe'))+`<g data-work>${glow(-3,-38,57)+plane(R(-27,-42,54,84,'none',4,c,3),35)}</g>`}</g>`);
}
function spur(path,speed,c){
 return P(path,ink,68)+P(path,'#57789c',62)+P(path,night,56)+
   P(path,'#325376',48,`stroke-dasharray="12 3" stroke-linecap="butt" data-spur="${speed}"`)+
   P(path,c,4,'stroke-dasharray="5 17"');
}
function switches(){
 return spur(spurs[0].path,112,'#cfbeff')+spur(spurs[1].path,51,mint)+
  tr(198,476,P('M-12 -7L0 5L12 -7',gold,4))+
  tr(550,73,P('M-8 -10L4 0L-8 10M4 -10L16 0L4 10',mint,4));
}
function rollers(count,height){
 return rep(count,k=>tr((k-(count-1)/2)*8,0,
  R(-4,-height/2,8,height,'url(#fm-steel)',3,ink,1.5)+
  P(`M-1 ${4-height/2}v${height-8}`,'#aacce2',1.6)));
}
// Each outlet has a pair of illuminated guide rails and a moving stop.
// The upper line's south-facing bay is a crane pickup, with no onward belt.
function outlet(x,y,angle,c,pickup=false){
 const rails=color=>[-1,1].map(k=>R(-10,k*27-3,24,6,color,2,ink,1.4)).join('');
 const guide=pickup?'M5 -18H0V-9M5 18H0V9':'M-3 -12L6 0L-3 12';
 return G(`translate(${x} ${y}) rotate(${angle})`,
  R(-12,-30,25,60,ink,3)+R(-10,-23,21,46,navy,2)+rails(metal)+
  (pickup?P('M8 -19H0M8 19H0M8 -19V19',metal,4):rollers(2,42))+
  `<g data-signal>${rails(c)+P(guide,ink,9)+P(guide,c,4.5)}</g>`+
  `<g data-stop>${R(-3,-22,10,44,'url(#fm-warn)',2,ink,2)}</g>`,
  `data-outlet="${Math.atan2(y,x)*180/Math.PI}"`);
}
function splitter(d){
 const upper=d.lane===0,[x,y]=d.fn(0);
 const inlet=tr(-36,0,R(-10,-28,20,56,ink,3)+rollers(2,46)+
  [-1,1].map(k=>R(-9,k*19-2,18,4,blue,1,ink,1.4)).join(''));
 // The curved belt is already 22 units east of its pickup by the north lip.
 const exits=upper?outlet(0,37,90,gold,true)+outlet(22,-37,-90,mint):
  outlet(37,0,0,'#cfbeff')+outlet(0,37,90,mint);
 const rim=C(0,0,31,ink,metal,2)+C(0,0,27,night,gold,3);
 const rotor=rollers(5,31)+R(14,-17,9,34,gold,3,ink,2)+
  P('M18 -10V10','#ffeeb2',2)+bolt(18,-12)+bolt(18,12);
 const caps=[-1,1].map(i=>[-1,1].map(j=>tr(i*35+(upper&&i>0?14:0),j*34,
  R(-9,-9,18,18,'#ac5919',3,ink,2)+R(-9,-12,18,17,gold,3,ink,2)+
  P('M-6 -9H6','#ffdc86',2)+bolt(0,-3))).join('')).join('');
 const side=upper?vent(36,-13,15,6):'';
 const center=upper?7:0;
 return place(x,y,0,tr(center,.16*center,slab(upper?98:84,84,10,1,'url(#yd-roof)'))+
  plane(`<g data-splitter="${d.id}">${inlet+exits+rim}<g data-switch="${d.id}">${rotor}</g>${side+caps}</g>`,2));
}
function core(){
 return place(130,159,0,slab(101,108,23,17,'#547391')+slab(93,104,6,21,blue,blue)+slab(99,109,9,30,'url(#yd-roof)')+
  face(vent(-38,2,29,3)+rep(4,i=>light(0+i*11,8,blue)),54,16)+plane(C(0,0,46,ink,metal,3)+C(0,0,38,night,blue,4)+C(0,0,28,'#1468b6','#081e37',5)+
  `<g data-fan>${C(0,0,34,'none','#66efff',2.4).replace('circle ','circle stroke-dasharray="18 10" ')}</g>`,33)+
  glow(-1,-53,87)+fill('M-27 -32L-43 -96H43L27 -32Z','url(#fm-glass)','none')+
  '<image href="/aiur-style/assets/aiur-logo.png" width="87" height="77" x="-43" y="-112"/>');
}
function monitor(){
 return place(1315,568,0,slab(103,92,19,12,'#5686a9')+slab(93,86,6,17,blue,blue)+slab(96,89,11,26,'url(#yd-roof)')+
  plane(vent(-40,16,80,4)+tr(-29,-23,fan(13))+tr(0,-23,fan(13))+tr(29,-23,fan(13)),27)+
  face(R(-40,0,80,47,metal,5,ink,3)+R(-35,5,70,35,ink,3)+P('M-32 24H-17L-12 11-5 34 4 17 11 23H33',mint,3)+R(-30,37,60,2,blue),9,65)+
  face(stripe(-19,2,38)+light(-35,5,mint)+light(35,5,gold),46,9));
}
export function plant(){
 // Signal cabinets and auxiliary pipe banks sit off the travel paths.
 const equipment=rep(2,l=>{
  const y=l?560:144;
  return [l?126:1328,...(l?[550,911]:[910])].map(x=>place(x,y,1,use('cabinet'))).join('')+
   [99,190,523,870,1263,1352].map((x,i)=>place(x,l?607-(i%2)*15:80+(i%2)*18,0,use('strobe'))).join('')+
   place(l?130:1326,l?510:198,0,slab(44,49,15,12,navy)+plane(tr(0,0,fan(20)),14));
 });
 const pads=bus.map(y=>place(1334,y,0,plane(R(-39,-38,78,76,'#0c1a2b',8,metal,2)+R(-34,-32,68,64,'#1e3a57',5,mint,2)+P('M-27 25h54',mint,3)+rep(4,i=>light(-18+i*12,-26,blue)),2))).join('');
 return {below:equipment+core()+monitor()+pads,above:rep(2,l=>rep(3,i=>rep(2,k=>chamberArt(l,i,k))))};
}
export function trainArt(){
 // Flatcars stay level as each axle follows its own position on the rail.
 return rep(4,j=>`<g data-train="${j}">${[143,44,-44].map((delta,i)=>
  `<g data-axle="${delta}">${tr(0,10,use(i?'car':'engine'),'opacity=".5"')}${use(i?'car':'engine')}</g>`).join('')}</g>`);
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
const providers=['codex','claude','gemini','deepseek','kimi'];
export function craneArt(a){
 const key=providers[(a.i+3*a.l)%providers.length],color=modelColors[key];
 // A projected, stacked steel foot supports a round, front-facing pivot cap.
 const foot=(r,c,z)=>plane(C(0,0,r,c,ink,2),z);
 const base=place(...a.base,0,foot(35,ink,-5)+foot(34,'#4c7396',-1)+foot(31,night,3)+
  foot(29,'url(#fm-steel)',10)+foot(28,'#93b1c7',14));
 const bearing=place(...a.base,30,C(0,3,32,ink)+C(0,0,31,'url(#fm-steel)',ink,3)+
  C(0,0,27,navy,'#9ab9d2',1.5)+C(0,0,23,ink,color,1.9)+
  rep(4,i=>G('rotate('+(45+90*i)+')',C(0,-28,1.9,'#d6edff',ink,1)))+
  `<g data-provider="${key}" color="${color}">${modelMark(key,34)}</g>`+
  `<g data-grip-light>${light(0,27,mint)}</g>`);
 const claw=R(-6,-25,12,24,'url(#fm-steel)',2,ink,1.8)+R(-19,-7,38,14,'#ffbd55',4,ink,2)+stripe(-15,-4,30)+
  [-1,1].map(k=>`<g data-finger="${k}">${G('scale('+k+' 1)',P('M13 -1L26 9V24L21 27',ink,9)+P('M13 -1L26 9V24L21 27','#bbdaee',4.5)+C(14,0,3.8,navy,ink))}</g>`).join('');
 return `<g data-crane="${a.l} ${a.i}">${base}<g data-upper>${strut(true)}</g><g data-lower>${strut(false)}</g>
 <g data-elbow>${hinge(15,gold)}</g>${bearing}<g data-grip>${claw}</g><g data-wrist>${hinge(12,metal)}</g></g>`;
}
