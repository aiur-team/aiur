// Distances are measured along the track, southbound from the west dock.
// Four train slots share one open line. Both ends run well beyond the crop.
export const trackEdge=-388;
const westDock=30,dockY=355,lead=142;
export const center=735,eastDock=2*center-westDock;
// Both tails sit on the same continuous rim as the front of the factory.
// The upper turns have to fit between the top edge and the straight docks.
const radius=106,front=670;
export const railFrame={top:95,margin:44,bendX:westDock+radius,bendY:front-radius};
const entryRadius=dockY-lead-railFrame.top-railFrame.margin,entryArc=entryRadius*Math.PI/2;
const straight=railFrame.bendY-dockY,across=center-railFrame.bendX,arc=radius*Math.PI/2;
export const quarter=straight+arc+across;
const degrees=180/Math.PI;

function position(s){
  // Mirror the lower bends about the midpoint of the long straight.
  const left=s<quarter, d=left?s:2*quarter-s;
  const dock=left?westDock:eastDock, sign=left?1:-1;
  // Enter from the left and leave to the right along the long axis of the floor.
  if(d< -lead){
    const u=-d-lead,a=Math.min(u/entryRadius,Math.PI/2),tail=Math.max(0,u-entryArc);
    return [dock-sign*(entryRadius*(1-Math.cos(a))+tail),dockY-lead-entryRadius*Math.sin(a),sign*(90-a*degrees)];
  }
  if(d<straight) return [dock,dockY+d,sign*90];
  if(d>=straight+arc) return [center+s-quarter,front,0];
  const a=(d-straight)/radius;
  return [dock+sign*radius*(1-Math.cos(a)),railFrame.bendY+radius*Math.sin(a),sign*(90-a*degrees)];
}

export function rail(s){
  const length=4*quarter;
  return position(s-length*Math.floor((s+quarter)/length));
}

// Each running rail follows the same tangent points as the axles. A lateral
// offset increases the lower radii and decreases the upper ones.
const round=n=>+n.toFixed(2);
function track(o){
  const point=s=>{
    const [x,y,a]=position(s), angle=a/degrees;
    return round(x-o*Math.sin(angle))+' '+round(y+o*Math.cos(angle));
  };
  const curve=(upper,s)=>{
    const r=upper?entryRadius-o:radius+o;
    return `A${r} ${r} 0 0 ${upper?1:0} ${point(s)}`;
  };
  return 'M'+point(-quarter)+'L'+point(-lead-entryArc)+curve(true,-lead)+
    'L'+point(straight)+curve(false,quarter-across)+'L'+point(quarter+across)+curve(false,2*quarter-straight)+
    'L'+point(2*quarter+lead)+curve(true,2*quarter+lead+entryArc)+'L'+point(3*quarter);
}
export function foundation(){
  // Continue under the approaches past the crop and close along the top edge.
  return track(railFrame.margin)+'V'+railFrame.top+'H'+round(position(-quarter)[0])+'Z';
}
function stamp(s,markup){
  const [x,y,a]=position(s);
  return `<g transform="translate(${round(x)} ${round(y)}) rotate(${round(a)})">${markup}</g>`;
}
const line=(d,color,w)=>`<path d="${d}" stroke="${color}" stroke-width="${w}" fill="none"/>`;
const ink='#071429',cyan='#61e9ff',mint='#75ffc9';
function signal(s,color){
  return stamp(s,`<rect x="-25" y="-10" width="50" height="20" rx="5" fill="${ink}" stroke="#4e789b" stroke-width="2"/>
    ${line('M-12 -5L-7 0L-12 5M-2 -5L3 0L-2 5M8 -5L13 0L8 5',color,3.5)}
    ${[-1,1].map(k=>`<rect x="-17" y="${k*31-3}" width="34" height="6" rx="3" fill="${color}" stroke="${ink}" stroke-width="1.5"/>`).join('')}`);
}
export function railBed(){
  const path=track(0);
  let bed=line(path,ink,71)+line(path,'#405c79',66)+line(path,'#12253a',60);
  for(let s=-quarter+9;s<3*quarter;s+=18){
    bed+=stamp(s,'<use href="#yd-rail-tie"/>');
  }
  for(const o of [-16,16]){
    const d=track(o);
    bed+=line(d,ink,8)+line(d,'#6688a6',5)+line(track(o-1.25),'#c6ddef',1.6);
  }
  // Dock registration marks and inlaid arrows stay below the passing cars.
  for(const s of [0,2*quarter]){
    for(const delta of [-88,0,88]){
      bed+=stamp(s,[-1,1].map(k=>
        `<rect x="-12" y="${k*28-4}" width="24" height="8" rx="2" fill="url(#fm-warn)" stroke="${ink}" stroke-width="1.5"/>`
      ).join(''));
    }
  }
  return bed+signal(-376,cyan)+signal(quarter-285,cyan)+
    signal(quarter+285,mint)+signal(2*quarter+376,mint);
}
