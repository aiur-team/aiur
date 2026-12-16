const angle=.54;
const project=(x,y,z=0)=>[x-y,(x+y)*angle-z];
const isoAt=(x,y,z,body)=>`<g transform="translate(${project(x,y,z)})">${body}</g>`;
const flat=(body,z=0)=>`<g transform="matrix(1 ${angle} -1 ${angle} 0 ${-z})">${body}</g>`;
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const rect=(x,y,w,h,fill,r=0,stroke='none',sw=1)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const line=(d,c,w=1,attr='')=>`<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" ${attr}/>`;
const poly=(points,fill,s='none',w=1)=>`<path d="M${points.join('L')}Z" fill="${fill}" stroke="${s}" stroke-width="${w}"/>`;
const side=(front,offset,z,html)=>`<g transform="matrix(${front?'1 .54':'-1 .54'} 0 1 ${front?-offset:offset} ${offset*angle-z})">${html}</g>`;
const silver=['#799ec4','#345581','#1a325d'],dark=['#284869','#183452','#101f38'];
const cyan='#4de6ff', gold='#ffb651', green='#74efd0', violet='#b19cff', ink='#07162b';
function box(w,d,z,h,palette=dark,border='#0a182c'){
 const a=w/2,b=d/2,p=(x,y,h)=>project(x,y,h),tl=p(-a,-b,z),tr=p(a,-b,z),br=p(a,b,z),bl=p(-a,b,z);
 return poly([bl,br,p(a,b,z-h),p(-a,b,z-h)],palette[1],border,1.7)+poly([br,tr,p(a,-b,z-h),p(a,b,z-h)],palette[2],border,1.7)+poly([tl,tr,br,bl],palette[0],border,1.7);
}
const halo=(x,y,size,tint='glow')=>`<ellipse cx="${x}" cy="${y}" rx="${size}" ry="${size*.86}" fill="url(#fm-${tint})"/>`;
const light=(x,y,c=cyan)=>dot(x,y,5,'#101f35')+dot(x,y,3.1,c)+dot(x-1,y-1,1.25,'#fff');
const vent=(x,y,w,n)=>rect(x-3,y-3,w+6,5*n+5,'#0a1628',3,'#56739a',1)+repeat(n,i=>rect(x,y+5*i,w,2.8,'#385778',1));
function drum(x,y,z,r,h,body,top){
 return isoAt(x,y,z,`<path d="M${-r},0v${h}a${r},${r*angle} 0 0 0 ${2*r},0v${-h}Z" fill="${body}" stroke="${ink}" stroke-width="1.6"/><ellipse rx="${r}" ry="${r*angle}" fill="${top}" stroke="${ink}" stroke-width="1.5"/>`);
}
function fan(x,y,z,r,c){
 const blades=repeat(7,i=>`<path d="M2 0Q6 -9 15 -9L17 -3Q14 2 3 2Z" transform="rotate(${i*360/7})" fill="#6891b8" stroke="#a5d6f5" stroke-width=".5"/>`);
 return drum(x,y,z,r,6,'#203957','#6888ac')+isoAt(x,y,z+1,`<g transform="scale(${r/21} ${angle*r/21})">${dot(0,0,19,ink)}<g data-rotor>${blades}</g>${dot(0,0,6,'#324969')+dot(0,0,2.8,c)}</g>`);
}
function beacon(x,y,z,c){
 return isoAt(x,y,z,rect(-2,-40,4,40,'#486581',2)+rect(-4,-12,8,12,'#8395aa',1)+rect(-6,-42,12,6,ink,1)+rect(-4,-50,8,9,c,3)+dot(0,-47,2,'#fffbde')+halo(0,-48,17,c===gold?'amber':'glow'));
}
export const definitions=`<defs>
 <radialGradient id="fm-glow"><stop stop-color="#80f6ff" stop-opacity=".82"/><stop offset=".35" stop-color="#0399ff" stop-opacity=".34"/><stop offset="1" stop-color="#1563ff" stop-opacity="0"/></radialGradient>
 <radialGradient id="fm-amber"><stop stop-color="#fff2a4"/><stop offset=".4" stop-color="#ff9328" stop-opacity=".55"/><stop offset="1" stop-color="#ff9f33" stop-opacity="0"/></radialGradient>
 <linearGradient id="fm-steel"><stop stop-color="#263859"/><stop offset=".23" stop-color="#698bae"/><stop offset=".55" stop-color="#34537b"/><stop offset="1" stop-color="#162743"/></linearGradient>
 <linearGradient id="fm-glass" x2="0" y2="1"><stop stop-color="#1875ff" stop-opacity="0"/><stop offset="1" stop-color="#35f2ff" stop-opacity=".52"/></linearGradient>
 <pattern id="fm-warn" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="skewX(-30)">
 <rect width="10" height="10" fill="#13203a"/><rect width="5" height="10" fill="#ffc469"/></pattern>
 </defs>`;
export function station(x,y,c,kind){
 const core=kind==='core',w=core?127:98,d=core?104:83,h=core?61:49;
 let s=flat(rect(-w/2-3,-d/2-5,w+10,d+12,'#05132699',6),-18);
 s+=box(w+4,d+4,6,20)+box(w,d,11,6,silver)+box(w-9,d-11,h-7,h-18)+box(w-5,d-6,h-6,6,[c,c,c])+box(w,d,h,7,silver);
 s+=flat(rect(-w/2+5,-d/2+5,w-10,d-10,'#233b62',5,'#95b6d5',1.4),h+.5);
 s+=side(true,(d-11)/2,h-16,vent(-w/2+13,5,18,3)+rect(-w/2+42,1,w-56,22,'#071827',3,'#587ea3')+repeat(4,i=>rect(-w/2+47+i*(w-64)/4,5,(w-72)/4,12,c,1,ink))+
 rect(-w/2+15,h-33,w-30,6,'url(#fm-warn)'));
 s+=side(false,(w-9)/2,h-11,rect(-19,3,38,h-24,'#081323',3)+rect(-16,6,32,4,c,1)+repeat(3,i=>rect(-15,13+5*i,30,2,'#275172'))+light(24,12,c)+light(-24,12,gold));
 if(core){
  s+=beacon(-50,-37,h,gold)+beacon(50,-37,h,cyan);
  s+=drum(0,0,h+5,57,7,'url(#fm-steel)','#081b3a')+drum(0,0,h+12,49,8,'#0689d8',cyan)+drum(0,0,h+16,44,6,'#0d50ac','#102951');
  s+=isoAt(0,0,h+17,`<g transform="scale(1 .54)"><g data-ring>${line('M0 -38A38 38 0 1 0 0 38A38 38 0 1 0 0 -38',cyan,2.7,'stroke-dasharray="28 12 6 14"')}</g></g>`+
    halo(0,-39,99)+'<path d="M-33 0L-54 -92H54L33 0Z" fill="url(#fm-glass)"/><g data-crystal><image href="/aiur-style/assets/aiur-logo.png" x="-54" y="-104" width="108" height="95"/></g>');
  s+=isoAt(-45,37,h+6,light(0,0,c))+isoAt(45,37,h+6,light(0,0,c));
 }else if(kind==='test'){
  s+=fan(-20,0,h+10,27,c)+fan(20,0,h+10,27,c)+beacon(37,-26,h,gold);
 }else{
  s+=fan(-16,-18,h+9,18,c)+drum(-16,-18,h+36,16,29,'url(#fm-steel)','#7791b7')+drum(-16,-18,h+41,18,6,'#51bfdd','#0b223b');
  s+=drum(-16,-18,h+44,12,4,'#466583',c)+drum(-16,-18,h+45,9,3,'#385671',ink);
  s+=flat(rect(-28,6,56,17,'url(#fm-warn)',2),h+1)+beacon(35,-24,h,cyan);
  s+=isoAt(19,-15,h+7,`<g transform="skewY(28)">${rect(-15,-21,34,23,'#081b35',3,'#91c1e7',2)}${line('M-10 -10h5l4 -7 5 13 3 -7h7',c,2)}</g>`);
  s+=isoAt(-16,-18,h+52,repeat(5,i=>`<circle data-steam r="9" fill="#7fb1d5"/>`));
 }
 return isoAt(x,y,0,s);
}

