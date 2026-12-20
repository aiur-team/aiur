// A route is the set of decisions worth showing. Background reads and telemetry
// may still happen on the shorter path. Every link names an existing guide.
export const journeys=[
 {
  name:'Space combat',icon:'rocket-launch',prompt:'Make me a space combat game.',
  steps:[
   {station:0,title:'Choose the first fight',
    text:'“Arcade or simulation?” You answer by voice. One arcade dogfight becomes the goal. Multiplayer can wait.',
    parts:['request','voice-conversation','speech-transcription']},
   {station:1,title:'Try the controls first',
    text:'A short research spike compares flight controls. The team picks a turn radius to try and finds the guides for flight, combat and sound.',
    parts:['research-spike','group-discovery','group-skills']},
   {station:2,title:'Define a hit once',
    text:'One ticket owns the hit event. Flight, weapons and audio can start together. Only the sound check needs to wait for a real hit.',
    parts:['group-build-order','group-tickets','work-claims','group-queue']},
   {station:3,title:'Put the crew to work',
    text:'Each agent gets its role and skills. A mockup becomes a playable prototype. When combat publishes the hit event, the audio agent wakes up.',
    parts:['group-gateway','group-runner','group-workflow','event-journal']},
   {station:4,title:'Catch the double hit',
    text:'A second model spots two sounds for one hit. The author fixes it. The merge queue waits for the playtest, required reviews and CI on the fix.',
    parts:['group-testing','review-policy','github-access','merge-queue']},
   {station:5,title:'Shorten the next wait',
    text:'Audio keeps waiting for combat. Aiur proposes sharing a sample hit earlier and measuring the time saved before changing the workflow.',
    parts:['group-delivery','group-usage','configuration-optimizer','request']}
  ]
 },
 {
  name:'HUD fix',icon:'device-phone-mobile',prompt:'The ammo counter covers the minimap on my phone.',
  steps:[
   {station:2,title:'Go straight to the bug',
    text:'The screenshot and screen width are enough. Reproduce the overlap at 360 px and check for an existing fix. No interview or research needed.',
    parts:['group-intake','group-tracker','work-claims']},
   {station:3,title:'Give one agent the fix',
    text:'One UI agent gets the screenshot and the existing layout rules. It moves the counter below the map only on narrow screens.',
    parts:['group-runner','workspace-manager']},
   {station:4,title:'Check both screens',
    text:'The phone now shows both readouts. The desktop layout stays put. Attach both screenshots and merge once the required checks pass.',
    parts:['group-testing','pr-evidence-check','merge-queue']}
  ]
 }
];
