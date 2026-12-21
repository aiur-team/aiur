// Segment widths illustrate the animation. They never estimate cost or duration.
export {actions,stages} from './stations.js';
export const prompts=['Text prompt','Audio prompt','Image prompt'];
// Audio can be a conversation or a one-way recording. An attached image
// travels with its message and reaches the research step as an artifact.
const conversation={'speech-transcription':3,'voice-conversation':4,request:3};
const recording={'speech-transcription':5,'message-delivery':3};
const discussion={'group-chat':2,request:5,'message-delivery':3};
const approval={'group-chat':2,'attention-inbox':3,request:5};
const history={conversations:3,request:4};

export function forInput(story,input,owner){
 const [incoming,research,...rest]=story.steps;
 const parts=input===1?incoming.audio:input===2?incoming.attachment:incoming.parts;
 const context={...research.parts};
 if(input===2&&!context['artifact-bridge']){
  delete context['group-discovery'];
  context['artifact-bridge']=3;
 }
 // Keep the tool choices for the story checks. The meter, reading speed and
 // live announcement all follow one weighted segment per public component.
 const steps=[{...incoming,parts},{...research,parts:context},...rest].map(({parts:tools,...step})=>{
  const parts={};
  for(const [id,weight] of Object.entries(tools)){
   const lead=owner.get(id);
   parts[lead]=(parts[lead]??0)+weight;
  }
  return {...step,tools,parts};
 });
 return {...story,steps};
}

export const journeys=[
 {
  model:0,name:'Space combat',prompt:'Make me a space combat game.',image:'Make me a space combat game like this.',
  steps:[
   {station:0,
    text:'“Arcade or simulation?” You choose arcade. One arcade dogfight becomes the goal. Multiplayer can wait.',
    parts:discussion,audio:conversation,attachment:discussion},
   {station:1,
    text:'A short research spike compares flight controls. The team picks a turn radius to try and finds the guides for flight, combat and sound.',
    parts:{'group-discovery':2,'research-spike':5,'group-skills':3}},
   {station:2,
    text:'One ticket owns the hit event. Flight, weapons and audio can start together. Only the sound check needs to wait for a real hit.',
    parts:{'group-tickets':3,'group-build-order':4,'group-queue':2,'work-claims':2}},
   {station:3,
    text:'Each agent gets its role and skills. A mockup becomes a playable prototype. When combat publishes the hit event, the audio agent wakes up.',
    parts:{'group-gateway':2,'group-runner':5,'event-journal':3}},
   {station:4,
    text:'A second model spots two sounds for one hit. The author fixes it. The merge queue waits for the playtest, required reviews and CI on the fix.',
    parts:{'group-testing':3,'review-policy':4,'pr-evidence-check':2,'merge-queue':2}},
   {station:5,
    text:'Audio keeps waiting for combat. Aiur proposes sharing a sample hit earlier and measuring the time saved before changing the workflow.',
    parts:{'group-delivery':3,'group-usage':2,'configuration-optimizer':4}}
  ]
 },
 {
  model:10,name:'Live transit',prompt:'Build a city transit app with live arrivals and delay alerts.',image:'Build a live transit app using this map, with arrival times and delay alerts.',
  steps:[
   {station:0,
    text:'A commuter describes a missed connection. Confirm which city to start with and who can subscribe to alerts.',
    parts:{'group-chat':3,request:4,'message-delivery':3},audio:conversation,attachment:discussion},
   {station:1,
    text:'Find the transit agency’s public feeds. Compare scheduled and real-time arrivals, check reuse terms and capture examples of cancellations.',
    parts:{'group-discovery':2,'research-spike':6,'group-skills':2}},
   {station:2,
    text:'Agree on stop IDs and an arrival format. Give the map and alerts teams the same sample data so neither needs to wait for a live feed.',
    parts:{'group-tickets':3,'group-build-order':4,'work-claims':2}},
   {station:3,
    text:'Agents build a feed adapter, route map and alert service in separate workspaces. Once the adapter is ready, rerun the map and alerts against it.',
    parts:{'workspace-manager':2,'group-runner':5,'run-snapshots':3}},
   {station:4,
    text:'Replay a late bus, a canceled trip and a stale feed. Check that a rider gets one alert and never sees old data labeled live. Merge the checked changes in order.',
    parts:{'group-testing':5,'review-policy':3,'merge-queue':2}},
   {station:5,
    text:'Compare the time saved by sharing feed examples with the time spent on integration fixes. Keep the samples if they reduce rework.',
    parts:{'group-delivery':5,'group-usage':3}}
  ]
 },
 {
  model:2,name:'Perps DEX chain',prompt:'Design a perps DEX chain with simulated prices and outages.',image:'Replay this price outage on a simulated perps DEX chain.',
  steps:[
   {station:0,
    text:'The team proposes a paper market. You confirm the boundary. No real funds, wallets or live connections.',
    parts:{'group-chat':3,request:5},audio:{'speech-transcription':4,request:3},attachment:approval},
   {station:1,
    text:'Compare stale price rules. Choose a cutoff in simulated blocks so every replica can replay the same outage.',
    parts:{'research-spike':5,configuration:3}},
   {station:2,
    text:'One ticket defines when prices expire. Matching and ledger agents share sample orders on both sides of the cutoff.',
    parts:{'group-tickets':3,'group-build-order':4,'group-workflow':3}},
   {station:3,
    text:'Agents run three isolated replicas offline. They freeze the feed and save each decision and paper balance.',
    parts:{'agent-sandbox':4,'group-runner':4,'group-telemetry':3}},
   {station:4,
    text:'All three replicas must reject the stale order without moving funds. Review the recorded balances before merging the simulator.',
    parts:{'group-testing':5,'review-policy':3,'merge-queue':3}},
   {station:5,
    text:'Time a full replay against a restart from a saved block. Discard the shortcut if any decision or balance differs.',
    parts:{'group-experiments':5,'group-delivery':3}}
  ]
 },
 {
  model:1,name:'Block tower',prompt:'Build a falling-block game with a combo counter.',image:'Build a falling-block game with this combo counter.',
  steps:[
   {station:0,
    text:'A player asks for a streak bonus. You confirm that clearing two rows in one drop counts only once.',
    parts:{'group-chat':4,request:5},audio:recording,attachment:history},
   {station:1,
    text:'An agent finds the game’s replay tool and checks when the engine reports a landed block.',
    parts:{'group-discovery':3,'research-spike':5}},
   {station:2,
    text:'Link the player’s report to the scoring ticket. The board can use sample scores while the engine changes.',
    parts:{'group-intake':3,'group-tickets':3,'group-build-order':4}},
   {station:3,
    text:'Two agents work in separate checkouts. The engine publishes a replay and the board agent wakes to try it.',
    parts:{'workspace-manager':2,'group-runner':4,'event-journal':3}},
   {station:4,
    text:'Replay a double clear, a single clear and a miss. Merge when the counter shows one, then two, then disappears.',
    parts:{'group-testing':5,'pr-evidence-check':3,'merge-queue':2}},
   {station:5,
    text:'Compare early sample scores with waiting for the engine. Did the board ship sooner without extra fixes?',
    parts:{'group-delivery':4,'group-experiments':5}}
  ]
 },
 {
  model:3,name:'Wind Island',prompt:'Launch a wind farm website with maps and callback booking.',image:'Build a wind farm site with this map and callback booking.',
  steps:[
   {station:0,
    text:'A callback question appears in the inbox. You approve morning and afternoon times while sales confirms the time zone.',
    parts:{'attention-inbox':3,request:4,'message-delivery':2},audio:conversation,attachment:approval},
   {station:1,
    text:'An open sales ticket already has a callback form. Its preview shows which fields and delivery tests are ready.',
    parts:{'research-spike':4,'ticket-details':3,'artifact-bridge':2}},
   {station:2,
    text:'Keep one form owner. Split the page design and call-time picker into two tickets that share the existing inbox.',
    parts:{'group-intake':4,'work-claims':2,'group-build-order':4}},
   {station:3,
    text:'One agent crops the turbine photo for the banner. Another adds the time picker. A preview machine renders both changes together.',
    parts:{'workspace-manager':3,'group-runner':4,'host-actions':3}},
   {station:4,
    text:'Click Book twice. Sales must receive one callback request with the chosen time. Publish the approved page and check it again.',
    parts:{'group-testing':4,'pr-evidence-check':2,'release-manager':4}},
   {station:5,
    text:'Compare launch time and token spend with the last campaign. Check how much rework went into adapting the shared form.',
    parts:{'group-delivery':5,'group-usage':3}}
  ]
 },
 {
  model:4,name:'Rover kits',prompt:'Build a rover kit store with optional solar power.',image:'Turn this rover kit mockup into a cart with optional solar power.',
  steps:[
   {station:0,
    text:'A saved conversation says solar is optional. You choose to show the updated total beside the Add button.',
    parts:history,audio:recording,attachment:discussion},
   {station:1,
    text:'Find the store’s pricing guide and try a sample quote. The existing cart already calculates the discount.',
    parts:{'group-discovery':3,'research-spike':5}},
   {station:2,
    text:'Plan a combined checkout test once the cart and receipt are ready. The scheduler finds a machine with a browser.',
    parts:{'group-build-order':4,'group-workflow':3,'group-scheduler':3}},
   {station:3,
    text:'Agents connect both views to the same quote. The gateway checks capacity before running the checkout test on that machine.',
    parts:{'group-runner':4,'group-gateway':3,'host-actions':3}},
   {station:4,
    text:'Add, remove and add the panel again. Refresh the page. The cart and receipt must agree on one panel and one discount.',
    parts:{'group-testing':5,'pr-evidence-check':3,'merge-queue':2}},
   {station:5,
    text:'Compare cart tests with a full checkout in the browser. Which failures did only the browser catch, and how long was the wait?',
    parts:{'group-experiments':4,'group-delivery':5}}
  ]
 },
 {
  model:5,name:'Lunar observatory',prompt:'Build a lunar observatory planner with nightly data exports.',image:'Build a lunar observatory app from this planner. Export in UTC.',
  steps:[
   {station:0,
    text:'An astronomer reports a missing reading. You confirm that one observing night can span two dates.',
    parts:approval,audio:{'speech-transcription':3,'voice-conversation':4,conversations:3},attachment:history},
   {station:1,
    text:'Compare the planner with the exported file. The screen shows 23:55 and 00:10 UTC. Only the first reading made it out.',
    parts:{'artifact-bridge':3,'research-spike':5}},
   {station:2,
    text:'Save both readings on the ticket. An independent reviewer can prepare a time zone check while the exporter changes.',
    parts:{'group-tickets':4,'group-workflow':4}},
   {station:3,
    text:'The exporter signals when the file is ready. A second agent downloads the same night from browsers set to London and Tokyo.',
    parts:{'group-runner':4,'host-actions':3,'event-journal':2}},
   {station:4,
    text:'A late edit invalidates the first comparison. Rerun both downloads on the new commit and check for identical UTC dates and times.',
    parts:{'repository-mirror':3,'pr-evidence-check':3,'group-testing':4}},
   {station:5,
    text:'Compare early and late time zone checks across export changes. Track escaped date errors alongside time to a verified file.',
    parts:{'group-experiments':4,'group-delivery':4,'experiment-statistics':3}}
  ]
 },
 {
  model:6,name:'Reef dives',prompt:'Build a submarine tour booking site with live seat counts.',image:'Build a submarine booking app from this dive calendar.',
  steps:[
   {station:0,
    text:'A family of four sees “Available” on a dive. The operator confirms that a held seat must come out of the count.',
    parts:{'group-chat':4,request:4},audio:{'speech-transcription':3,request:5,'message-delivery':2},attachment:discussion},
   {station:1,
    text:'Inspect the booking API. Older replies only say whether a trip is open. The website needs to handle both formats.',
    parts:{'artifact-bridge':3,'research-spike':5}},
   {station:2,
    text:'Link the booking and website tickets across repositories. Both can start with saved replies. Release the API first.',
    parts:{'group-tickets':3,'group-build-order':5,'group-queue':2}},
   {station:3,
    text:'Two agents work in separate repositories. One counts unheld seats. The other adds that number beside each departure.',
    parts:{'project-runtime':3,'workspace-manager':3,'group-runner':4}},
   {station:4,
    text:'Hold one of four seats. The site must show three. With an older reply, show “Check availability” and leave the count blank.',
    parts:{'group-testing':5,'merge-queue':3,'release-manager':3}},
   {station:5,
    text:'Measure how long the website waited for the API. Try sharing sample replies earlier on the next paired release.',
    parts:{'group-delivery':5,'group-experiments':3}}
  ]
 },
 {
  model:7,name:'Pocket synth',prompt:'Make a browser synth that plays offline and saves WAV files.',image:'Build this pocket synth for offline play and WAV export.',
  steps:[
   {station:0,
    text:'A musician wants to record a tune on a train. You agree on a test. Open the synth once, disconnect and play three notes.',
    parts:{'group-chat':3,request:5},audio:conversation,attachment:discussion},
   {station:1,
    text:'Check the browser’s audio tools. A tiny prototype tests whether pressing a key can start sound without a network.',
    parts:{'group-discovery':3,'research-spike':5}},
   {station:2,
    text:'Give the keyboard and recorder one sample tune. They can work in parallel until it is time to compare the files.',
    parts:{'group-build-order':4,'group-workflow':3}},
   {station:3,
    text:'One agent maps keys to notes. Another writes the WAV file. Both use the browser’s audio engine for playback.',
    parts:{'capability-routing':3,'group-runner':5,'workspace-manager':2}},
   {station:4,
    text:'The first export clips the last note. After the fix, close the synth and play the saved file offline in another player.',
    parts:{'ci-diagnosis':3,'group-testing':4,'pr-evidence-check':3}},
   {station:5,
    text:'Compare the short tune with a full song as a regression test. Keep the quicker check only if it catches the clipped ending.',
    parts:{'group-experiments':5,'group-delivery':4}}
  ]
 },
 {
  model:8,name:'Lighthouse alerts',prompt:'Build Lighthouse, a checkout monitor with outage alerts.',image:'Build Lighthouse alerts from this checkout incident chart.',
  steps:[
   {station:0,
    text:'The on-call team wants one page per outage. You choose who gets woken up and where the recovery message goes.',
    parts:discussion,audio:{'speech-transcription':4,request:3},attachment:approval},
   {station:1,
    text:'Inspect a saved outage report. Each retry carries a new message ID, even when the same store is still down.',
    parts:{'artifact-bridge':3,'research-spike':5}},
   {station:2,
    text:'Give one ticket ownership of the incident. Link the recovery check to it and schedule a replay with a restart halfway through.',
    parts:{'group-tickets':3,'group-build-order':3,'group-triggers':3}},
   {station:3,
    text:'Agents replay failures in a test channel. The watcher restarts, reads the open incident and suppresses the repeat page.',
    parts:{'group-runner':3,'event-journal':4,'incident-alerts':4}},
   {station:4,
    text:'Check for one page and one all-clear. Break checkout again after recovery to prove a new outage still gets through.',
    parts:{'group-testing':5,'review-policy':3,'release-manager':3}},
   {station:5,
    text:'Count duplicate pages and missed outages in replay. Try a shorter grouping window only if both stay under control.',
    parts:{'group-delivery':4,'configuration-optimizer':3,'group-experiments':4}}
  ]
 }
];
