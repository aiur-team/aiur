// The six verbs describe the work at each building. Segment widths are
// illustrative shares of the animation. They never estimate cost or duration.
export const stages=['Ingest','Integrate','Plan','Implement','Verify & ship','Measure'];
export const actions=['Ingest request scope','Research and expand','Plan the work','Run agents','Verify and ship','Measure and improve'];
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
  name:'HUD fix',prompt:'At 360 px the ammo counter covers my minimap.',image:'The ammo counter covers the minimap on my phone.',
  steps:[
   {station:0,
    text:'Route the phone width or screenshot to the project. Confirm which interface the player sees.',
    parts:{'group-chat':3,'message-delivery':2}},
   {station:1,
    text:'Look up the existing responsive layout guide and load the phone testing instructions for the UI agent.',
    parts:{'group-discovery':3,'group-skills':2}},
   {station:2,
    text:'Reproduce the overlap at 360 px and check for an existing fix before claiming the work.',
    parts:{'group-intake':3,'group-tracker':4,'work-claims':2}},
   {station:3,
    text:'One UI agent gets the report and the existing layout rules. It moves the counter below the map only on narrow screens.',
    parts:{'group-runner':3,'workspace-manager':2}},
   {station:4,
    text:'The phone now shows both readouts. The desktop layout stays put. Attach both screenshots and merge once the required checks pass.',
    parts:{'group-testing':4,'pr-evidence-check':3,'merge-queue':2}},
   {station:5,
    text:'The team compares time spent reproducing the overlap with time spent waiting for review. A single fix cannot establish a trend.',
    parts:{'group-delivery':3,'group-usage':2}}
  ]
 }
];
