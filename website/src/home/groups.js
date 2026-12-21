import {needs} from './needs.js';
import {groupProviders} from './provider-tags.js';

// A card describes the whole job. The first tool supplies its stable key,
// icon and example command. Each tool keeps its own guide and public URL.
export function groupDirectory(data){
 const tools=new Map(data.components.map(c=>[c.id,c])),owner=new Map();
 const components=data.groups.map(({name,category,members:ids,summary,features,diagram})=>{
  const members=ids.map(id=>tools.get(id));
  const lead=members[0];
  for(const member of members)owner.set(member.id,lead.id);
  const interfaces=[...new Set(members.flatMap(m=>m.interfaces))];
  const library=[...new Set(members.flatMap(m=>m.library??[]))];
  const cli=members.find(m=>m.cli)?.cli;
  const spec=members.length>1?'/docs/?group='+name.toLowerCase()+'#component-detail':lead.spec;
  return {...lead,name,category,members,interfaces,library,cli,spec,providers:groupProviders(members),
   summary:summary||lead.summary,features:features??lead.features,diagram:diagram??lead.diagram};
 });
 // Only build inputs between groups. The final cross-package test checks the
 // assembled factory and would otherwise make nearly every tool point to Tests.
 const graph={},via=new Map();
 for(const {id,members} of components){
  const inputs=new Set();
  for(const member of members){
   if(member.id==='group-testing')continue;
   for(const slug of needs[member.id]??[]){
    const to=owner.get(slug);
    if(to===id||!to)continue;
    inputs.add(to);
    const key=id+'/'+to;
    if(!via.has(key))via.set(key,[]);
    via.get(key).push([member,tools.get(slug)]);
   }
  }
  graph[id]=[...inputs];
 }
 return {...data,components,tools,owner,graph,via};
}
