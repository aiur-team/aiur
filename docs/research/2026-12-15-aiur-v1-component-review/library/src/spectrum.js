export function auditPreview(x,plan,esc){
 const id=plan.owner.get(x.id)?.id||x.id;
 const a=plan.audit.get(id);
 if(!a)return '';
 return `<section class="bodySec axisPreview"><h3>How the agent and code work together</h3>
 <p><strong>Agent</strong> ${esc(a.agent)}</p><p><strong>Code</strong> ${esc(a.code)}</p>
 <p><strong>Native option</strong> ${esc(a.retirement)}</p><div class="wrap"><a class="chosen" href="#spectrum/audit-${id}">Evidence and recommendation</a></div></section>`;
}

export function auditPage({d,plan,order,$,esc,icon}){
 const {levels,changes,native,rule,retest,review}=d.method;
 const source={code:'Code or test',research:'Research or skill',manifest:'Manifest',plan:'Proposal'};
 const all=d.audit.map(a=>({...a,t:order.ticketFor.get(a.component)})).sort((a,b)=>a.t.impact-b.t.impact);
 const key=location.hash.split('/')[1]?.replace(/^audit-/,'');
 const chosen=all.find(a=>a.component===key);
 const categories=new Map(plan.list.map(x=>[x.id,d.cats[x.cat][0]]));
 const origin=all.filter(a=>a.basis==='code').length;
 const counts=(k,id)=>all.filter(a=>a[k]===id).length;
 const menu=(name,options,field)=>`<label><span>${name}</span><select data-audit="${field}" aria-label="${name}"><option value="">All ${name.toLowerCase()}</option>${Object.entries(options).map(([k,v])=>`<option value="${esc(k)}">${esc(v)} · ${counts(field,k)}</option>`).join('')}</select></label>`;
 const groups=(labels,key)=>Object.entries(labels).map(([k,v])=>`<button data-pick="${key}" data-value="${k}" class="cat"><span>${esc(v)}</span><small>${counts(key,k)}</small></button>`).join('');
 $('#banner').innerHTML='<h1>Automation spectrum</h1><p>Where agent judgment helps and what software must guarantee.</p>';
 $('#sidebar').innerHTML=`<div class="sideHead">Recommended role</div><button class="cat active" data-pick="clear">All components<small>${all.length}</small></button>${levels.map((l,i)=>`<button class="cat" data-scale="${i+1}"><span>${esc(l[0])}</span><small>${counts('level',i+1)}</small></button>`).join('')}
  <div class="sideHead divided">Design change</div>${groups(changes,'fit')}
  <div class="sideHead divided">Native alternatives</div>${groups(native,'strategy')}
  <div class="sideHead divided">Related</div><a class="cat" href="#design/decisions">${icon('plan',17)} Open decisions</a><a class="cat" href="#design/interfaces">${icon('layout',17)} Interfaces</a><a class="cat" href="#design/distribution">${icon('cube',17)} Package support</a>`;
 const box=$('#content');
 const filters={level:0,fit:'',strategy:'',term:''};
 const scale=levels.map(([label,desc],i)=>`<button class="scaleCell" data-scale="${i+1}" aria-pressed="false"><span>${i+1} · ${esc(label)}</span><b>${counts('level',i+1)}</b><small>${esc(desc)}</small></button>`).join('');
 const missing=all.filter(a=>a.basis!=='code');
 const stats=Object.entries(source).filter(([k])=>counts('basis',k)>0).map(([k,v])=>counts('basis',k)+' '+v.toLowerCase()).join(' · ');
 box.innerHTML=`<div class="axis">
 <div class="axisIntro"><div class="mini">${icon('gauge',16)} ${all.length} recommendations · Draft</div>
 <h2>Which parts should a model decide?</h2><p>${esc(rule)}</p>
 <div class="axisScale" role="group" aria-label="Filter by recommended balance">${scale}</div>
 <p class="axisNote"><span id="roleInfo"></span> <a class="inlineUnit" href="#guide/pure-skills">Explore skill-only tasks within them</a>.</p>
 <details class="axisInfo"><summary>When can we remove Aiur code?</summary><p>${esc(retest)}</p><p>Try native first when the task is already covered. Narrow a bridge to the missing capability. For a durable guarantee, replace the implementation only when the substitute enforces the same rule.</p><div class="wrap"><a class="source" href="#guide/benchmark">Benchmark method</a><a class="source" href="#design/decisions">Open decisions</a></div></details>
 <details class="axisInfo"><summary>Evidence and limits · ${origin} code or test references</summary><p>${esc(review)}</p>
 <p>${esc(stats)}. The primary source is linked inside each entry. ${missing.length?esc(missing.map(a=>a.t.title).join(', '))+' use other evidence.':''}</p>
 <p>“Separate duties” means moving judgment or enforcement to the right owner. It does not imply another package. The listed skill routes are proposals and may be shared.</p>
 <div class="wrap"><a class="source" href="components.json" target="_blank" rel="noopener">Agent records</a><a class="source" href="#design/interfaces">Interface design</a><a class="source" href="#design/distribution">Package support</a></div></details></div>
 <div class="axisFilters"><label><span>Search</span><input type="search" id="axisSearch" aria-label="Search the audit" placeholder="Component, skill or task…"></label>
 ${menu('Changes',changes,'fit')}${menu('Native paths',native,'strategy')}</div>
 <div class="axisStatus"><span role="status" id="axisCount"></span><button data-pick="clear">Clear filters</button></div>
 <div id="axisRows"></div></div>`;
 const article=a=>{
  const t=a.t,id=a.component;
  const lines=[['Agent judgment',a.agent],['Code guarantee',a.code],['Design recommendation',a.change],[native[a.strategy],a.retirement],['Test the boundary',a.test]];
  const local=a.url.startsWith('#');
  return `<details class="axisItem" id="audit-${id}" ${chosen?.component===id?'open':''}>
   <summary><div><div class="axisMeta">${esc(categories.get(id))} · ${esc(t.skill)}</div><h3>${esc(t.title)}</h3></div>
   <div class="axisTags"><span class="axisLevel" data-score="${a.level}">${a.level} · ${esc(levels[a.level-1][0])}</span><span>${esc(changes[a.fit])}</span></div>${icon('down',18)}</summary>
   <div class="axisBody"><dl class="ifRows">${lines.map(([key,value])=>`<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
   <div class="axisFact"><strong>${esc(source[a.basis])} evidence</strong><p>${esc(a.finding)}</p><a class="source" href="${esc(a.url)}" ${local?'':'target="_blank" rel="noopener"'}>${esc(local?'Read proposal':a.url.split('/').at(-1).replace('#',' · '))}</a></div>
   <div class="wrap"><a class="chosen" href="#components/${id}">Review component</a><a class="source" href="#build-order/${t.id}">${t.id} · Build Order</a><a class="source" href="#guide/standalone/${id}">Draft a request</a><a class="source" href="#spectrum/audit-${id}">Permalink</a></div></div>
  </details>`;
 };
 function draw(){
  const {level,fit,strategy,term}=filters;
  const rows=all.filter(a=>(!level||level===a.level)&&(!fit||fit===a.fit)&&(!strategy||strategy===a.strategy)&&
   term.split(/\s+/).every(q=>[a.t.id,a.t.title,a.t.skill,...a.t.skill_search_aliases,a.component,categories.get(a.component),a.agent,a.code,a.change,a.retirement,a.finding,a.test].join(' ').toLowerCase().includes(q)));
  $('#axisRows').innerHTML=rows.map(article).join('')||'<p class="axisEmpty">No matches. Try a broader search or clear the filters.</p>';
  $('#axisCount').textContent=rows.length+' of '+all.length+' · In impact order';
  $('#roleInfo').textContent=level?levels[level-1][2]:'Choose a position to filter. The scale measures how much the operation needs agent judgment.';
  for(const b of document.querySelectorAll('[data-scale]')){
   b.setAttribute('aria-pressed',String(level===+b.dataset.scale));b.classList.toggle('active',level===+b.dataset.scale);
  }
  for(const b of document.querySelectorAll('#sidebar [data-pick]'))b.classList.toggle('active',b.dataset.pick==='clear'?!level&&!fit&&!strategy&&!term:filters[b.dataset.pick]===b.dataset.value);
  for(const sel of box.querySelectorAll('[data-audit]'))sel.value=filters[sel.dataset.audit];
 }
 function clear(){
  filters.level=0;filters.term=filters.fit=filters.strategy=$('#axisSearch').value='';
 }
 for(const b of document.querySelectorAll('[data-scale],[data-pick]'))b.onclick=()=>{
  const {scale,pick,value}=b.dataset;
  if(pick==='clear')clear();
  else if(scale)filters.level=filters.level===+scale?0:+scale;
  else filters[pick]=filters[pick]===value?'':value;
  draw();
  if(b.closest('#sidebar'))box.scrollIntoView({block:'start'});
 };
 $('#axisSearch').oninput=e=>{filters.term=e.target.value.trim().toLowerCase();draw()};
 for(const sel of box.querySelectorAll('[data-audit]'))sel.onchange=()=>{filters[sel.dataset.audit]=sel.value;draw()};
 draw();
}
