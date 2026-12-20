// Segment widths illustrate the animation. They never estimate cost or duration.
export {actions,stages} from './stations.js';
export const prompts=['Text prompt','Audio prompt','Image prompt'];
export const journeys=[
 {
  name:'Space combat',prompt:'Make me a space combat game.',image:'Make me a space combat game like this.',
  steps:[
   {station:0,
    text:'“Arcade or simulation?” You answer by voice. One arcade dogfight becomes the goal. Multiplayer can wait.',
    parts:{request:2,'voice-conversation':5,'speech-transcription':3}},
   {station:1,
    text:'A short research spike compares flight controls. The team picks a turn radius to try and finds the guides for flight, combat and sound.',
    parts:{'group-discovery':2,'research-spike':5,'group-skills':3}},
   {station:2,
    text:'One ticket owns the hit event. Flight, weapons and audio can start together. Only the sound check needs to wait for a real hit.',
    parts:{'group-tickets':3,'group-build-order':4,'group-queue':2,'work-claims':2}},
   {station:3,
    text:'Each agent gets its role and skills. A mockup becomes a playable prototype. When combat publishes the hit event, the audio agent wakes up.',
    parts:{'group-gateway':2,'group-runner':3,'group-workflow':4,'event-journal':2}},
   {station:4,
    text:'A second model spots two sounds for one hit. The author fixes it. The merge queue waits for the playtest, required reviews and CI on the fix.',
    parts:{'group-testing':3,'review-policy':4,'github-access':2,'merge-queue':2}},
   {station:5,
    text:'Audio keeps waiting for combat. Aiur proposes sharing a sample hit earlier and measuring the time saved before changing the workflow.',
    parts:{'group-delivery':3,'group-usage':2,'configuration-optimizer':4,request:2}}
  ]
 },
 {
  name:'Live transit',prompt:'Build a city transit app with live arrivals and delay alerts.',image:'Build a live transit app using this map, with arrival times and delay alerts.',
  steps:[
   {station:0,
    text:'A commuter describes a missed connection. Confirm which city to start with and who can subscribe to alerts.',
    parts:{'group-chat':3,request:4,'message-delivery':3}},
   {station:1,
    text:'Find the transit agency’s public feeds. Compare scheduled and real-time arrivals, check reuse terms and capture examples of cancellations.',
    parts:{'group-discovery':2,'research-spike':6,'group-skills':2}},
   {station:2,
    text:'Agree on stop IDs and an arrival format. Give the map and alerts teams the same sample data so neither needs to wait for a live feed.',
    parts:{'group-tickets':3,'group-build-order':4,'work-claims':2}},
   {station:3,
    text:'Agents build a feed adapter, route map and alert service in separate workspaces. Once the adapter is ready, rerun the map and alerts against it.',
    parts:{'workspace-manager':2,'group-runner':5,'group-workflow':3}},
   {station:4,
    text:'Replay a late bus, a canceled trip and a stale feed. Check that a rider gets one alert and never sees old data labeled live. Merge the checked changes in order.',
    parts:{'group-testing':5,'review-policy':3,'merge-queue':2}},
   {station:5,
    text:'Compare the time saved by sharing feed examples with the time spent on integration fixes. Keep the samples if they reduce rework.',
    parts:{'group-delivery':5,'group-usage':3}}
  ]
 }
];
