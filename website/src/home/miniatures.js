// Four additive layers per project. All geometry is local to the carried load.
export function miniatures({ink,ice,white,aqua,rose,lime,gold,violet,poly,line,group,move,repeat,pin,pt,colors,cuboid}){
 const navy=colors.slate[2],steel=colors.steel[0],rust=colors.gold[2],red='#f44358',teal='#087e89';
 const face=(d,c,s=ink,w=1.35)=>`<path d="${d}" fill="${c}" stroke="${s}" stroke-width="${w}"/>`;
 const oval=(x,y,a,b,c,s=ink,w=1.3)=>`<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${c}" stroke="${s}" stroke-width="${w}"/>`;
 const rect=(x,y,w,h,c,r=1,s=ink)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" stroke="${s}"/>`;
 const motion=(name,body)=>group('data-motion="mini-'+name+'"',body);
 const tilt=(degrees,body)=>group('transform="rotate('+degrees+')"',body);
 const rod=(d,c,w)=>line(d,ink,w+2.4)+line(d,c,w);
 const glint=(x,y)=>move(x,y,face('M0-5L1-1 4 0 1 1 0 5-1 1-4 0-1-1Z',white,'none'));
 // The axles and the deck use the same isometric projection as the buildings.
 const wheels=y=>repeat(3,i=>{
  const [x,h]=pt(i*14-14,y,5);
  return move(x,h,oval(3,-1,6.6,8.5,'#356085')+oval(0,0,6.7,8.5,navy)+
   oval(0,0,4.1,5.2,gold)+oval(0,0,1.7,2.2,steel)+line('M-4-4l2-2M4 4L2 6',ice,1.15));
 });
 const rover=[
  wheels(-12)+cuboid(-19,-12,4,38,24,7,'slate')+wheels(13),
  cuboid(-20,-11,10,40,22,10,'gold')+cuboid(-17,-10,20,34,20,3,'steel')+
   line('M-24-17l4 2m1 .5l4 2m1 .5l4 2',white,2.5)+
   line('M10-3l10-5',ink,3)+[12,23].map(x=>oval(x,-4-(x-12)/2,2.8,3.3,ice)).join(''),
  cuboid(-14,-5,23,9,10,6,'slate')+cuboid(-18,-13,29,16,26,3,'ice')+
   group('transform="matrix(.86 .43 -.86 .43 0 -32)"',rect(-17,-12,14,24,'#2052bd')+
    line('M-10-12v24M-17-6h14M-17 0h14M-17 6h14','#89ceff',1.5)),
  rod('M9-19V-39',ice,5)+pin(9,-28,ink,3.5)+pin(9,-28,gold,2)+
   move(9,-40,motion('camera',rect(-11,-8,22,15,white,4)+rect(-10,-6,20,11,ink,3)+
    [-4.5,4.5].map(x=>pin(x,-.5,aqua,3.5)+pin(x-.9,-1.4,white,1.25)).join('')+
    rod('M-8-8v-6',steel,1.6)+oval(-8,-15,2.5,2.5,rose)))
 ];
 const moon=[
  poly([[-28,0],[29,-5],[29,2],[22,10],[4,15],[-17,13],[-28,7]],'#595181')+
   poly([[4,10],[22,4],[22,10],[4,15]],'#8a7ec8')+
   poly([[-28,0],[-16,-11],[-2,-14],[16,-12],[29,-5],[22,4],[4,10],[-17,8]],'#c1b2ef')+
   [[-18,1],[11,4],[21,-4]].map(([x,y])=>oval(x,y,4,1.9,'#8477af','#756794')).join(''),
  face('M-18-21V-6C-18 6 18 6 18-6V-21Z','#484889')+
   face('M-17-20v14q0 4 9 6v-19Z','#807aba','none')+
   line('M-16-10Q-2-3 16-10',aqua,3,'stroke-dasharray="4 4"')+
   oval(0,-21,20,7,violet)+oval(0,-22,18,5,navy),
  face('M-18-22a18 18 0 0 1 36 0c0 7-36 7-36 0Z',ice)+
   face('M0-40Q14-31 7-18Q18-18 18-22Q18-38 0-40','#528bda','none')+
   face('M-15-19Q-15-39-1-40Q-8-33-5-17Z',navy)+line('M5-36l3 4',white,2.5),
  move(-7,-31,motion('telescope',tilt(37,rect(-24,-5,26,10,gold)+rect(-29,-8,10,16,steel,2)+
   oval(-28,0,3.7,7,aqua)+rect(-9,-6,6,12,rust)+pin(1,0,ink,5)+pin(1,0,ice,3))))+
   motion('stars',glint(16,-46)+glint(-7,-56))
 ];

 const sub=[
  rect(-20,-8,42,13,'#31688c',6)+oval(-14,-1.5,6,6.5,navy)+rod('M-13 5H12',steel,2)+
   line('M-15 0H9',aqua,2),
  face('M-14-15L-27-34H-19L-6-23Z',red)+face('M-9-15L-28-4H-19L-3-10Z',red)+
   rect(-27,-22,10,9,rust,2)+
   face('M-23-18C-18-31-4-35 10-34C33-32 37-9 15-6C1-4-15-9-23-18Z',gold)+
   face('M-22-18Q4-4 29-19Q29-7 13-6Q-13-6-22-18Z','#fa802f','none')+
   line('M-8-27Q0-32 9-30',white,2.3)+line('M-13-18l3 1m0-5l-3-1',rust,2.2),
  rect(-6,-41,16,9,gold,2)+rect(-7,-43,18,4,red,1)+
   oval(18,-20,11.5,12.5,steel)+oval(19,-20,8.4,9.7,'#067abb')+
   line('M14-21q1-6 6-6',ice,2.8)+oval(-2,-18,5.5,5.5,navy)+pin(-2,-18,aqua,3)+
   poly([[-12,-13],[2,-13],[-5,-4],[-15,-4]],red),
  rod('M1-43v-9h9',steel,4.8)+rect(8,-56,6,9,red,1.6)+
   move(-29,-18,group('transform="scale(.48 1)"',motion('propeller',repeat(3,i=>tilt(i*120,oval(0,-6,4,7,rose))))))+
   oval(-29,-18,3,3,gold)+motion('bubbles',oval(27,-33,2.5,2.5,'none',ice)+oval(22,-41,1.8,1.8,'none',ice))
 ];
 // A tilted control surface leaves room to see the keyboard below the meters.
 const panel=body=>group('transform="matrix(1 .18 -.25 .96 -2 -16)"',body);
 const synth=[
  panel(rect(-29,-15,58,36,'#58378f',4)+rect(-29,-20,58,36,'#bc64fd',4)+
   rect(-25,-15,50,28,'#281e48',2)+line('M-24 18h12M22 18h2',ice,1.5)),
  panel(repeat(10,i=>rect(-24+i*4.8,-2,4.8,14,white,.7))+
   [1,2,4,5,6,8,9].map(i=>rect(-25.5+i*4.8,-2,3,8,navy,.3)).join('')),
  panel(repeat(4,i=>oval(-20+8*i,-9,3.5,4,navy)+pin(-20+8*i,-10,[gold,rose,lime,aqua][i],2.8))+
   repeat(3,i=>rect(10+i*5.2,-13,3.7,9,ink,.2)+rect(9+i*5.2,-12+i*2,5.7,3.5,ice,.5))),
  panel(rect(-18,-33,36,14,ink,2,ice)+repeat(7,i=>move(-12+4*i,-21,
   motion('vu'+i,rect(-1.4,-10,2.8,10,[aqua,aqua,lime,lime,gold,rose,rose][i],.6,'none')))))+
   motion('note',pin(24,-34,gold,3.7)+line('M26-34v-12l6 3',gold,2.6))
 ];

 const reef=[
  cuboid(-18,-18,0,36,36,5,'water','currentColor')+
   cuboid(-13,-14,5,24,24,5,'slate')+cuboid(10,-6,5,7,10,3,'steel')+
   line('M-23-3l6 3m8 4l7 3m8-2l5-3',white,1.8),
  face('M-13-9L-8-39H8L13-9Q0-2-13-9Z',white)+
   face('M-12-15L-11-22Q0-17 11-22L12-15Q0-9-12-15ZM-9-30L-8-37Q0-33 8-37L9-30Q0-25-9-30Z',red,'none')+
   group('opacity=".3"',face('M3-38L8-39L13-9L6-6Z','#372873','none'))+
   rect(-7,-15,5,9,navy,2.3)+oval(0,-39,13,4,'#1d3e67')+line('M-4-24v1',navy,2.5),
  face('M-8-50V-40Q0-36 8-40V-50Z',aqua)+
   line('M-4-48v8M5-48v8',navy,1.6)+
   rod('M0-56V-61',steel,2)+face('M-11-49L0-58L11-49Q0-45-11-49Z',red)+
   line('M-5-51l4-4',rose,2),
  move(0,-44,motion('beam',group('opacity=".65"',poly([[0,0],[35,-8],[35,8]],gold,'none'))+
   line('M0 0h31',ice,1.5))+pin(0,0,gold,4.5)+pin(0,0,white,2.9))
 ];
 const sprig=(x,y,h)=>move(x,y,line('M0 0v-'+h,'#61d562',2.8)+
  move(0,-h,face('M0 4Q-10 2-8-6Q-1-6 0 4Z',lime)+face('M0 1Q1-9 8-8Q10-1 0 1Z','#58d665')));
 const flower=(x,y,c)=>move(x,y,motion('bloom',repeat(5,i=>tilt(i*72,oval(0,-4.5,3.25,4,c,ink,.85)))+pin(0,0,gold,3)));
 const greenhouse=[
  cuboid(-17,-16,0,34,32,5,'rock')+cuboid(-18,-17,4,36,34,4,'gold')+
   cuboid(-15,-14,8,30,28,1,'rock')+line('M-20 3l14 7',gold,1.3),
  sprig(-2,-13,16)+sprig(13,-7,12)+sprig(-14,-6,9)+sprig(1,-1,9),
  group('fill-opacity=".15"',poly([[-28,-8],[-28,-32],[-12,-51],[16,-37],[28,-32],[28,-8],[1,6]],aqua,ice,2))+
   line('M-28-32L1-18L28-32M1 6V-18L15-37M-14-1V-25L1-44M15-1V-25M-11-50L15-37',ice,1.9)+
   line('M-21-29l6-8m-1 8l4-5M13-28l5-6',white,1.8),
  flower(-14,-23,'#ff70be')+flower(13,-27,'#ffdb66')+flower(0,-14,rose)+
   rod('M-12-51L15-37',lime,3)
 ];
 return [rover,moon,sub,synth,reef,greenhouse];
}

// Keep the factory pause and scrub controls authoritative for every moving part.
export function animateMiniature(el,kind,t){
 const transform=value=>el.setAttribute('transform',value);
 const phase=t*2.6;
 switch(kind){
  case 'mini-camera':transform('rotate('+7*Math.sin(phase)+')');break;
  case 'mini-telescope':transform('rotate('+14*Math.sin(t*1.3)+')');break;
  case 'mini-stars':el.setAttribute('opacity',.6+.4*Math.cos(phase));break;
  case 'mini-propeller':transform('rotate('+((t*216)%360)+')');break;
  case 'mini-bubbles':{
   const age=t-Math.floor(t);
   transform('translate('+Math.sin(phase)+' '+(-12*age)+')');
   el.setAttribute('opacity',Math.sin(age*Math.PI));break;
  }
  case 'mini-note':transform('translate(0 '+4*Math.cos(phase)+')');break;
  case 'mini-beam':transform('scale('+Math.cos(phase)+' 1)');break;
  case 'mini-bloom':transform('scale('+(.94+.1*Math.sin(phase))+')');break;
  default:
   if(kind.startsWith('mini-vu'))transform('scale(1 '+(.6+.4*Math.sin(t*5+Number(kind.at(-1))*1.4))+')');
 }
}
