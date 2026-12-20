// A run works inside a chosen workspace. Its three outputs are distinct.
export function runDiagram([input,agent,room,...outputs],glyph,esc){
 const label=([icon,text],size)=>glyph(icon,size)+`<span>${esc(text)}</span>`;
 const path=d=>`<path d="${d}" pathLength="100"/><path class="flow" d="${d}" pathLength="100"/>`;
 const lines=routes=>`<svg aria-hidden="true" viewBox="0 0 100 120" preserveAspectRatio="none">
    ${routes.map(path).join('')}</svg>`;
 return `<div class="runDiagram" role="img" aria-label="A prompt goes to an agent in a chosen workspace. It emits events, a final answer and an exit record.">
   <div class="runInput">${label(input,29)}</div>
   ${lines(['M0 60H100'])}
   <div class="runRoom">
    <div>${label(agent,34)}</div>
    <div>${label(room,15)}</div>
   </div>
   ${lines(['M0 60H27Q40 60 40 50V30Q40 20 53 20H100','M0 60H100','M0 60H27Q40 60 40 70V90Q40 100 53 100H100'])}
   <ul class="runResults">${outputs.map(item=>`<li>${label(item,21)}</li>`).join('')}</ul>
  </div>`;
}
