import {groupProviders} from './provider-tags.js';
import {balanceFor} from './balance.js';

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
  return {...lead,...balanceFor(members),name,category,members,interfaces,library,cli,spec,providers:groupProviders(members),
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
