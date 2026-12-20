import {clamp} from './yard-motion.js';
import {inputIcons} from './projects.js';
import {actions,prompts,stages} from './journeys.js';

const $=s=>document.querySelector(s);

// Keep every stage in the same place. Only expand the labels for the active
// row. A component's icon and name link to its guide even during playback.
export function ticketProgress({story,input,stations,byId,glyph,esc}){
 const list=$('#routeStops'),total=$('#ticketProgress'),meter=total.firstElementChild;
 const percent=$('#ticketPercent'),legend=$('#ticketBeat');
 const icon=glyph(inputIcons[input],18);
 $('#promptType').innerHTML=icon+prompts[input];
 $('#promptText').textContent='“'+(input===2?story.image:story.prompt)+'”';
 list.innerHTML=stations.map((c,k)=>{
  const i=story.steps.findIndex(s=>s.station===k);
  const label=glyph(c.icon,18)+esc(actions[k]);
  if(i<0)return `<li class="bypass"><span class="stepName">${label}</span><span>Skipped</span></li>`;
  const step=story.steps[i];
  return `<li data-family="${c.category}">
   <button type="button" class="stepName" data-step="${i}" aria-label="Go to ${esc(stages[k])}. ${esc(actions[k])}" title="${esc(step.text)}">${label}</button>
   <div class="ticketParts">${Object.entries(step.parts).map(([id,size])=>{
    const part=byId.get(id);
    return `<a href="${esc(part.spec)}" data-part="${id}" aria-label="${esc(part.name)}" title="${esc(part.name)}" style="flex-grow:${size}">
      ${glyph(part.icon,17)}<span class="partTrack"><span></span></span></a>`;
   }).join('')}</div>
   <span class="sr" role="progressbar" aria-label="${esc(stages[k])}" aria-valuenow="0"></span>
  </li>`;
 }).join('');
 const rows=Array.from(list.querySelectorAll('li[data-family]'),row=>{
  const parts=Array.from(row.querySelectorAll('a'));
  const size=parts.reduce((n,a)=>n+Number(a.style.flexGrow),0);
  let offset=0;
  const segments=parts.map(link=>{
   const start=offset,width=Number(link.style.flexGrow)/size;
   offset+=width;
   return {link,start,width,fill:link.querySelector('.partTrack span')};
  });
  return {row,button:row.querySelector('button'),bar:row.querySelector('[role=progressbar]'),segments};
 });
 let shown;
 function update(i,fraction,progress,done){
  const n=done?100:Math.min(99,Math.floor(progress*100));
  if(percent.textContent!==n+'%'){
   total.setAttribute('aria-valuenow',n);
   percent.textContent=n+'%';
  }
  meter.style.transform=`scaleX(${progress})`;
  const selected=done?-1:i;
  if(shown!==selected){
   shown=selected;
   legend.dataset.family=done?'ship':rows[i].row.dataset.family;
   legend.innerHTML=done?glyph('check',18)+'Delivered':rows[i].segments.map(({link})=>{
    const c=byId.get(link.dataset.part);
    return `<span>${glyph(c.icon,15)}${esc(c.name)}</span>`;
   }).join('');
  }
  rows.forEach((item,k)=>{
   const {row,button,bar,segments}=item;
   const part=k<i?1:k===i?fraction:0,active=k===selected;
   if(part===item.last&&active===item.active)return;
   if(active!==item.active){
    row.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','step');
    else button.removeAttribute('aria-current');
   }
   item.last=part;item.active=active;
   row.classList.toggle('complete',part===1);
   bar.setAttribute('aria-valuenow',Math.round(part*100));
   segments.forEach(({link,fill,start,width},p)=>{
    const v=clamp((part-start)/width);
    const now=active&&part>=start&&(part<start+width||p===segments.length-1);
    link.classList.toggle('past',v>=1);
    link.classList.toggle('now',now);
    if(active)legend.children[p].classList.toggle('now',now);
    fill.style.transform=`scaleX(${v})`;
   });
  });
 }
 return {update,icon};
}
