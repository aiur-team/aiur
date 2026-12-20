import {offset} from './yard-motion.js';
import {inputs} from './projects.js';
import {stories,storySteps} from './stories.js';

const attachments=[
 'a runway approach screenshot','a sketch of the combo counter','a price feed outage chart',
 'a reference for the landing page','a mobile checkout mockup','a night planner sketch',
 'a dive calendar screenshot','a sketch of the synth controls','a checkout incident chart',
 'a screenshot of the team dashboard'
];

// The overview follows the straight-through path. The full story can branch at review.
export const stops=['Plan','Build','Verify','Deliver'];
export function itineraryCaptions(run,mode){
 const task=stories[run.id],steps=storySteps(task,false);
 const select=n=>steps.find(s=>s.station===n);
 const parts=[select(3),select(5),select(6),steps.at(-1)];
 const prompt=mode===2?task.ask+' I’ve attached '+attachments[run.id]+'.':task.ask;
 const story=[[-1.8,inputs[mode],prompt]];
 for(const s of run.segments){
  const add=step=>story.push([s.start+offset(run.l),step.title,step.detail]);
  if(s.type==='machine')add(parts[s.stage]);
  if(s.device===0)add(steps[0]);
  if(s===run.segments.at(-1))add(steps.at(-1));
 }
 story.push([run.release+1,'Delivered',steps.at(-1).detail]);
 return story;
}
