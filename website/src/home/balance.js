// Shared by the map, filters and selected component.
export const levels=[
 ['Skill only','An agent uses existing tools.'],
 ['Skill-led','An agent leads. Code handles a small, repeatable task.'],
 ['Shared','An agent decides and code verifies the result.'],
 ['Code-led','Code runs the task. An agent can handle exceptions.'],
 ['Code','Routine execution needs no model judgment.']
];

// A group occupies one ring, but its tools can use different amounts of code.
export function balanceFor({members,level}){
 const bands=[...new Set(members.map(m=>m.level))].sort((a,b)=>a-b);
 const [label,meaning]=levels[level-1];
 if(bands.length===1)return {label,meaning,ring:'Determinism is '+label};
 const example=members.find(m=>m.level===level);
 return {
  label:bands.map(b=>levels[b-1][0]).join(' + '),
  meaning:members.map(m=>m.name+' — '+levels[m.level-1][0]).join('. '),
  ring:example.name+' is '+label+'. Other tools vary'
 };
}
