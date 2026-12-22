import {groupProviders} from './provider-tags.js';
import {balanceFor} from './balance.js';

// A group uses its first tool as the lead. Standalone capabilities supply
// their own card metadata and leave the tool directory unchanged.
export function groupDirectory(data){
 const tools=new Map(data.components.map(c=>[c.id,c])),owner=new Map();
 const components=data.groups.map(({name,category,members:ids,summary,features,diagram,capability})=>{
  const members=ids.map(id=>tools.get(id));
  const sources=capability?[{name,...capability}]:members;
  const lead=sources[0];
  for(const source of sources)owner.set(source.id,lead.id);
  const interfaces=[...new Set(sources.flatMap(m=>m.interfaces))];
  const library=[...new Set(sources.flatMap(m=>m.library??[]))];
  const cli=sources.find(m=>m.cli)?.cli;
  const spec=capability?.id==='donate'?'/docs/donate':members.length===1?lead.spec:'/docs/?group='+name.toLowerCase()+'#component-detail';
  return {...lead,...balanceFor(sources),name,category,members,interfaces,library,cli,spec,providers:groupProviders(members),
   summary:summary||lead.summary,features:features??lead.features,diagram:diagram??lead.diagram};
 });
 // Dependencies describe selected operations between groups. A task can
 // consume one capability without installing every other related tool.
 const graph=Object.fromEntries(components.map(c=>[c.id,[]])),via=new Map();
 for(const [consumer,supplier,reason] of data.productLinks){
  const from=owner.get(consumer),to=owner.get(supplier);
  graph[from].push(to);
  via.set(from+'/'+to,{consumer,supplier,reason});
 }
 return {...data,components,tools,owner,graph,via};
}
