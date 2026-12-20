import {needs} from './needs.js';

// The same directed build graph drives the arcs, the preview and the pinned article.
// The gradient flows from the component that needs something to its prerequisite.
export function dependencies({byId,esc,glyph}){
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
   // Keep both directions visible even at a hub such as Shared Contracts.
   const limit=compact?5:Infinity;
   const hidden=items.length-limit;
   const shown=items.slice(0,limit).map(c=>{
    const label=glyph(c.icon,16)+esc(c.name);
    return compact?`<tr><td><span data-family="${c.category}">${label}</span></td></tr>`
     :`<a href="#component/${c.id}" data-family="${c.category}">${label}</a>`;
   }).join('');
   const name=key==='out'?'Dependencies':'Dependents';
   if(compact)return `<table data-direction="${key}"><caption>${name}</caption><tbody>${shown}${hidden>0?`<tr><td><small>+${hidden} more</small></td></tr>`:''}</tbody></table>`;
   return `<div data-direction="${key}"><dt>${name}</dt><dd>${shown}</dd></div>`;
  }).join('');
  if(!sections)return compact?'':'<p class="noEdges">No direct build dependencies.</p>';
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
