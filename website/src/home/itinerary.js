import {offset} from './yard-motion.js';
import {inputs,projects} from './projects.js';

export function itineraryCaptions(run,mode){
 const product=projects[run.id];
 /** @type {Array<[number, string, string]>} */
 const story=[[-1.8,inputs[mode],product.ask]];
 for(const s of run.segments){
  const add=(title,text,dt=0)=>story.push([s.start+offset(run.l)+dt,title,text]);
  if(s.type==='machine'){
   const part=product.parts[s.stage],n=s.stage+1;
   add(`Step ${n} of 4 · ${part}`,`The ${s.k?'second':'first'} machine in this pair adds the ${part.toLowerCase()}.`);
   if(n===4)add(product.title+' is ready','All four parts are in place. The crane returns the project to the main line.',s.end-s.start);
  }
  if(s.type==='switch')add('Belt switch','The switch diverts the request onto a side conveyor.');
  if(s.type==='connector')add('Take the shortcut','A curved conveyor links two lines without returning to the main bus.');
  if(s.type!=='arm')continue;
  if(s.device===0)add('Unload the train','A crane places the '+inputs[mode].toLowerCase()+' on the main bus.');
  else if(s.device===7)add('Load the train','The shipping crane places '+product.title+' on the outbound car.');
  else if(s.device%2){
   const inside=s.to[0]!==s.from[0];
   add(inside?'Skip the first machine':'Enter the side line',inside?'The crane sets the load between machines so only the second one runs.':'The crane feeds the first machine in the pair.');
  }else if(s.stage<4){
   const inside=s.to[0]!==s.from[0];
   add(inside?'Leave early':'Return to the bus',inside?'The crane picks up the build before the second machine.':'The next crane will pick up the same build farther along the bus.');
  }
 }
 story.push([run.release+1,'Shipped',product.title+' leaves the factory by rail.']);
 return story;
}
