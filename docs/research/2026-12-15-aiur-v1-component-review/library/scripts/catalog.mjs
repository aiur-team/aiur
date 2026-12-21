import {skillDrafts} from '../dist/pure-skills.js';
import {skillMatches} from '../dist/skill-map.js';
// Run node scripts/catalog.mjs --write to regenerate. Without flags, check for drift.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {deepStrictEqual as equal, throws, ok} from 'node:assert';
import {skillRoute,tryPrompt,skillAliases,currentHash,currentId,migrateReviewKeys} from '../dist/home/trials.js';
import {fileURLToPath} from 'node:url';
import {displayName} from '../../implementation/tools/presentation.mjs';
import {readGuides} from '../../implementation/tools/guide.mjs';
import {tickets,journey,phases} from '../dist/home/fleet.js';
import {listenerRows} from '../dist/events.js';
import {makeRequest} from '../dist/standalone.js';
import {strokes} from '../dist/home/glyphs.js';
import {projection} from '../dist/proposal.js';
const file=name=>new URL('../dist/'+name,import.meta.url);
const read=name=>JSON.parse(readFileSync(file(name),'utf8'));
const d=read('catalog.json');
const proposals=JSON.parse(readFileSync(new URL('../../plan.json',import.meta.url),'utf8')).tickets;
const activeName=new Map(proposals.map(t=>[t.component,displayName(t)]));
function checkPrompt(text,name){
 ok(name&&text.includes(name)&&text.includes('Aiur')&&!text.includes('Aiur Aiur'),'missing component name '+name);
 ok(/^[^.!?\n]+\.(?: Show [^.!?\n]+\.)?$/.test(text)&&text.length<=160,'expected a short task and optional result for '+name);
 ok(!/\b(?:Claude|Codex|undefined|use the skill)\b/i.test(text)&&/demo|simulat|example|sample|preview|^Show how Aiur |\. Show /i.test(text),'expected a standalone demo for '+name);
}
const unique=(keys,label)=>{const seen=new Set();for(const k of keys){ok(typeof k==='string'&&k.trim()&&!seen.has(k),label+' '+k);seen.add(k)}};
function validate(d){
 const all=[...d.items,...d.groups,...d.ogm];
 unique(all.map(x=>x.id),'duplicate id');
 const ids=new Set(d.items.map(x=>x.id));
 const refs=new Set();
 for(const x of d.items){
  ok(x.reg.length||x.sourceKind,'unclassified '+x.id);
  for(const k of x.reg){ok(d.reg[k],'no manifest '+k);refs.add(k)}
 }
 equal([...refs].sort(),Object.keys(d.reg).sort(),'registry coverage');
 for(const x of [...d.items,...d.ogm])for(const id of x.related)ok(ids.has(id),'bad link '+id);
 for(const x of d.groups)ok(x.members.length>=2,'empty group');
 const claims=[...d.groups.flatMap(x=>x.members),...d.internal];
 unique(claims,'multiple homes');
 for(const id of claims)ok(ids.has(id),'unknown record '+id);
 unique(d.authority.map(a=>a.key),'duplicate authority');
 for(const a of d.authority)ok(ids.has(a.id)&&!d.internal.includes(a.id),'invalid owner '+a.key);
 for(const x of [...d.items,...d.groups,...d.recipes.filter(r=>r.skill)]){
  ok(x.skill?.trim(),'missing native skill route '+x.id);
  ok(/^\/aiur-[a-z0-9]+(?:-[a-z0-9]+)*(?: [a-z0-9-]+)?$/.test(x.skill),'invalid Aiur skill prefix '+x.id);
 }
 const plan=projection(d);
 const matches=term=>skillMatches(plan.list,term).map(x=>x.id).sort();
 equal(matches('/aiur'),['group-discovery'],'reserved /aiur root');
 equal(matches('/aiur-tools discover'),matches('/aiur'),'directory alias');
 equal(matches('/host-jobs'),['group-triggers','host-actions'],'ambiguous historical term');
 unique(plan.list.map(x=>x.icon),'missing or duplicate component icon');
 unique([...plan.list.map(x=>strokes[x.icon]),...d.homepage.categories.map(x=>strokes[x.art])],'missing or repeated icon artwork');
 unique(d.homepage.categories.map(x=>x.id),'duplicate directory category');
 equal(d.homepage.categories.flatMap(x=>x.cats).sort((a,b)=>a-b),d.cats.map((_,i)=>i),'directory category coverage');
 const routes=plan.list.map(x=>{ok(x.trial?.goal&&typeof x.trial.action==='string','missing demo '+x.id);return skillRoute(x)});
 unique(routes.map(r=>r.command),'duplicate skill action');
 const study=skillDrafts(d.skillLibrary,plan);
 unique(study.map(r=>r.action),'duplicate proposal link');
 unique([...routes,...study].map(r=>r.command),'duplicate proposed route');
 for(const a of study){
  ok(a.owner&&a.ruleText&&a.example&&a.pass&&a.boundary&&a.method&&a.refs.length&&a.refs.every(Boolean),'incomplete pure skill');
  ok(/^\/aiur-[a-z0-9-]+ [a-z0-9-]+$/.test(a.command),'bad proposal command');
  ok(!a.examplePrompt.includes(a.pass)&&a.examplePrompt.includes(a.ruleText),'invalid skill example');
 }
 unique(routes.map(r=>r.procedure),'duplicate guide');
 unique(plan.list.map(x=>x.trial.goal),'duplicate demo');
 const sharedGuides=d.skillLibrary.shared;
 ok(!Object.hasOwn(d.skillLibrary.study,'shared'),'second rule source');
 unique(Object.values(sharedGuides).map(x=>x.text?.trim()),'duplicate or empty rule');
 for (const r of routes) {
  if(r.reference)ok(sharedGuides[r.reference]?.text,'missing shared reference');
  if(routes.filter(s=>s.entry===r.entry).length>1)ok(r.action,'ambiguous shared route');
  if(r.previous)ok(r.reason&&r.previous!==r.entry,'missing routing rationale');
 }
 for(const [id,ref] of Object.entries(sharedGuides)){
  ok(plan.list.some(x=>x.id===ref.owner),'unknown rule owner '+id);
  ok(routes.some(r=>r.reference===id)||study.some(a=>a.rule===id),'orphan shared rule '+id);
  ok(study.every(a=>!a.method.includes(ref.text)),'inline copy of rule '+id);
 }
 for(const x of plan.list){
  const prompt=tryPrompt(x);
  // An updated prompt can name the current tool while the archive keeps its filed title.
  const filed=x.proposedName||x.name;
  checkPrompt(prompt,prompt.includes(filed)?filed:activeName.get(x.id));
 }
 const role=d.items.find(x=>x.id==='agent-roles');
 ok(role && role.cat===3 && plan.owner.get(role.id)?.id==='group-runner','role requirements must stay with Agent Runner');
 ok(d.authority.find(x=>x.key==='role-requirements')?.id===role.id,'missing role policy owner');
 const measures=plan.list.flatMap(x=>x.measures||[]);
 unique(measures.map(m=>m.id),'duplicate metric owner');
 for(const m of measures)ok(m.version>=1&&m.entity&&m.unit&&m.rule,'incomplete metric contract');
 const owners=new Set(plan.list.map(o=>o.id));
 for(const id of [...Object.keys(d.measurement.checks),...Object.values(d.measurement.routes).flat()])ok(owners.has(id),'unknown measurement owner');
 const request=plan.list.find(x=>x.id==='request');
 ok(request?.skill==='/aiur-request'&&request.name==='Request','invalid decision component');
 ok(d.authority.find(a=>a.key==='request.respond')?.id==='request-service','missing Command owner');
 const [ask,answer]=request.operations;
 equal(ask.id,'request.open');equal(answer.id,'request.respond');
 equal([ask.fixture.request_id,ask.fixture.revision],[answer.fixture.request_id,answer.fixture.revision]);
 ok(!ask.fixture.command_id&&answer.fixture.command_id&&answer.fixture.responder,'invalid Request or Command');
 const checkpoint=d.measurement.improve.ticket;
 ok(d.recipes.some(r=>r.id===checkpoint.recipe&&r.skill==='/aiur-meta-improve')&&plan.owner.get(checkpoint.owner)?.id==='group-workflow','missing checkpoint workflow');
 const ops=plan.list.flatMap(x=>x.operations||[]);
 unique(ops.map(op=>op.id),'duplicate operation owner');
 const bound=ops.filter(op=>op.bindings.mcp);
 unique(bound.map(op=>op.bindings.mcp),'duplicate MCP tool');
 for(const x of plan.list){
  ok(d.mcpPolicy.routes[x.mcp?.route]&&x.mcp.note,'missing MCP assessment '+x.id);
  ok(!x.mcp.operation&&Boolean(x.operations?.some(op=>op.bindings.mcp))===(x.mcp.route==='pilot'),'inconsistent MCP declaration');
 }
 for(const op of ops){
  ok(op.grant&&op.args&&op.returns&&op.fixture,'missing operation contract');
  if(['quota.windows','usage.ticket'].includes(op.id)){
   for(const surface of ['cli','mcp','dashboard','http','tui'])ok(op.bindings[surface],'missing pilot interface '+surface);
  }
 }
 equal(bound.map(op=>op.id).sort(),['quota.windows','usage.ticket'],'pilot operations');
 const policy=d.standalone;
 ok(['Claude','Codex'].every(name=>policy.agents.includes(name)),'both agents required');
 unique(policy.hosts.map(x=>x.label),'duplicate host');
 for(const key of ['composition','distribution'])ok(policy[key]&&Object.values(policy[key]).every(v=>v?.trim()),'missing interface policy');
 const publicIds=new Set(plan.list.map(x=>x.id));
 for(const x of plan.groups.filter(x=>x.shipSeparately)){
  equal(x.members.length,2,'expected one backend and one view');
  x.members.forEach(m=>publicIds.add(m.id));
 }
 for(const h of policy.hosts)if(h.component)ok(publicIds.has(h.component),'unknown host');
 for(const r of policy.examples){
  unique(r.ids,'repeated operation');
  ok(r.ids.length && r.ids.every(id=>publicIds.has(id)),'unknown example component');
 }
 ok(plan.list.some(x=>x.id===d.configurationPolicy.owner),'missing configuration owner');
 const ui=d.dashboardPolicy;
 ok(publicIds.has(ui.owner),'missing dashboard owner');
 equal(Object.keys(ui.slots).sort(),['action','page','panel','widget'],'invalid dashboard slots');
 for(const text of [ui.component,ui.host,ui.embed,ui.failures,ui.test,...Object.values(ui.slots)])ok(text?.trim(),'incomplete dashboard contract');
 for(const x of plan.list)ok(d.cats[x.cat],'invalid category '+x.id);
 unique(d.audit.map(a=>a.component),'duplicate audit');
 equal([...plan.audit.keys()].sort(),plan.list.map(x=>x.id).sort(),'audit coverage');
 for(const a of d.audit){
  const settings=a.settings;
  ok(settings?.example?.trim()&&Array.isArray(settings.options)&&settings.options.length<=3&&settings.options.every(s=>s.trim()),'missing card configuration '+a.component);
  unique(settings.options,'duplicate card setting');
  ok(Number.isInteger(a.level)&&d.method.levels[a.level-1]&&d.method.changes[a.fit]&&d.method.native[a.strategy],'unknown recommendation');
  for(const field of ['agent','code','test','change','retirement','finding'])ok(a[field]?.trim().length>12,'missing audit evidence '+a.component);
  ok(/^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[a-f0-9]{40}\/.+#L\d+/.test(a.url),'require pinned source');
 }
 const names=plan.list.map(x=>(x.proposedName||x.name).toLowerCase().replace(/[^a-z0-9]/g,''));
 unique(names,'duplicate public name');
 unique(d.items.map(x=>x.guide),'repeated instructions');
 const flattened=plan.list.flatMap(x=>x.members?.map(m=>m.id)||[x.id]);
 equal([...flattened,...d.internal].sort(),[...ids].sort(),'incomplete projection');
 return plan;
}
const plan=validate(d);
let tested=0;
const fault=(fn,re)=>{const sample=structuredClone(d);fn(sample);throws(()=>validate(sample),re);tested++};
fault(x=>{const [a,b]=x.groups.filter(q=>q.measures);b.measures.push(a.measures[0])},/duplicate metric owner/);
fault(x=>x.skillLibrary.study.actions[0].rule='unresolved',/incomplete pure skill/);
fault(x=>x.skillLibrary.study.actions[0].action=x.skillLibrary.study.actions[1].action,/duplicate proposal link/);
fault(x=>delete x.skillLibrary.shared.ownership,/missing shared reference/);
fault(x=>x.skillLibrary.shared.intent.owner='missing',/unknown rule owner/);
fault(x=>x.skillLibrary.shared.intent.text=x.skillLibrary.shared.reuse.text,/duplicate or empty rule/);
fault(x=>x.skillLibrary.study.shared={},/second rule source/);
fault(x=>x.skillLibrary.study.actions[0].method+=x.skillLibrary.shared.intent.text,/inline copy of rule/);
fault(x=>x.items.find(i=>i.id==='cli').searchAliases.push('/aiur'),/reserved \/aiur root/);
fault(x=>x.items.find(i=>i.id==='scheduled-jobs').searchAliases=[],/ambiguous historical term/);
fault(x=>x.items.find(i=>i.id==='work-claims').trial.action='ticket',/duplicate skill action/);
fault(x=>delete x.groups[0].trial.goal,/missing demo/);
fault(x=>delete x.groups.find(q=>q.measures).measures[0].unit,/incomplete metric/);
fault(x=>x.measurement.routes.analytics.push('missing'),/unknown measurement owner/);
fault(x=>x.recipes.pop(),/missing checkpoint/);
fault(x=>x.groups[0].members.push(x.groups[1].members[0]),/multiple homes/);
fault(x=>x.authority.push({...x.authority[0],id:'cli'}),/duplicate authority/);
fault(x=>x.items[0].related.push('missing'),/bad link/);
fault(x=>x.reg.unrouted=[],/registry coverage/);
fault(x=>x.items[0].guide=x.items[1].guide,/repeated instructions/);
fault(x=>x.standalone.agents.pop(),/both agents required/);
fault(x=>x.standalone.examples[0].ids.push('system-utilities'),/unknown example component/);
fault(x=>x.groups[0].skill='',/missing native skill route/);
fault(x=>x.groups[0].skill='/aiur',/invalid Aiur skill prefix/);
fault(x=>x.items[0].skill='/other',/invalid Aiur skill prefix/);
fault(x=>x.recipes[0].skill='/aiur-',/invalid Aiur skill prefix/);
fault(x=>x.dashboardPolicy.owner='missing',/missing dashboard owner/);
fault(x=>delete x.dashboardPolicy.slots.panel,/invalid dashboard slots/);
fault(x=>x.dashboardPolicy.test='',/incomplete dashboard contract/);
fault(x=>delete x.audit[0].settings,/missing card configuration/);
fault(x=>x.audit[0].settings.options=['Scope','Scope'],/duplicate card setting/);
fault(x=>x.audit.pop(),/audit coverage/);
fault(x=>x.audit[0].level=0,/unknown recommendation/);
fault(x=>x.audit[0].retirement='',/missing audit evidence/);
fault(x=>x.standalone.hosts[0].component='missing',/unknown host/);
fault(x=>x.groups[0].icon=x.items[0].icon,/duplicate component icon/);
fault(x=>x.homepage.categories[0].cats.pop(),/directory category coverage/);
fault(x=>delete x.groups[0].mcp,/missing MCP assessment/);
fault(x=>{const [a,b]=x.groups.flatMap(t=>t.operations||[]);b.bindings.mcp=a.bindings.mcp},/duplicate MCP tool/);
fault(x=>x.groups[0].mcp.operation={id:'unexpected'},/inconsistent MCP declaration/);
fault(x=>{const [a,b]=x.groups.flatMap(t=>t.operations||[]);b.id=a.id},/duplicate operation owner/);
fault(x=>delete x.groups.find(g=>g.operations).operations[0].bindings.dashboard,/missing pilot interface/);
for(const host of d.standalone.hosts)for(const x of plan.list){
 const prompt=makeRequest(host,[x],x.short);
 ok(prompt.includes(host.where)&&prompt.includes(x.proposedName||x.name)&&prompt.includes(x.skill)&&!prompt.includes('undefined'));
}
const title=x=>x.proposedName||x.name;
const home=id=>d.internal.includes(id)?null:plan.owner.get(id)?.id||id;
const extras=x=>x.command?{command:x.command,decision:x.decision}:{};
const rows=d.items.map(x=>({id:x.id,name:x.name,goal:x.short,form:x.form,record:'components/'+x.id+'.json',proposed_home:home(x.id),...(x.proposedName?{proposed_name:x.proposedName}:{}),...extras(x)}));
const entries=plan.list.map(x=>({id:x.id,icon:x.icon,mcp:x.mcp,measurement_contract:'#/measurement_policy',...(x.measures?{measures:x.measures}:{}),...(x.operations?{operations:x.operations}:{}),name:title(x),goal:x.short,proposed_skill:x.skill,skill_route:skillRoute(x),demo_prompt:tryPrompt(x),members:x.members?.map(m=>m.id)||[x.id],category:d.cats[x.cat][0],settings_contract:'#/configuration_policy',settings:plan.audit.get(x.id).settings,ui_contract:'#/dashboard_policy',interface_contract:'#/standalone/composition',packaging:'#/standalone/distribution',...(x.shipSeparately?{independent_releases:x.members.map(m=>m.id)}:{}),...extras(x)}));
const output=(path,record)=>{
 if(process.argv.includes('--write'))writeFileSync(file(path),JSON.stringify(record,null,1));
 equal(read(path),record,'stale '+path);
};
const index={configuration_policy:d.configurationPolicy,kind:'Research proposal',snapshot:d.preview.snapshot,usage:'Resolve each operation through proposed_home. A null home is internal. Shared skill routes are discovery only. This review does not certify an installed component, benchmark or release.',components:rows,proposed_entries:entries,registry_revision:d.reviewedRegistry,standalone:d.standalone,proposed_authority:d.authority.map(a=>({...a,proposed_home:home(a.id)}))};
index.dashboard_policy=d.dashboardPolicy;
index.skill_library={status:'Proposed paths. Use the component and action to select one owned guide. Resolve only referenced rules. Test the selected installation offline.',...d.skillLibrary};
index.icon_policy=d.homepage.iconPolicy;
index.mcp_policy=d.mcpPolicy;
index.operation_audit=d.operationAudit;
index.measurement_policy=d.measurement;
index.listener_policy=d.listenerPolicy;
const lp=d.listenerPolicy;
equal(Object.keys(lp.modes),['steer','sync','async','mute']);
equal(lp.wakeCases.length,16,'incomplete wake fixtures');
for(const name of Object.keys(lp.modes)){
 const rows=lp.wakeCases.filter(r=>r.mode===name);
 equal(rows.length,4);
 unique(rows.map(r=>[r.addressed,r.from_agent].join('/')),'duplicate listener case');
 for (const supported of [true,false]) {
  const shown=listenerRows(lp,name,supported);
  equal(shown.length,rows.length);
  rows.forEach((row,i)=>{
   const result=shown[i].result;
   equal(/^(Wake for delivery|Ping only)$/.test(result),supported&&row.wakes,'wrong wake');
   equal(result==='Ping only',supported&&row.wakes&&name==='async','wrong ping');
  });
 }
}
const listenerIds=[lp.owner,lp.adapter,lp.inbox,lp.device];
for(const [id,key] of [[lp.owner,'interruption'],[lp.adapter,'listener-adapter'],[lp.inbox,'inbox-preview'],[lp.device,'device-alert']]){
 ok(d.authority.find(a=>a.key===key)?.id===id,'inconsistent listener ownership');
}
index.example_workflows={owner:'group-workflow',status:'proposed',examples:d.recipes};
unique(d.recipes.map(r=>r.id),'repeated recipe');
for(const r of d.recipes)ok(r.stages.length&&r.prompt&&r.trial&&r.goal&&r.name,'incomplete workflow example');
const directory={preview:true,prompt:d.prompt,recipes:d.recipes.map(({prompt,...r})=>r),principle:d.method.northStar,levels:d.method.levels.map(x=>x[0]),categories:d.homepage.categories.map(({cats,...rest})=>rest),
 components:plan.list.map(x=>({
  id:x.id,name:title(x),icon:x.icon,category:d.homepage.categories.find(g=>g.cats.includes(x.cat)).id,
  area:d.cats[x.cat][0],settings:plan.audit.get(x.id).settings,skill:x.skill,trial:x.trial,judgment:plan.audit.get(x.id).agent,operation:plan.audit.get(x.id).code,summary:x.short,example:x.example,level:plan.audit.get(x.id).level,
  also:[...new Set([x.name,...skillAliases(x),...(x.id==='group-workflow'?d.recipes.flatMap(r=>r.skill?[r.skill,...skillAliases(r)]:[]):[]),...(x.members||[]).flatMap(m=>[m.name,m.skill,...skillAliases(m)])])].filter(s=>s!==title(x)&&s!==x.skill)
 }))};
const ids=new Set(directory.components.map(c=>c.id));
// The research archive includes both deferred designs. Check every tool against
// its reviewed guide even when the public homepage groups or omits it.
const guides=readGuides(fileURLToPath(new URL('../../implementation/',import.meta.url)));
equal(proposals.map(t=>t.component).sort(),[...ids].sort(),'missing or stale component guides');
equal(proposals.map(t=>t.id).sort(),[...guides.keys()].sort(),'missing guide diagram');
for(const {id} of proposals){
 const {input,work,signal,recipient,outputs}=guides.get(id).diagram;
 for(const [icon] of [input,work,signal,recipient,...outputs].filter(Boolean))ok(strokes[icon],'invalid diagram '+id);
}
for(const t of tickets()){
 ok(t.events[t.i]&&t.delay>0);
 for(const rework of [true,false]){
  const steps=journey({...t,rework});
  equal([...new Set(steps.map(e=>e.phase))],phases.map((_,i)=>i));
  equal(steps.some(e=>e.state==='Rework'),rework);
  equal(steps.at(-1).state,'Merged');
  for(const e of steps)ok(ids.has(e.source)&&ids.has(e.target)&&e.topic.startsWith('ticket.'+t.n+'.'),'invalid message route');
 }
}
for(const recipe of directory.recipes){
 const value=tryPrompt(directory.components.find(c=>c.id==='group-workflow'),recipe);
 equal(value,recipe.trial);
 checkPrompt(value,'Workflow Engine');
}
for (const c of directory.components)ok(c.example&&c.skill&&c.level,'incomplete marketing entry '+c.id);
for(const [id,aliases] of [['request',['/commands','/aiur-command','/aiur-steer']],['group-tickets',['/work-start ticket']],['work-claims',['/work-start claim']],['group-workflow',['/meta-improve']],['workspace-prewarming',['/prewarm']]]){
  const c=directory.components.find(x=>x.id===id);
  ok(aliases.every(alias=>c.also.includes(alias)),'missing search alias for '+id);
 }
ok(!/\b(?:Claude|Codex)\b/i.test(JSON.stringify(directory)),'provider-specific copy in marketing directory');
const legacy={saved:['group-commands','command-widget','request'],reviews:{'group-commands':{state:'Group',note:'Review the design'},'ogm-commands':{state:'Pending',note:'Follow up'}}};
migrateReviewKeys(legacy);
equal(legacy.saved,['request','request-widget']);
equal(legacy.reviews.request,{state:'Group',note:'Review the design'});
equal(legacy.reviews['ogm-request'].note,'Follow up');
equal(currentId('command-requests'),'request-service');
equal(currentHash('#component/group-commands'),'#component/request');
equal(currentHash('#spectrum/audit-group-commands'),'#spectrum/audit-request');
equal(currentHash('#consolidation/commands-change'),'#consolidation/request-change');
equal(currentId('request-intake'),'request-intake');
equal(directory.components.find(c=>c.id==='request').name,'Request');
output('home/directory.json',directory);
index.audit_method=d.method;
index.judgment_audit=d.audit.map(({settings,...audit})=>audit);
index.draft_build_order={source:'graph.json',join:'Match proposed_entries.id to tickets.component. Prerequisites are for integration checks. No implementation or tracker change is authorized.'};
output('components.json',index);
for(const [i,x] of d.items.entries()){
 const {proposed_home,proposed_name,...base}=rows[i];
 const rec={...base,category:d.cats[x.cat][0],target:x.long,current:x.today,registry_ids:x.reg,proposed_skill:x.skill,example:x.example,evidence:x.refs,related:x.related,benchmark:{status:'unverified',case:x.check,control:d.preview.control},proposed_home};
 if(proposed_name)rec.proposed_name=proposed_name;
 const aliases=skillAliases(x);
 if(aliases.length)rec.search_aliases=aliases;
 if(x.verification)Object.assign(rec,{verification:x.verification,standalone:x.standalone});
 if(x.sourceKind)rec.source_kind=x.sourceKind;
 if(x.profiles){
  unique(x.profiles.map(r=>r.id),'duplicate role profile');
  ok(x.profiles.every(r=>r.name&&r.trigger&&r.required&&r.tools&&r.optional&&r.proof),'incomplete starter role');
  rec.proposed_profiles=x.profiles;
 }
 rec.operation_guidance=x.guide;
 if(proposed_home){
  const homeEntry=entries.find(e=>e.id===proposed_home);
  rec.skill_route=homeEntry.skill_route;
  if(x.skill!==homeEntry.proposed_skill)rec.alternate_context=x.skill;
 }
 if(proposed_home){
  rec.mcp_assessment="See proposed_entries in ../components.json for "+proposed_home;
  rec.icon=entries.find(e=>e.id===proposed_home).icon;
  rec.standalone_requirement='../components.json#/standalone';
  rec.packaging='../components.json#/standalone/distribution';
  rec.interface_contract='../components.json#/standalone/composition';
  rec.ui_contract='../components.json#/dashboard_policy';
  if(listenerIds.includes(x.id))rec.listener_contract='../components.json#/listener_policy';
 }
 output(base.record,rec);
}
equal(readdirSync(file('components/')).filter(n=>n.endsWith('.json')).sort(),rows.map(x=>x.id+'.json').sort(),'orphan files');
console.log('Verified',Object.keys(d.reg).length,'source IDs,',rows.length,'capabilities,',entries.length,'homes,',d.internal.length,'internal,',d.authority.length,'authority rules,',d.ogm.length,'separate OGM proposals.',tested,'negative cases passed. All public prompt examples checked.');
