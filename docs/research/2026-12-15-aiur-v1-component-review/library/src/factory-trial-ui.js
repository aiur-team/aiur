import {trial,worksheet,analyze} from './factory-trial.js';

const seconds=ms=>ms===null?'—':(ms/1000).toLocaleString('en-US',{maximumFractionDigits:2})+' s';
const amount=n=>n===null?'—':Math.round(n).toLocaleString('en-US');
export function mountTrial(root,data,esc,download){
 const title=ticket=>esc(data.tickets.find(t=>t.id===ticket).title);
 const width=trial.participants.length;
 const first=width*trial.specimens.length;
 const assignments=first*trial.repeats;
 const details=(name,text)=>`<p><b>${esc(name)}</b> · ${esc(text)}</p>`;
 root.innerHTML=`<div class="ftTitle"><div><span class="ftKicker">${trial.id} · Experiments · Proposed</span>
  <h2>Same spec, five ways to build it</h2></div><a href="https://aiur.team/#compare">Compare features</a></div>
  <p>Build two small V1 components from scratch. Give every team a clean starter and the same hidden checks. Include the direct agent to see what each factory adds.</p>
  <div class="ftTasks">${trial.specimens.map(s=>`<div>
   <div class="ftTitle"><a href="#build-order/${s.ticket}">${s.ticket} · ${title(s.ticket)}</a><span class="ftKicker">${s.language}</span></div>
   <p>${esc(s.spec.split('. ')[0])}.</p><details><summary>Spec, tests and first use</summary>
    <p>${esc(s.spec.slice(s.spec.indexOf('. ')+2))}</p>${details('Verify',s.checks)}${details('Use in V1',s.use)}</details></div>`).join('')}</div>
  <p>Start after BO-01 can run the same model and effort under the agreed limits. The pilot takes ${first} builds. Keep the protocol fixed for ${trial.repeats} rounds, ${assignments} builds total. This is a small study. No work starts here.</p>
  <div class="ftMore">
   <details><summary>Entry points and measurement rules</summary>${trial.participants.map(p=>details(p.name,p.entry)).join('')}${trial.protocol.map(([k,v])=>details(k,v)).join('')}<p>${esc(trial.evidence)}</p>
   <div class="rlRefs"><a href="#guide/benchmark">Decision rule</a><a href="#design/experiments">Experiment design</a><a href="#design/analytics">Analytics</a></div></details>
   <details><summary>How to record results</summary>
    <p>Export a trial kit, pin the controls and record the randomized order in your run log. Give each participant only its task spec and starter. Keep assignments, checks and other outputs private.</p>
    <p>Fill each run once with pass, failed, timeout or stopped. Leave unfinished slots pending. Record elapsed and active human milliseconds, retries, a unique receipt ID and exact token counts. Use null for missing counts. Keep retries in the original run. Strip personal data and credentials.</p>
    <p>Open the completed JSON here to calculate the table. Results stay in this tab until you reload or leave Build Order. The preview checks structure and caps. Verify pinned inputs, time stamps and test evidence against the receipts before using results.</p></details>
  </div>
  <div class="ftTitle"><h3>Trial results</h3><div class="boTools">
   <button type="button" id="ftExport">Export trial kit</button>
   <button type="button" id="ftLoad">Open results</button><input type="file" hidden accept=".json,application/json" id="ftFile" aria-label="Trial results JSON">
  </div></div>
  <div class="ftTabs" role="group" aria-label="Component results">${trial.specimens.map((s,i)=>`<button type="button" data-specimen="${i}" aria-pressed="${i===0}">${title(s.ticket)}</button>`).join('')}</div>
  <p id="ftError" role="alert"></p><div id="ftScore" aria-live="polite"></div>`;
 const get=id=>root.querySelector('#'+id);
 const tabs=root.querySelectorAll('[data-specimen]');
 let scores=analyze(worksheet()),current=0;
 function draw(){
  const s=scores[current],n=s.complete;
  for(const b of tabs)b.setAttribute('aria-pressed',String(Number(b.dataset.specimen)===current));
  const headers=['Approach','Passes','Median time','Tokens / pass','All tokens','Retries','Human time'];
  get('ftScore').innerHTML=`<p>${s.recorded?s.recorded+' of '+width*trial.repeats+' results loaded':'Awaiting results'} · ${n} complete rounds · ${s.paired} rounds passed by all five</p>
    <table aria-label="${title(s.ticket)} results"><thead><tr>${headers.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead>
    <tbody>${s.rows.map(r=>`<tr><th scope="row">${r.name}</th>${[n?r.passes+' / '+n:'—',seconds(r.time),amount(r.tokens),amount(r.total),n?r.retries:'—',n?seconds(r.human):'—'].map((v,i)=>`<td data-label="${headers[i+1]}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p>Time uses rounds where all five passed. Other columns use every complete round, including failed attempts. A dash means unavailable.${n&&!s.metered?' Token comparison withheld because a count is missing.':''}</p>`;
 }
 for(const b of tabs)b.onclick=()=>{current=Number(b.dataset.specimen);draw()};
 get('ftExport').onclick=()=>download('aiur-factory-trial.json',JSON.stringify(worksheet(),null,2),'application/json');
 const picker=get('ftFile');
 get('ftLoad').onclick=()=>picker.click();
 picker.onchange=async()=>{
  const file=picker.files[0];if(!file)return;
  picker.value='';get('ftError').textContent='';
  try{
   if(file.size>1_000_000)throw Error('Choose a worksheet under 1 MB.');
   scores=analyze(JSON.parse(await file.text()));
  }catch(error){
   scores=analyze(worksheet());get('ftError').textContent=error instanceof SyntaxError?'Choose a valid JSON worksheet.':error.message;
  }
  draw();
 };
 draw();
}
