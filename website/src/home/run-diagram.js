// Keep one branch per outcome. Endpoints stay visible without motion.
export function runDiagram([input,agent,room,app,progress,...outputs],glyph,esc){
 const label=([icon,text],size)=>glyph(icon,size)+`<span>${esc(text)}</span>`;
 const straight='M0 60H100';
 const wires=(side,paths)=>`<div class="runWire ${side}" aria-hidden="true">
  <svg viewBox="0 0 100 120" preserveAspectRatio="none">${paths.map(d=>
   `<path d="${d}" pathLength="100"/><path class="flow" d="${d}" pathLength="100"/>`).join('')}</svg>
  ${paths.map(()=>'<i class="tip"></i>').join('')}</div>`;
 return `<div class="runDiagram" role="img" aria-label="A prompt goes to an agent in a workspace. Your app receives progress events and can reconnect to the same run or request cancellation. The run record separates output, summary and exit status.">
   <div class="runCaller">${label(app,18)}</div>
   ${wires('up',['M50 120V0'])}
   <div class="runEvents">${label(progress,16)}</div>
   <div class="runInput">${label(input,28)}</div>
   ${wires('task',[straight])}
   <div class="runRoom">
    ${label(agent,36)}
    <div>${label(room,15)}</div>
   </div>
   ${wires('finish',['M0 60H27Q40 60 40 50V30Q40 20 53 20H100',straight,
     'M0 60H27Q40 60 40 70V90Q40 100 53 100H100'])}
   <ul class="runResults">${outputs.map(item=>`<li>${label(item,19)}</li>`).join('')}</ul>
  </div>`;
}
