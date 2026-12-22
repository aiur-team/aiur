// One operation map drives the arcs, popover and card. The gradient flows
// from the caller to the component that supplies the capability.
export function dependencies({byId,esc,glyph,needs,via}){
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
    const link=via.get(key==='out'?id+'/'+c.id:c.id+'/'+id);
    const target=key==='out'?link.supplier:link.consumer;
    const hint=` title="${esc(link.reason)}" aria-description="${esc(link.reason)}"`;
    const label=glyph(c.icon,16)+esc(c.name);
    return compact?`<tr><td><span data-family="${c.category}">${label}</span></td></tr>`
     :`<a href="#component/${target}" data-family="${c.category}"${hint}>${label}</a>`;
   }).join('');
   const name=key==='in'?'Dependents':id==='donate'?'Planned connections':'Dependencies';
   if(compact)return `<table data-direction="${key}"><caption>${name}</caption><tbody>${shown}</tbody></table>`;
   return `<div data-direction="${key}"><dt>${name}</dt><dd>${shown}</dd></div>`;
  }).join('');
  if(compact)return `<div class="edgeTables">${sections}</div>`;
  return `<dl class="edgeList" aria-label="Example component relationships">${sections}</dl>`;
 }
 return {pairs,links,render};
}

// The anchors sit on one circle, so a gradient moving along their chord
// travels from the requesting end of the quadratic curve to the capability it uses.
export function flowGradient(path,at,key,move){
 const [x,y]=at.get(path.dataset.from).anchor,[u,v]=at.get(path.dataset.to).anchor;
 return lineGradient(x,y,u,v,key,path.classList.contains('out')?'out':'in',move);
}

// Used by both the component map and the responsive sequence diagrams.
export function lineGradient(x,y,u,v,key,direction,move){
 const moving=move?`<animateTransform attributeName="gradientTransform" type="translate"
  from="0 0" to="${u-x} ${v-y}" dur="1.65s" repeatCount="indefinite"/>`:'';
 return `<linearGradient id="${key}" class="${direction}"
   gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="${x}" y1="${y}" x2="${u}" y2="${v}">
   <stop stop-color="currentColor" stop-opacity=".38"/>
   <stop offset=".35" stop-color="currentColor" stop-opacity=".48"/>
   <stop offset=".84" stop-color="currentColor"/>
   <stop offset="1" stop-color="currentColor" stop-opacity="${move ? .38 : 1}"/>
   ${moving}
  </linearGradient>`;
}
