import {trial} from './factory-trial.js';
import {mountTrial} from './factory-trial-ui.js';
const src='https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/';
const kh='https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/';
const ogm='https://github.com/its-everdred/open-game-maker/blob/190bd81c601c26b7add35c3f3efc5e785b0d574c/';
const refs=entries=>'<div class="rlRefs">'+entries.map(([t,url])=>`<a href="${url}" target="_blank" rel="noopener">${t}</a>`).join('')+'</div>';
const pools=[
 ['compute','Machine time','Relative share of eligible worker time across the PC, NUC and any verified cloud routes.'],
 ['first','Subscription A','Share of this account’s weekly window across all machines.'],
 ['second','Subscription B','A separate account with its own reset and short-term limits.'],
 ['credit','Paid credits','Choose a weekly ceiling before dividing credits. Leave it at zero to keep this route off.']
];
export function split(value,total){
 const left=Math.round(value*total/100);
 return [left,total-left];
}
function budget(){
 return `<div class="rlBudget">
  <div><h2>Split resources by initiative</h2>
   <p>Planning example · Move each slider toward OGM or Aiur. No accounts are connected. Nothing is applied.</p>
   <div class="rlLegend"><b>Open Game Maker</b><b>Aiur V1</b></div>
   ${pools.map(([id,label,desc])=>`<div class="rlPool">
    <label for="pool-${id}">${label}</label>
    ${id==='credit'?'<label class="rlCap">Weekly cap in USD <input id="rlCap" type="number" min="0" step="1" value="0"></label>':''}
    <div class="rlRange"><strong></strong><input id="pool-${id}" type="range" step="1" min="0" max="100" value="50"><strong></strong></div>
    <p>${desc}</p></div>`).join('')}
    <div class="rlFooter"><button data-roll="reset">Reset example</button><button data-roll="save">Export draft split</button></div>
  </div>
  <div class="rlAside">
   <h3>What could run next?</h3>
   <p>Example with ten available worker-hours and two funded queues. The scheduler places work across eligible machines.</p>
   <label><input type="checkbox" id="rlIdle"> OGM has no ready work</label>
   <div id="rlSample" aria-live="polite"></div>
   <h3>Weekly limits</h3>
   <p>Each account has one allowance across hosts. Deduct usage, outside activity and outstanding reservations. Honor shorter windows and resets. Keep weekly shares protected when a machine is idle.</p>
   <p>A share is a target when the provider gives only estimates. Hold automatic starts that require an unverifiable hard limit. A subscription price is never a weekly spending limit.</p>
   <details><summary>Owners and safeguards</summary>
    <p>Configuration supplies defaults. Build Queue owns edits. Scheduler distributes worker time under Host Capacity limits. Quota Monitor and Usage Ledger supply evidence to Spend Limits, which reserves the allowance before launch.</p>
    <p>Require one reservation authority per account window. Unknown ownership, stale readings or a missed policy revision pause new shared spend. Smart mode can spend genuine surplus above the configured effort floor within the same initiative.</p>
    <p>Fleet View embeds the editor. Show requested and applied revisions, remaining allowance and actual service. Review the canvas in <a href="#design/build-slices">BO-48.1</a>.</p>
   </details>
   <details><summary>What exists today</summary>
   <p>The prototype shows effort shares. Current main shows account windows and documents the project weight as stored only. Weekly limits by initiative are a V1 proposal.</p>
   ${refs([['Allocation canvas',src+'docs/design/aiur-dashboard-prototype/vendored/project/Allocation.dc.html#L52-L78'],['Effort decision',src+'docs/research/product-decisions.md#L3-L9'],['Account meters',src+'src/priv/static/build-home/usage-render.js#L84-L100'],['Weight setting',src+'website/docs-app/reference/configuration-daemon.md#L484-L493'],['Subscription limits',src+'website/docs-app/concepts/headroom-dispatch.md#L153-L181']])}
   </details>
  </div>
 </div>`;
}
function kickoff(data,homes,review,esc){
 const decisions=data.tickets.map(t=>[t,review(homes.get(t.component))]);
 const touched=decisions.filter(([,r])=>r?.state&&r.state!=='Pending');
 const pending=decisions.find(([,r])=>!r||r.state==='Pending');
 const notes=decisions.filter(([,r])=>r?.note?.trim()).length;
 return `<div class="rlLaunch"><div class="rlReview"><div><h2>Before the first launch</h2><p>${touched.length} of ${decisions.length} local decisions · ${notes} notes · No launch approval</p></div>
   <a href="#components${pending?'/'+pending[0].component:''}">${pending?'Review '+esc(pending[0].title):'Review choices'}</a></div>
   <p>Export your notes from My review. Resolve changes, sign off on the component list and approve a separate rollout scope. The plan and its exports cannot start agents.</p>
   <ol>${data.protocols.map(([h,p])=>`<li><b>${esc(h)}</b><p>${esc(p)}</p></li>`).join('')}</ol>
   <details><summary>Walk through a ticket</summary>${data.transition_cases.map(([phase,action,owner])=>`<p><b>${esc(phase)} · ${esc(owner)}</b> ${esc(action)}</p>`).join('')}</details>
   <details><summary>Where to try V1 in Open Game Maker</summary>
   <p>Replay sanitized usage records through the existing OGM reader and BO-22 outside the billing transaction. Check identical totals, coverage, missing IDs and stale or wrong-repo results. Never call the budget reconciler in a shadow trial.</p>
   <p>Next, let one approved V1 worker handle one low-risk job while OGM owns its queue and merge. Transfer one writer at a time. Record the revision, before and after evidence, and rollback result. Keep the separate OGM product proposals out of this migration.</p>
   ${refs([['OGM usage reader',ogm+'services/api/src/budget/aiur-usage.ts#L49-L112'],['Usage fixtures',ogm+'services/api/test/budget/aiur-usage.test.ts#L170-L245'],['Review receipt tests',ogm+'services/api/test/review-rounds/aiur-delivery.test.ts#L5-L79']])}</details>
   <details><summary>What to verify on each destination</summary>
   <p>Probe the PC and NUC separately. For a hosted session, check what the provider allows before counting capacity. An active session may poll even if an idle one cannot wake. Khala can intentionally switch to async after inactivity. Preserve mute and verify the active login before reading missed messages.</p>
   ${refs([['Gateway receipts',src+'website/docs-app/reference/cli-gateways.md#L39-L86'],['Bus recovery',src+'website/docs-app/concepts/message-bus.md#L393-L407'],['Khala modes',kh+'docs/settings.md#L39-L49'],['Cloud wake support',kh+'packages/agent/README.md#L81-L98'],['Listener fixtures',kh+'packages/listener/README.md#L3-L36']])}</details>
   <div class="rlFooter"><a href="#consolidation/v1">Clean workspace plan</a><button data-roll="brief">Export kickoff brief</button></div>
 </div>`;
}
const download=(filename,text,type)=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
};
export function rolloutView(box,data,homes,review,esc){
 const find=s=>box.querySelector(s);
 const links=[{key:'',title:'All'},...data.rollout].map(s=>`<a data-stage="${s.key}" href="#build-order${s.key?'/'+s.tickets[0]+'/'+s.key:''}">${s.title}</a>`).join('');
 box.innerHTML=`<div class="rlStages" role="navigation" aria-label="V1 milestones">${links}</div>
 <section id="rlIntro"></section>
 <section class="rlPanel" hidden id="rlTrial" aria-label="Factory trial"></section><section class="rlPanel" hidden id="rlBudget">${budget()}</section><section class="rlPanel" hidden id="rlKickoff"></section>`;
 const controls=pools.map(([id])=>find('#pool-'+id)),cap=find('#rlCap'),idle=find('#rlIdle');
 function update(){
  const valid=Number.isSafeInteger(cap.valueAsNumber*10000)&&Number.isSafeInteger(cap.valueAsNumber)&&cap.valueAsNumber>=0&&cap.validity.valid;
  find('[data-roll=save]').disabled=!valid;
  const draft={status:'draft-only',projects:['OGM','Aiur V1'],machine_time_percent:null,weekly_percent:{},weekly_credit_ceiling_usd:valid?+cap.value:null,lend_idle_compute:true,lend_weekly_allowance:false};
  controls.forEach((el,i)=>{
   const v=+el.value,key=pools[i][0];
   el.style.setProperty('--split',v+'%');
   const part=split(v,100);
   el.previousElementSibling.textContent=part[0]+'%';
   el.nextElementSibling.textContent=part[1]+'%';
   el.setAttribute('aria-valuetext',part[0]+'% OGM, '+part[1]+'% Aiur');
   if(i)draft.weekly_percent[key]=part;else draft.machine_time_percent=part;
  });
  const [a,b]=split(+controls[0].value,100);
  const cash=split(+controls[3].value,valid?+cap.value*100:0);
  const fmt=x=>(x/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
  const canRun=controls.slice(1).some((c,i)=>i<2?+c.value<100:cash[1]>0);
  const ogmFunded=controls.slice(1).some((c,i)=>i<2?+c.value>0:cash[0]>0);
  const aTime=idle.checked||!ogmFunded?0:canRun?a:100;
  const bTime=canRun?100-aTime:0;
  find('#rlSample').innerHTML=`<div><b>OGM</b><b>${aTime/10} h</b></div><div><b>Aiur V1</b><b>${bTime/10} h</b></div>
    <p>${!canRun?'Aiur has no assigned provider allowance. Unfunded work waits.':!ogmFunded?'OGM has no assigned provider allowance. Its spare time goes to eligible Aiur tasks.':idle.checked?'Aiur can use spare machine time. OGM keeps its weekly provider allowance.':'Both queues have ready work. Their targets apply under contention.'}</p>
    <p>${!valid?'Enter a nonnegative whole dollar amount.':+cap.value?'Weekly credits · OGM '+fmt(cash[0])+' · Aiur '+fmt(cash[1]):'Paid credits are off.'}</p>`;
  return draft;
 }
 find('#rlBudget').oninput=update;update();
 box.addEventListener('click',e=>{
  const k=e.target.closest('[data-roll]')?.dataset.roll;
  if(k==='reset'){controls.forEach(c=>c.value='50');cap.value='0';idle.checked=false;update()}
  if(k==='save')download('aiur-allocation-draft.json',JSON.stringify(update(),null,2),'application/json');
  if(k==='brief'){
   const brief=['# Aiur V1 · Fleet kickoff draft',data.stage,'Review the exported notes separately. This brief does not authorize execution.','## '+trial.id+' · '+trial.title+'\n\n'+trial.question+' '+trial.acceptance+' '+trial.link,...data.protocols.map(([name,body])=>'## '+name+'\n\n'+body),...data.rollout.map(s=>'## '+s.title+'\n\n'+[s.goal,s.start,s.parallel,s.prove,s.fallback,'Pilot including prerequisites — '+s.pilot_with_dependencies.join(', '),'Proof including prerequisites — '+s.proof_with_dependencies.join(', ')].join('\n\n'))];
   download('aiur-fleet-kickoff.md',brief.join('\n\n'),'text/markdown');
  }
 });
 return function render(group){
  const stage=data.rollout.find(s=>s.key===group);
  const panel=location.hash.split('/')[3];
  const isTrial=location.hash===trial.link;
  find('#rlTrial').hidden=!isTrial;
  if(isTrial&&!find('#ftScore'))mountTrial(find('#rlTrial'),data,esc,download);
  const isBudget=panel==='budget',isKickoff=panel==='kickoff';
  for(const a of box.querySelectorAll('[data-stage]'))a.setAttribute('aria-current',String(a.dataset.stage===(stage?.key||'')));
  find('#rlBudget').hidden=!isBudget;find('#rlKickoff').hidden=!isKickoff;
  if(isKickoff)find('#rlKickoff').innerHTML=kickoff(data,homes,review,esc);
  const s=stage||data.rollout[0];
  const link=(id)=>`<a href="#build-order/${id}${s.tickets.includes(id)?'/'+s.key+'/focus':''}">${id} ${esc(data.tickets.find(t=>t.id===id).title)}</a>`;
  find('#rlIntro').innerHTML=`<div class="rlMessage"><div><strong>${esc(stage?s.goal:'Use V1 to build V1, one proven operation at a time.')}</strong>
    <p>${esc(stage?s.start:'Start with one supervised run. Keep OGM independent until V1 earns a place in its workflow.')}</p></div>
    <div class="rlActions"><a href="${isTrial?'#build-order/BO-05/handoff/focus':trial.link}">${isTrial?'Close trial':'Factory trial'}</a><a href="#build-order/BO-01/handoff/${isKickoff?'focus':'kickoff'}">${isKickoff?'Close kickoff':'Fleet kickoff'}</a><a href="#build-order/BO-29/allocation/${isBudget?'focus':'budget'}">${isBudget?'Close split':'Resource split'}</a></div>
   </div>
   ${stage?`<details class="rlDetails"><summary>First trial · ${s.pilot_with_dependencies.length===1?'1 independent ticket':s.pilot_with_dependencies.length+' tickets including prerequisites'}</summary>
   <div class="rlRefs">${s.pilot_with_dependencies.map(link).join('')}</div>
   <p><b>In parallel</b> ${esc(s.parallel)}</p><p><b>Proof</b> ${esc(s.prove)}</p><p><b>Fallback</b> ${esc(s.fallback)}</p>
   <details><summary>Proof scope · ${s.proof_with_dependencies.length} tickets</summary><div class="rlRefs">${s.proof_with_dependencies.map(link).join('')}</div></details></details>`:''}`;
  if(stage)find('[aria-current=true]')?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  return isKickoff||isBudget||isTrial;
 };
}
