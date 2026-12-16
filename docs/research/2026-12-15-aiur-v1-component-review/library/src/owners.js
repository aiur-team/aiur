export function ownership(d,plan,route,esc,icon){
 const byId=new Map([...d.items,...plan.groups].map(x=>[x.id,x]));
 const home=id=>plan.owner.get(id)||byId.get(id);
 const open=x=>route(x.id,x.proposedName||x.name);
 const array=ids=>[...new Set(ids.map(home))].map(open).join(' · ');
 const src=(title,url)=>'<a class="source" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(title)+'</a>';
 const a='https://github.com/aiur-team/aiur/blob/'+d.reviewedRegistry+'/';
 const entries=Object.entries(d.reg).map(([k,[name,url,note]])=>{
  const ids=d.items.filter(x=>x.reg.includes(k)).map(x=>x.id);
  return {k,name,url,note,ids,h:[...new Set(ids.map(home))]};
 });
 const missing=d.items.filter(x=>!x.reg.length);
 const missingCount=k=>missing.filter(x=>x.sourceKind===k).length;
 const pilots=d.ogm.filter(x=>x.scopeReview==='Consumer pilot').length;
 const matches=entries.filter(x=>x.h.length>1);
 const skill=[...new Set(plan.list.map(x=>x.skill))].map(k=>[k,plan.list.filter(x=>x.skill===k)]).filter(x=>x[1].length>1);
 const modes=[
  ['Who decides',d.authority.map(x=>[x.question,open(home(x.id)),x.rule,x.key+' '+x.id+' '+byId.get(x.id).alias])],
  ['All capabilities',d.items.map(x=>[esc(x.name),d.internal.includes(x.id)?'Internal helper':open(home(x.id)),esc(x.guide)+'<br><small>'+route(x.id,'View record')+' · '+esc(x.reg.join(', ')||x.sourceKind)+' · '+esc(x.skill)+'</small>',x.id+' '+x.alias])],
  ['Registry',entries.map(x=>[src(x.k,x.url),array(x.ids),esc(x.note),x.name+' '+x.ids.join(' ')])],
  ['Shared skills',skill.map(([k,v])=>[esc(k),v.map(open).join(' · '),'Select the specific operation before acting. A skill name alone grants no permission.',v.map(x=>x.id).join(' ')])],
  ['OGM review',d.ogm.map(x=>['<a class="inlineUnit" href="#ogm/'+x.id+'">'+esc(x.name)+'</a>',esc(x.scopeReview),'Related work · '+array(x.related)+'<br><small>'+esc(x.short)+'</small>',x.id])]
 ];
 const html='<section class="changeSet guides" id="owners"><div class="changeTitle">'+icon('shield',21)+'<h2>One owner for each decision</h2></div>'+
 '<p>Several clients can call the same operation. Only its owner defines the rule. Search by question, capability, registry ID or proposed skill. These assignments are recommendations for review.</p>'+
 '<div class="caseStudy"><div id="ownerModes" class="paths">'+modes.map(([n,rows],i)=>'<button type="button" data-mode="'+i+'" aria-pressed="'+(i===0)+'">'+n+' · '+rows.length+'</button>').join('')+'</div>'+
 '<label class="ownerSearch">Find an owner<input id="ownerQuery" type="search" placeholder="Try claim, answer or retry" autocomplete="off"></label><p id="ownerCount" role="status"></p><div id="ownerRows"></div><button id="moreOwners" class="chosen" type="button">Show more</button></div>'+
 '<div class="callout"><b>Catalog checks passed</b><p>'+entries.length+' source IDs accounted for. '+(d.items.length-d.internal.length)+' capabilities have one public home across '+plan.list.length+' entries. System Utilities stays internal. Automated checks reject duplicate ownership, conflicting metric IDs, missing sources, broken links and incomplete standalone mappings. These checks cover this preview.</p></div>'+
 '<details><summary>Why the counts differ</summary><p>Aiur’s repository manifests own the implementation inventory. This site proposes user-facing operations. '+matches.length+' source IDs contribute to multiple proposed entries. For example, orchestration contributes to '+entries.find(x=>x.k==='orchestration').h.length+'. These references identify code to examine, never multiple owners of a rule.</p>'+
 '<p>Of the '+missing.length+' capabilities without a matching Aiur manifest, '+missingCount('Proposal')+' are proposals, '+missingCount('External')+' come from external projects and '+missingCount('Cross-cutting test')+' covers cross-project verification. There are '+skill.length+' skill routes with multiple entries. Keep one directory entry per route, with a choice of operations. Historical aliases are search hints. Use stable IDs to resolve an exact owner.</p>'+
 '<p>All '+d.ogm.length+' OGM decisions remain yours. Of those, '+pilots+' look like consumer integrations or tests. Fork and contribute and Consumer upgrades need more investigation. Keep those proposals separate until sign-off.</p></details>'+
 '<details open><summary>How to prevent new copies</summary>'+
 '<p><strong>Before filing.</strong> Extend the existing ticket search with operation IDs, synonyms, decisions and relevant source paths. Show matches, their current owners and missing evidence. Update a confirmed match. Record why a new capability or ticket differs. Repeat the overlap check and claim just before starting.</p>'+
 '<p><strong>In the manifest.</strong> Extend the existing component files with stable operation IDs, public entry points and the state each may write. Keep shared types separate from behavior. Generate the CLI, SDK, MCP and skill catalogs and docs from those declarations. Require a unique target for every retired ID. The preview can be retired when the repo owns approved mappings.</p>'+
 '<p><strong>In CI.</strong> Compare with the trusted base. Reject new competing owners, unauthorized writers, private imports, broken redirects, stale generated output and new cycles. Preserve old exceptions as a shrinking list. Test the same fixtures through every supported client. Flag similar code and unexpected growth for review. Similar wording alone should never block a change.</p>'+
 '<p><strong>At release.</strong> Prove a clean standalone install, verify a real consumer and compare the task with direct agent use. Remove the replaced path after parity. Offer the checks through Code Health with project-specific settings for OGM and other factories.</p>'+
 '<p>Aiur already checks source files, state declarations and imports. Its writer exception file contains 109 rows, including 24 for <code>running</code>. Some entries explicitly document false positives. Count exceptions separately from proven bugs.</p>'+
 '<div class="wrap">'+src('Registry',a+'components.json#L52-L120')+src('Declared owners',a+'scripts/components/declaration_ownership.py#L24-L56')+src('Boundary checks',a+'scripts/check-components.py#L422-L454')+src('State writers',a+'src/test/aiur/orchestrator/state_owners_test.exs#L15-L50')+src('Exceptions',a+'src/test/support/state_writers_allowlist.exs')+src('OGM UI checks','https://github.com/its-everdred/open-game-maker/blob/0090b8931160e9b4fe3c989570d1bed20c07bc23/apps/web/tools/ui-lint.mjs#L1-L15')+src('Machine index','components.json')+'</div></details>'+
 '<p><a class="chosen" href="#consolidation/v1">V1 plan</a> <a class="chosen" href="#fleet/storage">State research</a> <a class="chosen" href="#guide/knowledge">Linked research</a></p></section>';
 function bind(){
  let mode=0,limit=5;
  const find=s=>document.querySelector('#owners '+s);
  const query=find('#ownerQuery');
  const draw=()=>{
   const terms=query.value.toLowerCase().trim().split(/\s+/);
   const rows=modes[mode][1].filter(row=>{const t=row.join(' ').replace(/<[^>]+>/g,' ').toLowerCase();return terms.every(w=>t.includes(w))});
   find('#ownerRows').innerHTML=rows.slice(0,limit).map(([q,h,n])=>'<article><div><strong>'+q+'</strong><div>'+h+'</div></div><p>'+n+'</p></article>').join('');
   find('#ownerCount').textContent=rows.length?Math.min(limit,rows.length)+' of '+rows.length+' · '+['Proposed authority','Proposed home','Entries using this source','Routes with several operations','Pending your sign-off'][mode]:'No match in this view. Try another category or a shorter phrase.';
   find('#moreOwners').hidden=rows.length<=limit;
  };
  query.oninput=()=>{limit=5;draw()};
  const buttons=[...document.querySelectorAll('#ownerModes button')];
  for(const b of buttons)b.onclick=()=>{mode=+b.dataset.mode;limit=5;query.value='';query.placeholder=['Try claim, answer or retry','Try dashboard or sandbox','Try orchestration','Try /aiur-pr-review','Try decision history'][mode];buttons.forEach(y=>y.setAttribute('aria-pressed',String(y===b)));draw()};
  find('#moreOwners').onclick=()=>{limit+=10;draw()};draw();
 }
 return {html,bind};
}
