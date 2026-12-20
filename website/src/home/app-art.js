import {miniatures,animateMiniature} from './miniatures.js';
// Isometric solids, built from the floor up. Each machine adds one group.
// Every use of a finished object animates from the same factory clock.
const ink='#051429',ice='#c4fbff',white='#f5ffff',aqua='#43f6ff',rose='#ff7782',lime='#8dff9d',gold='#ffce64',violet='#cf8aff';
const poly=(points,c,stroke=ink,w=1.1)=>`<path d="M${points.join('L')}Z" fill="${c}" stroke="${stroke}" stroke-width="${w}"/>`;
const line=(d,c,w=1,attrs='')=>`<path d="${d}" stroke="${c}" stroke-width="${w}" ${attrs}/>`;
const group=(attrs,body)=>`<g ${attrs}>${body}</g>`;
const move=(x,y,s)=>group(`transform="translate(${x} ${y})"`,s);
const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
const pin=(x,y,c,r=1.5)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const pt=(x,y,z)=>[+(x*.86-y*.86).toFixed(2),+((x+y)*.43-z).toFixed(2)];
const colors={
 steel:['#96b9da','#436e99','#17365a'],slate:['#476689','#214269','#102544'],
 ice:[ice,'#4ba6de','#1266bf'],lime:[lime,'#37cba0','#087e73'],
 gold:[gold,'#ff8c31','#c34e26'],coral:['#ffb8a1','#fa5f75','#a02d5d'],
 violet:['#f1bfff','#b771ff','#7044d0'],water:[aqua,'#229cef','#1260ad'],
 grass:['#bcff7c','#57ce61','#299361'],rock:['#bd814d','#9c5937','#6a3844']
};
function cuboid(x,y,z,w,d,h,tone,edge=ink){
 const [a,b,c]=colors[tone],c1=(i,j,k)=>pt(x+i*w,y+j*d,z+k*h);
 const p=c1(0,0,1),q=c1(1,0,1),r=c1(1,1,1),s=c1(0,1,1);
 return poly([s,r,c1(1,1,0),c1(0,1,0)],b,edge)+poly([r,q,c1(1,0,0),c1(1,1,0)],c,edge)+poly([p,q,r,s],a,edge);
}
function skyline(x,y,h,tone){
 const light=tone==='steel'?gold:aqua;
 return cuboid(x,y,3,9,9,h,tone)+cuboid(x+1,y+1,h+3,7,7,2,'steel')+
  repeat(Math.floor((h-2)/4),i=>line('M'+pt(x+1,y+9,6+i*4)+'l2 1m1.8 .9l2 1',light,1.4));
}
const ship=poly([[-23,5],[-12,-1],[-22,-14],[-1,-5],[22,-6],[12,1],[22,10],[-3,6],[-17,12]],'#438afc',ink,2)+
 poly([[-18,3],[-5,-4],[25,-7],[9,0],[-5,6]],ice,ink,1.5)+
 poly([[-11,2],[0,0],[10,2],[16,12],[0,7]],white)+
 poly([[-9,-3],[-17,-15],[-6,-11],[4,-4]],'#8fd4ff')+
 poly([[-5,-3],[1,-7],[8,-5],[4,-2]],'#177eb8',ink,1)+
 line('M-14 -1L-26 1M-12 5L-22 8',gold,3)+line('M-12 5L-22 8',rose,1.6);
const flight=[
 cuboid(-17,-16,-5,34,32,7,'slate','currentColor')+line('M-24 0L0 12L24 0',aqua,1.5),
 skyline(-14,-13,15,'steel')+skyline(-2,-13,24,'slate'),
 skyline(9,-11,13,'ice')+skyline(-14,0,25,'slate')+skyline(-3,2,13,'steel'),
 skyline(8,2,18,'slate')+skyline(1,9,7,'ice')+line('M-13 -33v-8',aqua,1.3)+pin(-13,-42,rose,2),
 move(-2,-49,group('data-motion="ship"',ship)),
 move(0,-49,group('data-motion="jet"',line('M-17 3l-16 4M-16 7l-12 4',aqua,2.4)+line('M17 -5l30 -7M18 7l27 -6',rose,2.7)+line('M17 -5l30 -7',white,1)))
];
const cubes=(positions,color)=>positions.sort((a,b)=>a[2]-b[2]||a[0]+a[1]-b[0]-b[1]).map(([x,y,z])=>cuboid(x*12-18,y*12-12,z*12,12,12,12,color)).join('');
const tower=[
 cubes([[0,0,0],[1,0,0],[2,0,0],[2,1,0]],'gold'),
 cubes([[0,1,0],[1,1,0],[0,1,1],[1,1,1]],'coral'),
 cubes([[0,0,1],[1,0,1],[2,0,1],[2,1,1]],'ice'),
 cubes([[0,0,2],[0,1,2],[1,0,2],[0,0,3]],'violet'),
 cubes([[1,1,2],[2,1,2],[2,0,2],[2,1,3]],'lime'),
 group('data-motion="drop"',cubes([[1,0,3],[1,1,3],[1,0,4],[2,0,3]],'gold'))
];
// A ledger built one linked block at a time, with a confirmed final block.
// Large faces and a continuous chain stay legible on a moving flatcar.
const ledger=(x,y,tone)=>move(x,y,cuboid(-9,-9,0,18,18,17,tone)+
 line('M-10 -14L-4 -11M-10 -9L-4 -6',ice,1.9));
const link=d=>line(d,ink,8)+line(d,ice,4);
const chain=[
 ledger(-15,0,'violet'),
 link('M-3 -10H3')+ledger(15,0,'violet'),
 link('M-16 -24V-34M16 -24V-34')+ledger(-15,-34,'ice'),
 link('M-3 -44H3')+ledger(15,-34,'gold')+
 move(15,-52,group('data-motion="pulse"',pin(0,0,ink,12)+pin(0,0,lime,10)+line('M-5 0l4 4 6-8',ink,3)))
];
const island=[
 cuboid(-17,-17,-6,34,34,8,'water','currentColor'),
 cuboid(-16,-15,2,25,24,8,'rock')+cuboid(-16,-15,10,25,24,3,'grass'),
 cuboid(-10,-15,13,16,17,9,'rock')+cuboid(-10,-15,22,16,17,3,'grass')+
 poly([[0,-21],[6,-24],[7,-12],[14,-8],[14,0],[7,4],[6,-5],[0,-10]],aqua,'#48adff'),
 cuboid(-14,2,13,5,5,6,'rock')+cuboid(-16,0,18,9,9,7,'lime')+cuboid(-14,2,25,5,5,5,'grass')+cuboid(5,1,13,6,6,8,'grass'),
 poly([[-3,-23],[5,-23],[3,-46],[-1,-46]],white)+line('M-1 -30h4',rose,2),
 move(1,-46,group('data-motion="mill"',repeat(4,i=>group('transform="rotate('+90*i+')"',poly([[-1,0],[-4,-15],[2,-19],[2,-4]],ice)+line('M-2 -14l3 -2',rose,2)))+pin(0,0,gold,3)))
];
// The guided transit example rides its own short section of track. Project
// the doors and windshield onto the two vertical faces of the same car.
const side=body=>group(`transform="matrix(.86 .43 0 1 ${pt(0,11,0).join(' ')})"`,body);
const cab=body=>group(`transform="matrix(.86 -.43 0 1 ${pt(19,0,0).join(' ')})"`,body);
const pane=(x,y,w,h,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.3" fill="${c}" stroke="${ink}" stroke-width="1.3"/>`;
const tram=[
 cuboid(-25,-13,-4,50,26,3,'slate','currentColor')+
  repeat(6,i=>cuboid(i*9-24,-12,-1,3,24,1.5,'steel'))+
  [-8,6].map(y=>cuboid(-25,y,.5,50,2,2,'ice')+
   line('M'+pt(-24,y+1,2.5)+'L'+pt(24,y+1,2.5),ice,1.35)).join(''),
 cuboid(-18,-10,5,36,20,4,'slate')+
  side([-12,12].map(x=>pin(x,-7,ink,5)+pin(x,-7,colors.steel[0],3.5)+pin(x,-7,ink,1.6)).join(''))+
  cuboid(-19,-11,9,38,22,5,'coral'),
 cuboid(-19,-11,14,38,22,15,'coral')+
  side(line('M-18-14H18',white,2.5)+
   [-17,6].map(x=>pane(x,-27,11,10,'#136bb4')+poly([[x+1,-25],[x+9,-25],[x+2,-19],[x+1,-19]],aqua,aqua)).join('')+
   pane(-4,-27,8,17,ink)+pane(-3.5,-26,7,9,ice)+line('M0-26v15',ink,1.2))+
  cab(pane(-10,-28,20,14,ink)+pane(-9,-24,18,9,'#166bb0')+
   poly([[-7,-22],[5,-22],[-4,-17],[-7,-17]],aqua,aqua)+line('M-4-26h8',gold,1.8)+
   [-6,6].map(x=>pin(x,-11.5,ink,2.4)+pin(x,-11.5,gold,1.7)).join(''))+
  cuboid(-19,-11,29,38,22,3,'ice'),
 cuboid(-9,-5,32,18,10,3,'slate')+
  line('M1-35l10-6-10-7M-5-48H8',ink,4.5)+line('M1-35l10-6-10-7M-5-48H8',gold,2.3)+
  line('M-28-5V-54H-18',ink,5)+line('M-28-5V-54H-18',ice,2.5)+
  move(-18,-54,pin(0,0,ink,12)+pin(0,0,gold,10.5)+pin(0,0,ink,8.5)+pin(0,0,white,7.4)+
   line('M0 0l4 2',ink,2.4)+group('data-motion="clock"',line('M0 0V-5',ink,1.8))+pin(0,0,'#ec394c',1.35))
];
const builds=[
 [flight[0],flight[1]+flight[2],flight[3],flight[4]+flight[5]],
 [tower[0]+tower[1],tower[2],tower[3]+tower[4],tower[5]],
 chain,
 [island[0],island[1]+island[2],island[3],island[4]+island[5]],
 ...miniatures({ink,ice,white,aqua,rose,lime,gold,violet,poly,line,group,move,repeat,pin,pt,colors,cuboid}),
 tram
];
export const appArt=(id,count=4)=>builds[id].slice(0,count).join('');
export function models(){
 return builds.map((parts,i)=>parts.map((part,k)=>`<g id="part-${i}-${k+1}">${part}</g><g id="model-${i}-${k+1}">${k?`<use href="#model-${i}-${k}"/>`:''}<use href="#part-${i}-${k+1}"/></g>`).join('')).join('');
}
export function animateModels(root){
 const entries=Array.from(root.querySelectorAll('[data-motion]')).map(el=>[el,el.dataset.motion]);
 return t=>{
  for(const [el,kind] of entries){
   if(kind.startsWith('mini-'))animateMiniature(el,kind,t);
   if(kind==='mill')el.setAttribute('transform','rotate('+((t*92)%360)+')');
   if(kind==='clock')el.setAttribute('transform','rotate('+((t*30)%360)+')');
   if(kind==='drop')el.setAttribute('transform','translate(0 '+(-8*Math.pow(Math.cos(t*1.65),4))+')');
   if(kind==='pulse')el.setAttribute('transform','translate(0 '+(-2+2*Math.cos(t*2))+')');
   if(kind==='ship'||kind==='jet')el.setAttribute('transform','translate('+Math.sin(t*2.2)*3+' '+Math.sin(t*2.5)*3+')');
   if(kind==='jet')el.setAttribute('opacity',.55+.45*Math.sin(t*5.3));
  }
 };
}
