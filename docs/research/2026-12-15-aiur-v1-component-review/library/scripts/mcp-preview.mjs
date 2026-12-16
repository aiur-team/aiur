// Fixture and selection checks for the planning site, not live protocol tests.
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {projection} from '../dist/proposal.js';
import {pilot,previewTools,mcpSections} from '../dist/mcp.js';
const d=JSON.parse(readFileSync(new URL('../dist/catalog.json',import.meta.url)));
const p=projection(d),tools=pilot(p);
assert.deepEqual(tools.map(x=>x.tool),['aiur_quota_windows','aiur_ticket_usage']);
assert.equal(new Set(tools.map(t=>t.grant)).size,tools.length);
let n=0;
for(const transport of ['local','remote','none']){
 for(let installed=0;installed<4;installed++)for(let permitted=0;permitted<4;permitted++){
  const enabled=tools.filter((t,i)=>installed & 1<<i).map(t=>t.owner);
  const grants=tools.filter((t,i)=>permitted & 1<<i).map(t=>t.grant);
  const seen=previewTools(tools,{transport,enabled,grants});
  assert.deepEqual(seen,tools.filter((t,i)=>transport!=='none'&&Boolean(installed & permitted & (1<<i))));
  n++;
 }
}
const {capacity}=d.mcpPolicy.examples;
const [quota,ticket]=tools.map(x=>x.fixture);
assert.deepEqual([quota.weekly_percent,quota.five_hour_percent,quota.remaining_percent],[36,50,50]);
assert.deepEqual(ticket.totals.tokens,{input:120,output:30});
assert(capacity.remaining_percent>capacity.reserve_percent && capacity.projected_percent<capacity.reserve_percent);
assert.equal(capacity.state,'reserved');
assert(p.list.every(x=>d.mcpPolicy.routes[x.mcp.route]));
const cards=mcpSections(d,p,String);
assert(!JSON.stringify(cards).includes('undefined'));
const targets=new Set([...d.items,...p.groups].map(x=>x.id));
for(const card of cards)for(const id of card[6])assert(targets.has(id));
console.log('Checked '+n+' combinations of connection, selection and permission, '+p.list.length+' route recommendations and fixture outputs.');
