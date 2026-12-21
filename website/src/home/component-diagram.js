import {glyph} from './glyphs.js';

const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const label=([icon,text],size)=>glyph(icon,size)+'<span>'+escape(text)+'</span>';

// Keep the branch ends aligned with the centers of the output rows at any width.
function wire(direction,count=1){
 const path=i=>{
  if(direction==='up')return 'M50 120V0';
  const y=(i+.5)*120/count;
  if(y===60)return 'M0 60H100';
  const bend=y<60?-10:10;
  return `M0 60H27Q40 60 40 ${60+bend}V${y-bend}Q40 ${y} 53 ${y}H100`;
 };
 const paths=Array.from({length:count},(_,i)=>path(i));
 return `<div class="flowWire ${direction}" aria-hidden="true">
  <svg viewBox="0 0 100 120" preserveAspectRatio="none">${paths.map(d=>
   `<path d="${d}" pathLength="100"/><path class="flow" d="${d}" pathLength="100"/>`).join('')}</svg>
  ${paths.map((_,i)=>`<i class="tip" style="top:${direction==='up'?0:(i+.5)*100/count}%"></i>`).join('')}</div>`;
}

// The same markup is rendered by VitePress and the homepage. Only draw a
// live signal when the component actually has a named recipient for it.
export function componentDiagram({diagram,icon,name}){
 const {input,center,work,signal,recipient,outputs}=diagram;
 const description=[name,'Input, '+input[1],center,
  work&&'Work, '+work[1],signal&&signal[1]+' to '+recipient[1],
  'Returns '+outputs.map(([,name])=>name).join(', ')].filter(Boolean).join('. ')+'.';
 const symbol=name==='Runner'||name==='Agent Runner'?'agent':icon;
 return `<div class="componentGraphic" role="img" aria-label="${escape(description)}">
  <div class="flowDiagram" style="--results:${outputs.length}">
   <div class="flowInput">${label(input,28)}</div>
   ${wire('input')}
   <div class="flowUnit">${label([symbol,center],33)}</div>
   ${work?`<div class="flowWire down" aria-hidden="true"></div>
    <div class="flowEnd below"><div class="flowWork">${label(work,16)}</div></div>`:''}
   ${signal?`<div class="flowEnd above"><div class="flowRecipient">${label(recipient,17)}</div></div>
    ${wire('up')}<div class="flowEnd channel"><div class="flowSignal">${label(signal,16)}</div></div>`:''}
   ${wire('finish',outputs.length)}
   <ul class="flowOutputs">${outputs.map(item=>`<li>${label(item,18)}</li>`).join('')}</ul>
  </div>
 </div>`;
}
