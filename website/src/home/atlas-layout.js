// Keep the same ring for each determinism level. Reserve an extra arc for
// the selected icon so a neighboring dependency stays visible and clickable.
const TAU=Math.PI*2,polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)],n=v=>Math.round(v*10)/10;
const arc=(r,a,b)=>`M${polar(r,a).map(n)}A${r} ${r} 0 ${b-a>Math.PI?1:0} 1 ${polar(r,b).map(n)}`;
const base=200,rim=444,radius=level=>230+(level-1)*45;
const gap=.07,scale=1.02;
const hubRadius=76;

// Both endpoints sit on the same circle. Move the quadratic control along
// their bisector so the closest point clears the hub. Spread nearby curves
// across a band instead of sending every line through the same pixel.
function connection([ax,ay],[bx,by]){
 const start=`M${n(ax)} ${n(ay)}`,end=`${n(bx)} ${n(by)}`;
 if(!(ax||ay)||!(bx||by))return start+'L'+end;
 const x=(ax+bx)/2,y=(ay+by)/2,d=Math.hypot(x,y);
 const [u,v]=d>.01?[x/d,y/d]:[-ay/(base-6),ax/(base-6)];
 const control=2*(hubRadius+14)-d*.7;
 return `${start}Q${n(control*u)} ${n(control*v)} ${end}`;
}

function sector(g,from,to,esc){
 // The name follows the outside of the arc, left to right in both halves.
 const pad=.02,text=Math.sin((from+to)/2)>.25?`M${polar(rim+25,to-pad).map(n)}A${rim+25} ${rim+25} 0 0 0 ${polar(rim+25,from+pad).map(n)}`:arc(rim+8,from+pad,to-pad);
 return `<g class="mapSector" data-family="${g.id}" data-legend="${g.id}"><path class="mapArc" d="${arc(rim,from,to)}"/><path id="mapArc-${g.id}" d="${text}" fill="none"/>
  <text class="mapLabel"><textPath href="#mapArc-${g.id}" startOffset="50%">${esc(g.title)}</textPath></text></g>`;
}

export function mapDrawing({levels,rows,groups,pairs,byId,esc,glyph}){
 const rings=levels.map((_,i)=>`<circle class="mapGuide" r="${radius(i+1)}"/>`).join('');
 const buttons=levels.map(([name,meaning],i)=>`<button type="button" data-filter-level="${i+1}" data-band="${i}"
  style="top:${50-radius(i+1)/10}%" title="${meaning}" aria-description="${meaning}">${name}</button>`).join('');
 const paths=pairs.map(([a,b])=>`<path pathLength="1" data-from="${a}" data-to="${b}" data-family="${byId.get(a).category}"/>`).join('');
 const nodes=rows.map(c=>{
  const hub=c.id==='aiur',size=hub?100:42;
  return `<a class="mapNode${hub?' mapHub':''}" href="#component/${c.id}" data-id="${c.id}" data-family="${c.category}" tabindex="-1" aria-label="${esc(c.name)}. ${esc(groups.get(c.category).title)}. Determinism is ${levels[c.level-1][0]}.">
   ${hub?'':`<path class="mapStem" d="M-8 0H${base-radius(c.level)}"/>`}<circle r="${hub?hubRadius:7}"/>
   <g class="mapMark" transform="translate(${-size/2} ${-size/2})">${glyph(c.icon,size)}</g></a>`;
 }).join('');
 return `<svg id="mapSvg" viewBox="-500 -500 1000 1000" role="group" aria-label="Map of ${rows.length} components. Aiur sits at the center. Surrounding rings run from agent judgment to code at the rim. Lines show example uses, from each caller to the component it uses.">
  <defs id="mapFlow"></defs>
  <defs>
   <linearGradient id="mapHubRim" x1="100%" x2="0%" y2="100%">
    ${[...groups.keys()].map((key,i)=>`<stop offset="${i/(groups.size-1)}" style="stop-color:var(--aiur-${key},var(--blue))"/>`).join('')}
   </linearGradient>
   <linearGradient id="mapHubInk" x2="90%" y2="75%">
    <stop stop-color="var(--blue2)"/><stop offset="1" stop-color="var(--aiur-extend,var(--blue))"/>
   </linearGradient>
  </defs>
  <circle class="mapGuide mapBase" r="${base}"/>${rings}<g id="mapSectors"></g>
  <g id="mapLinks">${paths}</g><g id="mapNodes">${nodes}</g></svg>
  <div class="mapScale" role="group" aria-label="Filter by determinism">
   <span class="scaleName" aria-hidden="true">Determinism</span>
   <svg class="scaleArrow" viewBox="0 0 16 180" aria-hidden="true" preserveAspectRatio="none">
    <defs><linearGradient id="mapScaleInk" x1="0" y1="100%" x2="0" y2="0">
     ${levels.map((_,i)=>`<stop data-band="${i}" offset="${i/(levels.length-1)}" style="stop-color:var(--tone)"/>`).join('')}
    </linearGradient></defs>
    <path d="M8 0 16 17 12.4 16 8.7 180H7.3L3.6 16 0 17Z" fill="url(#mapScaleInk)"/></svg>
   ${buttons}</div>
  <span id="mapName" aria-hidden="true" hidden></span>
  <div id="mapTip" role="tooltip" hidden></div>`;
}

export function arrange({rows,groups,nodes,paths,at,esc},selected){
 const ring=rows.filter(c=>c.id!=='aiur');
 const extra=selected&&selected!=='aiur' ? .29 : 0,step=(TAU-scale-gap*(groups.size-1)-extra)/ring.length;
 at.set('aiur',{x:0,y:0,anchor:[0,0],radius:hubRadius});
 nodes.get('aiur')?.setAttribute('transform','translate(0 0)');
 let angle=-Math.PI/2+scale/2,art='';
 for(const group of groups.values()){
  const start=angle;
  for(const c of ring.filter(c=>c.category===group.id)){
   const slot=step+(c.id===selected?extra:0),a=angle+slot/2;
   const [x,y]=polar(radius(c.level),a),el=nodes.get(c.id);
   at.set(c.id,{x,y,anchor:polar(base-6,a)});
   el.setAttribute('transform',`translate(${n(x)} ${n(y)})`);
   el.querySelector('.mapStem').setAttribute('transform',`rotate(${n(a*360/TAU)})`);
   angle+=slot;
  }
  art+=sector(group,start,angle,esc);
  angle+=gap;
 }
 document.querySelector('#mapSectors').innerHTML=art;
 for(const path of paths){
  path.setAttribute('d',connection(at.get(path.dataset.from).anchor,at.get(path.dataset.to).anchor));
 }
}
