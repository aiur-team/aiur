import {invocation, skillAliases, skillRoute} from './home/trials.js';
import {skillDrafts} from './pure-skills.js';

const ogm='https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/';

// A historical spelling can match several members with different owners.
// Discovery returns choices. It never invokes a skill.
export function skillMatches(items,phrase){
 const current=items.filter(x=>x.skill===phrase||invocation(x)===phrase);
 if(current.length)return current;
 return items.filter(x=>[x,...(x.members||[])].some(m=>skillAliases(m).includes(phrase)||m.skill===phrase));
}

// Read the same public homes and actions as the directory. A group contributes one route.
export function skillMap({d,plan,block,chooser,p,line,details,refs,esc}){
 const shared=d.skillLibrary.shared;
 const entries=new Map(),previous=new Set(),owners=new Map();
 const uses=new Map(Object.keys(shared).map(id=>[id,[]]));
 const drafts=skillDrafts(d.skillLibrary,plan);
 const draftLink=a=>'<a class="inlineUnit" href="#guide/pure-skills/'+esc(a.action)+'">'+esc(a.command)+'</a>';
 const componentLink=(x,label=x.proposedName||x.name)=>'<a class="inlineUnit" href="#components/'+esc(x.id)+'">'+esc(label)+'</a>';
 const changes=[];
 for(const component of plan.list){
  const route=skillRoute(component);
  const item={component,route};
  owners.set(component.id,component);
  previous.add((route.previous||route.entry).split(' ')[0]);
  if(route.previous)changes.push(item);
  if(!entries.has(route.entry))entries.set(route.entry,[]);
  entries.get(route.entry).push(item);
  if(route.reference)uses.get(route.reference).push(componentLink(component,route.command));
 }
 for(const a of drafts)uses.get(a.rule).push(draftLink(a));
 const first=skillRoute(owners.get('work-claims')).entry;
 const choices=[...entries].sort(([a],[b])=>Number(b===first)-Number(a===first)||a.localeCompare(b));
 const families=choices.filter(([,items])=>items.length>1);
 const code=value=>'<code>'+esc(value)+'</code>';
 const row=(label,body)=>'<div class="task"><span>'+label+'</span><div>'+body+'</div></div>';
 const rule=id=>{
  const {owner,text}=shared[id];
  return line('Owned by '+componentLink(owners.get(owner)),esc(text));
 };
 const paint=([,items])=>{
  const procedures=items.map(({component:x,route})=>
   row(code(invocation(x)),componentLink(x)+' · '+esc(x.short)+
    '<div>'+code(route.procedure)+'</div>'+
    drafts.filter(a=>a.owner.id===x.id).map(a=>'<div>'+esc(a.title)+' · '+draftLink(a)+'</div>').join('')+
    '<a href="https://aiur.team/#component/'+esc(x.id)+'">Try the sample prompt</a>')).join('');
  const rules=[...new Set(items.map(({route})=>route.reference).filter(Boolean))];
  return procedures+rules.map(rule).join('');
 };
 const html=block(6,'One skill can serve several components',
  p('<strong>Proposed change</strong> · '+previous.size+' entry names would become '+entries.size+' across '+plan.list.length+' components. Renaming entries to start with /aiur- does not change this count. The names below describe a plan. The sample prompts work with example data even before a skill ships.')+
  p('An agent can inspect a stalled ticket with '+code(invocation(owners.get('group-tickets')))+'. A worker ready to take ownership can request '+code(invocation(owners.get('work-claims')))+'. Both consult the same ownership rule. Inspecting the ticket leaves the claim untouched.')+
  refs(['Explore proposed pure skills','#guide/pure-skills'])+
  chooser('skillRoute','Explore a skill',choices)+
  p(esc(d.skillLibrary.naming))+
  p('The action selects one guide. A project or role can require extra instructions for the active step. Load each shared rule once and keep unrelated guidance out of the prompt.')+
  details('Earlier search names · '+changes.length,
   p('V0 names are lookup hints. For /host-jobs, distinguish a timer from an action on a particular machine. Neither choice grants permission.')+
   changes.map(({route})=>row(code(route.previous),skillMatches(plan.list,route.previous).map(x=>componentLink(x,invocation(x))).join(' · ')+'<br>'+esc(route.reason))).join(''))+
  details('Skills with multiple actions · '+families.length,
   families.map(([entry,items])=>row(code(entry),items.map(({component:x})=>componentLink(x,invocation(x))+' · '+esc(x.proposedName||x.name)).join('<br>'))).join(''))+
  details('Shared rules and their owners · '+uses.size,
   p('The owner maintains the instruction once. Each action refers to it by ID so a correction reaches every caller on the next release.')+
   [...uses].map(([id,links])=>row(code(id),rule(id)+links.join(' · '))).join(''))+
  details('How Open Game Maker shares instructions',
   p('New Game routes questions and planning to different guides. Editor routes a phone bug to repair and QA. Both can use the same design workflow. Its mock, prototype and implementation steps share review instructions.')+
   refs(['New Game routes',ogm+'skills/gm-new-game/SKILL.md#L14-L27'],['Planning guide',ogm+'skills/gm-new-game/references/planning.md#L1-L6'],['Editor routes',ogm+'skills/gm-editor/SKILL.md#L26-L44'],['Design steps',ogm+'skills/gm-design-loop/SKILL.md#L15-L24'])+
   p('The UI skill owns the image sizing rule. Image mocks and sprite animation link back to it. A retired entry still sends callers to the right procedure. Tests check the index in both directions.')+
   refs(['Shared sizing rule',ogm+'skills/gm-ui-hud/references/image-distortion.md#L1-L6'],['Mock reference',ogm+'skills/gm-image-mock/SKILL.md#L29'],['Sprite reference',ogm+'skills/gm-sprite-animation/SKILL.md#L63'],['Old entry',ogm+'skills/gm-scope-options/SKILL.md#L6-L11'],['Index checks',ogm+'packages/gm-cli/test/skills-index.test.ts#L21-L46']))+
  details('How to test a standalone install',
   line('One component.','Install only Work Claims. Resolve its action and open every required reference offline. Leave unrelated actions hidden. A missing required guide must identify the missing file before work starts.')+
   line('Two components.','Add Ticket Handling, then remove either component. Test both orders. The remaining action must still find the shared rule. Reject duplicate actions, missing owners, broken links and reference cycles.')+
   line('Two hosts.','Give two compatible agent clients the same sample. Each adapter supplies the same action and required instructions. Render a Claude Artifact or a private Codex Site. Race two sample workers and verify a single winner. Measure time through the verified result against a direct request.')+
   refs(['Open Game Maker pack',ogm+'packages/game-repo-template/src/skills.ts#L58-L92'],['Route checks',ogm+'packages/game-repo-template/src/skill-routing.ts#L24-L63'],['Standalone guide','#guide/standalone'])));
 return {html,choices,paint};
}
