import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {briefs} from '../dist/study-ui.js';
import {methods,questions,studies,bo,keys,ids} from '../dist/study-map.js';
import {personal,sources,url} from '../dist/study-sources.js';
const get=name=>JSON.parse(readFileSync(new URL('../dist/'+name+'.json',import.meta.url)));
const {tickets}=get('graph');
const data=briefs(tickets,get('catalog').audit),known=new Set(data.map(t=>t.id));
assert.equal(data.length,Object.keys(questions).length);
const refs=new Set();
for(const t of data){
 const {m,g,peers,brief}=t;
 for(const k of m)assert(methods[k],k);
 assert.equal(new Set(m).size,m.length);
 assert(studies[g]);
 assert.equal(brief.id,t.id);
 for(const id of peers)assert(known.has(id)&&id!==t.id,id);
 for(const k of [...t.refs,...keys(studies[g][5])])refs.add(k);
 assert(brief.existing_evidence.source&&brief.open_question&&brief.native);
 assert.equal(brief.build_requires.length,t.depends_on.length);
}
for(const [id,[,owner]] of Object.entries(studies)){
 assert.equal(data.find(t=>t.id===bo(owner)).g,id,id);
}
for(const [names,,peers] of personal)for(const id of ids(peers))assert(known.has(id),names);
for(const k of Object.keys(sources))assert(url(sources[k][1]).startsWith('https://'));
assert.deepEqual([...refs].sort(),Object.keys(sources).sort());
console.log('Checked',data.length,'ticket briefs,',Object.keys(studies).length,'shared studies,',refs.size,'references and',personal.flatMap(([n])=>keys(n)).length,'personal entries.');
