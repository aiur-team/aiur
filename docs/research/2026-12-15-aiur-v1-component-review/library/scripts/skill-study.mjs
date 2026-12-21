// Render only the procedure examples and rule owners. Keep the study narrative and pilots editable.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {skillRoute} from '../../../../../website/src/home/trials.js';

const path=name=>new URL(name,import.meta.url);
const read=name=>JSON.parse(readFileSync(path(name),'utf8'));
const {shared,study}=read('../src/policies.json').skillLibrary;
const {groups,items}=read('../src/catalog.json');
const homes=new Map(read('../../inventory.json').map(x=>[x.component,x]));
const routes=new Map();
const consumers=new Map(Object.keys(shared).map(id=>[id,[]]));
function link(owner){
 const {id,study}=homes.get(owner);
 return '['+id+']('+study.replace(/^studies\//,'')+')';
}
for(const row of [...items,...groups]){
 if(!homes.has(row.id))continue;
 const route=skillRoute(row);
 routes.set(row.id,route);
 if(route.reference)consumers.get(route.reference).push(link(row.id));
}
const sections=[];
for(const a of study.actions){
 const command=routes.get(a.owner).entry+' '+a.action;
 const anchor=a.title.toLowerCase().replace(/\?/g,'').replaceAll(' ','-');
 consumers.get(a.rule).push('[`'+command+'`](#'+anchor+')');
 const sources=a.sources.map(key=>{
  const [name,url]=study.sources[key];
  return '['+name+']('+url+')';
 });
 sections.push('### '+a.title,
  '`'+command+'` · '+link(a.owner)+' · [Rule '+a.rule+'](#rule-'+a.rule+')',
  a.method,'**Example.** '+a.example,'**Pass.** '+a.pass,'**Boundary.** '+a.boundary,
  sources.join(' · '));
}
sections.push('## Shared references and their owners',
 'Read only the rules named by the chosen action and the current step. The owner maintains one source. A standalone guide can ship the selected text without installing its author’s component. Consumers below link back to the relevant studies and procedures.');
for(const [id,{owner,text}] of Object.entries(shared)){
 sections.push('### Rule '+id,text,
  '**Owner** '+link(owner)+' · **Used by** '+consumers.get(id).sort().join(' · '));
}
const file=path('../../studies/skills.md');
const source=readFileSync(file,'utf8');
const start=source.indexOf('\n### ',source.indexOf('## Fifteen procedure drafts\n'))+1;
// Preserve the hand-written verification route after the generated rule table.
const end=source.indexOf('**Optional follow-up.** ',source.indexOf('## Shared references and their owners'));
assert(start>0&&end>start&&source.indexOf('## Installation checks\n')>end,'Missing skill study sections');
const rendered=source.slice(0,start)+sections.join('\n\n')+'\n\n'+source.slice(end);
if(process.argv.includes('--write'))writeFileSync(file,rendered);
assert(readFileSync(file,'utf8')===rendered,'Stale studies/skills.md. Run node library/scripts/skill-study.mjs --write');
console.log('Checked',study.actions.length,'procedures and',consumers.size,'shared rules.');
