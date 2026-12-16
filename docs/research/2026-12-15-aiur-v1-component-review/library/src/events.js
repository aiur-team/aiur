const examples=[
 ['CI finishes on another machine',[
  ['Test result','Read the check or status for the current commit from GitHub. For a result that never reaches GitHub, accept an explicit completion from the authorized test host. Identify the run and attempt so a real rerun still counts.'],
  ['Message Bus','Tell matching subscribers one test finished. A late report for an older commit stays attached to that commit.'],
  ['PR Evidence Check','Compare all required results with the current head. One green test cannot clear the entire PR.'],
  ['Triggers','If the verdict changes, resume the waiting work once. Update the dashboard quietly. No agent is needed to relay a passing test.']
 ]],
 ['A ticket comment is edited',[
  ['Repository Events','A webhook reports a comment. The catch-up poll finds the same comment revision. Use one record for both. A later edit has a new revision.'],
  ['Message Bus','Notify the ticket’s subscribers once for each distinct revision.'],
  ['Message Delivery','If the worker needs the change, deliver it on its existing session at the right time. Keep private text out of unrelated channels.']
 ]],
 ['A reviewer requests changes',[
  ['Repository Events','Match review and thread IDs to the PR and current revision. Reconcile the updated discussion.'],
  ['Review Policy','Check which findings require action and who should act. A thread update alone does not authorize a merge.'],
  ['Triggers','Route one task to the existing owner. Start another worker only when ownership and policy allow it. An optional Khala summary links back to the source.']
 ]],
 ['An agent reports progress',[
  ['Message Bus','Publish one progress event. A TUI and dashboard can observe it without running an agent.'],
  ['Shared Chat backend','For an opted-in channel, map the event to a short update with its original ID. Keep routine progress quiet. Do not echo the update back to its source.']
 ]],
 ['One agent asks another for help',[
  ['Message Delivery','Check whether the recipient can be reached natively. Use one direct route, or an authorized Khala channel when direct contact is unavailable. The factory bus is optional.'],
  ['Recipient','A queued message may still arrive. Wait for an explicit reply before treating the task as accepted. Verify ownership separately if the reply commits work.']
 ]]
];
export const eventUnits=new Set(['group-chat','event-journal','repository-mirror','event-listeners','group-triggers','message-delivery','khala-backend','khala-frontend','pr-evidence-check','agent-runner','incident-alerts']);
export function eventView(d,route,icon){
 const owners=[
 ['repository-mirror','Repository Events','Read comments, reviews and checks. Use one conversion for webhooks and polling. A consumer can supply a callback directly.'],
 ['event-journal','Message Bus','Publish and subscribe. A listener can be a function. Retain only streams that promise replay.'],
 ['group-triggers','Triggers','Decide whether an event or a timer should start work. Check the action record before waking anyone.'],
 ['message-delivery','Message Delivery','Decide when a particular agent should receive a message and how to confirm it. Reuse Khala’s listening rules.'],
 ['group-chat','Shared Chat','Own channels, membership and conversation history. Share selected summaries with a channel through the existing mapper.']
 ];
 const b=d.base,k=d.kh;
 const sources=[
 ['Live and replayed topics',b+'website/docs-app/concepts/message-bus.md#L36-L49'],
 ['Duplicate event definitions',b+'src/lib/aiur/events/github_webhook/triples.ex#L4-L12'],
 ['Webhook recovery',b+'website/docs-app/apis/github-webhooks.md#L3-L18'],
 ['Triggers',b+'src/lib/aiur/agent_triggers.ex#L61-L86'],
 ['Checks and statuses',b+'src/lib/aiur/events/github_ci_poller.ex#L1-L9'],
 ['External CI incident #8098','https://github.com/aiur-team/aiur/issues/8098'],
 ['Aiur’s pinned rules',b+'src/lib/aiur/listener/spec.ex#L1-L5'],
 ['Khala wake rules',k+'packages/listener/README.md#L1-L18'],
 ['Current forwarding',k+'docs/integrations/aiur-channel-events.md#L70-L82'],
 ['Automatic forwarding proposal',k+'docs/integrations/aiur-channel-events.md#L125-L147']
 ];
 return '<section id="events" class="changeSet eventView"><div class="changeTitle">'+icon('messages',21)+'<h2>Messages and events</h2></div>'+
 '<p>Keep the Message Bus and Khala independent. A subscription selects events. A trigger can start work. Listener Settings decide when an agent hears a selected message. A direct conversation needs neither a bus nor a factory.</p>'+
 '<div class="caseStudy"><label class="routePicker">Trace a proposed example<span class="select"><select id="eventCase">'+examples.map(([s],i)=>'<option value="'+i+'">'+s+'</option>').join('')+'</select>'+icon('down',16)+'</span></label><ol id="trace" aria-live="polite"></ol></div>'+
 '<div class="wrap"><a class="chosen" href="#consolidation/listening">Compare listening modes</a></div><h3>Who owns each decision?</h3><dl>'+owners.map(([id,n,t])=>'<div><dt>'+route(id,n)+'</dt><dd>'+t+'</dd></div>').join('')+'</dl>'+
 '<details id="evidence"><summary>Evidence and first changes</summary>'+
 '<p><strong>Consolidate GitHub event construction first.</strong> Webhook and polling paths build equivalent records in separate places. They already share comment deduplication. Keep both inputs. A documented restart lost 9 of 100 webhook deliveries. Comments, PR updates and CI events are live today, so recovery needs a fresh source read.</p>'+
 '<p><strong>Reuse the Khala contract.</strong> Aiur reads a pinned copy of Khala’s listener specification. Test one delivery decision against both clients. Khala already maps Aiur events for explicit forwarding from a joined session. Automatic forwarding still needs an authorized sender. Keep it opt-in, send summaries and never infer a work claim or approval from chat.</p>'+
 '<p><strong>Test one action across machines.</strong> Match the source, project, subject and revision or run attempt. Give each intended effect its own rule and target. Duplicate observations should produce one action per target. An uncertain outcome needs a check before a retry. A new run at the same commit still counts.</p>'+
 '<p><strong>Verify external CI separately.</strong> GitHub checks and commit statuses are supported inputs. A dedicated CircleCI integration is unverified. In one consumer project, repeated checks for an external result caused unnecessary wakes in issue #8098. Prefer a completion event from the test host.</p>'+
 '<div class="wrap">'+sources.map(([label,url])=>'<a class="source" href="'+url+'" target="_blank" rel="noopener">'+label+'</a>').join('')+'</div></details></section>';
}
export function bindTrace(){
 const s=document.getElementById('eventCase');
 s.onchange=()=>{document.getElementById('trace').innerHTML=examples[+s.value][1].map(([a,t])=>'<li><strong>'+a+'</strong><p>'+t+'</p></li>').join('')};
 s.onchange();
}

// Catalog preview only. Show the pinned Khala outcomes, without a second wake algorithm.
export const listenerUnits=new Set(['message-delivery','group-runner','provider-adapters','notification-rules','attention-inbox','group-chat','khala-backend','khala-frontend','event-journal','group-triggers']);
const sender = row => (row.from_agent?'Agent':'Human')+(row.addressed?' · direct mention':' · general message');
export function listenerRows(policy,mode,canWake){
 return policy.wakeCases.filter(x=>x.mode===mode).map(x=>({
  label:sender(x),
  result:!x.wakes?'No wake':!canWake?'Manual read · wake unavailable':mode==='async'?'Ping only':'Wake for delivery'
 }));
}
export function listenerView(p,route,icon,esc){
 const select=(id,label,choices,initial)=>'<label>'+label+'<span class="select"><select id="'+id+'">'+choices.map(([v,n])=>'<option value="'+esc(v)+'"'+(v===initial?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select>'+icon('down',16)+'</span></label>';
 const modes=Object.keys(p.modes).map(m=>[m,m[0].toUpperCase()+m.slice(1)]);
 const sources=Object.values(p.refs).map(([name,url])=>'<a class="source" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(name)+'</a>').join('');
 const owner=(id,label,rule)=>'<div><dt>'+route(id,label)+'</dt><dd>'+esc(rule)+'</dd></div>';
 return '<section class="changeSet eventView" id="listening"><div class="changeTitle">'+icon('sliders',21)+'<h2>Listener settings and inbox</h2></div>'+
  '<p>'+esc(p.overview)+'</p>'+
  '<div class="caseStudy"><div class="mini">Preview · one idle agent</div><h3>Which messages wake the agent?</h3>'+
  '<div class="listenerFields">'+select('listenerMode','Listening mode',modes,'async')+
  select('listenerSupport','Session support',[['wake','Can wake'],['pull','Manual reads only']],'wake')+'</div>'+
  '<div aria-live="polite" aria-atomic="true"><p id="listenerHint"></p><dl id="listenerResult"></dl></div>'+
  '<p class="caption">Based on Khala’s wake cases. The two session profiles are examples. A wake leaves read status unconfirmed.</p></div>'+
  '<h3>What exists today</h3><p>'+esc(p.current)+'</p>'+
  '<h3>Proposed responsibilities</h3><dl>'+
  owner(p.owner,'Message Delivery',p.settings)+owner(p.adapter,'Provider Adapters',p.provider)+
  owner(p.device,'Notification Rules','Choose device alerts and quiet hours independently. Muting a phone leaves all agent modes unchanged.')+
  owner(p.inbox,'Attention Inbox',p.inboxProposal)+'</dl>'+
  '<p>'+esc(p.preview)+'</p>'+
  '<div class="wrap"><a class="chosen" href="#build-order/BO-50">Message Delivery ticket</a><a class="source" href="#build-order/BO-36">Inbox proposal</a></div>'+
  '<details><summary>Provider checks and sources</summary><p>'+esc(p.proof)+'</p><div class="wrap">'+sources+'</div></details></section>';
}
export function bindListener(p){
 const mode=document.getElementById('listenerMode'), support=document.getElementById('listenerSupport');
 function update(){
  const wake=support.value==='wake';
  document.getElementById('listenerHint').textContent=(!wake&&mode.value!=='mute'?'This session cannot wake. Messages wait for a manual read. Requested rule · ':'')+p.modes[mode.value];
  document.getElementById('listenerResult').replaceChildren(...listenerRows(p,mode.value,wake).map(row=>{
   const el=document.createElement('div'),name=document.createElement('dt'),value=document.createElement('dd');
   name.textContent=row.label;value.textContent=row.result;el.append(name,value);return el;
  }));
 }
 mode.onchange=support.onchange=update;update();
}
