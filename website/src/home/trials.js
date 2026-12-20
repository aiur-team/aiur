// Use the same proposed routes and aliases as the V1 plan and research library.
export * from '../../../docs/research/2026-12-15-aiur-v1-component-review/library/src/home/trials.js';

// Keep companion actions together under a single link to their owner.
export function optionalGroups(skills = []){
 const groups = new Map();
 for(const skill of skills){
  if(!groups.has(skill.slug))groups.set(skill.slug,[]);
  groups.get(skill.slug).push(skill);
 }
 return [...groups].map(([slug,items])=>({slug,items}));
}
