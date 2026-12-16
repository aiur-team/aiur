import {invocation} from './home/trials.js';
// Design preview only. No live component calls or application credentials.
const name=x=>x.proposedName||x.name;
const joinNames=xs=>xs.map(name).join(', ');
function slots(policy,esc){
 return '<ul>'+Object.entries(policy.slots).map(([slot,purpose])=>'<li><strong>'+esc(slot)+'</strong> · '+esc(purpose)+'</li>').join('')+'</ul>';
}
export function standaloneNote(x,d,esc){
 if(d.internal.includes(x.id))return '';
 const policy=d.dashboardPolicy;
 const host=x.id===policy.owner?'<section class="bodySec"><h3>Dashboard slots</h3>'+slots(policy,esc)+'<p>'+esc(policy.failures)+'</p><h3>Test the boundary</h3><p>'+esc(policy.test)+'</p></section>':'';
 const h=d.standalone.hosts.find(t=>t.component===x.id);
 const client=h?'<section class="bodySec"><h3>One, several or all</h3><p>'+esc(h.hint)+'</p><p>'+esc(d.standalone.composition.test)+'</p></section>':'';
 const m=x.mcp;
 const tools=(x.operations||[]).flatMap(op=>op.bindings.mcp?[op.bindings.mcp]:[]);
 const slot=m?'<section class="bodySec"><h3>MCP · '+esc(d.mcpPolicy.routes[m.route])+'</h3><p>'+esc(m.note)+'</p>'+tools.map(t=>'<p>Proposed tool <code>'+esc(t)+'</code></p>').join('')+'<div class="wrap"><a class="chosen" href="#design/mcp">MCP access</a><a class="chosen" href="#design/mcp-map">All decisions</a></div></section>':'';
 return (x.operations?'<section class="bodySec"><h3>Operation and interfaces</h3>'+x.operations.map(op=>'<p><code>'+esc(op.id)+'</code> · '+esc(op.purpose)+'</p><p>'+esc(op.current)+'</p><p>'+esc(op.move)+'</p><div class="wrap"><a class="chosen" href="#design/operations/'+esc(op.id)+'">Trace the dependencies</a></div>').join('')+'</section>':'')+slot+host+client+'<section class="bodySec"><h3>Use with your agent</h3><p>'+esc(d.standalone.rule)+'</p><div class="wrap"><a class="chosen" href="#guide/standalone/'+x.id+'">Build a request</a><a class="source" href="#design/interfaces">Interface design</a><a class="source" href="#design/distribution">Package support</a><small>Proposed · Untested</small></div></section>';
}
export function standaloneGuide({d,block,p,line,details,refs,esc}){
 const s=d.standalone;
 const policy=d.dashboardPolicy;
 return block(5,'Use one component or combine a few',
 p(esc(s.principle))+
 refs(['MCP without a CLI','#design/mcp'],['Try one, several or all','#design/interfaces'],['Packages and dependencies','#design/distribution'],['Automation spectrum','#spectrum'])+
 '<div class="compose"><div class="mini">Draft a request</div>'+
 '<div class="paths" id="recipes">'+s.examples.map((r,i)=>'<button type="button" data-recipe="'+i+'">'+esc(r.label)+'</button>').join('')+'</div>'+
 '<div class="composeFields"><label>Show it in<select id="destination">'+s.hosts.map((h,i)=>'<option value="'+i+'">'+esc(h.label)+'</option>').join('')+'</select></label>'+
 '<label>Add a component or package<select id="addUnit"></select></label></div>'+
 '<div class="wrap" id="pickedUnits" aria-label="Selected components"></div>'+
 '<label>What should the agent do?<textarea id="intentText" rows="3" placeholder="Describe the outcome you want."></textarea></label>'+
 '<div class="copyRow"><button type="button" id="copyRequest" class="primary">Copy request</button><span id="requestCount" aria-live="polite"></span></div>'+
 '<details><summary>Read the full request</summary><p id="handoffText"></p></details>'+
 '<div class="viewProof" aria-live="polite"><strong id="viewTarget"></strong><p id="viewHint"></p><p id="viewTest"></p></div></div>'+
 p('This planner drafts a prompt. It does not connect accounts or execute components. The routes are V1 proposals. Verify that a tool actually ships before relying on it.')+
 '<h3>Each component ships its own optional UI</h3>'+
 p(esc(policy.component))+
 p(esc(policy.host))+
 details('How dashboard slots and embeds work',
 slots(policy,esc)+p(esc(policy.embed))+p(esc(policy.failures))+
 line('Try it.',esc(policy.test))+
 refs(['Dashboard','#components/dashboard'],['UI Kit','#components/ui-kit'],['Build Order Renderer','#components/build-order-renderer'],['Request Widget','#components/request-widget']))+
 '<h3>What every interface must preserve</h3>'+
 p(esc(s.rule))+
 line('A shared experience.','Use the same labels, ordering, defaults, explanations, error states and next actions. Offer a small, independently embeddable view for a visual task. Allow native text, mobile layouts and host themes. A command-line tool can offer a concise result without a new screen.')+
 line('A portable result.','Give the next client the same operation ID, revision, timestamp and evidence. A generated view reads that result or calls the owning component. Keep rules and durable decisions out of generated page code. No dashboard session is required for an individual tool.')+
 details('What if the view has fewer permissions?',
 line('Live.','An approved connection can verify current data and each permitted action. Recheck authority and revision at submission. Show the confirmed result or a clearly unresolved outcome.')+
 line('Snapshot.','A dated result can support browsing, sorting and inspection. Label its scope and age. Never imply live status or show a working submit control on disconnected data.')+
 line('Agent handoff.','When an operation is unavailable in the view, offer a short request back to an authorized agent. Include the intended action and a safe reference. The agent rechecks permissions and the current revision. A handoff is still pending until an actual receipt comes back.')+
 line('Unavailable.','Respect an explicit denial. Never use a bridge to bypass it. Check who can see the result before sharing. Keep secrets and private source data out of shared views. A partial experience must be labeled as such.'))+
 details('Where this belongs in the existing library',
 p('The same skill content should be discoverable by each supported client, with only installation and tool bindings specific to each host. Use the fastest supported native route. A local library, CLI or authorized connector can expose the operation. MCP is optional.')+
 p('The Artifact Bridge only helps when the task requires access to an existing artifact.')+
 refs(['Skill Directory','#components/group-discovery'],['Shared Contracts','#components/shared-contracts'],['Capability Routing','#components/capability-routing'],['UI Kit','#components/ui-kit'],['Component Tests','#components/group-testing']))+
 details('What earns a compatibility claim?',
 '<ol>'+s.tests.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ol>'+
 p('Publish the version, tested host, supported actions and last verified date per operation. Count an interface as equivalent only for the behavior it demonstrated. A screenshot, a passing import or a successful agent invocation alone is insufficient.')+
 refs(['Benchmark method','#guide/benchmark'],['Ownership audit','#consolidation/owners'],['V1 plan','#consolidation/v1']))+
 refs(['Claude skills','https://code.claude.com/docs/en/skills'],['Codex skills','https://developers.openai.com/codex/skills/'],['Claude Artifacts','https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them'],['ChatGPT Sites','https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites']));
}
export function makeRequest(host,selected,goal){
 const routes=[...new Set(selected.map(invocation))].join(', ');
 return [goal.trim(),'Present this in '+host.where+'. Use only the requested Aiur capabilities ('+joinNames(selected)+') and their required dependencies. I should be able to stay in this interface. '+host.hint,
 'Check which tools actually ship and which are authorized. Suggested skill routes ('+routes+') are discovery hints. Resolve the exact operation before acting. A skill may cover multiple operations. Prefer equivalent native features. If unavailable, explain the gap and offer the smallest usable alternative. Do not install anything or start the wider factory without asking.',
 'Keep the same source, status, choices and evidence across views. Label snapshots with time and scope. If a live action needs a handoff, offer a request I can send back to an authorized agent. Respect access denials. Keep this private. Confirm with me before external changes or sharing. Only report success after verification.'].join('\n\n');
}
export function bindStandalone({d,plan,lookup,$,notify,esc}){
 const {examples,hosts}=d.standalone;
 const target=$('#destination'),add=$('#addUnit'),goal=$('#intentText'),copy=$('#copyRequest'),units=$('#pickedUnits'),text=$('#handoffText');
 const publicItems=plan.list.slice().sort((a,b)=>name(a).localeCompare(name(b)));
 const home=x=>plan.owner.get(x.id)?.id||x.id;
 const choices=publicItems.flatMap(x=>x.shipSeparately?x.members:[x]);
 const label=x=>plan.owner.get(x.id)?.shipSeparately?name(plan.owner.get(x.id))+' · '+(x.id==='build-order'?'Planner':x.id==='request-service'?'Service':x.id==='request-widget'?'Widget':name(x)):name(x);
 const buttons=[...$('#recipes').querySelectorAll('button')];
 let chosen=[],active=-1,edited=false;
 function changeSelection(){
  active=-1;
  if(!edited)goal.value=chosen.map(x=>x.short).join(' ');
  draw();
 }
 function update(){
  const host=hosts[+target.value];
  const ready=chosen.length&&goal.value.trim();
  copy.disabled=!ready;
  text.textContent=ready?makeRequest(host,chosen,goal.value):'Choose a component and describe the result you want.';
  const count=new Set(chosen.map(home)).size;
  $('#requestCount').textContent=count+' component'+(count===1?'':'s')+(chosen.length>count?' · '+chosen.length+' selections':'');
  $('#viewTarget').textContent=host.label+' · Proposed behavior';
  $('#viewHint').textContent=host.hint;
  $('#viewTest').textContent=active<0?d.standalone.rule:examples[active].proof;
  for(const b of buttons)b.setAttribute('aria-pressed',String(+b.dataset.recipe===active));
 }
 function draw(){
  units.innerHTML=chosen.map(x=>'<button type="button" class="chosen" data-drop="'+x.id+'" aria-label="Remove '+esc(name(x))+'">'+esc(name(x))+'<span aria-hidden="true">×</span></button>').join('');
  const remain=choices.filter(x=>!chosen.some(y=>y.id===x.id||(!plan.owner.get(x.id)?.shipSeparately&&home(y)===x.id)));
  add.innerHTML='<option value="">'+(remain.length?'Choose another tool…':'All selected')+'</option>'+remain.map(x=>'<option value="'+x.id+'">'+esc(label(x))+'</option>').join('');
  add.disabled=!remain.length;
  update();
 }
 function recipe(i){
  const preferred=hosts.findIndex(h=>h.label===examples[i].host);
  if(preferred!==-1)target.value=String(preferred);
  active=i;edited=false;chosen=examples[i].ids.map(k=>lookup.get(k));goal.value=examples[i].goal;draw();
 }
 const id=location.hash.split('/')[2],unit=lookup.get(id);
 if(unit&&publicItems.some(x=>x.id===home(unit))){
  chosen=unit.shipSeparately?[...unit.members]:[unit];goal.value=unit.short;draw();
 }else recipe(id==='mcp-pilot'?examples.findIndex(r=>r.host==='MCP'):0);
 for(const b of buttons)b.onclick=()=>recipe(+b.dataset.recipe);
 add.onchange=()=>{if(!add.value)return;chosen.push(lookup.get(add.value));changeSelection()};
 units.onclick=e=>{const b=e.target.closest('[data-drop]');if(!b)return;chosen=chosen.filter(x=>x.id!==b.dataset.drop);changeSelection();add.focus({preventScroll:true})};
 target.onchange=update;
 goal.oninput=()=>{edited=true;active=-1;update()};
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(text.textContent);notify('Request copied')}catch{window.prompt('Copy this request',text.textContent)}};
}
