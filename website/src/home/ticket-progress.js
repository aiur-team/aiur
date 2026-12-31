import {clamp} from './yard-motion.js';
import {inputIcons} from './projects.js';
import {actions,prompts,stages} from './journeys.js';

const $=s=>document.querySelector(s);

// Each link owns one icon, its reserved caption space and its share of the
// station's progress. Seeking can reveal a whole row in a single frame.
export function ticketProgress({story,input,stations,byId,glyph,esc}){
 const list=$('#routeStops'),total=$('#ticketProgress'),meter=total.firstElementChild;
 const percent=$('#ticketPercent'),legend=$('#ticketBeat');
 const icon=glyph(inputIcons[input],18);
 $('#promptType').innerHTML=icon+prompts[input];
 $('#promptText').textContent='“'+(input===2?story.image:story.prompt)+'”';
 list.innerHTML=stations.map((c,k)=>{
  const i=story.steps.findIndex(s=>s.station===k);
  const label=glyph(c.icon,36)+'<span>'+esc(actions[k])+'</span>';
  if(i<0)return `<li class="bypass"><span class="stepName">${label}</span><span>Skipped</span></li>`;
  const step=story.steps[i];
  return `<li data-family="${c.category}">
   <button type="button" class="stepName" data-step="${i}" aria-label="Go to ${esc(stages[k])}. ${esc(actions[k])}">${label}</button>
   <div class="ticketParts">${Object.entries(step.parts).map(([id,size])=>{
    const part=byId.get(id);
    return `<a href="#component/${esc(id)}" data-part="${id}" aria-label="${esc(part.name)}" style="flex-grow:${size}">
      <span class="partCaption" aria-hidden="true">${glyph(part.icon,17)}<span class="partLabel">${esc(part.name)}</span></span>
      <span class="partTrack"><span></span></span></a>`;
   }).join('')}</div>
   <span class="sr" role="progressbar" aria-label="${esc(stages[k])}" aria-valuenow="0"></span>
  </li>`;
 }).join('');
 const rows=Array.from(list.querySelectorAll('li[data-family]'),row=>{
  // Keep cumulative weights whole so the final segment always reaches 100%.
  let size=0;
  const segments=Array.from(row.querySelectorAll('a'),link=>{
   const start=size,width=Number(link.style.flexGrow);
   size+=width;
   return {link,start,width,fill:link.querySelector('.partTrack span')};
  });
  return {row,button:row.querySelector('button'),bar:row.querySelector('[role=progressbar]'),segments,size};
 });
 let shown;
 function update(i,fraction,progress,done){
  const delivered=done?1:Math.min(progress,.99);
  const n=Math.floor(delivered*100);
  if(percent.textContent!==n+'%'){
   total.setAttribute('aria-valuenow',n);
   percent.textContent=n+'%';
  }
  meter.style.transform=`scaleX(${delivered})`;
  const selected=done?-1:i;
  if(shown!==selected){
   shown=selected;
   legend.dataset.family=done?'ship':rows[i].row.dataset.family;
   const station=story.steps[i].station;
   legend.innerHTML=done?glyph('check',18)+'Delivered':
    glyph(stations[station].icon,17)+`<span>Step ${i+1} of ${rows.length}</span> <b>${esc(stages[station])}</b>`;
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
   const position=part*item.size;
   segments.forEach(({link,fill,start,width},p)=>{
    const v=clamp((position-start)/width);
    const now=active&&position>=start&&(position<start+width||p===segments.length-1);
    link.classList.toggle('past',v>=1);
    link.classList.toggle('now',now);
    fill.style.transform=`scaleX(${v})`;
   });
  });
 }
 return {update,icon};
}
