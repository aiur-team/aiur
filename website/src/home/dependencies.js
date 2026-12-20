import {needs} from './needs.js';

// The same directed build graph drives the arcs, the preview and the pinned article.
// Arrows point from the component that needs something to its prerequisite.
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
   const limit=compact?(directions.out.length&&directions.in.length?2:5):Infinity;
   const hidden=items.length-limit;
   const shown=items.slice(0,limit).map(c=>{
    const label=glyph(c.icon,16)+esc(c.name);
    return compact?`<span data-family="${c.category}">${label}</span>`
     :`<a href="#component/${c.id}" data-family="${c.category}">${label}</a>`;
   }).join('');
   return `<div data-direction="${key}"><dt><span aria-hidden="true">${key==='out'?'→':'←'}</span> ${key==='out'?'Needs':'Needed by'}</dt>
    <dd>${shown}${hidden>0?`<small>+${hidden} more</small>`:''}</dd></div>`;
  }).join('');
  if(!sections)return compact?'':'<p class="noEdges">No direct build dependencies.</p>';
  return `<dl class="edgeList" aria-label="Build dependencies">${sections}</dl>`;
 }
 return {pairs,links,render};
}
