import assert from 'node:assert/strict';
import {trial,worksheet,analyze} from '../dist/factory-trial.js';
import {groups} from '../dist/home/compare.js';
import {factories,source} from '../dist/home/factories.js';
import {readFileSync} from 'node:fs';
const plan=JSON.parse(readFileSync(new URL('../dist/graph.json',import.meta.url)));
const owner=plan.tickets.find(t=>t.id===trial.parent);
assert.deepEqual(owner.subtasks,[trial]);
for(const s of trial.specimens){
 const ticket=plan.tickets.find(t=>t.id===s.ticket);
 assert.equal(ticket.wave,1);
 assert.equal(ticket.factory_trial,trial.link);
}
const features=groups.flatMap(([,rows])=>rows);
for(const [, ...cells] of features){
 assert.equal(cells.length,factories.length);
 cells.forEach(([text,path],i)=>{
  assert(text.length);
  assert.match(source(factories[i],path),/^https:\/\/github\.com\/.+\/blob\/[0-9a-f]{40}\/.+#L\d+(-L\d+)?$/);
 });
}
const test=worksheet();
assert.equal(test.runs.length,30);
assert.equal(analyze(test)[0].rows[0].time,null);
Object.assign(test.controls,{model_build:'test',effort:'test',host_image:'test',worker_limit:1,deadline_ms:10000,token_cap:8000,permissions:'test'});
for(const p of trial.participants)test.controls.pins[p.id]='test';
for(const r of Object.values(test.controls.revisions))for(const key in r)r[key]='test';
test.runs.slice(0,10).forEach((r,i)=>Object.assign(r,{receipt:String(i),status:'pass',elapsed_ms:r.round*1000,input_tokens:350,cached_input_tokens:120,output_tokens:150,retries:0,human_ms:0}));
const score=()=>analyze(test)[0];
assert.equal(score().paired,2);
assert.equal(score().rows[0].time,1500);
assert.equal(score().rows[0].tokens,500);
test.runs[0].status='failed';
assert.equal(score().rows[0].tokens,1000);
assert.equal(score().rows[1].time,2000);
test.runs[0].output_tokens=null;
assert.equal(score().rows[1].tokens,null);
test.runs[3].status='pending';
assert.equal(score().complete,1);
assert.equal(score().rows[0].tokens,500);
test.runs[1].elapsed_ms=12000;
assert.throws(score,/budget/);
test.runs[1].elapsed_ms=1000;
test.runs[1].receipt='0';
assert.throws(score,/receipt/);
test.runs[1]=test.runs[0];
assert.throws(score,/Duplicate/);
console.log('Checked',features.length*factories.length,'citation paths, trial ownership, assignments, matching, cache accounting, misses, caps and missing data.');
