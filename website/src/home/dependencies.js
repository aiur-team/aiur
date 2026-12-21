import {needs as buildInputs} from './needs.js';

// The same directed build graph drives the arcs, the preview and the pinned article.
// The gradient flows from the component that needs something to its prerequisite.
export function dependencies({byId,esc,glyph,needs=buildInputs,via}){
 const pairs=Object.entries(needs).flatMap(([from,list])=>list.map(to=>[from,to]))
   .filter(([from,to])=>byId.has(from)&&byId.has(to));
 const links=new Map([...byId.keys()].map(id=>[id,{out:[],in:[]}]));
 for(const [a,b] of pairs){
  links.get(a).out.push(byId.get(b));
  links.get(b).in.push(byId.get(a));
 }
 for(const row of links.values())for(const group of Object.values(row)){
  group.sort((a,b)=>a.name.localeCompare(b.name));
 }
 function render(id,compact=false){
  const directions=links.get(id);
  const sections=['out','in'].map(key=>{
   const items=directions[key];
   if(!items.length)return '';
   const shown=items.map(c=>{
    const matches=via?.get(key==='out'?id+'/'+c.id:c.id+'/'+id);
    const target=matches?.[0][key==='out'?1:0]??c;
    const why=matches?.map(([a,b])=>a.name+' uses '+b.name).join('. ');
    const hint=why?` title="${esc(why)}" aria-description="${esc(why)}"`:'';
    const label=glyph(c.icon,16)+esc(c.name);
    return compact?`<tr><td><span data-family="${c.category}">${label}</span></td></tr>`
     :`<a href="#component/${target.id}" data-family="${c.category}"${hint}>${label}</a>`;
   }).join('');
   const name=!via?(key==='out'?'Dependencies':'Dependents'):(key==='out'?'Build inputs':'Used to build');
   if(compact)return `<table data-direction="${key}"><caption>${name}</caption><tbody>${shown}</tbody></table>`;
   return `<div data-direction="${key}"><dt>${name}</dt><dd>${shown}</dd></div>`;
  }).join('');
  if(!sections){
   if(compact)return '';
   const note=id==='group-testing'?'Project-wide checks are omitted from the map.':'No outside build inputs.';
   return `<p class="noEdges">${via?note:'No direct build dependencies.'}</p>`;
  }
  if(compact)return `<div class="edgeTables">${sections}</div>`;
  const count=directions.out.length+directions.in.length;
  const graph=`<dl class="edgeList" aria-label="Build dependencies">${sections}</dl>`;
  return count<=6?graph:`<details class="moreEdges"><summary>Build connections (${count})</summary>${graph}</details>`;
 }
 return {pairs,links,render};
}

// The anchors sit on one circle, so a gradient moving along their chord
// travels from the requesting end of the quadratic curve to its prerequisite.
export function flowGradient(path,at,key,move){
 const [x,y]=at.get(path.dataset.from).anchor,[u,v]=at.get(path.dataset.to).anchor;
 const moving=move?`<animateTransform attributeName="gradientTransform" type="translate"
  from="0 0" to="${u-x} ${v-y}" dur="1.65s" repeatCount="indefinite"/>`:'';
 return `<linearGradient id="${key}" class="${path.classList.contains('out')?'out':'in'}"
   gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="${x}" y1="${y}" x2="${u}" y2="${v}">
   <stop stop-color="currentColor" stop-opacity=".38"/>
   <stop offset=".35" stop-color="currentColor" stop-opacity=".48"/>
   <stop offset=".84" stop-color="currentColor"/>
   <stop offset="1" stop-color="currentColor" stop-opacity="${move ? .38 : 1}"/>
   ${moving}
  </linearGradient>`;
}
