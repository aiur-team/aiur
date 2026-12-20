import {middle} from './stories-middle.js';
import {last} from './stories-last.js';

// Illustrative V1 journeys. Keep station indices stable across all ten products.
export const stations=[
 {title:'Intake',component:'group-intake'},
 {title:'Scope',component:'research-spike'},
 {title:'Tickets',component:'group-tickets'},
 {title:'Build order',component:'group-build-order'},
 {title:'Assign',component:'group-scheduler'},
 {title:'Build',component:'group-runner'},
 {title:'Test',component:'group-testing'},
 {title:'Review',component:'review-policy'},
 {title:'Merge',component:'merge-queue'},
 {title:'Deliver',component:'release-manager'}
];

const step=(station,component,title,detail,extras={})=>({station,component,title,detail,...extras});
const message=(from,to,text)=>({from,to,text});

// Removing the four rework steps takes the same change straight to approval.
const first3=[
 {
  title:'Skyport’s landing lights',
  short:'Game feature',
  ask:'I want the runway to light up when I turn for home in Skyport.',
  steps:[
   step(0,'conversation-widget','A night flight in Skyport','The creator shares a clip in Open Game Maker. The runway disappears among the city lights.'),
   step(0,'group-intake','Check for work in progress','An existing ticket adds lights to the control tower. It leaves the runway dark.'),
   step(1,'research-spike','Find the right moment','The game already knows when the jet lines up for landing. The lights can use that signal.'),
   step(1,'group-workflow','Define a good landing','Two rows of lights should guide the jet in, then fade when it turns away.'),
   step(2,'group-tracker','Open two tickets','The design ticket covers the lights. A second ticket covers when they switch on and off.'),
   step(2,'group-tickets','Keep the tests independent','A saved flight lets a tester check the approach signal before the artwork is ready.'),
   step(3,'group-build-order','Map the design handoff','The mockup comes first, then a playable prototype. The game code waits for both approvals.'),
   step(3,'group-queue','Start the flight tests in parallel','The replay ticket can run alongside design. It needs only the jet’s recorded position and heading.'),
   step(4,'group-scheduler','Assign the first two jobs','A designer takes the mockup. A tester gets the flight recording in a separate workspace.'),
   step(4,'work-claims','Keep one owner per edit','A second machine sees the design claim and leaves the runway artwork with its current owner.'),
   step(5,'group-runner','Codex draws the mockup','Codex places amber lights along both edges of the runway in the original night scene.',{model:'codex'}),
   step(5,'request','Ask the creator to choose','The designer opens a Request with two mockups. Only the prototype waits for a Command.'),
   step(5,'group-testing','A flyby becomes a test case','The tester replays a sideways pass. The jet is close to the runway but never lines up.',{
    message:message('Tester','Designer','I added a flyby where the runway should stay dark.')
   }),
   step(5,'request','The creator picks amber','The creator responds with a Command approving the amber mockup. The prototype can start.'),
   step(5,'artifact-bridge','Claude builds a prototype','The bridge retrieves the exact approved artwork. Claude uses it in a playable scene. The creator can turn the jet midflight.',{model:'claude'}),
   step(5,'request','Approve the playable version','The designer opens a second Request. The creator flies both routes and approves this version with a Command.'),
   step(5,'group-workflow','Hand over the source','The workflow checks the prototype export against the approved version before releasing implementation.',{
    message:message('Designer','Developer','Use the amber edges and the fade from the approved flight.')
   }),
   step(5,'group-runner','Gemini adds the lights','Gemini connects the prototype’s lights to the game’s approach signal and opens a pull request.',{model:'gemini'}),
   step(6,'group-testing','Fly both routes','The test jet lines up and the lights turn on. The same jet crosses sideways and the runway stays dark.'),
   step(6,'run-snapshots','Check the view from the cockpit','The tester checks both saved flight results against the exact build under review.'),
   step(7,'review-policy','Check the turn away','An independent reviewer compares the game with the approved prototype as the jet leaves the runway.'),
   step(7,'message-delivery','The last light lingers','The reviewer pauses the replay on a stray light and sends that frame to the developer.',{
    rework:true,message:message('Reviewer','Developer','One light stays on after the turn. Check the last row.')
   }),
   step(5,'group-runner','Fade the whole row','The developer fixes the last light and pushes a new commit. The previous checks no longer count.',{rework:true}),
   step(6,'group-testing','Replay the turn','The new test follows the jet past the tower and checks every light at the end of the fade.',{rework:true}),
   step(7,'pr-evidence-check','Review the new flight','The reviewer opens the clip from the new commit and confirms the last light goes dark.',{rework:true}),
   step(7,'review-policy','Approve the current build','The reviewer approves the commit that matches the prototype and passes both flight tests.'),
   step(8,'pr-evidence-check','Match the evidence','The pull request still points to the commit covered by the review, flight recordings and passing checks.'),
   step(8,'merge-queue','Land the change','The merge queue checks the combined game build. GitHub merges the change into Skyport.'),
   step(9,'release-manager','Publish the game update','Open Game Maker publishes the merged build. A fresh player session loads that exact version.'),
   step(9,'group-testing','Bring the jet home','The player turns toward the tower. Two amber rows mark the runway all the way to touchdown.')
  ]
 },
 {
  title:'Block tower’s combo score',
  short:'Linked tickets',
  ask:'I want a combo counter when I clear rows on consecutive drops in Block tower.',
  steps:[
   step(0,'group-intake','One idea arrives twice','A player posts a scoring idea in chat and files the same suggestion on the game board.'),
   step(0,'group-intake','Keep one brief','The intake agent finds the matching issue and adds the player’s replay to it.'),
   step(1,'research-spike','Read the scoring rules','The game counts cleared rows. The player wants to count consecutive drops that clear at least one row.'),
   step(1,'group-workflow','Set the reset rule','Two scoring drops should show a combo of two. A drop that clears nothing should hide the counter.'),
   step(2,'group-tracker','Give the engine one job','Ticket #41 asks the engine to report the current streak once per drop.'),
   step(2,'group-tracker','Give the board another','Ticket #42 asks the board to show the streak beside the score and hide it after a miss.'),
   step(3,'group-build-order','Link the two tickets','The board needs a sample from the engine. The engine needs a replay showing the board read it correctly.'),
   step(3,'group-workflow','Let both tickets start','The engine can generate a sample while the board makes room for the counter. Only their final checks wait.'),
   step(4,'group-scheduler','Assign two developers','One developer takes the scoring rules. A second takes the display and the replay test.'),
   step(4,'workspace-manager','Keep the edits separate','Each developer starts from the same game version in a separate checkout.'),
   step(5,'group-runner','Count each drop once','The engine records a streak of one, then two, then zero for two clears followed by a miss.'),
   step(5,'group-chat','Send the sample to the board','The engine developer shares the three drops and their expected counts in the linked ticket thread.',{
    message:message('Engine developer','Board developer','Replay #41’s three drops. The streak should read 1, 2, 0.')
   }),
   step(5,'message-delivery','Wait for the right reader','Chat accepts the message. The board developer has yet to open the sample, so the handoff stays open.'),
   step(5,'message-delivery','Confirm the sample arrived','The board agent’s next turn cites the message ID and the matching sample. Ticket #42 can use the data.',{
    message:message('Board developer','Engine developer','I have the three drops. I’ll send back the screen replay.')
   }),
   step(5,'group-runner','Draw the combo counter','The board developer shows the streak from the engine and hides it at zero.'),
   step(6,'group-testing','Match the screen to the score','The replay records the counter at one, at two and finally hidden. Each frame lines up with one drop.'),
   step(6,'group-chat','Send the replay back','The board developer sends the recording and both code revisions back to the engine ticket.',{
    message:message('Board developer','Engine developer','The counter disappears on drop three. Here’s the replay.')
   }),
   step(6,'message-delivery','Confirm the return trip','The engine agent cites the reply and opens the attached replay. A duplicate notification starts no new run.'),
   step(6,'group-workflow','Clear the remaining check','The engine’s expected counts match the recording. The evidence completes the last step on #41.'),
   step(7,'review-policy','Review both changes together','A reviewer tries a single drop that clears two rows and compares the visible combo with the score.'),
   step(7,'message-delivery','One drop counts twice','The reviewer finds two scoring events for one drop and sends the failing replay to the engine developer.',{
    rework:true,message:message('Reviewer','Engine developer','A double clear adds two to the streak. It should add one.')
   }),
   step(5,'group-runner','Count after the piece settles','The developer moves the streak update outside the row loop and pushes a new engine commit.',{rework:true}),
   step(6,'group-testing','Replay both boards','The original three drops still pass. A double clear now adds one to the streak.',{rework:true}),
   step(7,'pr-evidence-check','Replace the old recording','The new engine commit invalidates the earlier review. The reviewer checks the new pair of builds.',{rework:true}),
   step(7,'review-policy','Approve the matching pair','The reviewer confirms that a double clear counts once and approves the two tested revisions.'),
   step(8,'merge-queue','Merge in dependency order','The engine lands first. The queue checks the board against the merged engine before it lands.'),
   step(9,'release-manager','Open the updated game','A fresh session loads the release containing both changes. The tester plays the three recorded drops.'),
   step(9,'group-testing','Watch the streak grow','The counter rises to two, then disappears on the miss. The player’s replay now passes in the released game.')
  ]
 },
 {
  title:'A perps DEX chain',
  short:'DeFi design',
  ask:'Design a perps DEX chain. I want to see what happens if the price feed stops.',
  steps:[
   step(0,'group-intake','Start with an outage','The brief calls for a blockchain design and a repeatable simulation for a perpetual futures exchange.'),
   step(0,'group-intake','Find the existing simulator','An earlier project already models three connected nodes. The team can reuse its clock and fake prices.'),
   step(1,'agent-sandbox','Keep the testnet isolated','Only synthetic balances and simulated orders enter the test. The testnet has no connection to live markets.'),
   step(1,'research-spike','Choose a failure to test','When the price expires, every node should reject new simulated orders until a fresh price arrives.'),
   step(2,'group-tracker','Write the design ticket','The architect will map how a price update reaches all three nodes and when each node must stop.'),
   step(2,'group-tracker','Add a simulation ticket','The tester will freeze the price feed and compare the decisions and balances on all three nodes.'),
   step(3,'group-build-order','Put the rule before the run','The tester can prepare sample prices now. The outage run needs the exact expiry rule from the design.'),
   step(3,'group-workflow','Agree on the evidence','A replay must show each node’s clock, last price time, decision and balances before and after the outage.'),
   step(4,'group-scheduler','Assign the simulation','Machine A coordinates a hosted test worker. Its job can keep running if A disconnects.'),
   step(4,'work-claims','Reserve one run','Machine A claims the simulation ticket. The shared record ties the planned launch to that ticket.'),
   step(5,'shared-contracts','Specify the cutoff','The design treats a price as stale at exactly five seconds in this example. All three nodes use that rule.',{
    message:message('Architect','Tester','Freeze the clock at five seconds and compare all three nodes.')
   }),
   step(5,'group-runner','Start the hosted test','Machine A saves a launch key before asking the provider to start. The provider accepts the job.'),
   step(5,'fleet-view','Machine A goes offline','The reply never reaches A. The fleet view shows an uncertain start while the test worker keeps running.'),
   step(5,'group-tickets','Recover on machine B','With an empty local history, B reads the shared claim and launch key. It holds off on a replacement.'),
   step(5,'group-runner','Find the original worker','The provider returns the running job for that key. B can now confirm one accepted launch.'),
   step(5,'work-claims','Transfer control safely','Once A’s claim expires, B takes the next claim. An old write from A cannot replace B’s result.'),
   step(5,'group-runner','Rejoin the existing run','B reads the hosted job from its saved position. The same worker continues with no duplicate start.',{
    message:message('Tester','Architect','I recovered the running test. All three nodes are still reporting.')
   }),
   step(6,'group-testing','Stop the simulated feed','The tester freezes the price, advances the clock past expiry and submits the same test order to each node.'),
   step(6,'run-snapshots','Compare all three records','All three nodes reject the stale price. The saved records show that every synthetic balance stayed intact.'),
   step(7,'review-policy','Inspect the boundary','A reviewer compares the decision at exactly five seconds with the written rule.'),
   step(7,'message-delivery','One node waits too long','The reviewer spots a node that still accepts an order at the exact cutoff.',{
    rework:true,message:message('Reviewer','Tester','Node three accepts at five seconds. Check the comparison.')
   }),
   step(5,'group-runner','Align the expiry checks','The tester corrects the simulation and pushes the change. The old test report covers the previous commit.',{rework:true}),
   step(6,'group-testing','Test either side of expiry','The new replay checks just before, exactly at and just after five seconds on all three nodes.',{rework:true}),
   step(7,'pr-evidence-check','Read the corrected report','The reviewer confirms the new report uses the latest simulation and the original design rule.',{rework:true}),
   step(7,'review-policy','Approve the design evidence','All nodes reject at the cutoff and resume only after a fresh update. The reviewer approves this revision.'),
   step(8,'merge-queue','Merge the design and test','The queue reruns the isolated simulation and merges the design, test inputs and replay instructions.'),
   step(9,'documentation-site','Deliver a replayable design','The design guide links the three-node diagram, testnet scenario and expected decisions for each timestamp.'),
   step(9,'group-testing','Repeat the outage independently','A second reader runs the example and gets the same three decisions. No real funds or trades are involved.')
  ]
 }
];

export const stories=[...first3,...middle,...last];

export const storySteps=(story,revise)=>story.steps.filter(s=>revise||!s.rework);
