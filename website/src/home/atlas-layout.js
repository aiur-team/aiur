// Keep the same ring for each determinism level. Reserve an extra arc for
// the selected icon so a neighboring dependency stays visible and clickable.
const TAU=Math.PI*2,polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)],n=v=>Math.round(v*10)/10;
const arc=(r,a,b)=>`M${polar(r,a).map(n)}A${r} ${r} 0 ${b-a>Math.PI?1:0} 1 ${polar(r,b).map(n)}`;
const base=200,rim=444,radius=level=>230+(level-1)*45;
const gap=.07,scale=1.02;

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
 const nodes=rows.map(c=>`<a class="mapNode" href="#component/${c.id}" data-id="${c.id}" data-family="${c.category}" tabindex="-1" aria-label="${esc(c.name)}. ${esc(groups.get(c.category).title)}. Determinism is ${levels[c.level-1][0]}.">
   <path class="mapStem" d="M-8 0H${base-radius(c.level)}"/><circle r="7"/>
   <g class="mapMark" transform="translate(-21 -21)">${glyph(c.icon,42)}</g></a>`).join('');
 return `<svg id="mapSvg" viewBox="-500 -500 1000 1000" role="group" aria-label="Map of ${rows.length} ${rows[0]?.members?'groups':'components'}. Each one sits in its category, with agent judgment nearer the centre and code at the rim. Lines flow toward build dependencies.">
  <defs id="mapFlow"></defs>
  <circle class="mapGuide mapBase" r="${base}"/>${rings}<g id="mapSectors"></g>
  <g id="mapLinks">${paths}</g><g id="mapNodes">${nodes}</g></svg>
  <div class="mapScale" role="group" aria-label="Filter by determinism"><span>Determinism</span>
   <svg class="scaleArrow" viewBox="0 0 16 180" aria-hidden="true" preserveAspectRatio="none"><path d="M8 0 16 17 12.4 16 8.7 180H7.3L3.6 16 0 17Z" fill="currentColor"/></svg>
   ${buttons}</div>
  <span id="mapName" aria-hidden="true" hidden></span>
  <div id="mapTip" role="tooltip" hidden></div>`;
}

export function arrange({rows,groups,nodes,paths,at,esc},selected){
 const extra=selected ? .29 : 0,step=(TAU-scale-gap*(groups.size-1)-extra)/rows.length;
 let angle=-Math.PI/2+scale/2,art='';
 for(const group of groups.values()){
  const start=angle;
  for(const c of rows.filter(c=>c.category===group.id)){
   const slot=step+(c.id===selected?extra:0),a=angle+slot/2;
   const [x,y]=polar(radius(c.level),a),el=nodes.get(c.id);
   at.set(c.id,{x,y,anchor:polar(base-6,a)});
   el.setAttribute('transform',`translate(${n(x)} ${n(y)})`);
   if(c.members)el.querySelector('.mapStem').setAttribute('d',`M-8 0H${base-radius(c.level)}`);
   el.querySelector('.mapStem').setAttribute('transform',`rotate(${n(a*360/TAU)})`);
   angle+=slot;
  }
  art+=sector(group,start,angle,esc);
  angle+=gap;
 }
 document.querySelector('#mapSectors').innerHTML=art;
 for(const path of paths){
  const [ax,ay]=at.get(path.dataset.from).anchor,[bx,by]=at.get(path.dataset.to).anchor;
  path.setAttribute('d',`M${n(ax)} ${n(ay)}Q0 0 ${n(bx)} ${n(by)}`);
 }
}
