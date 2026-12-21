// Shared by the map, filters and selected component.
export const levels=[
 ['Skill only','An agent uses existing tools.'],
 ['Skill-led','An agent leads. Code handles a small, repeatable task.'],
 ['Shared','An agent decides and code verifies the result.'],
 ['Code-led','Code runs the task. An agent can handle exceptions.'],
 ['Code','Routine execution needs no model judgment.']
];

// Each tool has one vote. Round once, with a half step going to the higher
// band. The result can be a band that none of the individual tools occupy.
/** @param {readonly {name: string, level: number}[]} members */
export function balanceFor(members){
 const level=Math.round(members.reduce((sum,m)=>sum+m.level,0)/members.length);
 const [label,meaning]=levels[level-1];
 if(members.length===1)return {level,label,meaning};
 const tools=members.map(m=>m.name+' — '+levels[m.level-1][0]).join('. ');
 return {level,label,meaning:'Rounded average of '+members.length+' tools. '+tools+'.'};
}
