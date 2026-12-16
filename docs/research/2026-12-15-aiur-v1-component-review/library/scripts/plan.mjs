// Read-only consistency checks for the draft planning pack and the native graph.
import {readFileSync,writeFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {operationSections,pathPreview} from '../dist/operations.js';
import {metricList,metricView,measureSections,studyView,checkpointView} from '../dist/measure.js';
import {dashboardSections} from '../dist/dashboard-review.js';
import {projection} from '../dist/proposal.js';
import {split} from '../dist/rollout-ui.js';
import {makePlan} from '../dist/build-plan.js';
import {graph,wire,scopeSlice} from '../dist/build-graph.js';
import {parseBuildOrder} from '../dist/aiur-build-order/parse.js';
const source=JSON.parse(readFileSync(new URL('../dist/catalog.json',import.meta.url),'utf8'));
assert.deepEqual(split(70,10),[7,3]);
for(const total of [0,1,101,10000])for(let percentage=0;percentage<=100;percentage++){
 const [left,right]=split(percentage,total);
 assert(left>=0&&right>=0&&left+right===total);
}
const catalog=projection(source);
const data=makePlan(catalog);
const {tickets,capstone,critical_path:path}=data;
const by=new Map(tickets.map(t=>[t.id,t]));
const homes=new Map(tickets.map(t=>[t.component,t]));
const sorted=xs=>[...xs].sort();
assert.equal(by.size,tickets.length);
assert.equal(homes.size,tickets.length);
assert.deepEqual(sorted(homes.keys()),sorted(catalog.list.map(x=>x.id)));
// Milestones express priority. A pilot may reuse earlier work without waiting for
// the entire preceding milestone, but must include its own hard prerequisites.
const rollout=data.rollout;
assert.deepEqual(rollout.map(s=>s.key),['handoff','coordinate','allocation','dispatch','adopt','extend']);
assert.deepEqual(rollout.flatMap(s=>s.tickets),tickets.map(t=>t.id),'Each ticket must appear once in priority order');
const available=new Set();
for(const s of rollout){
 assert(s.tickets.length&&s.pilot.length&&s.proof.length,'Empty milestone or trial: '+s.key);
 for(const id of s.tickets){
  const t=by.get(id);
  assert.equal(t.milestone,s.key,id);
  assert.equal(t.priority,s.title,id);
  assert.equal(t.impact,available.size+1,id);
  for(const dep of t.depends_on)assert(available.has(dep),id+' precedes prerequisite '+dep);
  available.add(id);
 }
 const goals=[...s.pilot,...s.proof];
 assert.equal(new Set(goals).size,goals.length,'Repeated pilot or proof target: '+s.key);
 for(const [targets,actual] of [[s.pilot,s.pilot_with_dependencies],[goals,s.proof_with_dependencies]]){
  const needed=new Set(targets);
  for(const id of needed){
   assert(available.has(id),s.key+' requires unavailable ticket '+id);
   for(const dep of by.get(id).depends_on)needed.add(dep);
  }
  assert.deepEqual(actual,[...available].filter(id=>needed.has(id)),'Wrong dependency closure or order: '+s.key);
 }
}
assert.equal(tickets[0].component,'group-runner');
assert.deepEqual(rollout[0].pilot_with_dependencies,[tickets[0].id],'First supervised run must stand alone');
assert.deepEqual(rollout.at(-1).proof_with_dependencies,[...by.keys()],'Final proof must cover the complete plan');
console.log('Verified',rollout.length,'milestones, ordered pilot and proof dependencies, and the standalone first run.');
assert.deepEqual(sorted(data.contains.slice(1+data.epics.length).flatMap(c=>c.children)),sorted(by.keys()));
assert.deepEqual(sorted(data.epics.flatMap(e=>e.features)),sorted(data.features.map(f=>f.key)));
assert(tickets.every(t=>data.features.some(f=>f.key===t.feature&&f.epic===t.epic)));
const subtask=homes.get('dashboard').subtasks[0];
assert.equal(subtask.parent,homes.get('dashboard').id);
assert(subtask.tracker===null&&subtask.partners.every(id=>by.get(id).design_brief===subtask.link));
assert(tickets.every(t=>t.visual_review==='#design/dashboard-review'));
const files=tickets.flatMap(t=>t.owner_paths);
assert.equal(files.length,new Set(files).size);
const covered=new Set();
function visit(id){
 if(covered.has(id))return;
 covered.add(id);
 const t=by.get(id);assert(t,id);
 for(const link of ['depends_on','suggested_after','serializes_with']){
  assert.equal(t[link].length,new Set(t[link]).size);
  for(const k of t[link])assert(k!==id&&by.has(k),k);
 }
 for(const k of t.depends_on){assert(by.get(k).wave<t.wave);visit(k)}
 assert.equal(t.wave,1+Math.max(0,...t.depends_on.map(k=>by.get(k).wave)));
}
visit(capstone);
assert.equal(covered.size,tickets.length);
assert.equal(path.length,by.get(capstone).wave);
assert.equal(path.at(-1),capstone);
for(const [i,id] of path.entries())if(i)assert(by.get(id).depends_on.includes(path[i-1]));
for(const t of tickets){
 assert(t.interface_review==='#design/interface-audit'&&t.acceptance.includes(catalog.standalone.composition.inventory),'interface audit missing '+t.id);
 assert(t.owner_paths.length&&t.acceptance.length&&t.acceptance.every(Boolean)&&t.example&&t.why&&t.skill&&t.risk,t.id);
 assert(t.skill.startsWith('/aiur-'),'unprefixed ticket skill '+t.id);
 assert(t.complexity>=1&&t.complexity<=5&&t.tracker===null);
 assert.equal(t.status,'planned');
 const ids=[t.id,...t.depends_on,...tickets.filter(q=>q.depends_on.includes(t.id)).map(q=>q.id)];
 const svg=graph(data,ids);
 assert(!/undefined|NaN/.test(svg));
 assert.equal(svg.match(/data-ticket=/g)?.length,ids.length);
 assert(svg.includes('tabindex="0"'));
}
assert.deepEqual(homes.get('group-runner').depends_on,[]);
assert.deepEqual(sorted(tickets.filter(t=>t.independent_releases.length).map(t=>t.component)),['group-build-order','group-chat','request']);
assert(!tickets.some(t=>t.id!==capstone&&t.depends_on.includes(homes.get('executor-fallback').id)));
assert(!tickets.some(t=>t.id!==capstone&&t.depends_on.includes(homes.get('dashboard').id)));
for(const t of tickets){
 const a=catalog.audit.get(t.component);
 assert.deepEqual(t.proposed_settings,a.settings);
 assert.equal(t.native_comparison,a.retirement);
 assert(t.acceptance.includes(a.test));
 assert(t.skill_responsibility===a.agent&&t.code_responsibility===a.code);
}
for(const h of catalog.standalone.hosts.filter(h=>h.component))assert(homes.get(h.component).acceptance.includes(catalog.standalone.composition.test));
for(const host of ['cli','tui','stream-deck','web-api-host','mcp-server'])assert.deepEqual(homes.get(host).depends_on,['BO-04']);
assert.deepEqual(homes.get('mcp-builder').depends_on,[]);
for(const id of ['group-usage','group-chat','group-quota'])assert(!homes.get(id).depends_on.includes('BO-53'));
assert.deepEqual(homes.get('dashboard').depends_on,['BO-47']);
for(const [id,operation] of [['group-usage','usage.ticket'],['group-quota','quota.windows']]){
 assert.deepEqual(homes.get(id).operations,[operation]);
 assert(homes.get(id).depends_on.every(id=>id==='BO-04'),'interface requirement leaked into the package graph');
}
const request=homes.get('request');
assert.equal(request.id,'BO-15');
assert.equal(request.title,'Request');
assert.equal(request.skill,'/aiur-request');
assert.deepEqual(request.independent_releases,['request-service','request-widget']);
assert.deepEqual(request.operations,['request.open','request.respond']);
assert.deepEqual(request.metric_ids,['request/response_time']);
for(const {key} of [...data.epics,...data.features]){
 const members=tickets.filter(t=>[t.feature,t.epic].includes(key));
 assert(members.length);
 const slice=scopeSlice(members);
 assert.deepEqual(sorted(slice.ids),sorted(new Set(members.flatMap(t=>[t.id,...t.depends_on]))));
 assert.equal(slice.external.size,slice.ids.length-members.length);
 const scoped=graph(data,slice.ids);
 assert.equal(scoped.match(/data-ticket=/g).length,slice.ids.length);
}
const continuous=homes.get('group-workflow').subtasks[0];
assert.equal(continuous.parent,homes.get('group-workflow').id);
assert.equal(continuous.link,'#design/meta-improve');
assert(continuous.tracker===null && continuous.recipe==='meta-improve');
assert(homes.get('group-workflow').acceptance.includes(continuous.deliver));
assert(tickets.every(t=>t.acceptance.includes(catalog.measurement.common)));
assert.deepEqual(homes.get('group-experiments').depends_on,[]);
assert(!tickets.some(t=>t.id!==capstone&&t.depends_on.includes(homes.get('group-delivery').id)));
const names=new Set(catalog.list.flatMap(x=>[x.id,...(x.members||[]).map(m=>m.id)]));
for(const m of metricList(catalog)){
 assert(homes.get(m.owner.id).metric_ids.includes(m.id));
 for(const client of ['panel','cli','mcp','web','direct','tui']){
  const result=metricView(m,client,String);
  assert(result.includes(m.rule)&&result.includes(m.id)&&result.includes(m.owner.proposedName||m.owner.name)&&!result.includes('undefined'));
 }
}
assert(studyView(0).includes('Inconclusive')&&studyView(1).includes('Illustrative')&&studyView(2).includes('Hold expansion'));
assert(checkpointView(0).includes('130,000')&&checkpointView(1).includes('event key')&&checkpointView(2).includes('Verification pending'));
for(const card of measureSections(source,catalog,String)){
 assert(!JSON.stringify(card).includes('undefined'));
 assert(card[6].every(id=>names.has(id)));
}
console.log('Checked',metricList(catalog).length,'example metrics in six interfaces, three studies, the checkpoint and all ticket requirements.');
const cards=[...operationSections(source,catalog,String),...dashboardSections(source,String)];
for(const card of cards){
 assert(!JSON.stringify(card).includes('undefined'));
 for(const id of card[6])assert(homes.has(id),id);
}
for(const owner of catalog.list)for(const op of owner.operations||[]){
 for(const client of ['cli','dashboard','client','mcp','http','tui']){
  const html=pathPreview(op,owner,homes.get(owner.id),client,String);
  assert(html.includes(op.id)&&!html.includes('undefined'));
  if(op.bindings[client])assert(html.includes(op.bindings[client]));
  else assert(owner.id==='request'&&client==='mcp'&&html.includes('outside the proposed pilot'));
 }
}
const file=new URL('../dist/graph.json',import.meta.url);
if(process.argv.includes('--write'))writeFileSync(file,JSON.stringify(data,null,1)+'\n');
assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),data,'graph.json differs from catalog or plan');
const doc=wire(data);
assert(parseBuildOrder(doc).ok);
const svg=graph(data);
assert.equal(svg.match(/data-ticket=/g).length,tickets.length);
assert.equal(svg.match(/data-edge-kind="depends_on"/g).length,tickets.flatMap(t=>t.depends_on).length);
console.log('Verified',tickets.length,'draft tickets and focused trees. Waves',doc.waves.map(w=>w.tickets.length).join('/'),'· full library',path.join(' → '));
