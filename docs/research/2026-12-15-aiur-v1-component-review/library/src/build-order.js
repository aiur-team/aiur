import {rolloutView} from './rollout-ui.js';
import {makePlan} from './build-plan.js';
import {wire,graph,scopeSlice} from './build-graph.js';
import {STYLES} from './aiur-build-order/styles.js';

function focusTree(svg, id, left, right) {
 // Reflow the renderer’s existing cards around the selected ticket.
 // The full tree keeps the package’s wave and lane matrix.
 const columns=[left,[id],right].filter(c=>c.length);
 const rows=Math.max(...columns.map(c=>c.length));
 const h=rows*66+32,w=columns.length*214-12;
 const pos=new Map();
 svg.setAttribute('viewBox',`0 0 ${w} ${h}`);
 svg.querySelector('.aiur-bo-graph-lanes').remove();
 const headings=svg.querySelector('.aiur-bo-graph-waves');
 headings.replaceChildren();
 for(const [i,ids] of columns.entries()){
  const x=13+i*214;
  const heading=document.createElementNS(svg.namespaceURI,'text');
  heading.setAttribute('class','aiur-bo-graph-wave-label');
  heading.setAttribute('x',x);heading.setAttribute('y',20);
  heading.textContent=ids===left?'Requires':ids===right?'Unlocks':'Selected';
  headings.append(heading);
  for(const [j,key] of ids.entries()){
   const y=32+66*j+33*(rows-ids.length);
   pos.set(key,{x,y});
   svg.querySelector(`[data-ticket="${key}"]`).setAttribute('transform',`translate(${x} ${y})`);
  }
 }
 for(const edge of svg.querySelectorAll('.aiur-bo-graph-edge')){
  const {from,to}=edge.dataset;
  if(from!==id&&to!==id){edge.remove();continue}
  const a=pos.get(from),b=pos.get(to);
  const x=a.x,y=a.y+27,end=b.x+177,last=b.y+27;
  edge.querySelector('.aiur-bo-edge').setAttribute('d',`M${x} ${y} C${x-24} ${y} ${end+24} ${last} ${end} ${last}`);
  edge.querySelector('.aiur-bo-edge-head').setAttribute('d',`M${end+8} ${last-4} L${end} ${last} L${end+8} ${last+4} Z`);
 }
}

export function initBuild(catalog, esc, review){
 let showRollout;
 const data=makePlan(catalog), {tickets,critical_path,capstone}=data;
 const groups=new Map([...data.epics,...data.features,...data.rollout].map(g=>[g.key,g]));
 const groupKey=()=>{const g=location.hash.split('/')[2];return groups.has(g)?g:''};
 const inGroup=(t,key)=>!key||t.milestone===key||t.epic===key||t.feature===key;
 const groupOptions='<optgroup label="Rollout">'+data.rollout.map(s=>'<option value="'+s.key+'">'+s.title+'</option>').join('')+'</optgroup>'+data.epics.map(e=>'<optgroup label="'+esc(e.title)+'"><option value="'+e.key+'">Epic · '+esc(e.title)+'</option>'+e.features.map(key=>'<option value="'+key+'">Feature · '+esc(groups.get(key).title)+'</option>').join('')+'</optgroup>').join('');
 const by=new Map(tickets.map(t=>[t.id,t]));
 const homes=new Map(catalog.list.map(x=>[x.id,x]));
 const ticketFor=new Map(tickets.map(t=>[t.component,t]));
 const children=new Map(tickets.map(t=>[t.id,tickets.filter(u=>u.depends_on.includes(t.id)).map(u=>u.id)]));
 const profile=Array.from({length:Math.max(...tickets.map(x=>x.wave))},(_,i)=>tickets.filter(t=>t.wave===i+1));
 const size=profile.map(w=>w.length);
 const edges=tickets.reduce((n,t)=>n+t.depends_on.length,0);
 const laneNames=[...new Set(tickets.map(x=>x.lane))].sort();
 const gates=[...new Set(tickets.flatMap(t=>t.gates))];
 const delivery=new Set();
 function collect(ids,into,next){
  for(const id of ids)if(!into.has(id)){into.add(id);collect(next(id),into,next)}
 }
 collect(data.delivery_goals,delivery,id=>by.get(id).depends_on);
 const upstream=id=>by.get(id).depends_on;
 const research='https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/';
 const findings=research+'2026-12-15-aiur-improvements/';
 const evidence=[
  ['169 completed runs covering 95 tickets with the NUC driver',findings+'nuc-findings/codex-driver-runs.md#L11-L16'],
  ['2,009 budget holds and 202 failed wakeups after five attempts',findings+'nuc-findings/alerts.md#L87-L89'],
  ['10 of 24 flagged cases lacked a lookup of prior answers',research+'2026-12-06-duplicate-work/README.md#L8-L19'],
  ['91.6 of 168 hours with a red last completed main verdict',findings+'ogm-merge-bottleneck-report.md#L3'],
  ['460 repeated nudges on 65 already-merged review tickets',findings+'nuc-findings/incidents.md#L57-L64']
 ];
 const componentLink=x=>{
  const t=ticketFor.get(catalog.owner.get(x.id)?.id||x.id);
  return t?`<div class="wrap"><a class="chosen" href="#build-order/${t.id}">${icon('workflow',15)} Build Order · ${t.id} · Wave ${t.wave}</a></div>`:'';
 };
 const mobile=()=>matchMedia('(max-width: 800px)').matches;
 const pill=(n,title,suffix='')=>`<button data-wave="${n}" aria-pressed="false">${title}<b>${suffix}</b></button>`;
 const chips=ids=>ids.map(id=>`<a href="#build-order/${id}" class="boLink"><small>${id}</small>${esc(by.get(id).title)}</a>`).join('');
 const options=items=>items.map(n=>`<option>${esc(n)}</option>`).join('');
 let group='',query='',lane='',wave=0,scope='neighbors',selected=tickets[0],zoom=1,mode='tickets',container,filtered;
 const $=q=>container.querySelector(q);
 function mount(){
  container=document.getElementById('content');
  if(!document.getElementById('bo-native')){
   const css=document.createElement('style');css.id='bo-native';css.textContent=STYLES;document.head.append(css);
  }
  const deep=location.hash.split('/')[1];
  selected=by.get(deep)||tickets[0];mode=deep?'tree':'tickets';
  group=groupKey();
  if(group&&!inGroup(selected,group))selected=tickets.find(t=>inGroup(t,group));
  query='';lane='';wave=0;scope=group&&location.hash.split('/')[3]!=='focus'?'slice':'neighbors';
  container.innerHTML=`<div class="bo">
   <div class="boHead"><div><div class="boTitle"><h1>Build Order</h1><span class="boDraft">Draft</span></div>
    <p>${tickets.length} components · ${edges} dependencies · ${profile.length} waves</p></div>
    <div class="boTools"><a href="#research">${icon('search',16)} Research plan</a><button data-bo="notes" aria-expanded="false">${icon('book',16)} Plan notes</button><button data-bo="export">${icon('download',16)} Export plan</button></div></div>
   <div id="rlRoot"></div><section id="boNotes" hidden>
    <div><h3>Why this order</h3><p>Start with a recoverable handoff. Then use one coordinator to drive an adjustable ticket workflow. Prove machine and provider limits before automating placement across projects. Keep merge and release authority separate until each passes its own trial. Historical reports inform this order. They do not establish current performance.</p>
     <ul>${evidence.map(([label,url])=>`<li><a target="_blank" rel="noopener" href="${url}">${label} ↗</a></li>`).join('')}</ul></div>
    <div><h3>How to read the graph</h3><p>A wave is the earliest integration step based on prerequisites alone. Start isolated work with fixtures earlier. Independent releases can ship before the whole library is ready.</p>
     <p>${delivery.size} tickets cover the <button class="boText" data-bo="delivery">first supervised workflow</button>. The <button class="boText" data-bo="path">longest chain</button> covers full-library acceptance, including optional devices. It counts steps. There are no time estimates.</p>
     <p>Use complexity 1–2 for local changes, 3 for a new contract, 4 for cross-component uncertainty and 5 for full acceptance. The slot estimate ignores task duration and external gates.</p>
     <label>Available agents <input type="number" id="boSlots" min="1" max="${tickets.length}" value="2"></label><p id="boCapacity"></p></div>
    <div><h3>Before implementation</h3><p>These are draft tickets for review. No issues have been filed. Approve the component list, then verify ownership, contracts and acceptance in the V1 workspace. The separate OGM proposals remain outside this order.</p>
     <p>${esc(data.grouping)}</p><p>${esc(data.rules.ownership)} ${esc(data.rules.discovery)}</p>
     <p>Every component owns its own tests from day one. ${capstone} records the final suite verdict only. ${gates.length} open gates cover ${gates.map(x=>x.toLowerCase()).join(', ')}.</p>
     <div class="boTools"><button data-bo="native">Export Aiur graph</button><a href="#consolidation/v1">V1 plan ${icon('next',13)}</a></div></div>
   </section>
   <div class="boWaves" aria-label="Filter tickets by earliest wave">${pill(0,'All waves',tickets.length)}${size.map((n,i)=>pill(i+1,'W'+(i+1),n)).join('')}<button data-wave="-1" class="boCritical">${icon('workflow',15)} Critical path<b>${critical_path.length}</b></button></div>
   <div class="boScopeBar"><label class="select"><select id="boGroup" aria-label="Epic or feature"><option value="">All epics and features</option>${groupOptions}</select>${icon('down',16)}</label>
    <button class="boText" data-bo="resetScope" hidden>Reset</button><a class="boText" href="#design/build-slices">Design ticket · BO-48.1</a></div>
   <div class="boPhone"><button data-mode="tickets">Impact order</button><button data-mode="tree">Dependency tree</button></div>
   <div class="boLayout">
    <section id="boList" class="boBox" aria-label="Tickets in impact order">
     <div class="boListTop"><div class="boSplit"><h2>Impact order</h2><span id="boCount" aria-live="polite"></span></div>
     <div class="boInputs"><label>${icon('search',16)}<input id="boFind" type="search" placeholder="Find a ticket" aria-label="Find a ticket" autocomplete="off"></label>
      <select id="boLane" aria-label="Filter by lane"><option value="">All lanes</option>${options(laneNames)}</select></div></div>
     <div id="boRows"></div></section>
    <div id="boMain"></div>
   </div></div>`;
  container=container.firstElementChild;
  showRollout=rolloutView($('#rlRoot'),data,homes,review,esc);
  showRollout(group);
  $('#boGroup').value=group;
  $('#boGroup').onchange=e=>changeGroup(e.target.value);
  $('#boFind').oninput=e=>{query=e.target.value.trim().toLowerCase();filter()};
  $('#boLane').onchange=e=>{lane=e.target.value;filter()};
  $('#boSlots').oninput=capacity;
  container.onclick=handle;
  container.onkeydown=e=>{
   if(['Enter',' '].includes(e.key)&&e.target.matches('[data-ticket]')){e.preventDefault();navigate(e.target.dataset.ticket)}
  };
  capacity();list();display();draw();if(deep)reveal();
 }
 function capacity(){
  let n=+$('#boSlots').value,peak=Math.max(...size);
  $('#boCapacity').textContent=Number.isInteger(n)&&n>=1&&n<=tickets.length?`Example with ${n} slots. Wave ${size.indexOf(peak)+1} has ${peak} tickets. ${Math.max(0,peak-n)} would wait for capacity if all were ready at once.`:'Enter a whole number from 1 to '+tickets.length+'.';
 }
 function display(){
  $('.boLayout').dataset.show=mode;
  for(const b of container.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',b.dataset.mode===mode);
 }
 function changeGroup(key){
  lane=query=$('#boFind').value=$('#boLane').value='';wave=0;
  const next=inGroup(selected,key)?selected:tickets.find(t=>inGroup(t,key));
  const hash='#build-order/'+next.id+(key?'/'+key:'');
  if(hash===location.hash){scope=key?'slice':'neighbors';list();route(next.id)}else location.hash=hash;
 }
 function list(){
  $('#boGroup').value=group;
  $('[data-bo=resetScope]').hidden=!group&&!query&&!lane&&!wave;
  filtered=tickets.filter(t=>{
   const c=homes.get(t.component);
   return inGroup(t,group)&&(!lane||t.lane===lane)&&(wave===0||t.wave===wave||wave===-1&&critical_path.includes(t.id))&&
    query.split(/\s+/).every(k=>[t.id,t.title,t.component,t.priority,t.lane,t.skill,...t.skill_search_aliases,c.alias,c.name].join(' ').toLowerCase().includes(k));
  });
  $('#boCount').textContent=filtered.length+' of '+tickets.length;
  for(const b of container.querySelectorAll('[data-wave]'))if(b.tagName==='BUTTON')b.setAttribute('aria-pressed',+b.dataset.wave===wave);
  if(query){
   const exact=filtered.filter(t=>[t.title,t.id,t.component].some(s=>s.toLowerCase()===query));
   if(exact.length){filtered=exact;$('#boCount').textContent=filtered.length+' of '+tickets.length}
  }
  $('#boRows').innerHTML=filtered.map((t,i)=>{
   const first=filtered[i-1]?.priority!==t.priority;
   const waiting=t.depends_on.length;
   return `${first?`<div class="boBand">${esc(t.priority)}</div>`:''}
    <a class="boRow" href="#build-order/${t.id}${group?'/'+group+'/focus':''}" data-row="${t.id}" aria-current="${t===selected}">
     <span class="boRank">${String(t.impact).padStart(2,'0')}</span>
     <div><strong>${esc(t.title)}</strong><div class="boMeta">${t.id} · ${esc(t.lane)} · C${t.complexity}</div></div>
     <div class="boReady ${waiting?'':'boRoot'}"><b>W${t.wave}</b><span>${waiting?waiting+' dep'+(waiting===1?'':'s'):'No deps'}</span></div>
    </a>`;
  }).join('')||'<div class="boEmpty">No tickets match these filters.<button class="boText" data-bo="clear">Clear filters</button></div>';
  $('#boRows').scrollTop=0;
 }
 function filter(){
  list();mode='tickets';display();
  if(!filtered.length){draw();return}
  if(!filtered.includes(selected))selected=filtered[0];
  if(group||query||lane||wave>0)scope='slice';
  else if(scope==='slice')scope='neighbors';
  history.replaceState(null,'','#build-order/'+selected.id+(group?'/'+group:''));
  draw();
 }
 function linkRow(label,ids,empty=''){
  return ids.length||empty?`<div class="boRelations"><h3>${label}${ids.length?' · '+ids.length:''}</h3><div>${chips(ids)||empty}</div></div>`:'';
 }
 function draw(){
  if(!filtered.length){
   $('#boMain').innerHTML='<section class="boBox boEmpty">No tickets match these filters. <button class="boText" data-bo="clear">Clear filters</button></section>';return;
  }
  const t=selected, idx=filtered.indexOf(t);
  for(const row of container.querySelectorAll('.boRow'))row.setAttribute('aria-current',row.dataset.row===t.id);
  const seq=(i,key,title)=>`<button title="${title}" aria-label="${title}" ${filtered[i]&&idx>=0?`data-step="${filtered[i].id}"`:'disabled'}>${icon(key,17)}</button>`;
  $('#boMain').innerHTML=`<section class="boBox boCard">
    <div class="boIntro"><div class="boSplit">
     <div class="boKicker">${t.id} <span>·</span> Impact #${t.impact} <span>·</span> Wave ${t.wave} <span>·</span> C${t.complexity}</div>
     <div class="boSteps">${seq(idx-1,'prev','Previous by impact')}${seq(idx+1,'next','Next by impact')}</div></div>
     <div class="boSplit boName"><h2>${esc(t.title)}</h2><a href="#components/${t.component}">Component ${icon('next',14)}</a></div>
     <p>${esc(t.why)}</p>
     <a class="boText boBrief" href="#research/${t.id}">Research brief ${icon('next',14)}</a>
     ${t.subtasks?.find(q=>q.id==='BO-19.1')?'<a class="boText boBrief" href="'+t.subtasks[0].link+'">BO-19.1 · Meta-improve</a>':''}
     ${t.factory_trial?'<a class="boText boBrief" href="'+t.factory_trial+'">BO-05.1 · Factory trial</a>':''}
     ${t.design_brief?'<a class="boText boBrief" href="'+t.design_brief+'">BO-48.1 · Update the dashboard canvas</a>':''}
    </div>
    <div class="boPlot">
     <div class="boSplit boToolbar"><h3>Dependency tree</h3><select aria-label="Dependency tree scope" id="boScope">
      ${group||query||lane||wave>0?'<option value="slice">Filtered tickets</option>':''}<option value="neighbors">Direct links</option><option value="chain">Full chain</option><option value="delivery">Supervised workflow</option><option value="path">Critical path</option><option value="all">All ${tickets.length} tickets</option>
     </select></div>
     <div class="boCanvas" tabindex="0" aria-label="Scrollable dependency graph"></div>
     <div class="boSplit boLegend"><span id="boDiagramLabel"></span>
      <div class="boZoom"><button data-bo="minus" aria-label="Zoom out">−</button><button data-bo="fit" title="Fit graph" id="boFit">Fit</button><button data-bo="plus" aria-label="Zoom in">+</button><button data-bo="center" aria-label="Center selected ticket">Center</button></div></div>
    </div>
    <div class="boDeps">${linkRow('Requires',t.depends_on,'No ticket prerequisites.')}${linkRow('Unlocks',children.get(t.id),'Final library verdict.')}${linkRow('Suggested after',t.suggested_after)}${linkRow('Take turns with',t.serializes_with)}
     <div class="boRelations"><h3>Open gates</h3><div>${t.gates.map(g=>`<span class="boGate">${esc(g)}</span>`).join('')}</div></div>
    </div>
    <details class="boContract"><summary>Ticket scope &amp; acceptance</summary>
     <p>${esc(t.outcome)}</p>
     ${t.audit?'<h3>Skill</h3><p>'+esc(t.skill_responsibility)+'</p><h3>Code</h3><p>'+esc(t.code_responsibility)+'</p><a class="boText" href="'+esc(t.audit)+'">Review the boundary</a>':''}
     <h3>Example</h3><p>${esc(t.example)}</p>
     <h3>${t.independent_releases.length?'Separate releases · proposed paths':'Proposed ownership'}</h3>
     ${t.owner_paths.map(p=>`<code>${esc(p)}</code>`).join('')}
     <p>${esc(t.lane)} · ${esc(t.skill)} · Complexity ${t.complexity}/5</p>
     <h3>Risk</h3><p>${esc(t.risk)}</p>
     <h3>Visual changes</h3><div class="wrap"><a class="boText" href="${t.visual_review}">Canvas and Request review</a></div>
     <h3>Interface review</h3><div class="wrap"><a class="boText" href="${esc(t.interface_review)}">Find behavior hidden in a client</a>${(t.operations||[]).map(op=>`<a class="boText" href="#design/operations/${esc(op)}">Trace ${esc(op)}</a>`).join('')}</div>
     <h3>Measurement and follow-up</h3><div class="wrap">${(t.measurement_review.length?t.measurement_review:['#design/analytics','#design/meta-improve']).map(url=>'<a class="boText" href="'+esc(url)+'">'+({'#design/analytics':'Analytics','#design/experiments':'Experiments','#design/meta-improve':'Meta-improve'}[url])+'</a>').join('')}</div>
     <h3>Acceptance</h3><ul>${t.acceptance.map(c=>`<li>${esc(c)}</li>`).join('')}</ul>
     ${[4,22,23,49,53,67].includes(Number(t.id.slice(3)))?'<a class="boText" href="#design/mcp">MCP research and example</a>':''}
     <a class="boText" href="#guide/standalone/${t.component}">Try a standalone request ${icon('next',15)}</a>
    </details></section>
    <p class="boFoot">Draft plan · One ticket per proposed component. Edges describe integration checks. You can build against fixtures earlier. ${capstone} is the final suite review.</p>`;
  $('#boScope').value=scope;
  $('#boScope').onchange=e=>{
   scope=e.target.value;
   if((scope==='delivery'&&!delivery.has(selected.id))||(scope==='path'&&!critical_path.includes(selected.id))){
    const next=scope==='delivery'?data.delivery_goals[0]:critical_path[0];
    history.replaceState(null,'','#build-order/'+next);route(next);
   }else plot();
  };
  if(mode==='tree'||!mobile())plot();
 }
 function plot(){
  const id=selected.id,direct=[id,...upstream(id),...children.get(id)];
  const chain=new Set();
  collect(upstream(id),chain,upstream);
  collect(children.get(id),chain,k=>children.get(k));
  chain.add(id);
  if(!filtered.length)return;
  const slice=scopeSlice(filtered);
  const ids={slice:slice.ids,neighbors:direct,chain:[...chain],delivery:[...delivery],path:critical_path,all:tickets.map(t=>t.id)}[scope];
  const box=$('.boCanvas');
  box.innerHTML=graph(data,ids);
  const svg=box.querySelector('svg');
  const nodes=[...svg.querySelectorAll('[data-ticket]')];
  for(const node of nodes){
   const t=by.get(node.dataset.ticket);
   const outside=scope==='slice'&&slice.external.has(t.id);
   node.classList.toggle('boOutside',outside);
   node.setAttribute('aria-pressed',String(t===selected));
   node.querySelector('.aiur-bo-node-kind').textContent=`· C${t.complexity}`;
   node.querySelector('.aiur-bo-node-meta').textContent=outside?'Outside blocker':`${t.lane} · W${t.wave}`;
   const label=node.querySelector('.aiur-bo-node-title');
   if(label.getComputedTextLength()>153){label.setAttribute('textLength','152');label.setAttribute('lengthAdjust','spacingAndGlyphs')}
  }
  const links=[...svg.querySelectorAll('.aiur-bo-graph-edge')];
  function highlight(key){
   const on=new Set([key]);
   for(const a of links){
    const hit=key&&(a.dataset.from===key||a.dataset.to===key);
    a.classList.toggle('boHot',Boolean(hit));
    a.classList.toggle('boDim',Boolean(key&&!hit));
    if(hit){on.add(a.dataset.from);on.add(a.dataset.to)}
    if(critical_path.includes(a.dataset.from)&&critical_path.includes(a.dataset.to))a.classList.add('boLong');
   }
   for(const n of nodes)n.classList.toggle('boDim',Boolean(key&&!on.has(n.dataset.ticket)));
  }
  for(const n of nodes){n.onmouseenter=n.onfocus=()=>highlight(n.dataset.ticket);n.onmouseleave=n.onblur=()=>highlight(null)}
  if(scope==='neighbors')focusTree(svg,id,upstream(id),children.get(id));
  const v=svg.viewBox.baseVal;
  $('#boDiagramLabel').innerHTML=scope==='slice'?`${filtered.length} selected · ${slice.external.size} outside blocker${slice.external.size===1?'':'s'}`:`${ids.length} tickets · ← prerequisite <span class="boPathKey">◆ Critical</span>`;
  const hostW=box.clientWidth,hostH=box.clientHeight;
  zoom=Math.max(.79,Math.min(1.45,(hostW-4)/v.width,(hostH-6)/v.height));
  sizePlot(scope==='slice'&&v.width<hostW*1.6&&v.height<hostH*1.6?'fit':'center');
  let grab;
  box.onpointerdown=e=>{
   if(e.pointerType!=='mouse'||e.button!==0||e.target.closest('[data-ticket]'))return;
   box.setPointerCapture(e.pointerId);grab=[e.clientX+box.scrollLeft,e.clientY+box.scrollTop];
  };
  box.onpointermove=e=>{if(grab){box.scrollLeft=grab[0]-e.clientX;box.scrollTop=grab[1]-e.clientY}};
  box.onlostpointercapture=()=>{grab=null};
 }
 function sizePlot(op){
  const box=$('.boCanvas'),svg=box.querySelector('svg');
  if(!svg)return;
  const v=svg.viewBox.baseVal,w=box.clientWidth,h=box.clientHeight;
  const old=zoom;
  if(op==='fit')zoom=Math.min(1.75,(w-6)/v.width,(h-6)/v.height);
  if(op==='plus')zoom=Math.min(3,zoom*1.3);
  if(op==='minus')zoom=Math.max(.05,zoom/1.3);
  const px=(box.scrollLeft+w/2)*zoom/old,py=(box.scrollTop+h/2)*zoom/old;
  svg.style.width=zoom*v.width+'px';svg.style.height=zoom*v.height+'px';
  $('#boFit').textContent=`Fit · ${Math.round(zoom*100)}%`;
  if(op==='center'){
   const node=svg.querySelector('[aria-pressed="true"]')||svg.querySelector('[data-ticket]');
   const r=node.getBoundingClientRect(),outer=box.getBoundingClientRect();
   box.scrollBy(r.left-outer.left+(r.width-w)/2,r.top-outer.top+(r.height-h)/2);
  }else{box.scrollTo(px-w/2,py-h/2)}
 }
 function navigate(id){
  if(['path','delivery'].includes(scope)||selected.id===id)scope='neighbors';
  const suffix=group&&inGroup(by.get(id),group)?'/'+group+'/focus':'';
  const hash='#build-order/'+id+suffix;
  if(location.hash===hash)route(id);
  else location.hash=hash;
 }
 function route(id){
  selected=by.get(id)||tickets[0];mode=id?'tree':'tickets';
  const nextGroup=groupKey();
  if(group!==nextGroup){
   group=nextGroup;lane=query=$('#boLane').value=$('#boFind').value='';wave=0;list();
   scope=group?'slice':'neighbors';
  }
  if(group){
   if(!inGroup(selected,group))selected=tickets.find(t=>inGroup(t,group));
   scope=location.hash.split('/')[3]==='focus'?'neighbors':'slice';
  }
  if(scope==='slice'&&!group&&!query&&!lane&&wave<=0)scope='neighbors';
  if(!filtered.includes(selected)){
   wave=0;query=lane=$('#boFind').value=$('#boLane').value='';list();
  }
  const panel=showRollout(group);
  display();draw();
  reveal();
  if(panel){scrollTo(0,0);return}
  if(!mobile()&&scrollY>$('.boLayout').offsetTop) $('.boLayout').scrollIntoView({block:'start'});
  if(mobile()||!id)scrollTo(0,0);
 }
 function reveal(){
  const row=$(`[data-row="${selected.id}"]`),box=$('#boRows');
  if(row&&box.clientHeight){
   const r=row.getBoundingClientRect(),p=box.getBoundingClientRect();
   if(r.top<p.top||r.bottom>p.bottom)box.scrollTop+=r.top-p.top-box.clientHeight/3;
  }
 }
 function handle(e){
  const a=e.target.closest('button,[data-ticket],a[data-row]');
  if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  const z=a.dataset;
  if(z.ticket||z.step||z.row){e.preventDefault();if(z.row||z.step)scope='neighbors';navigate(z.ticket||z.step||z.row);return}
  if(z.bo==='resetScope'){location.hash='#build-order';lane=query=$('#boLane').value=$('#boFind').value='';wave=0;scope='neighbors';list();route();return}
  if('wave'in z){wave=+z.wave;scope=wave===-1?'path':'neighbors';filter();return}
  if(z.mode){mode=z.mode;display();if(mode==='tree'&&filtered.length)plot();else if(mobile()&&selected!==tickets[0])$('[aria-current=true].boRow')?.scrollIntoView({block:'center'});return}
  if(z.bo==='clear'){lane=query=$('#boLane').value=$('#boFind').value='';wave=0;filter()}
  if(z.bo==='notes'){const p=$('#boNotes');p.hidden=!p.hidden;a.setAttribute('aria-expanded',String(!p.hidden))}
  if(['export','native'].includes(z.bo)){
   const native=z.bo==='native';
   const url=URL.createObjectURL(new Blob([JSON.stringify(native?wire(data):data,null,2)],{type:'application/json'}));
   const anchor=document.createElement('a');anchor.href=url;anchor.download=native?'build-order.v1.json':'graph.json';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  if(z.bo==='path'||z.bo==='delivery'){
   history.replaceState(null,'','#build-order/BO-01');group='';
   $('#boNotes').hidden=true;$('[data-bo="notes"]').setAttribute('aria-expanded','false');
   scope=z.bo;wave=scope==='path'?-1:0;lane=query=$('#boFind').value=$('#boLane').value='';list();route('BO-01');
  }
  if(['minus','plus','center','fit'].includes(z.bo))sizePlot(z.bo);
 }
 window.addEventListener('resize',()=>{if(container?.isConnected&&$('.boCanvas')?.clientWidth&&!$('.boCanvas svg'))plot()});
 return {mount,route,componentLink,ticketFor};
}
