// Illustrative V1 flows. Each one starts from a plain prompt and follows the
// components it passes through. Keep station indices stable across all flows.
// A flow may skip stations it does not need.
export const stations=[
 {title:'Intake',icon:'chat-bubble-left-right'},
 {title:'Scope',icon:'document-magnifying-glass'},
 {title:'Tickets',icon:'ticket'},
 {title:'Build order',icon:'share'},
 {title:'Assign',icon:'user-group'},
 {title:'Build',icon:'code-bracket'},
 {title:'Test',icon:'beaker'},
 {title:'Review',icon:'clipboard-document-check'},
 {title:'Merge',icon:'merge-branches'},
 {title:'Deliver',icon:'rocket-launch'}
];

const step=(station,component,title,detail,extras={})=>({station,component,title,detail,...extras});
const message=(from,to,text)=>({from,to,text});

// A review that asks for changes adds the same four steps to any flow that has
// one: the finding goes back, the same ticket runs again, the new commit is
// checked and the reviewer looks at the new head.
const rework=(to,finding)=>[
 step(7,'message-delivery','Send the finding back','Message Delivery routes the reviewer’s finding to the session that holds the ticket and tracks whether it was read.',{
  rework:true,message:message('Reviewer',to,finding)
 }),
 step(5,'group-runner','Run again on the same pull request','Ticket Handling allows one rework action. Agent Runner starts a new attempt for the same ticket and the worker pushes a new commit.',{rework:true}),
 step(6,'pr-evidence-check','Check the new commit','The earlier evidence covered a commit that is no longer the head. PR Evidence Check rebuilds it for the new one.',{rework:true}),
 step(7,'review-policy','Review the new head','The reviewer looks at the new commit. The earlier findings are matched against it.',{rework:true})
];

export const stories=[
 {
  title:'Direct request',
  short:'One agent, no tickets',
  ask:'Make the ship’s laser red instead of green.',
  steps:[
   step(0,'cli','The prompt reaches one agent','Someone types the request into a terminal session. No Executor is running and no ticket exists.'),
   step(0,'group-intake','Check for work in progress','Request Intake searches open tickets, branches and recent runs. Nothing overlaps and the change fits one agent, so no ticket is created.'),
   step(5,'workspace-manager','Hand over a clean checkout','Workspace Manager creates an isolated checkout at the current revision and passes its path to Agent Runner.'),
   step(5,'group-runner','Reserve one attempt','Agent Runner saves the prompt, the path and the revision under one key before anything launches. A repeated call returns the same attempt.'),
   step(5,'group-skills','Deliver the instructions','Skill Manager supplies the developer role. Runner records exactly which version this session received before its first turn.'),
   step(5,'group-runner','Run the session','Runner opens one coding session and stores its events, final answer and exit as three separate facts. The agent opens a pull request.'),
   step(6,'pr-evidence-check','Check the change itself','A clean exit proves nothing. PR Evidence Check ties the passing checks to the pull request’s current commit.'),
   step(6,'run-snapshots','Show the same status everywhere','Run Snapshots turns Runner’s events into one status. The terminal and the phone app read the same record.'),
   step(7,'review-policy','Decide who must look','Review Policy reads the evidence for this commit. A one-line color change needs no person, so it clears review.'),
   step(8,'merge-queue','Land and verify','Merge Queue lands the commit that was checked and confirms it on the main branch.'),
   step(9,'release-manager','Deliver the build','Release Manager deploys the merged build and verifies the running version. The answer comes back in the same terminal.')
  ]
 },
 {
  title:'Executor delegates',
  short:'A goal split into jobs',
  ask:'Create a space combat video game.',
  steps:[
   step(0,'executor-fallback','The goal reaches an Executor','An ordinary agent session with the Executor skill receives the prompt, the project it may touch and its limits.'),
   step(0,'group-intake','Check for work in progress','Request Intake finds no open ticket, branch or recent run for this goal. The Executor can plan new work.'),
   step(1,'research-spike','Settle the unknowns','The Executor asks for a short spike on the engine and on what “playable” means. The findings land in versioned Markdown.'),
   step(1,'request','Ask the one human question','A Request offers two options. The person answers with a Command, and the Request records it for that revision.',{
    message:message('Executor','Person','2D or 3D? 2D ships sooner.')
   }),
   step(2,'group-tracker','Turn the plan into tickets','The Executor writes four tickets through Issue Tracker: ship movement, enemies, weapons and scoring.'),
   step(2,'group-tickets','Give each ticket one next action','Ticket Handling reads each ticket’s facts and returns one permitted action. The Executor keeps no ticket state of its own.'),
   step(3,'group-build-order','Order the work','Build Order records that movement, enemies and weapons can run side by side. Scoring waits for all three.'),
   step(3,'group-queue','Set priority and shares','Build Queue holds the requested order and how much machine time this project gets.'),
   step(4,'group-scheduler','Pick work for each free slot','Scheduler takes the ready tickets and one capacity snapshot and proposes a ticket for each free slot.'),
   step(4,'work-claims','Grant one owner per ticket','Each proposed start needs a claim. A second start on the same ticket loses, whoever asked for it.'),
   step(4,'spend-limits','Reserve the budget','Spend Limits checks each run against the project budget and reserves provider capacity before launch.'),
   step(5,'workspace-manager','Give each job its own checkout','Workspace Manager creates three isolated checkouts at the same revision and hands each path to Agent Runner.'),
   step(5,'group-runner','Codex builds ship movement','Agent Runner reserves one attempt for the first ticket and opens a Codex session. Its events and exit are recorded.',{model:'codex'}),
   step(5,'group-runner','Claude builds the enemies','A second attempt runs at the same time on the enemies ticket. Each session knows only its own ticket.',{model:'claude'}),
   step(5,'group-runner','Gemini builds the weapons','A third attempt runs on the weapons ticket. The Executor delegated all three and runs none of them.',{model:'gemini'}),
   step(5,'message-delivery','Steer a running job','The Executor adds a late requirement. Message Delivery routes it to the session holding that ticket and tracks whether it was read.',{
    message:message('Executor','Developer','Add a pause key to the weapons ticket.')
   }),
   step(5,'executor-fallback','Close the command center','The Executor session ends. The jobs keep running, and a later Executor session rebuilds the picture from recorded outcomes.'),
   step(6,'pr-evidence-check','Check each pull request','PR Evidence Check ties the tests and a recorded play session to each pull request’s current commit.'),
   step(6,'group-tickets','Advance the tickets','Ticket Handling sees a pull request with evidence on each ticket and moves them to review. No worker runs twice.'),
   step(7,'review-policy','Decide who must look','Review Policy lets an agent reviewer clear small findings and reserves changes to the game’s rules for a person.'),
   ...rework('Developer','Lasers pass through enemies at the screen edge.'),
   step(7,'review-policy','Approve the current head','Every review requirement is met for the commit under review.'),
   step(8,'merge-queue','Land in order','Merge Queue lands each approved change and verifies it on the main branch. Scoring becomes ready and takes the same path.'),
   step(9,'release-manager','Deliver a playable build','Release Manager deploys the merged build and verifies the running version.'),
   step(9,'executor-fallback','Report back','The Executor answers the original prompt from the owners’ records: four tickets merged, one finding fixed, one build running.')
  ]
 },
 {
  title:'Listener, no Executor',
  short:'Events wake the work',
  ask:'Add a boss fight to the last level.',
  steps:[
   step(0,'group-tracker','The prompt becomes an issue','Someone files the request from a phone. No agent session is open anywhere.'),
   step(0,'repository-mirror','Observe the new issue once','Repository Events sees the issue by webhook and again by polling, and emits one change.'),
   step(0,'event-journal','Publish the fact','Message Bus fans the change out to subscribers. Publishing gives nobody permission to act.'),
   step(1,'group-triggers','Match a rule','Triggers matches the new issue to one action, checking this ticket, under a key that a duplicate delivery will share.'),
   step(1,'group-intake','Check for work in progress','Request Intake finds an open ticket for the last level’s map and links the new request to it as a dependency.'),
   step(2,'group-tickets','Ask what may happen next','Ticket Handling reads the tracker facts and returns one answer: wait, because the map ticket is still open.'),
   step(3,'group-build-order','Record the dependency','Build Order holds the boss fight behind the map ticket. Nothing polls it in the meantime.'),
   step(3,'group-triggers','The dependency merges','The merge arrives as a repository event. Triggers asks Ticket Handling again, and the answer is now to start one worker.'),
   step(4,'group-scheduler','Pick a free slot','Scheduler pairs the ready ticket with a machine that has room.'),
   step(4,'work-claims','Claim before starting','Work Claims grants one claim for the ticket. A second listener that saw the same event is refused and stops.'),
   step(5,'workspace-manager','Hand over a clean checkout','Workspace Manager creates an isolated checkout and passes its path to Agent Runner.'),
   step(5,'group-runner','Run one attempt','Ticket Handling calls Agent Runner with the ticket’s prompt. Runner records the attempt and the session opens a pull request.'),
   step(5,'attention-inbox','Nothing waits for a person','No Executor is watching. Attention Inbox would show a case only if an owner ran out of evidence.'),
   step(6,'repository-mirror','Checks report in','CI results arrive as repository events tied to the pull request’s commit.'),
   step(6,'pr-evidence-check','Match the evidence to the commit','PR Evidence Check confirms the checks and the recorded fight belong to the current head.'),
   step(7,'review-policy','Decide who must look','Review Policy asks for one human review because the change adds a new game rule.'),
   ...rework('Developer','The boss never attacks after its second phase.'),
   step(7,'review-policy','Approve the current head','The approval arrives as an event. Ticket Handling’s next answer is to land the change.'),
   step(8,'merge-queue','Land and verify','Merge Queue lands the approved commit and confirms it on the main branch.'),
   step(9,'release-manager','Deliver the build','Release Manager deploys the merged build and verifies the running version.'),
   step(9,'group-tickets','Close the ticket once','Ticket Handling sees the verified merge and closes the issue. The whole path ran without a coordinating session.')
  ]
 },
 {
  title:'Crash recovery',
  short:'The caller dies mid-run',
  ask:'Add a two-player mode.',
  steps:[
   step(0,'conversation-widget','The prompt arrives in chat','Someone sends the request from a laptop. The laptop’s agent session becomes the caller for this work.'),
   step(0,'group-intake','Check for work in progress','Request Intake finds no overlapping ticket, branch or recent run.'),
   step(1,'research-spike','Scope the change','A short spike finds that input handling and the score display both need to change.'),
   step(2,'group-tracker','Open one ticket','The work fits one ticket with two acceptance checks.'),
   step(2,'group-tickets','Name the next action','Ticket Handling reads the ticket and returns one answer: start one worker.'),
   step(3,'group-build-order','Nothing blocks it','Build Order shows no dependency, so the ticket is ready at once.'),
   step(4,'work-claims','Claim the ticket','Work Claims grants the laptop’s session a claim with a generation number.'),
   step(4,'spend-limits','Reserve the budget','Spend Limits reserves provider capacity for one run before launch.'),
   step(5,'group-runner','Save the intent first','Agent Runner stores a key for this attempt before it asks the provider to start anything.'),
   step(5,'group-runner','The provider accepts','A hosted session starts and streams events. Runner records each one at a numbered position.'),
   step(5,'group-telemetry','The laptop goes to sleep','The caller disappears mid-run. The hosted session keeps working, and Run Telemetry keeps collecting its events.'),
   step(5,'group-triggers','A timer notices the silence','Triggers runs the ticket check on a schedule. It asks Ticket Handling what may happen next.'),
   step(5,'group-tickets','Look before retrying','Ticket Handling sees a live claim and a saved attempt key. Its answer is to recover the run. Starting another is not allowed.'),
   step(5,'group-runner','Recover the same attempt','A second machine calls Runner with the key and the last position it saw. Runner returns the missed events and launches nothing.',{
    message:message('Second machine','Laptop','I have attempt 1 from event 40. No new launch.')
   }),
   step(5,'work-claims','Move the claim safely','The laptop’s claim expires and the second machine takes the next generation. A late write from the laptop is refused.'),
   step(5,'attention-inbox','If the exit were unknown','Had the provider lost the session, Runner would answer “uncertain” and Attention Inbox would show one case. Nothing relaunches by itself.'),
   step(6,'group-runner','Read the exit','The session finishes. Runner stores the exit, the final answer and a digest of the output as separate facts.'),
   step(6,'pr-evidence-check','Prove the delivery','A clean exit is not delivery. PR Evidence Check confirms the pull request exists and its checks pass on the current commit.'),
   step(7,'review-policy','Decide who must look','Review Policy asks for one review of the new input handling.'),
   ...rework('Developer','Player two’s controls stop after a restart.'),
   step(7,'review-policy','Approve the current head','Every review requirement is met for the commit under review.'),
   step(8,'merge-queue','Land and verify','Merge Queue lands the approved commit and confirms it on the main branch.'),
   step(9,'release-manager','Deliver the build','Release Manager deploys the merged build and verifies the running version.'),
   step(9,'conversation-widget','Answer the laptop','The laptop wakes. Its session reads the same attempt record and shows the delivered result. It starts nothing.')
  ]
 },
 {
  title:'Two gateways',
  short:'Work spread across machines',
  ask:'Add online leaderboards.',
  steps:[
   step(0,'conversation-widget','The prompt arrives on the laptop','The laptop runs one Machine Gateway. A workstation runs a second one for the same project.'),
   step(0,'group-intake','Check both machines for overlap','Request Intake searches tickets, branches and recent runs. Claims are shared, so work on either machine would show up.'),
   step(1,'research-spike','Split the change','A spike finds two parts: a score service and the leaderboard screen in the game.'),
   step(2,'group-tracker','Open two tickets','Issue Tracker holds one ticket for the service and one for the screen.'),
   step(2,'group-tickets','Name each next action','Ticket Handling gives the same answer on both machines because both read the same tracker facts.'),
   step(3,'group-build-order','Link the tickets','The screen needs the service’s response format. Both can start, and only the final check waits.'),
   step(3,'group-queue','Share machine time','Build Queue holds one order and one set of machine-time shares. Both gateways confirm they applied the same revision.'),
   step(4,'group-gateway','Discover the gateways','Machine Gateway lists both machines and what each may be asked to do. The laptop can address the workstation because it was granted permission.'),
   step(4,'host-capacity','Ask each host for room','Host Capacity grants the workstation two slots. The laptop is low on disk and gets one.'),
   step(4,'group-scheduler','Place the work','Scheduler reads one capacity snapshot and proposes the service ticket for the workstation and the screen ticket for the laptop.'),
   step(4,'work-claims','One claim per ticket across the fleet','Both machines see both tickets. Work Claims grants each ticket once, so neither machine starts the other’s job.'),
   step(5,'project-runtime','Start on the workstation','Project Runtime on the workstation starts its worker through Agent Runner in an isolated checkout.'),
   step(5,'group-runner','Start on the laptop','The laptop’s Runner starts the screen ticket. Each machine keeps its own attempt record.'),
   step(5,'capability-routing','Choose a route between agents','The two sessions use different providers. Capability Routing finds no native channel between them and picks a shared chat channel.'),
   step(5,'message-delivery','Pass the format across','Message Delivery sends the response format to the other machine’s session and tracks whether it was read.',{
    message:message('API developer','Web developer','Scores come back sorted, ten per page.')
   }),
   step(5,'fleet-view','See one project across machines','Fleet View shows both workers with the age of each report. It reads from the gateways and edits nothing.'),
   step(5,'group-gateway','The workstation drops offline','A request to the workstation returns a visible failure. Nothing is queued for later, and its worker keeps running locally.'),
   step(6,'fleet-view','Wait for a fresh report','The workstation reconnects. Fleet View replaces the stale entry, and its attempt now shows a finished pull request.'),
   step(6,'pr-evidence-check','Check both pull requests','PR Evidence Check ties each pull request’s checks to its current commit, whichever machine produced it.'),
   step(7,'review-policy','Decide who must look','Review Policy asks for one review that covers both changes together.'),
   ...rework('Web developer','The screen shows page two first.'),
   step(7,'review-policy','Approve both heads','Every review requirement is met for the two commits under review.'),
   step(8,'merge-queue','Land on one target','Both machines submit to the same Merge Queue. The service lands first, then the screen is checked against it.'),
   step(9,'release-manager','Roll out one machine at a time','Release Manager deploys the merged build to the workstation, verifies it, then upgrades the laptop.'),
   step(9,'fleet-view','Confirm the fleet','Fleet View shows both machines on the new version with no open claims.')
  ]
 }
];

export const slug=story=>story.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
// The yard still carries ten illustrated loads. Each one follows one of the flows.
export const flowOf=load=>load%stories.length;
export const hasReview=story=>story.steps.some(s=>s.rework);
export const storySteps=(story,revise)=>story.steps.filter(s=>revise||!s.rework);
