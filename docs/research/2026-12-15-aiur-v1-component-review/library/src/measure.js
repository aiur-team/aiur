// Read-only planning examples. No telemetry, study writes or background jobs.
import {trialLink} from './home/factories.js';
const rows=(items,esc)=>'<dl class="ifRows">'+items.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>';
const detail=(name,body)=>'<details class="ifMore"><summary>'+name+'</summary>'+body+'</details>';
function sources(section,esc){
 return detail('Research and source evidence',section.findings.map(([name,description,refs])=>'<h3>'+esc(name)+'</h3><p>'+esc(description)+'</p><div class="wrap">'+refs.map(([label,url])=>'<a class="source" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(label)+'</a>').join('')+'</div>').join(''));
}
export const metricList=plan=>plan.list.flatMap(owner=>(owner.measures||[]).map(metric=>({...metric,owner})));
const options=(items,esc)=>items.map(([key,label])=>'<option value="'+esc(key)+'">'+esc(label)+'</option>').join('');
const heading=text=>'<h3>'+text+'</h3>';
const buttons=(id,items)=>'<div class="ifSwitch" id="'+id+'">'+items.map((label,i)=>'<button type="button" aria-pressed="'+(i===0)+'">'+label+'</button>').join('')+'</div>';
export function measureSections(d,plan,esc){
 const {analytics:a,experiments:e,improve:i}=d.measurement;
 const metrics=metricList(plan),recipe=d.recipes.find(r=>r.id===i.ticket.recipe);
 const demo='<div class="ifDemo"><div class="mini">Proposed metric contributions</div><div class="mcFields"><label>Measure<select id="measurePick">'+options(metrics.map(m=>[m.id,m.id.split('/')[1].replaceAll('_',' ')]),esc)+'</select></label><label>Interface<select id="measureClient">'+options([['panel','Dashboard'],['cli','CLI'],['mcp','MCP'],['tui','TUI'],['direct','Rust or Node'],['web','Web API']],esc)+'</select></label></div><div id="measureOutput" aria-live="polite"></div></div>';
 const study='<div class="ifDemo" id="studyDemo"><div class="mini">Study preview · read only</div>'+buttons('studyModes',['Before / after','A/B/C','Canary'])+'<div id="studyOutput" aria-live="polite">'+studyView(0)+'</div></div>';
 const checkpoint='<div class="ifDemo"><div class="mini">Sample checkpoint · ticket usage</div>'+buttons('reviewStages',['Find','Investigate','Verify'])+'<div id="reviewOutput" aria-live="polite">'+checkpointView(0)+'</div></div>';
 const brief='<div class="wrap"><a class="chosen" href="#build-order/'+i.ticket.parent+'">'+i.ticket.id+' · Workflow Packs</a><a class="source" href="#guide/release">Aiur release checks</a></div>';
 return [
 ['analytics','Analytics','chart',a.title,[a.intro],[['Analytics ticket','#build-order/BO-33'],['Trace a read','#design/operations/usage.ticket'],['Experiments','#design/experiments'],['Visual review','#design/dashboard-review']],['group-delivery','group-telemetry','group-usage','shared-contracts'],demo+heading('The shared measurement contract')+rows(a.rows,esc)+detail('Collection, cost and retention',rows(a.efficiency,esc))+sources(a,esc)],
 ['experiments','Experiments','branch',e.title,[e.intro],[['Experiments ticket','#build-order/BO-05'],['Factory trial',trialLink],['Benchmarks','#guide/benchmark'],['Meta-improve','#design/meta-improve'],['Analytics','#design/analytics']],['group-experiments','experiment-statistics','group-build-order','release-manager'],study+heading('From a baseline to a rollout')+rows(e.rows,esc)+detail('State, interfaces and decisions',rows(e.state,esc))+sources(e,esc)],
 ['meta-improve','Meta-improve','pulse',i.title,[i.intro],[['Workflow examples','https://aiur.team/?workflow=meta-improve#example'],['Experiment design','#design/experiments'],['NUC findings','#design/field-notes']],['workflow-packs','group-triggers','incident-alerts','group-testing'],brief+checkpoint+heading('How Aiur uses this during its own development')+rows(i.bootstrap,esc)+detail('Reusable checkpoint procedure',rows(i.rows,esc))+detail('Try one read-only checkpoint','<p id="improvePrompt">'+esc(recipe.prompt)+'</p><div class="wrap"><button type="button" class="chosen" id="copyImprove">Copy prompt</button></div>')+sources(i,esc)]
 ];
}
export function metricView(metric,client,esc){
 const {id,version,entity,unit,rule,owner}=metric;
 const label={panel:'Embed a scoped panel with a link to the contributing work.',cli:'Print a compact answer or the typed result as JSON.',mcp:'Allow a scoped read only. Limit dimensions, time range and row count.',direct:'Open saved observations and call the typed reader offline.',tui:'Show a compact row with coverage and a keyboard shortcut to inspect the sample.',web:'Check the caller and project grant. Preserve the result shape and effective window.'}[client];
 return '<div class="measureKey"><code>'+esc(id)+' · v'+version+'</code><span>'+esc(unit)+' per '+esc(entity)+'</span></div><p>'+esc(rule)+'</p><div class="measureRoute"><a class="chosen" href="#components/'+owner.id+'">'+esc(owner.proposedName||owner.name)+'</a><span>Definition owner</span></div><p class="reading"><code>analytics.query</code> · '+esc(label)+' Return the same units, scope, freshness and missing data.</p>';
}
function bars(values,max){
 return '<div class="studyBars">'+values.map(([label,n,extra])=>'<div><span>'+label+'</span><span class="studyTrack"><i style="width:'+n*100/max+'%"></i></span><b>'+n+extra+'</b></div>').join('')+'</div>';
}
export function studyView(mode){
 if(mode===0)return '<h3>Did simplification reduce turnaround?</h3><p class="reading">Aiur #8716 · historical interim report · creation to final merge</p>'+bars([['Before',207,' tickets'],['After',22,' tickets']],207)+'<p>70 before and 3 after were still open. The report’s planned sample was 148 per group. Its inputs were joined by hand and the windows had different lengths.</p><div class="measureNote"><b>Inconclusive</b><p>These bars show sample sizes. The size and direction of the change remain unknown. Recheck the pinned inputs and gather comparable follow-up.</p></div>';
 if(mode===1)return '<h3>Which setup gets more work verified?</h3><p class="reading">Illustrative data · 20 requests per build · 60-minute deadline</p>'+bars([['A · Cold',16,' / 20'],['B · Warm repo',19,' / 20'],['C · Warm build',14,' / 20']],20)+'<p>All three use the same base revision. B and C share the repository snapshot. Only C uses prebuilt files. Its successful runs finish fastest, but six requests miss the deadline.</p><div class="measureNote"><b>Keep testing B</b><p>Three more requests finished on time than in A. These small samples are descriptive. Check quality, cost and the planned comparisons before choosing a winner.</p></div>';
 return '<h3>Should we expand the rollout?</h3><p class="reading">Illustrative data · one approved test gateway · unchanged control pool</p>'+bars([['Assigned to B',10,' requests'],['Served by B',8,' requests']],10)+'<p>Two requests still used the previous build. Preserve all ten assignments and inspect the version receipts. Dropping the two would hide a rollout problem.</p><div class="measureNote"><b>Hold expansion</b><p>Resolve the mismatch before comparing results. Release Manager verifies the target. Only approved policy or a recorded decision can change the deployment.</p></div>';
}
export function checkpointView(mode){
 const stages=[
 ['A correction goes missing','The producer fixture changes input tokens from 120,000 to 130,000. A replay with numeric cost retained the first value. Track one finding against the ticket projection. The number of affected live tickets is unknown.','Search existing findings, issues and active branches. Attach the failing sample to its owner.'],
 ['Test two explanations','The ledger rejects a string cost before counting the row. Removing the cost isolates another problem. Two corrected totals still have the same event key, so the first one wins.','Propose a shared decimal format and a revision for replaceable totals. Keep immutable event deduplication. Add a test before patching.'],
 ['Verify the fix after release','Replay the old value, correction, duplicate and delayed original. Expect 130,000 once, with valid currency and coverage. Check the same ticket number in another repository.','Still open. No patch has shipped here. Require the live revision, adequate follow-up and consistent results across readers before closing.']
 ];
 const [title,desc,next]=stages[mode];return '<h3>'+title+'</h3><p>'+desc+'</p><div class="measureNote"><b>'+(mode===2?'Verification pending':'Next step')+'</b><p>'+next+'</p></div>';
}
export function bindMeasures(plan,esc,$){
 const metric=$('#measurePick'),client=$('#measureClient'),metrics=metricList(plan);
 metric.value='delivery-speed/creation_to_final_merge';
 function refresh(){ $('#measureOutput').innerHTML=metricView(metrics.find(m=>m.id===metric.value),client.value,esc) }
 metric.onchange=client.onchange=refresh;refresh();
 function switcher(id,dest,view){
  const all=[...$(id).querySelectorAll('button')];
  all.forEach((b,i)=>b.onclick=()=>{all.forEach(t=>t.setAttribute('aria-pressed',String(t===b)));$(dest).innerHTML=view(i)});
 }
 switcher('#studyModes','#studyOutput',studyView);
 switcher('#reviewStages','#reviewOutput',checkpointView);
 const copy=$('#copyImprove');
 copy.onclick=async()=>{try{await navigator.clipboard.writeText($('#improvePrompt').textContent);copy.textContent='Copied'}catch{copy.textContent='Select the prompt above to copy'}};
}
