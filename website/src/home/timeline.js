import {station} from './station.js';
import {tickets,journey,phases} from './fleet.js';
// A close-up of the same production line. The ticket passes behind the housings
// and in front of the scanner. Its event is a signal, not a second ticket.
function conveyor(accent,n){
 const fanBank=station(0,0,'#60d9fb','test');
 const output=station(0,0,accent,'output');
 return `<div class="ticketScene" aria-hidden="true">
  <svg viewBox="0 0 960 177" fill="none" stroke-linejoin="round" stroke-linecap="round" focusable="false">
   <defs>
    <linearGradient id="line-scan" x2="0" y2="1">
     <stop stop-color="${accent}" stop-opacity=".07"/><stop offset="1" stop-color="${accent}" stop-opacity=".63"/>
    </linearGradient>
    <linearGradient id="line-ticket" x2="0" y2="1">
     <stop stop-color="#fff4b8"/><stop offset="1" stop-color="#ffbf52"/>
    </linearGradient>
   </defs>
   <g transform="translate(480 0)">
    <ellipse cy="136" rx="432" ry="26" fill="#041120" opacity=".35"/>
    <!-- Trunking and the back half of the reader. -->
    <path d="M-350 66H-212Q-203 66-203 57V46Q-203 37-194 37H194Q203 37 203 46V57Q203 66 212 66H350" stroke="#142541" stroke-width="10"/>
    <path d="M-350 66H-212Q-203 66-203 57V46Q-203 37-194 37H194Q203 37 203 46V57Q203 66 212 66H350" stroke="#486d95" stroke-width="5"/>
    <path d="M-140 37H140" stroke="${accent}" stroke-width="4" stroke-dasharray="8 32" class="tl-data"/>
    <path d="M-72 117V42H72V117" stroke="#0b192f" stroke-width="21"/>
    <path d="M-72 117V42H72V117" stroke="url(#fm-steel)" stroke-width="15"/>
    <path d="M-72 61V83M72 61V83" stroke="url(#fm-warn)" stroke-width="11"/>
    <rect x="-80" y="17" width="160" height="34" rx="7" fill="#31537a" stroke="#07162b" stroke-width="3"/>
    <path d="M-77 25L-67 16H67L77 25Z" fill="#7897bd"/>
    <rect x="-67" y="29" width="134" height="19" rx="4" fill="#0b1b33" stroke="#597aa4"/>
    <path d="M-55 38H55" stroke="#3e5b80" stroke-width="5" stroke-dasharray="9 5"/>
    <path d="M-55 38H55" stroke="${accent}" stroke-width="5" stroke-dasharray="9 5" class="tl-read"/>
    <!-- Belt housing, tread and hazard stripe. -->
    <path d="M-370 100V132H370V100Z" fill="#1d3857" stroke="#09192e" stroke-width="3"/>
    <path d="M-362 90H362L379 119H-379Z" fill="#0c1b30" stroke="#7797b8" stroke-width="3"/>
    <path d="M-360 105H360" stroke="#344f70" stroke-width="21" stroke-dasharray="11 3" class="tl-belt" stroke-linecap="butt"/>
    <path d="M-350 126H350" stroke="#58759c" stroke-width="4" stroke-dasharray="2 16"/>
    ${[-244,-102,102,244].map(x=>`<g transform="translate(${x} 123)"><rect x="-13" width="26" height="22" rx="3" fill="#102138" stroke="#09152c" stroke-width="2"/><rect x="-10" y="2" width="20" height="5" fill="#6b86a6"/><rect x="-8" y="9" width="16" height="8" fill="url(#fm-warn)"/></g>`).join('')}
    <path d="M-308 99l6 6-6 6m108-12 6 6-6 6m90-12 6 6-6 6m204-12 6 6-6 6m90-12 6 6-6 6m108-12 6 6-6 6" stroke="#a8cced" stroke-width="3"/>
    <!-- Die-cut paper ticket riding a low steel pallet. -->
    <g class="tl-ticket">
     <rect x="-58" y="101" width="116" height="11" rx="4" fill="#102640" stroke="#7da3c9" stroke-width="2"/>
     <path d="M-46 57H46Q52 57 52 63V72a8 8 0 0 0 0 16V96Q52 102 46 102H-46Q-52 102-52 96V88a8 8 0 0 0 0-16V63Q-52 57-46 57Z" fill="url(#line-ticket)" stroke="#5d3c1c" stroke-width="2.5"/>
     <path d="M-32 61V98" stroke="#905526" stroke-width="2" stroke-dasharray="3 4"/>
     <text x="5" y="89" font-family="var(--mono)" font-size="26" font-weight="700" text-anchor="middle" fill="#392409">#${n}</text>
    </g>
    <g class="tl-beam">
     <path d="M-42 49H42L62 108H-62Z" fill="url(#line-scan)"/>
     <path d="M-57 106H57" stroke="${accent}" stroke-width="3"/>
     <path d="M0 51V103" stroke="#dcffff" stroke-width="3" class="tl-sweep"/>
    </g>
    <g class="tl-source"><g transform="translate(0 105)">${fanBank}</g></g>
    <g class="tl-destination"><g transform="translate(0 105)">${output}</g></g>
   </g>
  </svg>
 </div>`;
}

export function timeline({byId,open,glyph}){
 const $=s=>document.querySelector(s);
 const demo=$('#demo'),frame=$('#frame'),lanes=$('#lanes'),play=$('#play');
 const choices=[...demo.querySelectorAll('[data-scenario]')];
 const quiet=()=>document.body.classList.contains('quiet')||matchMedia('(prefers-reduced-motion: reduce)').matches;
 let runs=tickets(),focus=0,running=!quiet(),inView=false,last=0,timer;
 const selected=()=>runs[focus],done=t=>t.i===t.events.length-1,completed=()=>runs.every(done);
 const stageColors=['#70e8cb','#76bdff','#76bdff','#b59aff','#6bdeff','#70e8cb'];
 const headers=phases.map((p,i)=>`<button data-phase="${i}" title="Jump to ${p}" aria-label="Jump to ${p}">${p}</button>`).join('');
 lanes.innerHTML=`<div class="fleetGrid phases"><span>Ticket</span>${headers}<span>Active</span></div>`+
  runs.map((t,i)=>`<button class="fleetGrid lane" data-row="${i}" aria-pressed="false">
   <span class="issue"><em>#${t.n}</em><span>${t.title}</span></span>
   ${phases.map(()=>'<span class="rail"><i></i></span>').join('')}
   <span class="agentName"></span></button>`).join('');
 const rows=[...lanes.querySelectorAll('.lane')],headings=[...lanes.querySelectorAll('button[data-phase]')];
 function lane(t,j){
  const {phase,actor,state}=t.events[t.i],b=rows[j];
  b.setAttribute('aria-pressed',String(j===focus));
  b.setAttribute('aria-label',`Follow ticket ${t.n}, ${t.title}. ${state}, ${actor}`);
  b.querySelector('.agentName').textContent=actor;
  b.dataset.tint=state==='Rework'?'attention':done(t)?'done':phase;
  b.querySelectorAll('.rail').forEach((bar,k)=>{
   bar.classList.toggle('past',k<phase||done(t));bar.classList.toggle('active',k===phase&&!done(t));
   bar.title=phases[k]+(k===phase?' · '+state:'');
   const active=k===phase&&!done(t),start=t.events.findIndex(e=>e.phase===k);
   const count=t.events.filter(e=>e.phase===k).length;
   bar.style.setProperty('--progress',active?(t.i-start+.23)*100/count+'%':'100%');
  });
 }
 const part=(name,id)=>`<button data-component="${id}" aria-label="${name}, ${byId.get(id).name}">${glyph(byId.get(id).icon,23)}<span><small>${name}</small><strong>${byId.get(id).name}</strong></span></button>`;
 function render(){
  const t=selected(),step=t.events[t.i],before=t.events[t.i-1]?.state||'Queued';
  runs.forEach(lane);
  headings.forEach((b,i)=>b.setAttribute('aria-pressed',String(step.phase===i)));
  choices.forEach(b=>b.setAttribute('aria-pressed',String(t.rework===(b.dataset.scenario==='revise'))));
  $('#focusTitle').innerHTML=`<h3><span>#${t.n}</span> ${t.title}</h3><div>${t.worker} builds · ${t.reviewer} reviews</div>`;
  const tint=step.state==='Rework'?'#ffb651':stageColors[step.phase];
  frame.dataset.tint=rows[focus].dataset.tint;
  const log=t.events.slice(Math.max(0,t.i-2),t.i+1).map((e,i,group)=>{
   const position=t.i+1-group.length+i;
   return `<li><button data-jump="${position}" aria-current="${position===t.i?'step':'false'}"><span>${String(position+1).padStart(2,'0')}</span>${e.line}</button></li>`;
  }).join('');
  frame.style.setProperty('--line-cycle',t.delay+'ms');
  frame.innerHTML=`<div class="ticketLine">
    ${conveyor(tint,t.n)}
    <div class="lineLabels">
     ${part('Emits',step.source)}
     ${part('Routes','event-journal')}
     ${part('Listens',step.target)}
    </div>
    <code class="eventTopic">${step.topic.replaceAll('.','.<wbr>')}</code>
   </div>
   <div class="trace">
    <div class="stateChange"><span>${before}</span>${glyph('chevron-right',17)}<strong>${step.state}</strong></div>
    <p>${step.why}</p>
    <div class="logHead">${glyph('command-line',17)}Event log <span>${t.i+1} / ${t.events.length}</span></div>
    <ol class="history">${log}</ol>
   </div>`;
  frame.classList.toggle('tl-rest',done(t)||quiet());
  $('#prev').disabled=t.i===0;$('#next').disabled=done(t);
  if(!running)$('#stepStatus').textContent=`Ticket ${t.n}. ${step.state}. ${step.line}`;
 }
 function updatePlay(){
  clearInterval(timer);timer=null;
  const animate=running&&inView&&!document.hidden;
  demo.classList.toggle('is-playing',animate);
  frame.classList.toggle('tl-paused',!animate);
  if(!running)frame.classList.add('tl-rest');
  else if(!done(selected())&&!quiet())frame.classList.remove('tl-rest');
  play.innerHTML=running?glyph('pause',18)+'Pause':completed()?glyph('arrow-path',17)+'Replay':glyph('play',18)+'Play';
  if(!animate)return;
  last=performance.now();
  timer=setInterval(()=>{
   const now=performance.now(),delta=Math.min(now-last,500);last=now;
   runs.forEach((t,j)=>{
    if(done(t))return;
    t.elapsed+=delta;
    if(t.elapsed>=t.delay){
     t.elapsed-=t.delay;t.i++;
     if(j===focus)render();else lane(t,j);
    }
   });
   if(completed())pause();
  },100);
 }
 function pause(){running=false;updatePlay()}
 function seek(index){
  const t=selected();t.i=Math.max(0,Math.min(index,t.events.length-1));t.elapsed=0;
  pause();render();
 }
 function reset(start){
  runs=tickets();focus=0;
  // Begin the focus ticket at the claim. Other examples illustrate ongoing work.
  selected().i=0;runs[3].i=4;
  running=start;render();updatePlay();
 }
 lanes.onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.row!==undefined){
   focus=Number(b.dataset.row);
   if(running)selected().elapsed=0;
   render();updatePlay();
  }else seek(selected().events.findIndex(s=>s.phase===Number(b.dataset.phase)));
 };
 frame.onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.component){pause();open(b.dataset.component)}
  else if(b.dataset.jump!==undefined){seek(+b.dataset.jump);frame.querySelector('[aria-current=step]').focus({preventScroll:true})}
 };
 choices.forEach(b=>b.onclick=()=>{
  const t=selected();t.rework=b.dataset.scenario==='revise';t.events=journey(t);
  seek(5);
 });
 $('#watch').onclick=()=>reset(true);
 $('#reset').onclick=()=>reset(false);
 play.onclick=()=>{
  if(completed()){reset(true);return}
  if(running){pause();return}
  if(done(selected()))focus=runs.findIndex(t=>!done(t));
  running=true;render();updatePlay();
 };
 $('#prev').onclick=()=>seek(selected().i-1);
 $('#next').onclick=()=>seek(selected().i+1);
 document.addEventListener('visibilitychange',updatePlay);
 $('#motion').addEventListener('click',()=>{running=!quiet()&&!completed();updatePlay()});
 matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',e=>{if(e.matches)pause()});
 document.addEventListener('focusin',e=>{
  if(!(e.target instanceof Element))return;
  if(e.target.closest('dialog')||e.target.closest('#frame button')&&e.target.matches(':focus-visible'))pause();
 });
 new IntersectionObserver(([v])=>{inView=v.isIntersecting&&v.intersectionRatio>=.18;updatePlay()},{threshold:[0,.18]}).observe(demo);
 render();updatePlay();
}
